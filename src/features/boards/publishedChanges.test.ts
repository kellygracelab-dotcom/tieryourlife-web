import { renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { PublishedList } from "../../api/types";
import { addToPool, liveItems, moveItem, newBoard, rankedTiers, rename, type Board } from "./model";
import { publishRequestOf } from "./publish";
import {
  changesAgainst,
  pictureNames,
  sameAsPublished,
  samePicture,
  usePublishedChanges,
} from "./publishedChanges";

const uids = () => {
  let n = 0;
  return () => `u${n++}`;
};

/** Dune and Heat in S, Alien in the pool. */
const board = (): Board => {
  const next = uids();
  let b = addToPool(
    newBoard("b", "Films", 1, next),
    ["Dune", "Heat", "Alien"].map((title) => ({ title, imageUrl: null })),
    1,
    next,
  );
  const s = rankedTiers(b)[0]!.uid;
  for (const item of liveItems(b).slice(0, 2)) b = moveItem(b, item.uid, s, 99, 2);
  return b;
};

const listOf = (items: [string, number | null][]): PublishedList =>
  ({
    items: items.map(([title, tierIndex]) => ({ title, imageUrl: null, tierIndex })),
  }) as unknown as PublishedList;

describe("changesAgainst", () => {
  it("counts nothing when the list shows the board", () => {
    expect(
      changesAgainst(
        board(),
        listOf([
          ["Dune", 0],
          ["heat ", 0],
          ["Alien", null],
        ]),
      ),
    ).toBe(0);
  });

  it("counts each card added, moved or gone once", () => {
    // Alien is new here, Heat moved from B to S, Arrival is gone.
    expect(
      changesAgainst(
        board(),
        listOf([
          ["Dune", 0],
          ["Heat", 2],
          ["Arrival", 1],
        ]),
      ),
    ).toBe(3);
  });
});

/** The copy's name the backend gives a picture from this address (Proxy, outsideName). */
const copyName = async (url: string) => {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(url));
  const hex = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0"));
  return `w-${hex.join("").slice(0, 32)}`;
};

const storage = (path: string) =>
  `https://firebasestorage.googleapis.com/v0/b/tyl/o/${encodeURIComponent(path)}?alt=media`;

/** The list as a publish of the board would have made it: each picture as the list's copy of it. */
const published = async (b: Board): Promise<PublishedList> => {
  const request = publishRequestOf(b)!;
  const items = await Promise.all(
    request.items.map(async (item) => ({
      title: item.title,
      imageUrl:
        item.pictureId !== null
          ? storage(`published/L1/${item.pictureId}`)
          : item.imageUrl === null
            ? null
            : storage(`published/L1/${await copyName(item.imageUrl)}_p_3250b2c8`),
      tierIndex: item.tierIndex,
      ...(item.pictureFocus ? { pictureFocus: item.pictureFocus } : {}),
      ...(item.credit === undefined ? {} : { credit: item.credit }),
    })),
  );
  return {
    title: request.title,
    category: request.category,
    coverImageUrl: null,
    ...(request.coverFocus ? { coverFocus: request.coverFocus } : {}),
    ...(request.topicId ? { topicId: request.topicId } : {}),
    tiers: request.tiers,
    items,
  } as unknown as PublishedList;
};

describe("sameAsPublished", () => {
  const out = (): Board => ({ ...board(), category: "film_tv" });
  const withPictures = (
    b: Board,
    at: (title: string) => Partial<Board["items"][number]>,
  ): Board => ({
    ...b,
    items: b.items.map((item) => ({ ...item, ...at(item.title) })),
  });

  it("says so when the list shows the board, its pictures by their source", async () => {
    const b = out();
    expect(await sameAsPublished(b, await published(b))).toBe(true);
    const pictured = withPictures(b, (title) => ({ imageUrl: `https://elsewhere/${title}.jpg` }));
    expect(await sameAsPublished(pictured, await published(pictured))).toBe(true);
    // A catalogue's copy on the board, the list's own copy of it under the same name.
    const catalogue = withPictures(b, (title) => ({
      imageUrl: storage(`published/catalogue/w-${"0".repeat(31)}${title.length}`),
    }));
    const list = await published(catalogue);
    const copied = {
      ...list,
      items: list.items.map((item, at) => ({
        ...item,
        imageUrl: storage(
          `published/L1/catalogue-w-${"0".repeat(31)}${request(catalogue)[at]!.title.length}_p_9`,
        ),
      })),
    };
    expect(await sameAsPublished(catalogue, copied)).toBe(true);
    // One's own photo, the list's copy named by its id.
    const own = withPictures(b, (title) => ({
      imageUrl: `blob:${title}`,
      pictureId: `pic-${title}`,
    }));
    expect(await sameAsPublished(own, await published(own))).toBe(true);
  });

  it("does not when only a picture was replaced, on this device or another", async () => {
    const pictured = withPictures(out(), (title) => ({
      imageUrl: `https://elsewhere/${title}.jpg`,
    }));
    const list = await published(pictured);
    const replaced = withPictures(pictured, (title) =>
      title === "Heat" ? { imageUrl: "https://elsewhere/heat-poster-2.jpg" } : {},
    );
    expect(await sameAsPublished(replaced, list)).toBe(false);
    const own = withPictures(pictured, (title) =>
      title === "Heat" ? { imageUrl: "blob:x", pictureId: "pic-new" } : {},
    );
    expect(await sameAsPublished(own, list)).toBe(false);
    const taken = withPictures(pictured, (title) => (title === "Heat" ? { imageUrl: null } : {}));
    expect(await sameAsPublished(taken, list)).toBe(false);
  });

  it("does not when the list's picture names no source it can be told by", async () => {
    const pictured = withPictures(out(), (title) => ({
      imageUrl: `https://elsewhere/${title}.jpg`,
    }));
    const list = await published(pictured);
    const unnamed = {
      ...list,
      items: list.items.map((item) => ({
        ...item,
        imageUrl: storage("published/L1/picture.webp"),
      })),
    };
    expect(await sameAsPublished(pictured, unnamed)).toBe(false);
  });

  it("does not for a new name, a card moved or reordered, or a tier renamed", async () => {
    const b = out();
    const list = await published(b);
    expect(await sameAsPublished(rename(b, "Films I love", 5), list)).toBe(false);
    const [dune, heat] = liveItems(b);
    const s = rankedTiers(b)[0]!.uid;
    const a = rankedTiers(b)[1]!.uid;
    expect(await sameAsPublished(moveItem(b, dune!.uid, a, 0, 5), list)).toBe(false);
    expect(await sameAsPublished(moveItem(b, heat!.uid, s, 0, 5), list)).toBe(false);
    const relabelled = {
      ...b,
      tiers: b.tiers.map((tier) => (tier.uid === s ? { ...tier, label: "Best" } : tier)),
    };
    expect(await sameAsPublished(relabelled, list)).toBe(false);
  });

  // Coordinator, 23.11: told for every board that reads as behind, so all a publish sends counts.
  it("does not when only a picture's focus, a credit or the topic changed", async () => {
    const pictured = withPictures(out(), (title) => ({
      imageUrl: `https://elsewhere/${title}.jpg`,
      ...(title === "Heat" ? { pictureFocus: { x: 0.5, y: 0.2, zoom: 1.5 } } : {}),
      ...(title === "Dune" ? { credit: "Photo: Ann" } : {}),
    }));
    const list = await published(pictured);
    expect(await sameAsPublished(pictured, list)).toBe(true);
    const refocused = withPictures(pictured, (title) =>
      title === "Heat" ? { pictureFocus: { x: 0.5, y: 0.6, zoom: 1.5 } } : {},
    );
    expect(await sameAsPublished(refocused, list)).toBe(false);
    const unfocused = withPictures(pictured, (title) =>
      title === "Heat" ? { pictureFocus: undefined } : {},
    );
    expect(await sameAsPublished(unfocused, list)).toBe(false);
    const recredited = withPictures(pictured, (title) =>
      title === "Dune" ? { credit: "Photo: Bo" } : {},
    );
    expect(await sameAsPublished(recredited, list)).toBe(false);
    const topical: Board = { ...pictured, topic: { id: "t1", name: "Sci-fi" } };
    expect(await sameAsPublished(topical, list)).toBe(false);
    expect(await sameAsPublished(topical, await published(topical))).toBe(true);
    const named: Board = { ...pictured, topic: { id: null, name: "Heists" } };
    expect(await sameAsPublished(named, list)).toBe(false);
    const off: Board = { ...topical, topic: null, topicOff: true };
    expect(await sameAsPublished(off, await published(topical))).toBe(false);
  });
});

const request = (b: Board) => publishRequestOf(b)!.items;

it("compares later edits to the same fetched list when an already-edited board is reopened", async () => {
  const original = { ...board(), category: "film_tv", publishedId: "L1", publishedEditedAt: 2 };
  const load = vi.fn().mockResolvedValue(await published(original));
  const changed = rename(original, "Another title", 3);
  const { result, rerender } = renderHook(
    (draft: Board) => usePublishedChanges(draft, true, load),
    { initialProps: changed },
  );
  await waitFor(() => expect(result.current.count).toBe(0));
  expect(result.current.sameAt).toBeNull();
  rerender(rename(changed, original.title, 4));
  await waitFor(() => expect(result.current.sameAt).toBe(4));
  rerender(rename(changed, "A newer edit", 5));
  expect(result.current.sameAt).toBeNull();
  expect(load).toHaveBeenCalledTimes(1);
});

// Danylo 14.12, finding 3: the same picture under another address read as a change.
describe("pictureNames and samePicture", () => {
  const tmdb = (size: string) => `https://image.tmdb.org/t/p/${size}/abc123.jpg`;
  const sent = (imageUrl: string, more: Partial<Parameters<typeof samePicture>[0]> = {}) => ({
    imageUrl,
    pictureId: null,
    ...more,
  });

  it("takes a catalogue's picture at another size as the same, another file as not", async () => {
    expect(await samePicture(sent(tmdb("w500")), tmdb("w780"))).toBe(true);
    expect(await samePicture(sent(tmdb("w500")), "https://image.tmdb.org/t/p/w780/other.jpg")).toBe(
      false,
    );
    const igdb = (size: string) => `https://images.igdb.com/igdb/image/upload/t_${size}/co1x2y.jpg`;
    expect(await samePicture(sent(igdb("cover_big")), igdb("1080p"))).toBe(true);
    const commons = "https://upload.wikimedia.org/wikipedia/commons/a/ab/Red_panda.jpg";
    expect(
      await samePicture(
        sent(commons),
        "https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Red_panda.jpg/960px-Red_panda.jpg",
      ),
    ).toBe(true);
  });

  it("takes the list's copy as the picture it was copied from, or showed before", async () => {
    const copy = storage(`published/L1/w-${"b".repeat(32)}`);
    expect(await samePicture(sent(tmdb("w500")), copy, { originalUrl: tmdb("w780") })).toBe(true);
    // The picture refresh moved the copy to a new poster: the old one is among its former addresses.
    expect(
      await samePicture(sent(tmdb("w500")), copy, {
        originalUrl: "https://image.tmdb.org/t/p/w780/new.jpg",
        formerUrls: [tmdb("w780")],
      }),
    ).toBe(true);
    // The board holds the copy with its original; the list shows it at the site's smaller size.
    expect(
      await samePicture(
        sent(copy, { attribution: { originalUrl: tmdb("w780") } }),
        storage(`published/L1/w400/w-${"b".repeat(32)}`),
      ),
    ).toBe(true);
    expect(
      await samePicture(
        sent(copy),
        `https://tieryourlife-img.web.app/img/400/published/L1/w-${"b".repeat(32)}?v=3`,
      ),
    ).toBe(true);
    expect(
      await samePicture(sent(tmdb("w500")), copy, {
        originalUrl: "https://image.tmdb.org/t/p/w780/new.jpg",
      }),
    ).toBe(false);
  });

  it("names a picture by every address it is known by", () => {
    expect(
      [...pictureNames(storage(`published/L1/AbCdEfGhIjKlMn-pic9_p_3250b2c8`))].sort(),
    ).toEqual(
      [
        `url:${storage("published/L1/AbCdEfGhIjKlMn-pic9_p_3250b2c8")}`,
        "file:AbCdEfGhIjKlMn-pic9",
        "file:pic9",
      ].sort(),
    );
  });
});

describe("sameAsPublished on a list of 2000 cards", () => {
  it("tells it in well under 50 ms when the list holds copies of the board's pictures", async () => {
    const next = uids();
    let b: Board = {
      ...addToPool(
        newBoard("big", "Everything", 1, next),
        Array.from({ length: 2000 }, (_, at) => ({
          title: `Card ${at}`,
          imageUrl: `https://image.tmdb.org/t/p/w500/poster${at}.jpg`,
        })),
        1,
        next,
      ),
      category: "film_tv",
    };
    const s = rankedTiers(b)[0]!.uid;
    for (const item of liveItems(b).slice(0, 1000)) b = moveItem(b, item.uid, s, 9999, 2);
    const sent = publishRequestOf(b)!;
    const list = {
      title: sent.title,
      category: sent.category,
      coverImageUrl: null,
      tiers: sent.tiers,
      items: sent.items.map((item, at) => ({
        title: item.title,
        imageUrl: storage(`published/L1/w-${at.toString(16).padStart(32, "0")}_p_1`),
        attribution: { source: "tmdb", originalUrl: item.imageUrl?.replace("w500", "w780") },
        tierIndex: item.tierIndex,
      })),
    } as unknown as PublishedList;
    expect(await sameAsPublished(b, list)).toBe(true);
    const runs: number[] = [];
    for (let run = 0; run < 5; run++) {
      const start = performance.now();
      await sameAsPublished(b, list);
      runs.push(performance.now() - start);
    }
    expect(Math.min(...runs)).toBeLessThan(50);
  });
});

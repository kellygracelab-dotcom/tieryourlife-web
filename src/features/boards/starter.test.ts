import { describe, expect, it, vi } from "vitest";
import { ApiFailure } from "../../api/errors";
import type { PublishedItem, PublishedList } from "../../api/types";
import { memoryStore, type KeyValueStore } from "../../lib/storage";
import { addToPool, liveItems, newBoard } from "./model";
import { publishRequestOf } from "./publish";
import {
  draftOf,
  STARTER_KEPT_MS,
  starterCards,
  starterCardsOf,
  starterKey,
  starterTitle,
} from "./starter";
import { popularListOf, popularSectionOf } from "./suggested";

vi.mock("../../lib/api", async () => (await import("../../test/apiMock")).apiStubs());

const item = (title: string, more: Partial<PublishedItem> = {}): PublishedItem => ({
  title,
  imageUrl: `https://img/${title}.jpg`,
  tierIndex: 0,
  ...more,
});
const listOf = (items: PublishedItem[], more: Partial<PublishedList> = {}) =>
  ({ id: "films", items, ...more }) as PublishedList;

const NOW = 1_800_000_000_000;

describe("the lists popular cards come from", () => {
  it("are the house's three, and no other section has one", () => {
    expect(popularListOf(popularSectionOf("film_tv")!)).toBe("U2agP2mKlTwD2H1srEMI");
    expect(popularListOf(popularSectionOf("games")!)).toBe("dASUJSZvXBH3RnsV3kr1");
    expect(popularListOf(popularSectionOf("books")!)).toBe("BMqZt2LBLnabhNDGTpA9");
    for (const other of [null, "", "music", "food", "toString"]) {
      expect(popularSectionOf(other)).toBeNull();
    }
  });
});

describe("the cards offered", () => {
  it("are the first twelve with a picture, in the list's order", () => {
    const items = Array.from({ length: 20 }, (_, i) =>
      item(`F${i}`, i === 1 || i === 4 ? { imageUrl: null } : {}),
    );
    expect(starterCardsOf(listOf(items)).map((card) => card.title)).toEqual([
      "F0",
      "F2",
      "F3",
      "F5",
      "F6",
      "F7",
      "F8",
      "F9",
      "F10",
      "F11",
      "F12",
      "F13",
    ]);
  });

  it("are named in the reader's language, or as the list names them", () => {
    const [alien, heat] = starterCardsOf(
      listOf([item("Alien"), item("Heat")], {
        translations: { ru: { Alien: "Чужой", Heat: " " }, de: {} },
      }),
    );
    expect(starterTitle(alien!, "ru")).toBe("Чужой");
    expect(starterTitle(alien!, "de")).toBe("Alien");
    expect(starterTitle(heat!, "ru")).toBe("Heat");
  });

  it("become ordinary cards: the picture and whose it is, nothing of the list or its tiers", () => {
    const attribution = { source: "commons", link: "https://commons/1" } as const;
    const pictureFocus = { x: 0.4, y: 0.2, zoom: 1.5 };
    const [card] = starterCardsOf(
      listOf([item("Alien", { credit: "Ann", attribution, pictureFocus, tierIndex: 2 })], {
        translations: { ru: { Alien: "Чужой" } },
      }),
    );
    let n = 0;
    const next = () => `u${n++}`;
    const board = addToPool(
      { ...newBoard("b", "Films", 1, next), category: "film_tv" },
      [draftOf(card!, "ru")],
      2,
      next,
    );
    const [made] = liveItems(board);
    expect(made).toMatchObject({
      title: "Чужой",
      imageUrl: "https://img/Alien.jpg",
      credit: "Ann",
      attribution,
      pictureFocus,
    });
    expect(made).not.toHaveProperty("sourceIndex");
    expect(board.takenFrom).toBeNull();
    const sent = publishRequestOf(board)!;
    expect(sent).not.toHaveProperty("takenFrom");
    expect(sent.items).toEqual([
      expect.objectContaining({ title: "Чужой", credit: "Ann", attribution, tierIndex: null }),
    ]);
  });
});

describe("the device's copy", () => {
  const list = listOf([item("Alien"), item("Heat")]);
  const at = (time: number) => () => time;
  const names = async (cards: ReturnType<typeof starterCards>) =>
    (await cards).map((card) => card.title);

  it("serves a day, then the list is asked for again", async () => {
    const store = memoryStore();
    const load = vi.fn(() => Promise.resolve(list));
    expect(await names(starterCards("films", load, store, at(NOW)))).toEqual(["Alien", "Heat"]);
    expect(await names(starterCards("films", load, store, at(NOW + STARTER_KEPT_MS - 1)))).toEqual([
      "Alien",
      "Heat",
    ]);
    expect(load).toHaveBeenCalledTimes(1);
    await starterCards("films", load, store, at(NOW + STARTER_KEPT_MS));
    expect(load).toHaveBeenCalledTimes(2);
    // A clock set back does not keep it for longer than a day.
    await starterCards("films", load, store, at(NOW - 1));
    expect(load).toHaveBeenCalledTimes(3);
    // Each list has its own.
    await starterCards("games", load, store, at(NOW));
    expect(load).toHaveBeenLastCalledWith("games");
  });

  it("is asked for once by two that ask together", async () => {
    const load = vi.fn(() => Promise.resolve(list));
    const store = memoryStore();
    const [one, two] = await Promise.all([
      starterCards("films", load, store, at(NOW)),
      starterCards("films", load, store, at(NOW)),
    ]);
    expect(load).toHaveBeenCalledTimes(1);
    expect(two).toEqual(one);
  });

  it("goes with a list that is gone, and stays when only the answer failed", async () => {
    const store = memoryStore();
    await starterCards("films", () => Promise.resolve(list), store, at(NOW));
    const later = at(NOW + STARTER_KEPT_MS);
    const failing = (status: "offline" | "notFound") => () =>
      Promise.reject(new ApiFailure({ kind: status }));
    await expect(starterCards("films", failing("offline"), store, later)).rejects.toThrow();
    expect(store.read(starterKey("films"))).not.toBeNull();
    await expect(starterCards("films", failing("notFound"), store, later)).rejects.toThrow();
    expect(store.read(starterKey("films"))).toBeNull();
  });

  it("is not made of an answer with nothing to offer", async () => {
    const store = memoryStore();
    const bare = () => Promise.resolve(listOf([item("Alien", { imageUrl: null })]));
    expect(await starterCards("films", bare, store, at(NOW))).toEqual([]);
    expect(store.read(starterKey("films"))).toBeNull();
  });

  it("is passed over when it cannot be read, or be kept", async () => {
    const load = vi.fn(() => Promise.resolve(list));
    const broken = memoryStore();
    for (const text of ["{", "null", "[]", `{"at":${NOW},"cards":[{"title":1}]}`]) {
      broken.write(starterKey("films"), text);
      expect(await names(starterCards("films", load, broken, at(NOW)))).toEqual(["Alien", "Heat"]);
    }
    expect(load).toHaveBeenCalledTimes(4);
    const write = vi.fn();
    const full: KeyValueStore = { ...memoryStore(), write, tryWrite: () => false };
    expect(await names(starterCards("films", load, full, at(NOW)))).toEqual(["Alien", "Heat"]);
    // Refused quietly: the write that tells the page its storage is full is not used.
    expect(write).not.toHaveBeenCalled();
  });
});

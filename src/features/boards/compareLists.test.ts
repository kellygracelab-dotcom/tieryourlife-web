import { describe, expect, it } from "vitest";
import type { PublishedList } from "../../api/types";
import { compareLists } from "./compareLists";
import { addToPool, arrangeItems, liveItems, newBoard, type Board } from "./model";
import { publishRequestOf } from "./publish";

const uids = () => {
  let n = 0;
  return () => `u${n++}`;
};

/** A board of `titles`, placed by `places` (a tier index per card, null for the cards left). */
const boardOf = (
  titles: string[],
  places: (number | null)[],
  picture = (t: string) => t,
): Board => {
  const next = uids();
  const b = addToPool(
    newBoard("films", "Films", 100, next),
    titles.map((title) => ({ title, imageUrl: `https://img.test/${picture(title)}.jpg` })),
    100,
    next,
  );
  const items = liveItems(b);
  const rows: string[][] = [[], [], [], [], []];
  items.forEach((item, at) => {
    const place = places[at];
    if (place !== null && place !== undefined) rows[place]!.push(item.uid);
  });
  return { ...arrangeItems(b, rows, 100), category: "film_tv" };
};

/** The list as `board` would publish it, then changed by `change`. */
const listOf = (board: Board, change: (list: PublishedList) => PublishedList = (l) => l) => {
  const request = publishRequestOf(board)!;
  return change({
    id: "L1",
    title: request.title,
    category: request.category,
    coverImageUrl: null,
    tiers: request.tiers,
    items: request.items.map((item) => ({
      title: item.title,
      imageUrl: item.imageUrl,
      tierIndex: item.tierIndex,
    })),
    revision: 5,
  } as unknown as PublishedList);
};

describe("compareLists", () => {
  it("finds nothing between a board and the list it would publish", () => {
    const board = boardOf(["Dune", "Arrival", "Her"], [0, 0, 1]);
    const diff = compareLists(board, listOf(board))!;
    expect(diff).toMatchObject({
      added: 0,
      removed: 0,
      moved: 0,
      titleChanged: false,
      tiersChanged: false,
      coverChanged: false,
      topicChanged: false,
    });
    expect(diff.rows.every((row) => !row.changed)).toBe(true);
  });

  it("counts cards added, removed and moved from Yours, and says where each moved", () => {
    const board = boardOf(["Dune", "Arrival", "The Matrix", "Interstellar"], [0, 0, 0, 0]);
    const list = listOf(board, (l) => ({
      ...l,
      title: "Sci-fi films",
      items: [
        { title: "Dune", imageUrl: "https://img.test/Dune.jpg", tierIndex: 0 },
        { title: "Arrival", imageUrl: "https://img.test/Arrival.jpg", tierIndex: 0 },
        { title: "Gravity", imageUrl: "https://img.test/Gravity.jpg", tierIndex: 0 },
        { title: "The Matrix", imageUrl: "https://img.test/The Matrix.jpg", tierIndex: 2 },
      ],
    }));
    const diff = compareLists(board, list)!;
    expect(diff).toMatchObject({ added: 1, removed: 1, moved: 1, titleChanged: true });
    expect(diff.publishedTitle).toBe("Sci-fi films");
    const top = diff.rows[0]!;
    expect(top.changed).toBe(true);
    expect(top.yours!.cards.map((card) => [card.title, card.mark, card.other])).toEqual([
      ["Dune", "same", undefined],
      ["Arrival", "same", undefined],
      ["The Matrix", "moved", 2],
      ["Interstellar", "added", undefined],
    ]);
    expect(top.published!.cards.map((card) => [card.title, card.mark])).toEqual([
      ["Dune", "same"],
      ["Arrival", "same"],
      ["Gravity", "removed"],
    ]);
    // The published side says where it went.
    expect(diff.rows[2]!.published!.cards).toEqual([
      expect.objectContaining({ title: "The Matrix", mark: "moved", other: 0 }),
    ]);
    // A tier with nothing different folds.
    expect(diff.rows[1]!.changed).toBe(false);
  });

  it("tells cards moved within their tier from the ones that kept their order", () => {
    const board = boardOf(["A1", "A2", "A3", "A4"], [0, 0, 0, 0]);
    const list = listOf(board, (l) => ({
      ...l,
      items: [l.items[0]!, l.items[3]!, l.items[1]!, l.items[2]!],
    }));
    const diff = compareLists(board, list)!;
    expect(diff.moved).toBe(1);
    expect(diff.rows[0]!.yours!.cards.map((card) => card.mark)).toEqual([
      "same",
      "same",
      "same",
      "movedWithin",
    ]);
  });

  it("takes the same picture under the list's own address as the same card, another picture as another", () => {
    const board = boardOf(["Dune"], [0]);
    const copy = `https://firebasestorage.googleapis.com/v0/b/tyl/o/published%2FL1%2Fw-${"a".repeat(32)}`;
    const same = compareLists(
      board,
      listOf(board, (l) => ({
        ...l,
        items: [
          {
            title: "Dune",
            imageUrl: copy,
            attribution: { source: "web", originalUrl: "https://img.test/Dune.jpg" },
            tierIndex: 0,
          },
        ],
      })) as PublishedList,
    )!;
    expect(same.added + same.removed + same.moved).toBe(0);
    const other = compareLists(
      board,
      listOf(board, (l) => ({
        ...l,
        items: [{ title: "Dune", imageUrl: "https://img.test/other.jpg", tierIndex: 0 }],
      })),
    )!;
    expect([other.added, other.removed]).toEqual([1, 1]);
  });

  it("says a tier renamed, and the cards left as a row only where there are some", () => {
    const board = boardOf(["Dune", "Her"], [0, null]);
    const diff = compareLists(
      board,
      listOf(board, (l) => ({
        ...l,
        tiers: l.tiers.map((tier, at) => (at === 1 ? { ...tier, label: "Great" } : tier)),
      })),
    )!;
    expect(diff.tiersChanged).toBe(true);
    expect(diff.rows[1]!.changed).toBe(true);
    const pool = diff.rows.at(-1)!;
    expect(pool.index).toBeNull();
    expect(pool.yours!.isPool).toBe(true);
    expect(pool.changed).toBe(false);
    const ranked = boardOf(["Dune"], [0]);
    expect(compareLists(ranked, listOf(ranked))!.rows.some((row) => row.index === null)).toBe(
      false,
    );
  });

  // Designer, 14.12: a list of 2000 cards, the difference worked out once at opening.
  it("compares 2000 cards in well under 50 ms", () => {
    const titles = Array.from({ length: 2000 }, (_, at) => `Card ${at}`);
    const board = boardOf(
      titles,
      titles.map((_, at) => at % 5),
      (title) => `p/${title}`,
    );
    const list = listOf(board, (l) => ({
      ...l,
      items: l.items.map((item, at) =>
        at % 97 === 0 ? { ...item, tierIndex: ((item.tierIndex ?? 0) + 1) % 5 } : item,
      ),
    }));
    let best = Number.POSITIVE_INFINITY;
    for (let run = 0; run < 5; run++) {
      const start = performance.now();
      const diff = compareLists(board, list)!;
      best = Math.min(best, performance.now() - start);
      expect(diff.moved).toBeGreaterThan(0);
    }
    expect(best).toBeLessThan(50);
  });
  // Review 14.12, 4: unnamed cards, all with the same empty name, once took seconds.
  it.each([
    ["reordered", (pictures: string[]) => [...pictures].reverse()],
    ["all different", (pictures: string[]) => pictures.map((p) => `${p}-other`)],
  ])("compares 2000 unnamed cards, %s, in under 100 ms", (kind, change) => {
    const titles = Array.from({ length: 2000 }, () => "");
    const board = boardOf(
      titles,
      titles.map((_, at) => at % 3),
      // Every picture its own: the name is the same for all.
      (() => {
        let n = 0;
        return () => `p/${n++}`;
      })(),
    );
    const list = listOf(board, (l) => {
      const pictures = change(l.items.map((item) => item.imageUrl ?? ""));
      return {
        ...l,
        items: l.items.map((item, at) => ({ ...item, imageUrl: pictures[at] ?? null })),
      };
    });
    let best = Number.POSITIVE_INFINITY;
    let diff = compareLists(board, list)!;
    for (let run = 0; run < 3; run++) {
      const start = performance.now();
      diff = compareLists(board, list)!;
      best = Math.min(best, performance.now() - start);
    }
    expect(best).toBeLessThan(100);
    if (kind === "all different") {
      expect([diff.added, diff.removed]).toEqual([2000, 2000]);
    } else {
      expect(diff.added + diff.removed).toBe(0);
      expect(diff.moved).toBeGreaterThan(0);
    }
  });

  it("compares 2000 cards with the same name and the same picture in under 100 ms", () => {
    const titles = Array.from({ length: 2000 }, () => "");
    const board = boardOf(
      titles,
      titles.map((_, at) => at % 3),
      () => "same",
    );
    const list = listOf(board, (l) => ({ ...l, items: [...l.items].reverse() }));
    const start = performance.now();
    const diff = compareLists(board, list)!;
    expect(performance.now() - start).toBeLessThan(100);
    expect(diff.added + diff.removed).toBe(0);
  });

  // Review 14.12, 6: a card only a digest could tell is shown as changed, never hidden.
  it("shows a card whose picture only a digest could tell as changed", () => {
    const board = boardOf(["Dune"], [0]);
    const copy = `https://firebasestorage.googleapis.com/v0/b/tyl/o/published%2FL1%2Fw-${"b".repeat(32)}`;
    const diff = compareLists(
      board,
      listOf(board, (l) => ({
        ...l,
        items: [{ title: "Dune", imageUrl: copy, tierIndex: 0 }],
      })),
    )!;
    expect([diff.added, diff.removed]).toEqual([1, 1]);
    expect(diff.rows[0]!.changed).toBe(true);
  });
});

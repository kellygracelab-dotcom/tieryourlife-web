import { beforeEach, describe, expect, it } from "vitest";
import type { PublishedList } from "../../api/types";
import { memoryStore } from "../../lib/storage";
import {
  addToPool,
  arrangeItems,
  itemsIn,
  liveItems,
  poolTier,
  rankedTiers,
  removeItem,
  type Board,
} from "./model";
import { boardFromList } from "./publish";
import {
  keepUnsaved,
  loadUnsaved,
  onListNow,
  putAllBack,
  seenOf,
  takenOff,
} from "./unsavedVersion";

let id = 0;
const nextUid = () => `n${++id}`;
beforeEach(() => {
  id = 0;
});

const item = (title: string, imageUrl: string | null = null) => ({
  title,
  imageUrl,
  tierIndex: null,
});
const listOf = (items: ReturnType<typeof item>[], updatedAt = 1): PublishedList => ({
  id: "abc",
  title: "Pets",
  authorUid: "u1",
  authorName: "danylo",
  authorPhotoUrl: null,
  category: "other",
  itemCount: items.length,
  coverImageUrl: null,
  previewImages: [],
  tierColors: [],
  updatedAt,
  takeCount: 0,
  tiers: ["S", "A"].map((label) => ({
    label,
    caption: null,
    colorLight: "#b03a32",
    colorDark: "#f1948c",
  })),
  items,
});

const names = (board: Board) => ({
  tiers: rankedTiers(board).map((tier) => [
    tier.label,
    itemsIn(board, tier.uid).map((card) => card.title),
  ]),
  left: itemsIn(board, poolTier(board)!.uid).map((card) => card.title),
});

const pets = listOf([item("Dog", "d"), item("Cat", "c"), item("Fox", "f"), item("Owl", "o")]);

/** Dog and Cat in S, Fox in A, Owl left, and a card of the reader's own in A. */
function mine(list = pets): Board {
  const from = boardFromList(list, [[0, 1], [2]], 10, nextUid);
  const { board, itemUid } = addOwn(from, "Hamster");
  const rows = rankedTiers(board).map((tier) => itemsIn(board, tier.uid).map((card) => card.uid));
  return arrangeItems(board, [rows[0]!, [itemUid, ...rows[1]!]], 20);
}
function addOwn(board: Board, title: string) {
  const before = new Set(board.items.map((card) => card.uid));
  const next = addToPool(board, [{ title, imageUrl: null }], 15, nextUid);
  return { board: next, itemUid: next.items.find((card) => !before.has(card.uid))!.uid };
}

const over = (board: Board, was: PublishedList, now: PublishedList) =>
  onListNow({ board, seen: seenOf(was), copy: null }, now, 30, nextUid);

describe("one's own version kept on the device", () => {
  it("comes back whole: the order, the tiers, and the cards added", () => {
    const store = memoryStore();
    const board = mine();
    keepUnsaved(store, "abc", null, { board, seen: seenOf(pets), copy: null }, 50);
    expect(loadUnsaved(store, "abc", null)).toEqual({ board, seen: seenOf(pets), copy: null });
    expect(loadUnsaved(store, "abc", "u9")).toBeNull();
    expect(loadUnsaved(store, "other", null)).toBeNull();
  });

  it("reads no text it did not write, nor another list's", () => {
    const store = memoryStore();
    for (const text of ["{", "null", "[]", '{"version":1,"cards":[],"board":{}}', "7"]) {
      store.write("tyl:unsaved:abc", text);
      expect(loadUnsaved(store, "abc", null)).toBeNull();
    }
    keepUnsaved(store, "other", null, { board: mine(), seen: seenOf(pets), copy: null }, 50);
    expect(loadUnsaved(store, "other", null)).toBeNull();
  });
});

describe("cards taken off one's own version", () => {
  const without = (board: Board, title: string) =>
    removeItem(board, board.items.find((card) => card.title === title)!.uid, 25);

  it("knows the list's cards that are gone, and not one of the reader's own", () => {
    const board = without(without(mine(), "Fox"), "Hamster");
    expect(takenOff(board, pets)).toEqual([2]);
    expect(names(putAllBack(board, pets, 30, nextUid))).toEqual({
      tiers: [
        ["S", ["Dog", "Cat"]],
        ["A", []],
      ],
      left: ["Owl", "Fox"],
    });
    expect(takenOff(putAllBack(board, pets, 30, nextUid), pets)).toEqual([]);
  });

  it("offers none of a copy saved from an older version", () => {
    expect(takenOff(without(mine(), "Fox"), listOf([item("Dog", "d"), item("Eel")], 2))).toEqual(
      [],
    );
  });

  it("remembers that a card of one's own went, and a text without the word says no", () => {
    const store = memoryStore();
    const version = { board: mine(), seen: seenOf(pets), copy: null };
    keepUnsaved(store, "abc", null, { ...version, ownOff: true }, 1);
    expect(loadUnsaved(store, "abc", null)?.ownOff).toBe(true);
    keepUnsaved(store, "abc", null, version, 1);
    expect(loadUnsaved(store, "abc", null)).not.toHaveProperty("ownOff");
  });
});

describe("one's own version over the list as it is now", () => {
  it("is the same board while the list is the same", () => {
    const board = mine();
    expect(over(board, pets, pets)).toBe(board);
  });

  it("puts new cards at the end of Cards left, drops the removed, keeps everything else", () => {
    const now = listOf(
      [item("Eel", "e"), item("Owl", "o"), item("Dog", "d"), item("Fox", "f"), item("Yak", "y")],
      2,
    );
    const board = over(mine(), pets, now);
    expect(names(board)).toEqual({
      tiers: [
        ["S", ["Dog"]],
        ["A", ["Hamster", "Fox"]],
      ],
      left: ["Owl", "Eel", "Yak"],
    });
    // Each knows its place in the new version; the reader's own has none.
    const places = Object.fromEntries(liveItems(board).map((c) => [c.title, c.sourceIndex]));
    expect(places).toEqual({ Dog: 2, Hamster: undefined, Fox: 3, Owl: 1, Eel: 0, Yak: 4 });
    expect(board.origin).toEqual({ listId: "abc", version: 2 });
  });

  it("knows a card by name with picture, by name, then by picture, and shows it as it is now", () => {
    const now = listOf(
      [item("Dog", "d2"), item("Kitten", "c"), item("Fox", "f"), item("Owl", "o")],
      2,
    );
    const board = over(mine(), pets, now);
    expect(names(board).tiers).toEqual([
      ["S", ["Dog", "Kitten"]],
      ["A", ["Hamster", "Fox"]],
    ]);
    expect(names(board).left).toEqual(["Owl"]);
    expect(liveItems(board).find((card) => card.title === "Dog")?.imageUrl).toBe("d2");
  });

  it("keeps the reader's tiers whatever the author did to theirs", () => {
    const board = {
      ...mine(),
    };
    board.tiers = board.tiers.map((tier) =>
      tier.label === "S" ? { ...tier, label: "Top", colorLight: "#6B4E9E" } : tier,
    );
    const now = { ...pets, updatedAt: 2, tiers: [{ ...pets.tiers[0]!, label: "X" }] };
    expect(rankedTiers(over(board, pets, now)).map((t) => [t.label, t.colorLight])).toEqual([
      ["Top", "#6B4E9E"],
      ["A", "#b03a32"],
    ]);
  });

  it("does not double a card the reader had added before the author did", () => {
    const now = listOf(
      [...pets.items.map((c) => item(c.title, c.imageUrl)), item("Hamster", "h")],
      2,
    );
    const board = over(mine(), pets, now);
    expect(names(board).tiers[1]).toEqual(["A", ["Hamster", "Fox"]]);
    expect(names(board).left).toEqual(["Owl"]);
  });

  it("follows the same version into another language by the cards' places", () => {
    const now = { ...pets, items: ["Собака", "Кошка", "Лиса", "Сова"].map((t) => item(t)) };
    const board = over(mine(), pets, now);
    expect(names(board).tiers).toEqual([
      ["S", ["Собака", "Кошка"]],
      ["A", ["Hamster", "Лиса"]],
    ]);
  });

  it("leaves a copy its own name, and a name the reader gave a card", () => {
    const board = { ...mine(), title: "My pets" };
    board.items = board.items.map((card) =>
      card.title === "Dog" ? { ...card, title: "Rex" } : card,
    );
    const now = listOf([item("Doggo", "d"), item("Cat", "c")], 2);
    const next = onListNow(
      { board, seen: seenOf(pets), copy: { uid: board.uid, editedAt: 5 } },
      now,
      30,
      nextUid,
    );
    expect(next.title).toBe("My pets");
    expect(names(next).tiers[0]).toEqual(["S", ["Rex", "Cat"]]);
  });

  it("finds the cards of a copy saved from a version older still", () => {
    const board = { ...mine(), origin: { listId: "abc", version: 0 } };
    const now = listOf([item("Cat", "c"), item("Owl", "o")], 2);
    expect(names(over(board, pets, now))).toEqual({
      tiers: [
        ["S", ["Cat"]],
        ["A", ["Hamster"]],
      ],
      left: ["Owl"],
    });
  });
});

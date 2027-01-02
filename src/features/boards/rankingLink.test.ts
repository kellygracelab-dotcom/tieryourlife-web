import { describe, expect, it } from "vitest";
import type { PublishedList } from "../../api/types";
import { arrangeItems, itemsIn, liveItems, poolTier, type Board } from "./model";
import { boardFromList } from "./publish";
import { setNote } from "./notes";
import { arrangedOf, linkStampOf } from "./rankingLink";

const source = {
  id: "animals",
  title: "Animals",
  category: "other",
  updatedAt: 7,
  tiers: [
    { label: "Best", caption: null, colorLight: "#111111", colorDark: "#222222" },
    { label: "A", caption: null, colorLight: "#111111", colorDark: "#222222" },
  ],
  items: ["Cat", "Dog", "Owl"].map((title) => ({ title, imageUrl: null, tierIndex: null })),
  translations: { uk: { Best: "Найкращі", Cat: "Кіт", Dog: "Пес", Owl: "Сова" } },
} as unknown as PublishedList;

let n = 0;
const uid = () => `u${n++}`;
const uids = (board: Board, ...titles: string[]) =>
  titles.map((title) => liveItems(board).find((card) => card.title === title)!.uid);

describe("arrangedOf", () => {
  const board = boardFromList(source, null, 100, uid);

  it("says the list's cards in the person's tiers, the rest in the order they lie", () => {
    const placed = arrangeItems(board, [uids(board, "Owl"), []], 200, uids(board, "Dog", "Cat"));
    expect(arrangedOf(placed, source)).toMatchObject({
      listId: "animals",
      version: 7,
      rows: [[2], []],
      pool: [1, 0],
      count: 3,
      removed: [],
      own: [],
      over: 0,
    });
    expect(arrangedOf(placed, source)).not.toHaveProperty("tiers");
    expect(arrangedOf(placed, source)).not.toHaveProperty("tierLabels");
  });

  it("says the cards of one's own, by their lasting names, and the ones taken away", () => {
    const placed = arrangeItems(board, [uids(board, "Owl"), []], 200, uids(board, "Dog", "Cat"));
    const [dog] = uids(placed, "Dog");
    const pool = poolTier(placed)!;
    const mine = { ...itemsIn(placed, pool.uid)[0]!, uid: "own", title: "Fox", position: 9 };
    delete mine.sourceIndex;
    const changed = {
      ...placed,
      items: [
        ...placed.items.map((card) => (card.uid === dog ? { ...card, deletedAt: 300 } : card)),
        mine,
      ],
    };
    expect(arrangedOf(changed, source)).toMatchObject({
      rows: [[2], []],
      pool: [0, 3],
      removed: [1],
      own: [{ key: "own", title: "Fox" }],
    });
  });

  it("says nothing of what the owner wrote on a card, the list's or their own, and is no older for it", () => {
    const placed = arrangeItems(board, [uids(board, "Owl"), []], 200, uids(board, "Dog", "Cat"));
    const { sourceIndex: _none, ...own } = placed.items[0]!;
    const mixed = { ...placed, items: [...placed.items.slice(1), own] };
    const noted = mixed.items.reduce((all, { uid }) => setNote(all, uid, "SECRET", 300), mixed);
    expect(arrangedOf(noted, source)).toEqual(arrangedOf(mixed, source));
    expect(JSON.stringify(arrangedOf(noted, source))).not.toContain("SECRET");
    expect(linkStampOf(noted)).toBe(linkStampOf(mixed));
  });

  it("has no link with nothing placed, or from another list", () => {
    expect(arrangedOf(board, source)).toBe("empty");
    expect(arrangedOf({ ...board, takenFrom: "birds" }, source)).toBe("gone");
  });

  it("sends the words alone where only they are the person's, and a house word as it is written", () => {
    const placed = arrangeItems(board, [uids(board, "Owl"), []], 200, uids(board, "Dog", "Cat"));
    const named = (...labels: string[]): Board => ({
      ...placed,
      tiers: placed.tiers.map((tier) =>
        tier.isPool ? tier : { ...tier, label: labels[tier.position]! },
      ),
    });
    expect(arrangedOf(named("Найкращі", "A"), source)).not.toHaveProperty("tierLabels");
    expect(arrangedOf(named("Найкращі", "Meh"), source)).toMatchObject({
      tierLabels: [null, "Meh"],
    });
  });

  it("sends every tier once one was added, taken away or painted", () => {
    const placed = arrangeItems(board, [uids(board, "Owl"), []], 200, uids(board, "Dog", "Cat"));
    const one = { ...placed, tiers: placed.tiers.filter((tier) => tier.label !== "A") };
    expect(arrangedOf(one, source)).toMatchObject({
      rows: [[2]],
      tiers: [{ label: "Best", caption: null, colorLight: "#111111", colorDark: "#222222" }],
    });
    const red = {
      ...placed,
      tiers: placed.tiers.map((tier) =>
        tier.label === "A" ? { ...tier, colorLight: "#ff0000" } : tier,
      ),
    };
    expect(arrangedOf(red, source)).toMatchObject({ tiers: [{}, { colorLight: "#ff0000" }] });
  });
});

describe("linkStampOf", () => {
  it("changes with a move, a word or a card gone, and with nothing else", () => {
    const board = boardFromList(source, null, 100, uid);
    const [cat, dog] = uids(board, "Cat", "Dog");
    const moved = arrangeItems(board, [[cat!], []], 200, uids(board, "Dog", "Owl"));
    const gone = {
      ...board,
      items: board.items.map((card) => (card.uid === dog ? { ...card, deletedAt: 1 } : card)),
    };
    const stamp = linkStampOf(board);
    expect(linkStampOf(moved)).not.toBe(stamp);
    expect(linkStampOf(gone)).not.toBe(stamp);
    expect(linkStampOf({ ...board, title: "Mine", editedAt: 999 })).toBe(stamp);
  });
});

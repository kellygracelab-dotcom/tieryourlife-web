import { describe, expect, it } from "vitest";
import type { PublishedList } from "../../api/types";
import { arrangeItems, itemsIn, liveItems, poolTier, type Board } from "./model";
import { boardFromList } from "./publish";
import { arrangedOf } from "./rankingLink";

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
      labels: ["Best", "A"],
      own: 0,
      off: 0,
    });
  });

  it("counts the cards of one's own and the ones taken away, which a link cannot say yet", () => {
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
      pool: [0, 1],
      own: 1,
      off: 1,
    });
  });

  it("has no link with nothing placed, or with tiers that are not the list's", () => {
    expect(arrangedOf(board, source)).toBe("empty");
    const one = { ...board, tiers: board.tiers.filter((tier) => tier.label !== "A") };
    expect(arrangedOf(one, source)).toBe("tiers");
  });
});

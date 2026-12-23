import { describe, expect, it } from "vitest";
import { boardOf, cardOf, type PlayTier } from "./board";
import {
  type Chosen,
  chosenIds,
  EVERYTHING,
  keptTier,
  MIN_CARDS,
  MIN_CHOSEN,
  placedOf,
  playable,
  sampleIds,
} from "./chosen";

const tier = (id: string, cardIds: string[]): PlayTier => ({
  id,
  label: id.toUpperCase(),
  caption: null,
  colorLight: "#b03a32",
  colorDark: "#f1948c",
  cardIds,
});

const cards = ["a", "b", "c", "d", "e"].map((id) => ({ id, name: id, imageUrl: null }));
// S holds b and a, A holds d; c and e are in the pool. "zz" is not a card.
const board = boardOf(cards, [tier("s", ["b", "a", "zz"]), tier("a", ["d", "b"]), tier("b", [])]);

describe("the board as Play reads it", () => {
  it("orders the cards tiers first, left to right, then the pool, each card once", () => {
    expect(board.tiers.map((t) => t.cardIds)).toEqual([["b", "a"], ["d"], []]);
    expect(board.pool).toEqual(["c", "e"]);
    expect(board.order).toEqual(["b", "a", "d", "c", "e"]);
  });

  it("draws a card that left the board without a name", () => {
    expect(cardOf(board, "gone")).toEqual({ id: "gone", name: "", imageUrl: null });
  });
});

describe("the chosen cards", () => {
  it("are every card, whole rows, or cards picked one by one, in the board's order", () => {
    expect(chosenIds(board, EVERYTHING)).toEqual(["b", "a", "d", "c", "e"]);
    expect(chosenIds(board, { kind: "rows", tiers: ["a"], pool: true, keepTier: false })).toEqual([
      "d",
      "c",
      "e",
    ]);
    expect(
      chosenIds(board, { kind: "picked", tier: "s", ids: ["a", "b", "gone"], keepTier: true }),
    ).toEqual(["b", "a"]);
  });

  it("leave out fixed or picked cards that left the area since (QA W-GS1)", () => {
    // d was among S's members, and a result has put it in A since.
    const inS = { kind: "rows", tiers: ["s"], pool: false, keepTier: true } as const;
    expect(chosenIds(board, { kind: "sample", source: inS, ids: ["b", "d"] })).toEqual(["b"]);
    expect(
      chosenIds(board, { kind: "picked", tier: "s", ids: ["b", "d"], keepTier: true }),
    ).toEqual(["b"]);
    expect(
      chosenIds(board, { kind: "picked", tier: null, ids: ["c", "a"], keepTier: false }),
    ).toEqual(["c"]);
    expect(chosenIds(board, { kind: "picked", tier: "gone", ids: ["b"], keepTier: true })).toEqual(
      [],
    );
  });

  it("count the ones placed in tiers, in the one tier they stay in too", () => {
    const placed = (chosen: Chosen) => placedOf(board, chosenIds(board, chosen));
    expect(placed(EVERYTHING)).toBe(3);
    expect(placed({ kind: "rows", tiers: ["a"], pool: true, keepTier: false })).toBe(1);
    expect(placed({ kind: "rows", tiers: ["s"], pool: false, keepTier: true })).toBe(2);
    expect(placed({ kind: "picked", tier: null, ids: ["c", "e"], keepTier: false })).toBe(0);
  });

  it("stay in their tier only when they are one tier's and that is asked", () => {
    expect(keptTier(board, { kind: "rows", tiers: ["a"], pool: false, keepTier: true })).toBe(1);
    expect(
      keptTier(board, { kind: "rows", tiers: ["a"], pool: false, keepTier: false }),
    ).toBeNull();
    expect(keptTier(board, { kind: "rows", tiers: ["a"], pool: true, keepTier: true })).toBeNull();
    expect(
      keptTier(board, { kind: "rows", tiers: ["s", "a"], pool: false, keepTier: true }),
    ).toBeNull();
    expect(keptTier(board, { kind: "picked", tier: "s", ids: [], keepTier: true })).toBe(0);
    expect(keptTier(board, { kind: "picked", tier: null, ids: [], keepTier: true })).toBeNull();
    expect(
      keptTier(board, { kind: "rows", tiers: ["gone"], pool: false, keepTier: true }),
    ).toBeNull();
    expect(keptTier(board, EVERYTHING)).toBeNull();
  });

  it("asks three cards of a selection too, as the app does", () => {
    expect(MIN_CHOSEN).toBe(MIN_CARDS);
    expect(playable(2)).toBe(false);
    expect(playable(3)).toBe(true);
    expect(playable(64)).toBe(true);
    expect(playable(65)).toBe(true);
  });

  it("draws a sample in the order it was shuffled, not the board's", () => {
    const ids = Array.from({ length: 40 }, (_, i) => `c${i}`);
    let seed = 7;
    const drawn = sampleIds(ids, 16, () => (seed = (seed * 16807) % 2147483647) / 2147483647);
    expect(new Set(drawn).size).toBe(16);
    expect(drawn).not.toEqual(ids.filter((id) => drawn.includes(id)));
  });
});

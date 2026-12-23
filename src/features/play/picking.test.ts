import { describe, expect, it } from "vitest";
import { boardOf, type PlayTier } from "./board";
import { chosenIds, EVERYTHING } from "./chosen";
import { cardFrom, choiceOf, rangeOf, startOf, toggled } from "./picking";

const tier = (id: string, cardIds: string[]): PlayTier => ({
  id,
  label: id.toUpperCase(),
  caption: null,
  colorLight: "#b03a32",
  colorDark: "#f1948c",
  cardIds,
});
const cards = ["a", "b", "c", "d", "e", "f"].map((id) => ({ id, name: id, imageUrl: null }));
// S: a b c, A: d, the pool: e f.
const board = boardOf(cards, [tier("s", ["a", "b", "c"]), tier("a", ["d"]), tier("b", [])]);
const choice = (...ids: string[]) => choiceOf(board, new Set(ids));

describe("picking on the list", () => {
  it("turns a card, and completes a partly picked row before letting it go", () => {
    expect([...toggled(new Set(["a"]), ["a"])]).toEqual([]);
    const whole = toggled(new Set(["b"]), ["a", "b", "c"]);
    expect([...whole].sort()).toEqual(["a", "b", "c"]);
    expect(toggled(whole, ["a", "b", "c"]).size).toBe(0);
  });

  it("runs from one card to another as the board reads, either way, across rows", () => {
    expect(rangeOf(board.order, "b", "e")).toEqual(["b", "c", "d", "e"]);
    expect(rangeOf(board.order, "e", "b")).toEqual(["b", "c", "d", "e"]);
    expect(rangeOf(board.order, "gone", "b")).toEqual(["b"]);
  });

  it("starts empty on the untouched board, and from any choice made before", () => {
    expect(startOf(board, EVERYTHING, false).size).toBe(0);
    expect(startOf(board, EVERYTHING, true).size).toBe(6);
    expect([...startOf(board, choice("a", "e", "d"), true)].sort()).toEqual(["a", "d", "e"]);
  });

  it("keeps the picks in the forms a game already has", () => {
    expect(choice("a", "b", "c", "d", "e", "f")).toEqual({ kind: "all" });
    expect(choice("c", "b", "a")).toEqual({
      kind: "rows",
      tiers: ["s"],
      pool: false,
      keepTier: true,
    });
    expect(choice("a", "b", "c", "e", "f")).toEqual({
      kind: "rows",
      tiers: ["s"],
      pool: true,
      keepTier: false,
    });
    expect(choice("e", "f")).toEqual({ kind: "rows", tiers: [], pool: true, keepTier: false });
    expect(choice("c", "a")).toEqual({
      kind: "picked",
      tier: "s",
      ids: ["a", "c"],
      keepTier: true,
    });
    expect(choice("e", "d", "a")).toEqual({
      kind: "sample",
      source: { kind: "all" },
      ids: ["a", "d", "e"],
    });
    expect(chosenIds(board, choice("e", "d", "a"))).toEqual(["a", "d", "e"]);
  });

  it("goes from card to card by the arrows, up and down to the nearest one", () => {
    // Two lines of three, the second with two cards.
    const box = (i: number) => {
      const top = i < 3 ? 0 : 100;
      return { left: (i % 3) * 60, top, bottom: top + 90 };
    };
    const go = (key: string, at: number, rtl = false) => cardFrom(key, at, 5, box, rtl);
    expect(go("ArrowRight", 0)).toBe(1);
    expect(go("ArrowRight", 0, true)).toBeNull();
    expect(go("ArrowLeft", 0, true)).toBe(1);
    expect(go("ArrowDown", 1)).toBe(4);
    expect(go("ArrowDown", 2)).toBe(4);
    expect(go("ArrowUp", 3)).toBe(0);
    expect(go("ArrowUp", 1)).toBeNull();
    expect(go("End", 0)).toBe(4);
    expect(go("Home", 4)).toBe(0);
    expect(go("a", 0)).toBeNull();
  });
});

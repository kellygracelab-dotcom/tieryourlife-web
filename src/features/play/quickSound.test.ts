import { describe, expect, it } from "vitest";
import { shuffled } from "./engine";
import { quickSortedOf } from "./quickSound";

const COUNT = 5;
const SEED = 9;
/** Every card's answer in the order shown: the first tier for `top`, the second for the rest. */
const all = (...top: number[]) => shuffled(COUNT, SEED).map((card) => (top.includes(card) ? 0 : 1));
const claim = (more: Partial<Parameters<typeof quickSortedOf>[0]> = {}) =>
  quickSortedOf({
    ...{ count: COUNT, seed: SEED, refine: false, history: [], tiers: 2, into: ["s", "a"] },
    sorted: [0, -1, 1],
    ...more,
  });

describe("a kept Quick sort before the engine is asked", () => {
  it("is taken with none, some or all of its cards sorted, and duels inside the first tier", () => {
    expect(claim({ sorted: [] })).toEqual([]);
    expect(claim()).toEqual([0, -1, 1]);
    const sorted = all(0, 2, 4);
    expect(
      claim({
        sorted,
        history: [
          [0, 4, 4],
          [2, 0, null],
        ],
      }),
    ).toEqual(sorted);
  });

  it("is refused when its tiers do not agree with what it names", () => {
    const names = ["s", "a", "b", "c", "d", "e", "f"];
    for (const more of [
      { into: undefined },
      { tiers: 3 },
      { tiers: undefined },
      { tiers: 1, into: ["s"], sorted: [0] },
      { tiers: 7, into: names },
      { refine: true },
      { leaveRest: true as const },
    ]) {
      expect(claim(more)).toBeNull();
    }
    expect(claim({ tiers: 6, into: names.slice(0, 6), sorted: [5] })).toEqual([5]);
  });

  it("is refused when an answer is no tier of it, or there are more of them than cards", () => {
    for (const sorted of [undefined, "0", [2], [-2], [0.5], ["0"], [null], [0, 0, 0, 0, 0, 0]]) {
      expect(claim({ sorted })).toBeNull();
    }
  });

  it("is refused with a duel before the last card, or of a card outside the first tier", () => {
    expect(claim({ history: [[0, 1, 0]] })).toBeNull();
    expect(claim({ sorted: all(0, 2, 4), history: [[0, 1, 0]] })).toBeNull();
  });
});

import { describe, expect, it } from "vitest";
import { pressed, runOf, smartTiers } from "./placeInto";

describe("Place into", () => {
  const run = (from: number, to: number) => ({ from, to });

  it("moves the nearer edge to the letter pressed, the lower one of two as near", () => {
    expect(pressed(run(0, 4), 3)).toEqual(run(0, 3));
    expect(pressed(run(0, 4), 1)).toEqual(run(1, 4));
    expect(pressed(run(0, 4), 2)).toEqual(run(0, 2));
  });

  it("stretches to a letter outside it", () => {
    expect(pressed(run(0, 0), 2)).toEqual(run(0, 2));
    expect(pressed(run(3, 3), 1)).toEqual(run(1, 3));
    expect(pressed(run(1, 2), 4)).toEqual(run(1, 4));
  });

  it("leaves an edge pressed alone", () => {
    expect(pressed(run(0, 3), 0)).toEqual(run(0, 0));
    expect(pressed(run(0, 3), 3)).toEqual(run(3, 3));
    expect(pressed(run(2, 2), 2)).toEqual(run(2, 2));
  });

  it("finds a game's tiers on the board", () => {
    const tiers = ["s", "a", "b", "c"].map((id) => ({ id }));
    expect(runOf(tiers, ["a", "b"])).toEqual(run(1, 2));
    expect(runOf(tiers, ["gone"])).toBeNull();
  });

  it("cuts smart into the tiers it fills, one more for the rest, one place a card to order one", () => {
    const at = (count: number, into?: number, leaveRest = false) =>
      smartTiers(count, 5, { into, leaveRest, keeps: false });
    expect(at(25)).toBe(5);
    expect(at(3)).toBe(3);
    expect(at(25, 3)).toBe(3);
    expect(at(2, 3)).toBe(2);
    expect(at(25, 3, true)).toBe(4);
    expect(at(3, 3, true)).toBe(3);
    expect(at(25, 1)).toBe(25);
    expect(at(25, 1, true)).toBe(2);
    expect(smartTiers(25, 5, { keeps: true })).toBe(25);
    // A board of one tier is that one, as it always was.
    expect(smartTiers(25, 1, { keeps: false })).toBe(1);
  });
});

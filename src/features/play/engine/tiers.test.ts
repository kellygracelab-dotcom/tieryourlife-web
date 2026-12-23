import { describe, expect, it } from "vitest";
import { at } from "./arrays";
import { Mulberry32 } from "./mulberry32";
import { duelsPerCard, standing, type Duel } from "./strength";
import {
  groupLimit,
  groupsOf,
  isDashed,
  isThin,
  SOLID_DUELS,
  THIN_GROUPS,
  tiers,
  type Group,
} from "./tiers";

const duel = (winner: number, loser: number): Duel => ({ winner, loser });

// Three cards that beat each of three others: two clear groups.
const twoGroups = [0, 1, 2].flatMap((top) => [3, 4, 5].map((bottom) => duel(top, bottom)));

describe("tiers", () => {
  it("puts everything in the first tier, in the original order, with no duels yet", () => {
    expect(tiers(standing(3, []), 4)).toEqual([[0, 1, 2], [], [], []]);
  });

  it("sends two clear groups to the top and the bottom, leaving the middle empty", () => {
    const placed = tiers(standing(6, twoGroups), 5);
    expect(new Set(placed[0])).toEqual(new Set([0, 1, 2]));
    expect(new Set(placed[4])).toEqual(new Set([3, 4, 5]));
    expect(placed.slice(1, 4).every((tier) => tier.length === 0)).toBe(true);
  });

  it("fills every tier on solid evidence, one group to a tier", () => {
    // Everyone met everyone, the earlier card winning: five distinct strengths.
    const roundRobin = standing(
      5,
      [0, 1, 2, 3].flatMap((top) =>
        [1, 2, 3, 4].filter((low) => low > top).map((low) => duel(top, low)),
      ),
    );
    expect(duelsPerCard(roundRobin)).toBeGreaterThanOrEqual(SOLID_DUELS);
    expect(tiers(roundRobin, 5)).toEqual([[0], [1], [2], [3], [4]]);
    expect(tiers(roundRobin, 3).every((tier) => tier.length > 0)).toBe(true);
  });

  it("never splits equal strengths, however many tiers there are", () => {
    // Two clear groups are two distinct strengths: two groups, not five.
    const placed = tiers(standing(6, twoGroups), 5);
    expect(placed.filter((tier) => tier.length > 0)).toHaveLength(2);
  });

  it("allows at most three groups on thin evidence", () => {
    // Six cards, five duels: under two per card, so a chain cannot fill six tiers.
    const chain = standing(
      6,
      [0, 1, 2, 3, 4].map((card) => duel(card, card + 1)),
    );
    expect(duelsPerCard(chain)).toBeLessThan(SOLID_DUELS);
    expect(tiers(chain, 6).filter((tier) => tier.length > 0).length).toBeLessThanOrEqual(
      THIN_GROUPS,
    );
  });

  it("needs a tier to put cards in", () => {
    expect(() => tiers(standing(2, []), 0)).toThrow(RangeError);
  });
});

describe("groupLimit", () => {
  it("caps the groups at three while the evidence is thin, and at what fits otherwise", () => {
    expect(groupLimit(standing(6, [duel(0, 1)]), 5)).toBe(THIN_GROUPS);
    expect(groupLimit(standing(6, [duel(0, 1)]), 2)).toBe(2);
    expect(groupLimit(standing(6, twoGroups), 5)).toBe(5);
  });
});

/** The app's groupsOf as it is written there: every start of the last group tried, the earliest kept. */
function fullSearch(values: readonly number[], count: number): Group[] {
  const sums = [0];
  const squares = [0];
  for (const value of values) {
    sums.push(sums.at(-1)! + value);
    squares.push(squares.at(-1)! + value * value);
  }
  const spread = (from: number, to: number): number => {
    const sum = at(sums, to + 1) - at(sums, from);
    const square = at(squares, to + 1) - at(squares, from);
    return Math.max(0, square - (sum * sum) / (to - from + 1));
  };
  let best = values.map((_, i) => ({ cost: spread(0, i), starts: [0] }));
  for (let groups = 2; groups <= count; groups++) {
    const fewer = best;
    best = values.map((_, i) => {
      let found = { cost: Number.MAX_VALUE, starts: [0] };
      for (let s = groups - 1; s <= i; s++) {
        const before = at(fewer, s - 1);
        const cost = before.cost + spread(s, i);
        if (cost < found.cost) found = { cost, starts: [...before.starts, s] };
      }
      return found;
    });
  }
  const starts = at(best, values.length - 1).starts;
  return starts.map((from, i) => ({ from, to: (starts[i + 1] ?? values.length) - 1 }));
}

describe("groupsOf", () => {
  it("gives what the full search gives, equal and nearly equal values included", () => {
    const random = new Mulberry32(77);
    for (let round = 0; round < 300; round++) {
      const grid = at([4, 9, 50, 1e9], round % 4);
      const count = 3 + (random.nextUInt() % 28);
      const raw = Array.from(
        { length: count },
        () => Math.floor(random.nextDouble() * grid) / grid,
      );
      // Now and then all but the ends stand within rounding of each other.
      const near = round % 5 === 0 ? raw.map((value) => 0.5 + value * 1e-8) : raw;
      const values = [1, ...near.sort((a, b) => b - a), 0];
      const distinct = new Set(values).size;
      for (const groups of new Set([2, Math.ceil(distinct / 2), distinct])) {
        expect(groupsOf(values, groups)).toEqual(fullSearch(values, groups));
      }
    }
  });

  it("makes exactly as many groups as asked, with the least spread inside them", () => {
    expect(groupsOf([1, 0.95, 0.05, 0], 2)).toEqual([
      { from: 0, to: 1 },
      { from: 2, to: 3 },
    ]);
    // Two groups would explain nearly all of it; four are asked for, four it is.
    expect(groupsOf([1, 0.95, 0.05, 0], 4)).toHaveLength(4);
  });

  it("takes the earliest start among equal splits", () => {
    // Splitting after the first or before the last costs the same.
    expect(groupsOf([1, 0.5, 0], 2)).toEqual([
      { from: 0, to: 0 },
      { from: 1, to: 2 },
    ]);
  });
});

describe("dashed and thin", () => {
  it("dashes a card that met fewer than two, and calls a quarter dashed thin", () => {
    const scored = standing(4, [duel(0, 1), duel(0, 2), duel(1, 2), duel(0, 1)]);
    expect([0, 1, 2, 3].map((card) => isDashed(scored, card))).toEqual([false, false, false, true]);
    expect(isThin(scored)).toBe(false);
    expect(isThin(standing(4, [duel(0, 1)]))).toBe(true);
  });

  it("does not call two clear groups thin, though the middle is empty", () => {
    expect(isThin(standing(6, twoGroups))).toBe(false);
  });
});

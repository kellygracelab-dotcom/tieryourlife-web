import { describe, expect, it } from "vitest";
import type { Outcome, Pair } from "./games";
import { Mulberry32, shuffled } from "./mulberry32";
import {
  nextToSort,
  QUICK_SKIPPED,
  quickMinutes,
  quickPair,
  quickProgress,
  quickResult,
  topCards,
  undoQuick,
  type QuickAnswers,
  type QuickSpec,
} from "./quick";

const spec = (count: number, tiers: number, seed = 9): QuickSpec => ({
  kind: "quick",
  count,
  seed,
  tiers,
});

const NOTHING: QuickAnswers = { sorted: [], history: [] };

const lower = ([first, second]: Pair): Outcome => [first, second, Math.min(first, second)];

/** Every state of a game in which card c goes to tier `tierOf(c)` and the lower number wins its duels. */
function statesOf(game: QuickSpec, tierOf: (card: number) => number): QuickAnswers[] {
  const states = [NOTHING];
  for (let now = NOTHING; ; states.push(now)) {
    const card = nextToSort(game, now.sorted);
    const pair = quickPair(game, now);
    if (card !== null) now = { ...now, sorted: [...now.sorted, tierOf(card)] };
    else if (pair !== null) now = { ...now, history: [...now.history, lower(pair)] };
    else return states;
  }
}

describe("quick sort", () => {
  it("shows every card once, in the shuffle's order, before any duel", () => {
    const game = spec(5, 3);
    const shown: number[] = [];
    let answers = NOTHING;
    for (;;) {
      const card = nextToSort(game, answers.sorted);
      if (card === null) break;
      shown.push(card);
      expect(quickPair(game, answers)).toBeNull();
      expect(quickProgress(game, answers)).toEqual({
        phase: "sort",
        asked: shown.length - 1,
        total: 5,
        over: false,
      });
      answers = { ...answers, sorted: [...answers.sorted, 0] };
    }
    expect(shown).toEqual(shuffled(5, 9));
    expect(quickPair(game, answers)).not.toBeNull();
    expect(quickProgress(game, answers)).toMatchObject({ phase: "duels", asked: 0, over: false });
  });

  it("stopped half way, places what was sorted and no more", () => {
    const order = shuffled(4, 2);
    const answers = { sorted: [1, QUICK_SKIPPED, 0], history: [] };
    expect(quickResult(spec(4, 2, 2), answers)).toEqual([[order[2]], [order[0]]]);
  });

  it("plays only between the first tier's cards, and touches no other", () => {
    const game = spec(30, 3);
    const end = statesOf(game, (card) => (card % 5 === 4 ? QUICK_SKIPPED : card % 3)).at(-1)!;
    const top = topCards(game, end.sorted);
    expect(top).toEqual([0, 3, 6, 12, 15, 18, 21, 27]);
    expect(end.history.length).toBeGreaterThan(0);
    for (const [first, second] of end.history) {
      expect(top).toContain(first);
      expect(top).toContain(second);
    }
    const rows = quickResult(game, end);
    expect(rows[0]![0]).toBe(0);
    expect([...rows[0]!].sort((a, b) => a - b)).toEqual(top);
    expect(rows[1]).toEqual([1, 7, 10, 13, 16, 22, 25, 28]);
    expect(rows[2]).toEqual([2, 5, 8, 11, 17, 20, 23, 26]);
  });

  it("ends with the sorting when fewer than three cards made the first tier", () => {
    const game = spec(6, 2);
    const end = statesOf(game, (card) => (card < 2 ? 0 : 1)).at(-1)!;
    expect(end.history).toEqual([]);
    expect(quickProgress(game, end)).toEqual({ phase: "duels", asked: 0, total: 0, over: true });
    expect(quickResult(game, end)).toEqual([
      [0, 1],
      [2, 3, 4, 5],
    ]);
  });

  it("takes back every answer in turn, across the border between duels and cards", () => {
    const game = spec(8, 2);
    const states = statesOf(game, (card) => card % 2);
    expect(states.at(-1)!.history.length).toBeGreaterThan(0);
    for (let step = states.length - 1; step > 0; step--) {
      expect(undoQuick(states[step]!)).toEqual(states[step - 1]);
    }
    expect(undoQuick(NOTHING)).toEqual(NOTHING);
  });

  it("goes on from any part of its answers the same", () => {
    const game = spec(24, 2, -3);
    const states = statesOf(game, (card) => (card < 14 ? 0 : 1));
    for (const step of [states.length - 2, 24, 30, 25, 40, 3].filter((at) => at < states.length)) {
      const next = states[step + 1]!;
      const pair = quickPair(game, states[step]!);
      if (step < 24) expect(pair).toBeNull();
      else expect(lower(pair!)).toEqual(next.history.at(-1));
    }
  });

  it("refuses a duel outside the first tier rather than placing by it", () => {
    const sorted = shuffled(5, 9).map((card) => (card < 3 ? 0 : 1));
    expect(() => quickPair(spec(5, 2), { sorted, history: [[0, 4, 0]] })).toThrow(RangeError);
  });

  it("takes the brief's time", () => {
    expect(quickMinutes(200, 5)).toBe(11);
    expect(quickMinutes(3, 6)).toBe(1);
  });

  it("plays two thousand cards, all in the first tier, to the end", () => {
    const game = spec(2000, 5, 11);
    const random = new Mulberry32(5);
    const strength = Array.from({ length: 2000 }, () => random.nextDouble());
    const sorted = new Array<number>(2000).fill(0);
    const history: Outcome[] = [];
    // A full search for the tiers at each duel would take minutes here, and time the test out.
    for (;;) {
      const pair = quickPair(game, { sorted, history });
      if (pair === null) break;
      const [first, second] = pair;
      history.push([first, second, strength[first]! > strength[second]! ? first : second]);
    }
    expect(history.length).toBeLessThanOrEqual(5000);
    const rows = quickResult(game, { sorted, history });
    expect(new Set(rows[0]).size).toBe(2000);
  }, 30_000);
});

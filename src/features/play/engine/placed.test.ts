import { describe, expect, it } from "vitest";
import type { Outcome, Pair } from "./games";
import {
  droppedCards,
  edgeDuels,
  edgesPair,
  edgesProgress,
  placedTiers,
  placeDuels,
  placePair,
  placeProgress,
  type EdgesSpec,
  type PlaceSpec,
} from "./placed";
import { edgesRows, edgesStart, placedOffer, placedRows, placeStart } from "./placedBoard";

/** Plays to the end; `better` picks the winner of a pair, or null to skip. */
function play(
  next: (history: Outcome[]) => Pair | null,
  better: (first: number, second: number, asked: number) => number | null,
): Outcome[] {
  const history: Outcome[] = [];
  for (let pair = next(history); pair !== null; pair = next(history)) {
    history.push([pair[0], pair[1], better(pair[0], pair[1], history.length)]);
  }
  return history;
}

const place = (count: number, tiers: number): PlaceSpec => ({
  kind: "place",
  count,
  seed: 1,
  tiers,
});

const edges = (groups: number[]): EdgesSpec => ({
  kind: "edges",
  count: groups.reduce((sum, size) => sum + size, 0),
  seed: 1,
  tiers: groups.length,
  groups,
});

/** A board named by strength: the lower number is the better card, for a game over `ids`. */
const byNumber = (ids: readonly number[]) => (first: number, second: number) =>
  ids[first]! < ids[second]! ? first : second;

describe("placing the new cards", () => {
  it("takes ⌈log₂ tiers⌉ duels a card at most", () => {
    expect([1, 2, 3, 4, 5, 8, 9, 64].map(placeDuels)).toEqual([0, 1, 2, 2, 3, 3, 4, 6]);
    expect(placeProgress(place(13, 5), [])).toEqual({ asked: 0, total: 24, over: false });
  });

  it("finishes one card before the next, and keeps a stopped search out of any tier", () => {
    const spec = place(5, 3);
    expect(placePair(spec, [])).toEqual([0, 3]);
    expect(placePair(spec, [[0, 3, 0]])).toEqual([0, 2]);
    expect(placedTiers(spec, [[0, 3, 0]])).toEqual([null, null]);
    expect(
      placePair(spec, [
        [0, 3, 0],
        [0, 2, 0],
      ]),
    ).toEqual([1, 3]);
  });

  it("knows its count exactly when every search is a full one, over two thousand cards too", () => {
    const spec = place(2000, 8);
    const history: Outcome[] = [];
    for (let card = 0; card < 1992; card++) {
      for (const tier of [3, 5, 6]) history.push([card, 1992 + tier, 1992 + tier]);
    }
    expect(placeProgress(spec, []).total).toBe(5976);
    expect(placePair(spec, history.slice(0, -1))).toEqual([1991, 1998]);
    expect(placeProgress(spec, history)).toEqual({ asked: 5976, total: 5976, over: true });
    expect(new Set(placedTiers(spec, history))).toEqual(new Set([7]));
  });
});

describe("checking the tier edges", () => {
  it("takes twelve duels at most for five full tiers", () => {
    expect(edgeDuels([2, 4, 4, 4, 2])).toBe(12);
    expect(edgeDuels([1, 1])).toBe(1);
    expect(edgeDuels([2, 1])).toBe(2);
    expect(edgeDuels([1, 2])).toBe(2);
  });

  it("never asks more than three duels an edge, whatever the answers", () => {
    const spec = edges([2, 3, 1, 4, 2]);
    for (let seed = 0; seed < 81; seed++) {
      const digit = (asked: number) => Math.floor(seed / 3 ** (asked % 4)) % 3;
      const history = play(
        (so) => edgesPair(spec, so),
        (first, second, asked) => [first, second, null][digit(asked)]!,
      );
      expect(history.length).toBeLessThanOrEqual(edgeDuels(spec.groups));
      expect(edgesProgress(spec, history)).toEqual({
        asked: history.length,
        total: history.length,
        over: true,
      });
      for (const card of droppedCards(spec, history)) {
        const own = history.filter(([first]) => first === card);
        expect(own.every(([, second, winner]) => winner === second)).toBe(true);
      }
    }
  });
});

describe("a placed board", () => {
  // The app's PlacedBoardTest: three tiers with cards, one empty, three new cards.
  const tiers = [[10, 20, 30], [40, 50, 60], [], [70, 80, 90]];
  const waiting = [25, 45, 95];

  it("is offered both games with their most duels", () => {
    expect(placedOffer(tiers, waiting)).toEqual({
      placed: 9,
      fresh: 3,
      placeDuels: 6,
      edgeDuels: 6,
    });
    expect(placedOffer(tiers, [])).toMatchObject({ fresh: 0, placeDuels: 0 });
  });

  it("is not placed yet with one tier filled, or with more cards waiting than placed", () => {
    expect(placedOffer([[1], [2]], [3, 4, 5])).toBeNull();
    expect(placedOffer([[1, 2, 3], []], [4])).toBeNull();
    expect(placeStart([[1, 2, 3], []], [4])).toBeNull();
    expect(placeStart(tiers, [])).toBeNull();
    expect(edgesStart([[], [1, 2, 3]])).toBeNull();
  });

  it("starts with the new cards, then the lowest of each tier that has cards", () => {
    expect(placeStart(tiers, waiting)).toEqual({
      spec: { kind: "place", count: 6, tiers: 3 },
      ids: [25, 45, 95, 30, 60, 90],
      into: [0, 1, 3],
    });
  });

  it("checks up to two cards at each end of a tier, once each", () => {
    expect(edgesStart([[1, 2, 3], [], [4], [5, 6, 7], [8, 9, 10, 11, 12], [13, 14, 15]])).toEqual({
      spec: { kind: "edges", count: 12, tiers: 5, groups: [2, 1, 3, 4, 2] },
      ids: [2, 3, 4, 5, 6, 7, 8, 9, 11, 12, 13, 14],
      into: [0, 2, 3, 4, 5],
    });
  });

  it("puts a new card just above its tier's lowest, and last in the last tier", () => {
    const { spec, ids, into } = placeStart(tiers, waiting)!;
    const game = { ...spec, seed: 1 };
    const history = play((so) => placePair(game, so), byNumber(ids));
    const rows = into.map((tier) => tiers[tier]!);
    expect(placedRows(game, history, ids, rows)).toEqual({
      rows: [
        [10, 20, 25, 30],
        [40, 50, 45, 60],
        [70, 80, 90, 95],
      ],
      moved: [25, 45, 95],
    });
    // Put on the list part way and played on: the card already there is not there twice.
    const first = placedRows(game, history.slice(0, 2), ids, rows);
    expect(first.moved).toEqual([25]);
    expect(placedRows(game, history, ids, first.rows).rows[0]).toEqual([10, 20, 25, 30]);
  });

  it("keeps several new cards of one tier in their order", () => {
    const board = [
      [10, 20],
      [30, 40],
    ];
    const { spec, ids } = placeStart(board, [15, 12, 99, 50])!;
    const game = { ...spec, seed: 1 };
    const history = play((so) => placePair(game, so), byNumber(ids));
    expect(placedRows(game, history, ids, board).rows).toEqual([
      [10, 15, 12, 20],
      [30, 40, 99, 50],
    ]);
  });

  it("puts a card that dropped right under the ones it lost to", () => {
    const board = [
      [10, 20, 99],
      [40, 50, 60],
    ];
    const { spec, ids } = edgesStart(board)!;
    const game = { ...spec, seed: 1 };
    const history = play((so) => edgesPair(game, so), byNumber(ids));
    expect(edgesRows(game, history, ids, board)).toEqual({
      rows: [
        [10, 20],
        [40, 50, 99, 60],
      ],
      moved: [99],
    });
  });

  it("keeps two cards that dropped from one tier in their order, even where the tier emptied", () => {
    const board = [[10, 98, 99], [50], [20, 30]];
    const { spec, ids } = edgesStart(board)!;
    const game = { ...spec, seed: 1 };
    const history = play((so) => edgesPair(game, so), byNumber(ids));
    expect(edgesRows(game, history, ids, board).rows).toEqual([[10], [98, 99], [20, 30, 50]]);
  });
});

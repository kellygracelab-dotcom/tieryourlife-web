import { describe, expect, it } from "vitest";
import { boardOf, type PlayTier } from "./board";
import { EVERYTHING } from "./chosen";
import { shuffled } from "./engine";
import {
  answered,
  canUndo,
  currentPair,
  dashedIds,
  gameProgress,
  hasResult,
  isOver,
  pick,
  reconcile,
  resultOf,
  skip,
  soFar,
  undo,
  type Game,
} from "./game";
import {
  cardToSort,
  comingToSort,
  newQuickGame,
  offersQuick,
  skipCard,
  sortedCounts,
  sortInto,
  topLabel,
} from "./quickGame";

const ids = ["a", "b", "c", "d", "e", "f"];
const tier = (id: string, cardIds: string[] = []): PlayTier => ({
  ...{ id, label: id.toUpperCase(), caption: null, colorLight: "#b03a32", colorDark: "#f1948c" },
  cardIds,
});
const board = boardOf(
  ids.map((id) => ({ id, name: id, imageUrl: null })),
  [tier("s"), tier("x", ["f"]), tier("a"), tier("b")],
);
const SEED = 5;
const start = () => newQuickGame(ids, EVERYTHING, ["s", "a", "b"], SEED, 1);
/** Each card into the tier `where` gives its id, or skipped where that is null. */
const sorted = (where: Record<string, number | null>, upTo = ids.length): Game => {
  let game = start();
  for (let i = 0; i < upTo; i++) {
    const answer = where[ids[cardToSort(game)!]!] ?? null;
    game = answer === null ? skipCard(game) : sortInto(game, answer);
  }
  return game;
};
const TOP = { a: 0, b: 0, c: 0, d: 0, e: 1, f: null };

describe("a Quick sort game", () => {
  it("is offered from 50 cards, on a board of two to six tiers", () => {
    expect(offersQuick(50, 2)).toBe(true);
    expect(offersQuick(500, 6)).toBe(true);
    expect(offersQuick(49, 5)).toBe(false);
    expect(offersQuick(50, 1)).toBe(false);
    expect(offersQuick(50, 7)).toBe(false);
  });

  it("shows each card once in the seed's order, and counts cards, then duels", () => {
    let game = start();
    const seen: number[] = [];
    expect(comingToSort(game, 2)).toEqual(
      shuffled(6, SEED)
        .slice(1, 3)
        .map((card) => ids[card]),
    );
    for (let i = 0; i < 6; i++) {
      expect(gameProgress(game)).toMatchObject({ phase: "sort", asked: i, total: 6 });
      expect(currentPair(game)).toBeNull();
      expect(isOver(game)).toBe(false);
      // A pick or a skip of a duel is no answer here.
      expect(pick(game, 0)).toBe(game);
      seen.push(cardToSort(game)!);
      game = sortInto(game, 0);
    }
    expect(seen).toEqual(shuffled(6, SEED));
    expect(cardToSort(game)).toBeNull();
    expect(comingToSort(game, 2)).toEqual([]);
    expect(sortInto(game, 1)).toBe(game);
    const { phase, asked, total } = gameProgress(game);
    expect({ phase, asked }).toEqual({ phase: "duels", asked: 0 });
    // The count said at the first duel stands, whatever is answered.
    let last = 0;
    while (!isOver(game)) {
      expect(gameProgress(game).total).toBe(total);
      game = pick(game, currentPair(game)![0]);
      last++;
    }
    expect(gameProgress(game)).toMatchObject({ asked: last, total: last });
  });

  it("asks duels only between the first tier's cards, and none for fewer than three", () => {
    let game = sorted(TOP);
    while (!isOver(game)) {
      for (const card of currentPair(game)!) expect(["a", "b", "c", "d"]).toContain(ids[card]);
      game = pick(game, Math.max(...currentPair(game)!));
    }
    // The later card won each duel: the last is first, and the rest are as sorted.
    const [first, ...others] = resultOf(game, board);
    expect([first![0], first![3], [...first!].sort()]).toEqual(["d", "a", ["a", "b", "c", "d"]]);
    expect(others).toEqual([[], ["e"], []]);
    const two = sorted({ ...TOP, c: 1, d: 2 });
    expect(isOver(two)).toBe(true);
    expect(gameProgress(two)).toMatchObject({ phase: "duels", asked: 0, total: 0 });
    expect(resultOf(two, board)).toEqual([["a", "b"], [], ["c", "e"], ["d"]]);
  });

  it("gives a place only to the cards sorted so far: a skipped one and one not shown stay put", () => {
    const part = sorted(TOP, 3);
    const placed = shuffled(6, SEED)
      .slice(0, 3)
      .map((card) => ids[card]!)
      .filter((id) => id !== "f");
    expect(soFar(part, board).ids.sort()).toEqual([...placed].sort());
    expect(sortedCounts(part)).toEqual([
      placed.filter((id) => id !== "e").length,
      placed.includes("e") ? 1 : 0,
      0,
    ]);
    expect(dashedIds(sorted(TOP))).toEqual(new Set());
    // The tier between, which the game does not name, has no row of it.
    expect(soFar(sorted(TOP), board).rows[1]).toEqual([]);
  });

  it("has a result once a card is in a tier, and none from skips alone", () => {
    expect(canUndo(start())).toBe(false);
    const skipped = skipCard(start());
    expect(canUndo(skipped)).toBe(true);
    expect(hasResult(skipped)).toBe(false);
    expect(hasResult(sortInto(skipped, 2))).toBe(true);
    expect(answered(sortInto(skipped, 2))).toBe(0);
  });

  it("goes back a duel at a time, then into the card sorted last", () => {
    const before = sorted(TOP, 5);
    const all = sorted(TOP);
    const one = skip(all);
    expect(undo(one)).toEqual(all);
    expect(undo(all)).toEqual(before);
    expect(cardToSort(undo(all))).toBe(shuffled(6, SEED)[5]);
    expect(undo(start())).toEqual(start());
  });

  it("goes on only while its cards and the tiers it names are on the board", () => {
    const game = sorted(TOP, 2);
    expect(reconcile(game, board).kind).toBe("ready");
    expect(topLabel(game, board)).toBe("S");
    const cards = [...board.cards.values()];
    const without = boardOf(
      cards,
      board.tiers.filter(({ id }) => id !== "a"),
    );
    expect(reconcile(game, without).kind).toBe("changed");
    expect(resultOf(game, without)).toEqual([[], [], []]);
    // One it does not name may go.
    const other = boardOf(
      cards,
      board.tiers.filter(({ id }) => id !== "x"),
    );
    expect(reconcile(game, other).kind).toBe("ready");
  });
});

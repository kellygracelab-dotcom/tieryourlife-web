import type { PlayBoard } from "./board";
import { areaOf, keepsTier, keptTier, lostTier, type Chosen } from "./chosen";
import {
  duels,
  duelsPlayed,
  estimatedDuels,
  nextPair,
  outcomeOf,
  mainGame,
  quickPair,
  quickProgress,
  result,
  SOLID_DUELS,
  standing,
  swissRounds,
  undoQuick,
  type GameKind,
  type GameSpec,
  type Outcome,
  type Pair,
  type QuickSpec,
} from "./engine";
import { isPlaced, placedPair, placedProgress, placedResult, type PlacedSpec } from "./placedGame";
import type { PlacedKind } from "./placedSound";
import { answersOf, quickRows } from "./quickGame";
import { answersGiven } from "./savedGames";

/** The games with a tile of their own: the duel games, and Quick sort, which sorts cards before its duels. */
export type TileKind = GameKind | "quick";

/** Every game the site plays: those, and the two over a board already placed. */
export type PlayKind = TileKind | PlacedKind;

/**
 * A game as the site keeps it: the engine's spec and answers, and the cards
 * behind its numbers (card i is ids[i]). Everything on screen is worked out
 * from this, so a saved game is this and nothing else.
 */
export interface Game {
  spec: GameSpec | QuickSpec | PlacedSpec;
  ids: string[];
  history: readonly Outcome[];
  /** Quick sort only, and always there: an answer a card shown, in the order the seed shuffles them. */
  sorted?: readonly number[];
  startedAt: number;
  /**
   * The close calls asked after the game, fixed when they began at duel
   * `from`. Nothing starts them any more (design brief of 22.12), but a game
   * kept with them, here or on the phone, is still read and played to its end.
   */
  refineFixed?: { from: number; pairs: Pair[] };
  chosen: Chosen;
  /**
   * The tiers the result goes into, by id from the top ("Place into"); absent
   * for the whole board. Always there in Quick sort and over a placed board.
   */
  into?: readonly string[];
  /** With `into` only: one group more is cut below its tiers, and goes to the pool. */
  leaveRest?: true;
}

export function newGame(
  kind: GameKind,
  ids: readonly string[],
  chosen: Chosen,
  seed: number,
  now: number,
  /** Smart only: the tiers it sorts into, fixed now; at most the cards there are. */
  tiers = 1,
  /** Where the result goes, when it is not the whole board. */
  { into, leaveRest }: Pick<Game, "into" | "leaveRest"> = {},
): Game {
  const count = ids.length;
  return {
    spec: {
      kind,
      count,
      seed,
      refine: false,
      ...(kind === "smart" ? { tiers: Math.max(1, Math.min(tiers, count)) } : {}),
    },
    ids: [...ids],
    history: [],
    startedAt: now,
    chosen,
    ...(into === undefined ? {} : { into: [...into], ...(leaveRest ? { leaveRest } : {}) }),
  };
}

/** A seed the engine takes: a signed 32-bit integer, from any source of chance in [0, 1). */
export const seedOf = (random: () => number): number => Math.floor(random() * 0x1_0000_0000) | 0;

/** The pair to ask now, first on the left, or null when the game is over. */
export function currentPair(game: Game): Pair | null {
  if (game.spec.kind === "quick") return quickPair(game.spec, answersOf(game));
  if (isPlaced(game.spec)) return placedPair(game.spec, game.history);
  const fixed = game.refineFixed;
  if (fixed !== undefined) return fixed.pairs[game.history.length - fixed.from] ?? null;
  return nextPair({ ...game.spec, refine: false }, game.history);
}

export const isOver = (game: Game): boolean =>
  game.spec.kind === "quick"
    ? quickProgress(game.spec, answersOf(game)).over
    : currentPair(game) === null;

function answer(game: Game, winner: number | null): Game {
  const pair = currentPair(game);
  return pair === null ? game : { ...game, history: [...game.history, outcomeOf(pair, winner)] };
}

/** The card (an index into the game's cards) that won the pair on screen. */
export const pick = (game: Game, winner: number): Game => answer(game, winner);

/** No answer: the pair is asked, nothing is learnt, the game moves on. */
export const skip = (game: Game): Game => answer(game, null);

export const canUndo = (game: Game): boolean => answersGiven(game) > 0;

/**
 * The last answer taken back. Taken back past the first close call, the game
 * is no longer over and has no close calls: their pairs would be other ones.
 * Quick sort goes back from its first duel into the card sorted last.
 */
export function undo(game: Game): Game {
  if (!canUndo(game)) return game;
  if (game.spec.kind === "quick") return { ...game, ...undoQuick(answersOf(game)) };
  const history = game.history.slice(0, -1);
  const fixed = game.refineFixed;
  if (fixed === undefined || history.length >= fixed.from) return { ...game, history };
  const { refineFixed: _, ...rest } = game;
  return isPlaced(game.spec)
    ? { ...rest, history }
    : { ...rest, spec: { ...game.spec, refine: false }, history };
}

/** Where a game stands, for its header, its bar and its saved line. */
export interface GameProgress {
  /** Quick sort's: cards being sorted, then the duels inside the first tier. */
  phase: "main" | "refine" | "sort" | "duels";
  /** Answered so far in this phase, and how many it should take. */
  asked: number;
  total: number;
  /** Losers stay: the round being asked, of how many; null for the other games and once over. */
  round: { n: number; of: number } | null;
  /** The whole game: every answer so far, of every duel it should take. Quick sort counts its phase alone. */
  overall: { asked: number; total: number };
}

export function gameProgress(game: Game): GameProgress {
  if (game.spec.kind === "quick") {
    const { phase, asked, total } = quickProgress(game.spec, answersOf(game));
    return { phase, asked, total, round: null, overall: { asked, total } };
  }
  if (isPlaced(game.spec)) {
    // The most it can still take: it only falls, as cards settle early.
    const { asked, total } = placedProgress(game.spec, game.history);
    return { phase: "main", asked, total, round: null, overall: { asked, total } };
  }
  const fixed = game.refineFixed;
  if (fixed !== undefined) {
    const asked = game.history.length - fixed.from;
    const total = fixed.pairs.length;
    return {
      phase: "refine",
      asked,
      total,
      round: null,
      overall: { asked: game.history.length, total: fixed.from + total },
    };
  }
  const main = mainGame(game.spec, game.history);
  // One count everywhere, and it never grows (design brief of 22.12, the
  // app's expectedDuels): the picker's count while the game runs, smart
  // stopping there; over, the game took what it took, which may be less. A
  // smart game saved under the older, higher ceiling may hold more answers
  // than its count now: over at once, it took all of them.
  const over = main.next === null;
  const total = over
    ? Math.max(main.planned, game.history.length)
    : estimatedDuels(game.spec.kind, game.spec.count);
  const overall = { asked: game.history.length, total };
  return {
    phase: "main",
    ...overall,
    overall,
    // Smart's batches are no rounds anybody counts: the header says its name alone, as the app's does.
    round:
      game.spec.kind !== "swiss" || main.round === undefined
        ? null
        : { n: main.round, of: swissRounds(game.spec.count) },
  };
}

/**
 * A bracket's round as it is being asked, for the saved game's line: which
 * one, of how many, and how far into it. Null for the other games, during
 * close calls and once over. A round of n cards asks ⌊n/2⌋ duels and sends
 * ⌈n/2⌉ on, whatever the shuffle, so the count alone says where it stands.
 */
export function bracketRound(
  game: Game,
): { n: number; of: number; asked: number; total: number } | null {
  if (game.spec.kind !== "bracket" || game.refineFixed !== undefined) return null;
  let left = game.history.length;
  let cards = game.spec.count;
  const of = Math.ceil(Math.log2(cards));
  for (let n = 1; cards > 1; n++) {
    const total = Math.floor(cards / 2);
    if (left < total) return { n, of, asked: left, total };
    left -= total;
    cards = Math.ceil(cards / 2);
  }
  return null;
}

/**
 * The card that won a bracket, by its final, the last duel of the game; null
 * for the other games, before the final is answered, and when it was skipped.
 */
export function winnerOf(game: Game): string | null {
  if (game.spec.kind !== "bracket") return null;
  const last = game.refineFixed?.from ?? game.history.length;
  if (last < game.spec.count - 1) return null;
  const winner = game.history[last - 1]?.[2] ?? null;
  return winner === null ? null : (game.ids[winner] ?? null);
}

/** Duels actually answered: skips asked nothing of anybody. */
export const answered = (game: Game): number => duels(game.history).length;

/** The game gives some card a place by now: a duel answered, or a card sorted into a tier. */
export const hasResult = (game: Game): boolean =>
  answered(game) > 0 || (game.sorted?.some((tier) => tier >= 0) ?? false);

/**
 * Where the game leaves its cards (over a placed board, its tiers whole, the
 * cards it leaves alone among them): one row of ids per tier of the board, best
 * first, each best on the left. Cards kept in their tier fill that tier alone,
 * in order. A game that names its tiers is cut into as many groups, one to
 * each, and with `leaveRest` one more, which is in no row: the pool's.
 */
export function resultOf(game: Game, board: PlayBoard): string[][] {
  const tierCount = Math.max(1, board.tiers.length);
  const idOf = (card: number): string => game.ids[card] ?? "";
  // A game drawn from a tier that is gone places nothing: never the whole board instead.
  if (lostTier(board, game.chosen, game.into)) return Array.from({ length: tierCount }, () => []);
  if (game.spec.kind === "quick") return quickRows(game.spec, game, board);
  if (isPlaced(game.spec)) return placedResult(game.spec, game, board);
  const kept = keptTier(board, game.chosen);
  if (kept !== null) {
    const rows: string[][] = Array.from({ length: tierCount }, () => []);
    rows[kept] = standing(game.spec.count, duels(game.history)).order.map(idOf);
    return rows;
  }
  const { into } = game;
  if (into !== undefined) {
    const groups = result(game.spec, game.history, into.length + (game.leaveRest ? 1 : 0));
    return board.tiers.map((tier) => (groups[into.indexOf(tier.id)] ?? []).map(idOf));
  }
  return result(game.spec, game.history, tierCount).map((row) => row.map(idOf));
}

/**
 * The cards that played fewer than SOLID_DUELS real duels: drawn dashed, and
 * a guess. None in Quick sort: a person named each card's tier. None over a
 * placed board: a card is where it was put, or where its duels sent it.
 */
export function dashedIds(game: Game): Set<string> {
  if (game.spec.kind === "quick" || isPlaced(game.spec)) return new Set();
  const played = duelsPlayed(game.spec.count, game.history);
  return new Set(game.ids.filter((_, card) => (played[card] ?? 0) < SOLID_DUELS));
}

/**
 * How many cards Cards left holds once `rows` are on the board: those that
 * missed the tiers the game goes into, those not met yet that stand there and
 * those that were never in the game. Counted off the very rows the board gets,
 * so what is said is what is found there (QA, 23.12). Only a game that leaves
 * the rest says it; for the others it is 0.
 */
export const leftOut = (
  game: Game,
  board: PlayBoard,
  ids: readonly string[],
  rows: readonly (readonly string[])[],
): number =>
  game.leaveRest === true
    ? board.cards.size - applied(board, rows, { ids: [...ids], chosen: game.chosen }).flat().length
    : 0;

/** Where a game stopped part way leaves the cards it has met. */
export interface SoFar {
  /** The cards with a real duel behind them, in the game's order; Quick sort's, those given a tier; over a placed board, all of its tiers'. */
  ids: string[];
  /** Those cards alone, a row per tier of the board. */
  rows: string[][];
  /** How many cards Cards left holds once these rows are on the board. */
  left: number;
}

/**
 * The tiers so far, for "Paused" and Put on my list: the same result, only
 * over the cards that have played. A card not met yet has no strength of its
 * own, and the engine would stand it in the middle; it stays where it is
 * instead, in its tier or in Cards left (design brief of 22.12).
 */
export function soFar(game: Game, board: PlayBoard): SoFar {
  if (game.spec.kind === "quick" || isPlaced(game.spec)) {
    const rows = resultOf(game, board);
    // A skipped card stays where it stands, in its tier or in Cards left: none is counted out.
    return { ids: rows.flat(), rows, left: 0 };
  }
  const played = duelsPlayed(game.spec.count, game.history);
  const ids = game.ids.filter((_, card) => (played[card] ?? 0) > 0);
  const met = new Set(ids);
  const rows = resultOf(game, board).map((row) => row.filter((id) => met.has(id)));
  return { ids, rows, left: leftOut(game, board, ids, rows) };
}

/**
 * A duel takes about this long to answer, for the picker's estimate: 2.2 s
 * promised a minute for a game of 38 duels (QA 17.11). The same as the app's.
 */
export const SECONDS_PER_DUEL = 4;

export interface Estimate {
  duels: number;
  minutes: number;
}

/**
 * What a game over `count` cards will ask, the engine's `estimatedDuels`: an
 * exact count that never grows (design brief of 22.12), though losers stay
 * and smart may end sooner; at SECONDS_PER_DUEL, rounded to whole minutes,
 * never under one.
 */
export function estimate(kind: GameKind, count: number): Estimate {
  const asked = estimatedDuels(kind, count);
  return { duels: asked, minutes: minutesOf(asked) };
}

/** How long so many duels take, in whole minutes, never under one. */
export const minutesOf = (duels: number): number =>
  Math.max(1, Math.round((duels * SECONDS_PER_DUEL) / 60));

/** A session always keeps the exact participant IDs with which it began. */
export type Resume = { kind: "ready" | "changed"; game: Game };

/** A card gone from the board, or a tier the game was drawn from or goes into: the board changed, start again. */
export function reconcile(game: Game, board: PlayBoard): Resume {
  const complete =
    game.ids.every((id) => board.cards.has(id)) && !lostTier(board, game.chosen, game.into);
  return { kind: complete ? "ready" : "changed", game };
}

export type Unplayed = "keep" | "pool";

/**
 * Whether "Not played" is a choice: a card of the game's ranked tiers sat it
 * out and the game re-tiers. A game in one tier keeps its unplayed cards
 * behind the played ones, and one in the pool leaves them where they are
 * (WIRE-SPEC rules 1, 2 and 5).
 */
export function unplayedMatters(game: Game, board: PlayBoard): boolean {
  if (keepsTier(game.chosen) !== null) return false;
  const area = areaOf(board, game.chosen);
  const played = new Set(game.ids);
  return board.tiers.some(
    (tier) => area.tiers.has(tier.id) && tier.cardIds.some((id) => !played.has(id)),
  );
}

/**
 * The board after a result: each tier's played cards first, as the result has
 * them, then the cards that sat out in the order they had. "To the pool"
 * takes only those of the game's own tiers there; a tier outside the game,
 * and the one tier a game orders, keep theirs (WIRE-SPEC rules 1 to 5).
 */
export function applied(
  board: PlayBoard,
  placed: readonly (readonly string[])[],
  game: Pick<Game, "ids" | "chosen">,
  unplayed: Unplayed = "keep",
): string[][] {
  const playing = new Set(game.ids);
  const area = areaOf(board, game.chosen);
  const pooling = unplayed === "pool" && keepsTier(game.chosen) === null;
  return board.tiers.map((tier, i) => [
    ...(placed[i] ?? []),
    ...(pooling && area.tiers.has(tier.id) ? [] : tier.cardIds.filter((id) => !playing.has(id))),
  ]);
}

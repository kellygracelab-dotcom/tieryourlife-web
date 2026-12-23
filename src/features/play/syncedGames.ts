import { hashOf } from "../../lib/gluedCollage";
import type { SyncedPlay } from "../../api/boards";
import type { Chosen } from "./chosen";
import { mainGame, refinePairs, type GameSpec, type Outcome } from "./engine";
import type { Game } from "./game";
import { EXPIRES_AFTER } from "./lasting";
import { isPlacedKind } from "./placedSound";
import type { SavedGames } from "./savedGames";

/**
 * A game of one's own board kept in the board itself, and only there, so the
 * account carries it to the phone and back and a game finished on one device
 * is gone on the other (no copy of this device's can bring it back): the app's field names (SyncedPlay), in the normal
 * form the backend keeps, so a round trip leaves the board's fingerprint as it
 * was.
 *
 * What only this site keeps is worked out again on the way back: where Refine
 * began is where the main game ends, and its pairs follow from the answers
 * before it (refinePairs is the same on both sides).
 */
export function toSynced(game: Game, poolId: string | null, now: number): SyncedPlay {
  const chosen = game.chosen.kind === "sample" ? game.chosen.source : game.chosen;
  const scope = scopeOf(chosen, poolId);
  const keepTier = chosen.kind !== "all" && chosen.keepTier && scope?.length === 1;
  const { spec } = game;
  const quick = spec.kind === "quick";
  return {
    kind: game.spec.kind,
    count: game.spec.count,
    seed: game.spec.seed,
    // False for the kinds of 23.12, which never had close calls.
    refine: game.refineFixed !== undefined,
    ids: [...game.ids],
    history: game.history.map(([first, second, winner]) => [first, second, winner]),
    ...(quick ? { sorted: [...(game.sorted ?? [])] } : {}),
    round: roundOf(game),
    startedAt: Math.min(game.startedAt, now),
    ...(quick || spec.kind === "smart" || isPlacedKind(spec.kind)
      ? { tiers: spec.tiers ?? 1 }
      : {}),
    ...(spec.kind === "edges" ? { groups: [...spec.groups] } : {}),
    ...(scope === null ? {} : { scope }),
    ...(keepTier ? { keepTier: true as const } : {}),
    // Never both: the account refuses such a game.
    ...(keepTier ? {} : targetOf(game)),
  };
}

/** Where the result goes, as a game and its synced form both name it. */
const targetOf = ({ into, leaveRest }: Pick<Game, "into" | "leaveRest">) =>
  into === undefined
    ? {}
    : { into: [...into], ...(leaveRest === true ? { leaveRest: true as const } : {}) };

export function fromSynced(play: SyncedPlay, poolId: string | null): Game {
  const { kind } = play;
  if (kind === "quick") {
    return {
      spec: { kind, count: play.count, seed: play.seed, tiers: play.into?.length ?? 0 },
      ids: [...play.ids],
      history: play.history.map(([first, second, winner]) => [first, second, winner]),
      sorted: [...(play.sorted ?? [])],
      startedAt: play.startedAt,
      chosen: chosenOfScope(play, poolId),
      ...targetOf(play),
    };
  }
  if (isPlacedKind(kind)) {
    const { count, seed } = play;
    const tiers = play.into?.length ?? 0;
    return {
      spec:
        kind === "place"
          ? { kind, count, seed, tiers }
          : { kind, count, seed, tiers, groups: [...(play.groups ?? [])] },
      ids: [...play.ids],
      history: play.history.map(([first, second, winner]) => [first, second, winner]),
      startedAt: play.startedAt,
      chosen: chosenOfScope(play, poolId),
      ...targetOf(play),
    };
  }
  const spec: GameSpec = {
    kind,
    count: play.count,
    seed: play.seed,
    refine: false,
    ...(kind === "smart" ? { tiers: play.tiers ?? 1 } : {}),
  };
  const history: Outcome[] = play.history.map(([first, second, winner]) => [first, second, winner]);
  const game: Game = {
    spec,
    ids: [...play.ids],
    history,
    startedAt: play.startedAt,
    chosen: chosenOfScope(play, poolId),
    ...targetOf(play),
  };
  if (!play.refine) return game;
  const from = mainGame(spec, history).used;
  return {
    ...game,
    spec: { ...spec, refine: true },
    refineFixed: { from, pairs: refinePairs(play.count, history.slice(0, from)) },
  };
}

function scopeOf(
  chosen: Exclude<Chosen, { kind: "sample" }>,
  poolId: string | null,
): string[] | null {
  if (chosen.kind === "all") return null;
  const tiers =
    chosen.kind === "rows"
      ? [...chosen.tiers, ...(chosen.pool && poolId !== null ? [poolId] : [])]
      : [chosen.tier ?? poolId].filter((id): id is string => id !== null);
  return tiers.length === 0 ? null : tiers;
}

/**
 * The synced form has no word for cards picked one by one: they travel as
 * their row, and the game's own cards say which. One row comes back as those
 * cards, picked, so a reload never pulls in the rest of the row as cards that
 * joined the game; a game over a whole row was all of its cards anyway, and
 * only a card added to that row since is left out of it.
 */
export function chosenOfScope(
  play: Pick<SyncedPlay, "ids" | "scope" | "keepTier">,
  poolId: string | null,
): Chosen {
  if (play.scope === undefined || play.scope.length === 0) return { kind: "all" };
  const [row] = play.scope;
  if (play.scope.length === 1 && row !== undefined) {
    const tier = row === poolId ? null : row;
    return {
      kind: "picked",
      tier,
      ids: [...play.ids],
      keepTier: tier !== null && play.keepTier === true,
    };
  }
  return {
    kind: "rows",
    tiers: play.scope.filter((id) => id !== poolId),
    pool: poolId !== null && play.scope.includes(poolId),
    keepTier: play.keepTier === true,
  };
}

function roundOf(game: Game): number {
  if (game.spec.kind !== "swiss" || game.refineFixed !== undefined) return 0;
  return mainGame(game.spec, game.history).round ?? 0;
}

/**
 * This device's note of its last write of a board's game: when, and which
 * game it wrote (stampOf). Kept on the board here only, never in the account.
 */
export interface GameSavedHere {
  at: number;
  play: string;
}

/**
 * Tells one game, at one answer, from any other: what this device wrote, or
 * not. What is fixed at the start with the seed stays out (tiers, groups,
 * keepTier, into, leaveRest), so a note made before the site knew them still holds.
 */
export function stampOf(play: SyncedPlay): string {
  return hashOf(
    JSON.stringify([
      play.kind,
      play.count,
      play.seed,
      play.refine,
      play.startedAt,
      play.ids,
      play.history,
      play.scope ?? null,
      // Quick sort's alone, so every other game keeps the stamp it had.
      ...(play.sorted === undefined ? [] : [play.sorted]),
    ]),
  );
}

/** A board's game as the board holds it, and this device's note of its own last write. */
export interface BoardGame {
  play: SyncedPlay | null;
  savedHere?: GameSavedHere;
}

/** A board's own game, read from and written to the board: the page hands `usePlay` this. */
export function boardGames(
  read: () => BoardGame,
  write: (play: SyncedPlay | null, savedHere: GameSavedHere | null) => void,
  poolId: string | null,
  now: () => number = Date.now,
): SavedGames {
  return {
    load: () => {
      const { play, savedHere } = read();
      if (play === null) return null;
      // Thirty days from the last write, as the phone and the account count
      // (QA 22.12, Д1), never from the start: a game begun long ago and
      // answered yesterday on the phone goes on. Only this device's own copy,
      // as it wrote it last, untouched since, is known to be that old here;
      // the account has left it out by then too, so it goes. A game the
      // account or another device brought is never ended by this device.
      if (
        savedHere !== undefined &&
        savedHere.play === stampOf(play) &&
        now() - savedHere.at > EXPIRES_AFTER
      ) {
        write(null, null);
        return null;
      }
      return fromSynced(play, poolId);
    },
    save: (_key, game) => {
      const at = now();
      const play = toSynced(game, poolId, at);
      write(play, { at, play: stampOf(play) });
    },
    discard: () => write(null, null),
    // The synced form has no date of the last answer, so only this device's own write is dated.
    savedAt: () => {
      const { play, savedHere } = read();
      return play !== null && savedHere?.play === stampOf(play) ? savedHere.at : null;
    },
  };
}

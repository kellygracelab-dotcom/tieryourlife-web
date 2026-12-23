import type { KeyValueStore } from "../../lib/storage";
import { sourceOf, type Chosen, type Selection } from "./chosen";
import { MAX_BOARD_ITEMS, MAX_PLAY_ANSWERS, placeIntoOf } from "../../api/boards";
import type { Outcome, Pair } from "./engine";
import type { Game, TileKind } from "./game";
import { EXPIRES_AFTER } from "./lasting";
import { isPlacedKind, keptWhole, placedPartsOf } from "./placedSound";
import { quickSortedOf } from "./quickSound";
import { chosenOfScope } from "./syncedGames";

export { EXPIRES_AFTER };

/** One active game per board. List drafts use local storage and owned boards sync with the account. */
export interface SavedGames {
  load(boardKey: string): Game | null;
  save(boardKey: string, game: Game): void;
  discard(boardKey: string): void;
  /** When the game was last answered, where that is known here; null for one another device kept. */
  savedAt(boardKey: string): number | null;
}

/** A list's game names its tiers by their places in the list, and the pool so. */
export const LIST_POOL = "pool";

export const playKey = (boardKey: string): string => `play:${boardKey}`;

/**
 * The text a saved game is kept as, here and later in the account. A
 * `snapshot` names the cards the game was played over where their ids alone
 * cannot: a list's cards are their places in it.
 */
export function encodeGame(game: Game, savedAt: number, snapshot?: string): string {
  return JSON.stringify(
    snapshot === undefined
      ? { version: 1, savedAt, game }
      : { version: 1, savedAt, snapshot, game },
  );
}

/**
 * A saved game, or null for anything that is not one: a stored text is
 * checked, not trusted. A game of a kind of 23.12 the account sent for a list
 * is kept whole (encodeOtherGame), and read here all the same.
 */
export function decodeGame(
  text: string,
): { game: Game; savedAt: number; snapshot: string | null } | null {
  try {
    const value: unknown = JSON.parse(text);
    if (!isRecord(value) || value.version !== 1 || !isNumber(value.savedAt)) return null;
    const game = isRecord(value.other) ? gameOfOther(value.other) : gameOf(value.game);
    const snapshot = typeof value.snapshot === "string" ? value.snapshot : null;
    return game === null ? null : { game, savedAt: value.savedAt, snapshot };
  } catch {
    return null;
  }
}

/** A game kept as the account sent it: of a kind this site does not know, or of one of 23.12 (keptWhole). */
export type OtherPlay = Readonly<Record<string, unknown>>;

/**
 * The text such a game over somebody else's list is kept as, whole, under the
 * key of a game this site can play. One it cannot play is no game to
 * decodeGame, so Play offers none, and another game takes its place. The
 * kinds of 23.12 stay in this form too, though they are played: a tab of the
 * site from before their screens looks for them here, and would tell the
 * account the game is gone if it found another.
 */
export const encodeOtherGame = (other: OtherPlay, savedAt: number, snapshot: string): string =>
  JSON.stringify({ version: 1, savedAt, snapshot, other });

export function decodeOtherGame(
  text: string,
): { other: OtherPlay; savedAt: number; snapshot: string } | null {
  try {
    const value: unknown = JSON.parse(text);
    if (!isRecord(value) || value.version !== 1 || !isNumber(value.savedAt)) return null;
    const { other, savedAt, snapshot } = value;
    return isRecord(other) && typeof snapshot === "string" ? { other, savedAt, snapshot } : null;
  } catch {
    return null;
  }
}

/**
 * This device's games. With a `snapshot`, a game is kept for that snapshot
 * only: one saved over a list before it was published again would pin its
 * answers on whatever cards now stand in those places, so it goes. A game of
 * a kind this site cannot play is none to it, and stays under the same rules
 * until a game answered here takes its place.
 */
export function localGames(
  store: KeyValueStore,
  now: () => number = Date.now,
  snapshot?: string,
): SavedGames {
  const lasts = (saved: { savedAt: number; snapshot: string | null }) =>
    now() - saved.savedAt <= EXPIRES_AFTER &&
    (snapshot === undefined || saved.snapshot === snapshot);
  /** The text holds a game this site cannot play, still good for this board. */
  const keepsOther = (text: string | null) => {
    const other = text === null ? null : decodeOtherGame(text);
    return other !== null && lasts(other) && decodeGame(text!) === null;
  };
  return {
    load(boardKey) {
      const text = store.read(playKey(boardKey));
      if (text === null) return null;
      const saved = decodeGame(text);
      if (saved !== null && lasts(saved)) return saved.game;
      if (!keepsOther(text)) store.remove(playKey(boardKey));
      return null;
    },
    save: (boardKey, game) => store.write(playKey(boardKey), encodeGame(game, now(), snapshot)),
    // What is let go is a game played here: one begun and left unanswered took nothing's place.
    discard(boardKey) {
      if (!keepsOther(store.read(playKey(boardKey)))) store.remove(playKey(boardKey));
    },
    savedAt(boardKey) {
      const text = store.read(playKey(boardKey));
      return text === null ? null : (decodeGame(text)?.savedAt ?? null);
    },
  };
}

/** Every answer given, skips too: duels, and Quick sort's cards. A game with none is not worth keeping. */
export const answersGiven = (game: Pick<Game, "history" | "sorted">): number =>
  game.history.length + (game.sorted?.length ?? 0);

/** The game this device last started, which the picker offers first. */
// A new key since smart came: everyone starts on smart once, then their own choice again (SPEC).
export const LAST_GAME_KEY = "tyl:playKind";

const TILES: readonly TileKind[] = ["smart", "swiss", "hill", "bracket", "quick"];

const isTile = (value: unknown): value is TileKind => TILES.some((kind) => kind === value);

export function lastGame(store: KeyValueStore): TileKind {
  const kind = store.read(LAST_GAME_KEY);
  return isTile(kind) ? kind : "smart";
}

export const rememberGame = (store: KeyValueStore, kind: TileKind): void =>
  void store.write(LAST_GAME_KEY, kind);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

const isInteger = (value: unknown): value is number => isNumber(value) && Number.isInteger(value);

const isIndex = (value: unknown, count: number): value is number =>
  isInteger(value) && value >= 0 && value < count;

const isStrings = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === "string");

/** Each item read by `read`, or null when any is not what it should be. */
function every<T>(value: unknown, read: (item: unknown) => T | null): T[] | null {
  if (!Array.isArray(value)) return null;
  const items: T[] = [];
  for (const item of value) {
    const one = read(item);
    if (one === null) return null;
    items.push(one);
  }
  return items;
}

function outcomeOf(value: unknown, count: number): Outcome | null {
  if (!Array.isArray(value) || value.length !== 3) return null;
  const [first, second, winner]: unknown[] = value;
  if (!isIndex(first, count) || !isIndex(second, count) || first === second) return null;
  if (winner === null) return [first, second, null];
  return winner === first || winner === second ? [first, second, winner] : null;
}

function pairOf(value: unknown, count: number): Pair | null {
  if (!Array.isArray(value) || value.length !== 2) return null;
  const [first, second]: unknown[] = value;
  return isIndex(first, count) && isIndex(second, count) && first !== second
    ? [first, second]
    : null;
}

function selectionOf(value: unknown): Selection | null {
  if (!isRecord(value)) return null;
  if (value.kind === "all") return { kind: "all" };
  const keepTier = value.keepTier === true;
  if (value.kind === "rows" && isStrings(value.tiers) && typeof value.pool === "boolean") {
    return { kind: "rows", tiers: value.tiers, pool: value.pool, keepTier };
  }
  if (
    value.kind === "picked" &&
    (value.tier === null || typeof value.tier === "string") &&
    isStrings(value.ids)
  ) {
    return { kind: "picked", tier: value.tier, ids: value.ids, keepTier };
  }
  return null;
}

function chosenOf(value: unknown): Chosen | null {
  if (!isRecord(value) || value.kind !== "sample") return selectionOf(value);
  const source = selectionOf(value.source);
  return source !== null && isStrings(value.ids)
    ? { kind: "sample", source, ids: value.ids }
    : null;
}

function refineOf(value: unknown, count: number, asked: number): Game["refineFixed"] | null {
  if (
    !isRecord(value) ||
    !isInteger(value.from) ||
    value.from < 0 ||
    value.from > asked ||
    !Array.isArray(value.pairs) ||
    value.pairs.length > Math.ceil(count / 2)
  )
    return null;
  const pairs = every(value.pairs, (pair) => pairOf(pair, count));
  return pairs === null ? null : { from: value.from, pairs };
}

/** A game over a list as the account sent it: read by the rules of any saved game. */
function gameOfOther(other: OtherPlay): Game | null {
  const { kind, count, seed, refine, tiers, groups, ids, history, sorted, startedAt } = other;
  const { into, leaveRest, scope, keepTier } = other;
  if (!keptWhole(kind) || keepTier === true) return null;
  const game = gameOf({
    spec: { kind, count, seed, refine, tiers, groups },
    ids,
    history,
    sorted,
    startedAt,
    into,
    leaveRest,
    chosen: { kind: "all" },
  });
  if (game === null || !isStrings(scope)) return game;
  return { ...game, chosen: chosenOfScope({ ids: game.ids, scope }, LIST_POOL) };
}

function gameOf(value: unknown): Game | null {
  if (!isRecord(value) || !isRecord(value.spec)) return null;
  const { kind, count, seed, tiers, groups } = value.spec;
  // The kinds of 23.12 have no close calls: their own form says nothing of them.
  const refine = value.spec.refine ?? (keptWhole(kind) ? false : undefined);
  if (!(isTile(kind) || isPlacedKind(kind)) || !isInteger(seed) || typeof refine !== "boolean")
    return null;
  if (!isInteger(count) || count < 2 || count > MAX_BOARD_ITEMS) return null;
  const smart = kind === "smart";
  if (smart && (!isInteger(tiers) || tiers < 1 || tiers > count)) return null;
  if (
    !isStrings(value.ids) ||
    value.ids.length !== count ||
    new Set(value.ids).size !== count ||
    !isNumber(value.startedAt)
  )
    return null;
  if (!Array.isArray(value.history) || value.history.length > MAX_PLAY_ANSWERS) return null;
  const history = every(value.history, (outcome) => outcomeOf(outcome, count));
  const chosen = chosenOf(value.chosen);
  if (history === null || chosen === null) return null;
  const source = sourceOf(chosen);
  const target = placeIntoOf({
    into: value.into,
    leaveRest: value.leaveRest,
    keepTier: source.kind !== "all" && source.keepTier,
  });
  if (target === null) return null;
  const kept = { ids: value.ids, history, startedAt: value.startedAt, chosen, ...target };
  if (kind === "quick") {
    const { into, leaveRest } = target;
    const { sorted: answers } = value;
    const sorted = quickSortedOf({
      ...{ count, seed, refine, history, tiers, into, leaveRest },
      sorted: answers,
    });
    return sorted === null
      ? null
      : { spec: { kind, count, seed, tiers: tiers as number }, ...kept, sorted };
  }
  if (isPlacedKind(kind)) {
    const parts = placedPartsOf({
      ...{ kind, count, refine, tiers, groups },
      ...target,
      keepTier: source.kind !== "all" && source.keepTier,
    });
    if (parts === null) return null;
    const spec: Game["spec"] =
      kind === "place"
        ? { kind, count, seed, tiers: parts.tiers }
        : { kind, count, seed, tiers: parts.tiers, groups: parts.groups ?? [] };
    return { spec, ...kept };
  }
  const game: Game = {
    spec: { kind, count, seed, refine, ...(smart ? { tiers: tiers as number } : {}) },
    ...kept,
  };
  if (value.refineFixed === undefined) return game;
  const refineFixed = refineOf(value.refineFixed, count, history.length);
  return refineFixed === null ? null : { ...game, refineFixed };
}

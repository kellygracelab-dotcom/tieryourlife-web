import type { KeyValueStore } from "../../lib/storage";
import { decodeGame, EXPIRES_AFTER, playKey } from "../play/savedGames";
import type { Draft, OutdatedDraft } from "../tierboard/draft";
import { KEPT_PREFIX } from "../ranking/kept";
import {
  listGameBoardKey,
  startedChangedKey,
  startedGoneKey,
  startedIdsOf,
  startedKeysOf,
  startedOwner,
} from "../../lib/startedKeys";

/** What the list's page reads from Resume game: go straight back into the saved game. */
export const RESUME_GAME = { resumeGame: true } as const;

export const wantsResume = (state: unknown): boolean =>
  typeof state === "object" &&
  state !== null &&
  (state as { resumeGame?: unknown }).resumeGame === true;

/**
 * What the list's page reads from Continue, Review changes and a begun list's
 * Open: one came to go on with one's own version, so a version that no longer
 * fits the list is told, every time (Codex review 22.12, 1).
 */
export const CONTINUE_MINE = { continueMine: true } as const;

export const wantsContinue = (state: unknown): boolean =>
  typeof state === "object" &&
  state !== null &&
  (state as { continueMine?: unknown }).continueMine === true;

/**
 * The list's page found this device's draft placed for an older version of
 * the list: noted by the draft it was found in, so Continue offers Review
 * changes for that draft, and nothing for one placed afresh since. The draft
 * itself is never touched.
 */
export function noteChanged(
  store: KeyValueStore,
  listId: string,
  draft: OutdatedDraft,
  owner: string | null = startedOwner(store),
): void {
  store.write(
    startedChangedKey(listId, owner),
    JSON.stringify({ updatedAt: draft.updatedAt, itemCount: draft.total }),
  );
}

/** Whether the list's change was already noted for this draft. */
export function changedNoted(
  store: KeyValueStore,
  listId: string,
  draft: { updatedAt?: unknown; itemCount?: unknown },
  owner: string | null = startedOwner(store),
): boolean {
  const noted = readDraft(store.read(startedChangedKey(listId, owner)));
  return (
    noted !== null &&
    typeof noted.updatedAt === "number" &&
    noted.updatedAt === draft.updatedAt &&
    noted.itemCount === draft.itemCount
  );
}

/** What the list's page reads from New here?'s Try it: one's own half first, the cards to place. */
export const TRY_MINE = { tryMine: true } as const;

export const wantsMine = (state: unknown): boolean =>
  typeof state === "object" && state !== null && (state as { tryMine?: unknown }).tryMine === true;

/** What the list's page reads from Save my list in a begun list's menu: saved to one's lists as it opens. */
export const SAVE_MINE = { saveMine: true } as const;

export const wantsSave = (state: unknown): boolean =>
  typeof state === "object" &&
  state !== null &&
  (state as { saveMine?: unknown }).saveMine === true;

/**
 * Discard my arrangement in a begun list's menu (artboard 39): the draft and
 * a game saved over it go, and the function it gives back puts both back (Undo).
 * An account's Discard keeps when it was made until the account hears it, so
 * an earlier change of another device's, read after an offline Discard, does
 * not bring the list back (audit WB15: W10).
 */
export function discardStarted(
  store: KeyValueStore,
  listId: string,
  owner: string | null = startedOwner(store),
  now: number = Date.now(),
): () => void {
  const keys = startedKeysOf(listId, owner);
  const kept = keys.map((key) => [key, store.read(key)] as const);
  for (const key of keys) store.remove(key);
  if (owner !== null) store.write(startedGoneKey(listId, owner), String(now));
  return () => {
    for (const [key, text] of kept) if (text !== null) store.write(key, text);
    if (owner !== null) store.remove(startedGoneKey(listId, owner));
  };
}

// The change bus lives in lib, so a board can hear it without leaning on this feature.
export { startedChanged, startedVersion, subscribeStarted } from "../../lib/startedChanges";

/** How many begun lists "Continue" offers: the latest ones. */
export const CONTINUE_MAX = 3;

/**
 * A list of somebody else's this device began to place and has not put
 * anywhere yet (audit B1): it was only to be found again through Community.
 */
export interface Started {
  listId: string;
  title: string;
  picture: string | null;
  /** The first cards' pictures, at most three; the list's picture when the draft is older. */
  pictures: string[];
  /** Its section's id, when the draft knows it. */
  category: string | null;
  placed: number;
  total: number;
  /** A game over it is saved here: Resume game goes straight back into it. */
  game: boolean;
  /** Its list was found changed since it was placed: Review changes, not Continue. */
  changed: boolean;
  savedAt: number;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** A draft as it was stored, read the way the list page reads it: checked, not trusted. */
function readDraft(text: string | null): Partial<Draft> | null {
  if (text === null) return null;
  try {
    const value: unknown = JSON.parse(text);
    return isRecord(value) ? (value as Partial<Draft>) : null;
  } catch {
    return null;
  }
}

/** The row's pictures: the first cards', or the one picture an older draft kept. */
function picturesOf(draft: Partial<Draft>): string[] {
  const kept = Array.isArray(draft.pictures)
    ? draft.pictures.filter((url): url is string => typeof url === "string")
    : [];
  if (kept.length > 0) return kept.slice(0, 3);
  return typeof draft.picture === "string" ? [draft.picture] : [];
}

/** A game kept for the list's page, still within its month. */
function hasGame(store: KeyValueStore, listId: string, owner: string | null, now: number): boolean {
  const text = store.read(playKey(listGameBoardKey(listId, owner)));
  if (text === null) return false;
  const saved = decodeGame(text);
  return saved !== null && now - saved.savedAt <= EXPIRES_AFTER;
}

/**
 * The lists begun here, latest first, at most CONTINUE_MAX: a card placed
 * and the list's name known. A list kept in one's own lists (`saved`) is
 * found there, and one whose ranking was finished here is done; so is one
 * with every card placed: nothing is left to continue (designer 17.11).
 */
export function startedLists(
  store: KeyValueStore,
  saved: ReadonlySet<string>,
  now: number = Date.now(),
  /** Whose: the one shown now. Another person's begun lists on this browser are not theirs (audit WB03). */
  owner: string | null = startedOwner(store),
): Started[] {
  const found: Started[] = [];
  for (const listId of startedIdsOf(store, owner)) {
    if (saved.has(listId) || store.read(`${KEPT_PREFIX}${listId}`) !== null) continue;
    const draft = readDraft(store.read(startedKeysOf(listId, owner)[0]));
    if (draft === null || draft.listId !== listId || typeof draft.title !== "string") continue;
    if (!Array.isArray(draft.rows) || typeof draft.itemCount !== "number") continue;
    const placed = draft.rows.reduce(
      (sum: number, row: unknown) => sum + (Array.isArray(row) ? row.length : 0),
      0,
    );
    if (placed === 0 || placed >= draft.itemCount) continue;
    found.push({
      listId,
      title: draft.title,
      picture: typeof draft.picture === "string" ? draft.picture : null,
      pictures: picturesOf(draft),
      category: typeof draft.category === "string" ? draft.category : null,
      placed: Math.min(placed, draft.itemCount),
      total: draft.itemCount,
      game: hasGame(store, listId, owner, now),
      changed: changedNoted(store, listId, draft, owner),
      savedAt: typeof draft.savedAt === "number" ? draft.savedAt : 0,
    });
  }
  return found.sort((a, b) => b.savedAt - a.savedAt).slice(0, CONTINUE_MAX);
}

import { type KeyValueStore, localStorageStore } from "../../lib/storage";

/**
 * The revision of one's own published list (CONTRACT, List revision) that
 * each board here last sent or was told, beside the board and never on it,
 * as the phone keeps it on its own row (AD07): the account's copy of a board
 * does not carry it. Update sends it as `baseRevision`, so an Update from
 * this browser never puts an older board over one sent since from another
 * device; the backend writes nothing then and answers 409 LIST_CHANGED with
 * the revision it has (audit WB08, W06, 03.12).
 */
export const PUBLISHED_REVISION_KEY = "tyl:publishedRevision";

/**
 * The revision a refused Update met, kept until the next Update: told that
 * the list changed elsewhere, the person who presses Update again puts the
 * board over it, at that revision and no later one.
 */
export const OVER_REVISION_KEY = "tyl:publishedOver";

function revisionsIn(store: KeyValueStore, key: string): Record<string, number> {
  try {
    const parsed: unknown = JSON.parse(store.read(key) ?? "{}");
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    return Object.fromEntries(
      Object.entries(parsed).filter(
        (entry): entry is [string, number] =>
          typeof entry[1] === "number" && Number.isSafeInteger(entry[1]) && entry[1] >= 0,
      ),
    );
  } catch {
    return {};
  }
}

function mark(store: KeyValueStore, key: string, uid: string, revision: number | null): void {
  const { [uid]: _before, ...rest } = revisionsIn(store, key);
  store.write(key, JSON.stringify(revision === null ? rest : { ...rest, [uid]: revision }));
}

/** The list revision a board here stands on; null when this browser never learned it. */
export const publishedRevisionOf = (
  uid: string,
  store: KeyValueStore = localStorageStore,
): number | null => revisionsIn(store, PUBLISHED_REVISION_KEY)[uid] ?? null;

/** The board now stands on this revision of its list; null forgets it, as when the list comes down. */
export function markPublishedRevision(
  uid: string,
  revision: number | null,
  store: KeyValueStore = localStorageStore,
): void {
  mark(store, PUBLISHED_REVISION_KEY, uid, revision);
  mark(store, OVER_REVISION_KEY, uid, null);
}

/** The revision a refused Update met, which the next Update may go over; null when none. */
export const revisionToGoOver = (
  uid: string,
  store: KeyValueStore = localStorageStore,
): number | null => revisionsIn(store, OVER_REVISION_KEY)[uid] ?? null;

/** An Update was refused: the list is at `revision` now. */
export function markRevisionToGoOver(
  uid: string,
  revision: number,
  store: KeyValueStore = localStorageStore,
): void {
  mark(store, OVER_REVISION_KEY, uid, revision);
}

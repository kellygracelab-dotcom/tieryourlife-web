import { type KeyValueStore, localStorageStore } from "../../lib/storage";

/**
 * Where this browser kept, until 14.12.2026, the revision of one's own
 * published list each board here last sent or was told, beside the board
 * (audit WB08, W06, 03.12). Since then the board itself keeps it with its
 * content, in the account too (Board.publishedRevision). What is left here
 * never said which list it was for, so it is not sent (review 14.12, 5): it
 * goes at the board's next answer.
 */
export const PUBLISHED_REVISION_KEY = "tyl:publishedRevision";

/**
 * Where the revision a refused Update met was kept on the disk until
 * 14.12.2026. A choice to send over another device's version is made in the
 * window that says so and lasts only while it is open (Danylo 14.12: closing
 * the warning is no permission to overwrite), so what an older visit left
 * here is thrown away.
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

/** The revision a refused Update met, by board: this tab's, while the window saying so is open. */
const over = new Map<string, number>();

/** What this browser kept for a board before 14.12.2026; null when nothing. For tests and clean-up only. */
export const publishedRevisionOf = (
  uid: string,
  store: KeyValueStore = localStorageStore,
): number | null => revisionsIn(store, PUBLISHED_REVISION_KEY)[uid] ?? null;

/** What this browser kept for board `uid` before 14.12.2026 goes: the board keeps its own now. */
export function forgetLegacyRevision(uid: string, store: KeyValueStore = localStorageStore): void {
  const { [uid]: before, ...rest } = revisionsIn(store, PUBLISHED_REVISION_KEY);
  over.delete(uid);
  if (before === undefined) return;
  if (Object.keys(rest).length === 0) store.remove(PUBLISHED_REVISION_KEY);
  else store.write(PUBLISHED_REVISION_KEY, JSON.stringify(rest));
}

/**
 * The revision an older server's bare 409 met (before 14.12.2026), which the
 * Publish window's Update may go over while it is open; null when none.
 */
export const revisionToGoOver = (uid: string): number | null => over.get(uid) ?? null;

/** An Update was refused: the list is at `revision` now, said in the window that opens on it. */
export function markRevisionToGoOver(uid: string, revision: number): void {
  over.set(uid, revision);
}

/**
 * The window that said so closed, or the board was opened again: nothing was
 * chosen, and the next Update checks the list again. What an older visit kept
 * on the disk goes too.
 */
export function forgetRevisionToGoOver(
  uid: string,
  store: KeyValueStore = localStorageStore,
): void {
  over.delete(uid);
  if (store.read(OVER_REVISION_KEY) !== null) store.remove(OVER_REVISION_KEY);
}

/** Every refusal this tab met forgotten, for tests. */
export function forgetEveryRevisionToGoOver(): void {
  over.clear();
}

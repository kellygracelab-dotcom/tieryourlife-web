import type { KeyValueStore } from "../../lib/storage";

/**
 * The lists whose page answered here that they are not there: Your lists shows
 * no row for them (Coordinator, 27.12.2026). Known from the page alone, nobody
 * is asked for it, and what was placed on them stays. One that opens again is
 * taken off.
 */
export const GONE_KEY = "tyl:lists-gone";

/** So many are kept, the latest. */
const GONE_MAX = 50;

export function goneLists(store: KeyValueStore): string[] {
  try {
    const ids: unknown = JSON.parse(store.read(GONE_KEY) ?? "[]");
    return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === "string") : [];
  } catch {
    return [];
  }
}

export function noteGone(store: KeyValueStore, listId: string, gone: boolean): void {
  const kept = goneLists(store);
  if (kept.includes(listId) === gone) return;
  const others = kept.filter((id) => id !== listId);
  const next = gone ? [...others, listId].slice(-GONE_MAX) : others;
  if (next.length === 0) store.remove(GONE_KEY);
  else store.write(GONE_KEY, JSON.stringify(next));
}

import type { Firestore } from "firebase-admin/firestore";

/*
 * The lists the owner puts on top of the feed (Danylo, 11.12.2026), read the
 * way TierYourLifeProxy reads them at e786a18 (feedTop.ts storedFeedTop and
 * activeFeedTop, community.ts feedTopFor): up to three published lists, in
 * the owner's order, each for good or until a time. Community's first screen
 * (homeFirst.ts) gives them first, as GET /lists does, so the live answer
 * that takes its place moves nothing. A change there is a change here.
 *
 * `config/feedTop`: `{lists: [{id, untilMs}], updatedAtMs, updatedBy}`;
 * `untilMs` null is for good. Only the proxy writes it.
 */

export const FEED_TOP = { collection: "config", doc: "feedTop" } as const;
export const FEED_TOP_MAX = 3;

export interface FeedTopEntry {
  id: string;
  untilMs: number | null;
}

const LIST_ID = /^[A-Za-z0-9]{1,40}$/;

/** The choice as stored, each entry read only when it is well formed. */
export function storedFeedTop(data: Record<string, unknown> | undefined): FeedTopEntry[] {
  const stored: unknown = data?.lists;
  const lists: unknown[] = Array.isArray(stored) ? stored : [];
  const seen = new Set<string>();
  const entries: FeedTopEntry[] = [];
  for (const one of lists) {
    const entry = one as { id?: unknown; untilMs?: unknown } | null;
    if (typeof entry?.id !== "string" || !LIST_ID.test(entry.id) || seen.has(entry.id)) continue;
    seen.add(entry.id);
    entries.push({
      id: entry.id,
      untilMs: typeof entry.untilMs === "number" ? entry.untilMs : null,
    });
  }
  return entries.slice(0, FEED_TOP_MAX);
}

/** The entries in force at [nowMs], in the owner's order. */
export function activeFeedTop(entries: readonly FeedTopEntry[], nowMs: number): FeedTopEntry[] {
  return entries.filter((entry) => entry.untilMs === null || entry.untilMs > nowMs);
}

/** The stored choice; none when it cannot be read, as the proxy has it then. */
export async function readFeedTop(db: Firestore): Promise<FeedTopEntry[]> {
  try {
    const doc = await db.collection(FEED_TOP.collection).doc(FEED_TOP.doc).get();
    return storedFeedTop(doc.data());
  } catch (error) {
    console.warn("Feed top not read", error instanceof Error ? error.message : error);
    return [];
  }
}

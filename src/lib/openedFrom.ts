import type { ListOpenedFrom } from "../api/types";

/*
 * Where a reader opened a list from, carried in the history entry a card's
 * link makes: the list's page says it to the server on its first read
 * (`GET /lists/{id}?from=new|featured`, CONTRACT, The Community tab,
 * 17.12.2026), so staff see how many came from New and from Featured, and
 * draws the card's mark under the title.
 */

/** The history entry's state for a list opened from New or Featured. */
export const openedFromState = (from: ListOpenedFrom): { openedFrom: ListOpenedFrom } => ({
  openedFrom: from,
});

/** Where the list on this history entry was opened from, if a card said so. */
export function openedFromOf(state: unknown): ListOpenedFrom | null {
  if (typeof state !== "object" || state === null) return null;
  const from = (state as { openedFrom?: unknown }).openedFrom;
  return from === "new" || from === "featured" ? from : null;
}

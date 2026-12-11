/** The owner's Notifications pane (CONTRACT, 11.12.2026). */
export const NOTIFICATIONS_PATH = "/admin/notifications";

/** The pane with one person chosen already: "Send a notification" from their page, a list or a report. */
export const notifyPersonPath = (uid: string): string =>
  `${NOTIFICATIONS_PATH}?${new URLSearchParams({ uid }).toString()}`;

const UID = /^[A-Za-z0-9_-]{1,128}$/;

/** The uid a pasted profile link names (`…/u/{uid}`), or null for anything else. */
export function uidOfProfileLink(text: string): string | null {
  const found = /\/u\/([A-Za-z0-9_-]{1,128})(?:[/?#]|$)/.exec(text.trim());
  return found?.[1] ?? null;
}

/** Whether a uid may be sent as one: what the backend takes. */
export const isPushUid = (value: string | null): value is string =>
  value !== null && UID.test(value);

/** The list a pasted link names (`…/l/{id}`), or null for anything else. */
export function listIdOfLink(text: string): string | null {
  const found = /\/l\/([A-Za-z0-9]+)(?:[/?#]|$)/.exec(text.trim());
  return found?.[1] ?? null;
}

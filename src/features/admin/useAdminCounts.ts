import { useEffect, useSyncExternalStore } from "react";
import type { AdminCounts } from "../../api/admin";
import { loadAdminCounts } from "../../lib/api";
import type { Pane } from "./useAdminRole";

type Load = () => Promise<AdminCounts>;

/**
 * A tab shown again or a window focused again asks once: both events come
 * together when someone switches back, and a second question that soon after
 * the first would only repeat its answer.
 */
export const SETTLE_MS = 2_000;

/**
 * What waits for staff, one copy for the whole page (Danylo, 11.12: the badge
 * on the avatar, the menu's Admin row and the admin page's panes say the same
 * number). It is asked for when the page opens, when the tab or the window is
 * back in front, and after every decision staff make here. Never on a timer.
 */
interface Known {
  uid: string | null;
  /** The backend's last answer for this account; null before it, or from a backend without the count. */
  counts: AdminCounts | null;
  answered: boolean;
}

let known: Known = { uid: null, counts: null, answered: false };
let asking: { uid: string; again: boolean } | null = null;
let lastAsked = Number.NEGATIVE_INFINITY;
// The loader the parts showing the count were given; the API's own until then.
let loader: Load | null = null;
let users = 0;
const listeners = new Set<() => void>();

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
const snapshot = () => known;

function settle(uid: string, counts: AdminCounts | null): void {
  if (known.uid !== uid) return;
  // A question that failed keeps the last answer up rather than a stale fallback.
  known = { uid, counts: counts ?? (known.answered ? known.counts : null), answered: true };
  listeners.forEach((listener) => listener());
}

/**
 * Asks the backend, once at a time: a question while one is out joins it, and
 * a decision made meanwhile has one more asked when it is back, since the one
 * out may have been counted before the decision.
 */
function ask(uid: string, fresh: boolean): void {
  if (asking !== null && asking.uid === uid) {
    if (fresh) asking.again = true;
    return;
  }
  if (!fresh && known.answered && Date.now() - lastAsked < SETTLE_MS) return;
  const mine = { uid, again: false };
  asking = mine;
  lastAsked = Date.now();
  void (loader ?? loadAdminCounts)()
    .then(
      (counts) => settle(uid, counts),
      () => settle(uid, null),
    )
    .finally(() => {
      if (asking !== mine) return;
      asking = null;
      if (mine.again && known.uid === uid) ask(uid, true);
    });
}

const onBack = () => {
  if (document.visibilityState !== "visible" || known.uid === null) return;
  ask(known.uid, false);
};

function attach(): () => void {
  users += 1;
  if (users === 1) {
    document.addEventListener("visibilitychange", onBack);
    window.addEventListener("focus", onBack);
  }
  return () => {
    users -= 1;
    if (users === 0) {
      document.removeEventListener("visibilitychange", onBack);
      window.removeEventListener("focus", onBack);
    }
  };
}

/** A report, a proposal, a waiting list or an Update was decided here: every count is asked for again. */
export function noteAdminDecision(): void {
  if (known.uid !== null) ask(known.uid, true);
}

export function resetAdminCountsForTests(): void {
  known = { uid: null, counts: null, answered: false };
  asking = null;
  lastAsked = Number.NEGATIVE_INFINITY;
  loader = null;
  listeners.forEach((listener) => listener());
}

/**
 * The backend's counts for this account, shared by every part that shows
 * them; null for nobody (uid null), before the answer, and from a backend
 * that has no count. Only staff pass a uid: the backend answers nobody else.
 */
export function useAdminQueues(
  uid: string | null,
  load: Load = loadAdminCounts,
): AdminCounts | null {
  const state = useSyncExternalStore(subscribe, snapshot, snapshot);
  useEffect(() => {
    if (uid === null) return;
    loader = load;
    if (known.uid !== uid) {
      known = { uid, counts: null, answered: false };
      asking = null;
      listeners.forEach((listener) => listener());
    }
    // Opened: asked once, however many parts show the count.
    if (!known.answered && asking === null) ask(uid, true);
    return attach();
  }, [uid, load]);
  return uid !== null && state.uid === uid ? state.counts : null;
}

/** Everything that waits, as one number: what the badge and the menu's pill show; the server's own total when it gives one. */
export const totalOf = (counts: AdminCounts): number =>
  counts.total ??
  counts.reports +
    counts.proposals +
    (counts.awaitingApproval ?? 0) +
    (counts.updatesAwaiting ?? 0) +
    (counts.subjectReports ?? 0);

/** What waits in each queue pane of the admin page; the panes that are not a queue have none. */
export function paneCountOf(counts: AdminCounts | null, pane: Pane): number {
  if (counts === null) return 0;
  switch (pane) {
    case "approvals":
      return counts.awaitingApproval ?? 0;
    case "updates":
      return counts.updatesAwaiting ?? 0;
    // Reports about lists, rankings, people and faces share the Reports pane.
    case "reports":
      return counts.reports + (counts.subjectReports ?? 0);
    case "proposals":
      return counts.proposals;
    default:
      return 0;
  }
}

/**
 * How much waits for an admin, for the badge on the avatar and the pill on
 * the menu's Admin row: open reports, proposals, new lists waiting for
 * approval, Updates held for staff and reports about rankings, people and
 * faces. A backend from before the count answers nothing, and then the
 * reports the menu already holds are the count.
 */
export function useAdminCounts(
  uid: string | null,
  reports: number,
  load: Load = loadAdminCounts,
): number {
  const counts = useAdminQueues(uid, load);
  if (uid === null) return 0;
  return counts === null ? reports : totalOf(counts);
}

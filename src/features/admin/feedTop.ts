import { useCallback, useState } from "react";
import type { AdminSections, FeedTop, FeedTopChoice } from "../../api/admin";
import { errorOf, type ApiError } from "../../api/errors";
import { useSession } from "../../app/session";
import { loadAdminSections, loadFeedTop, saveFeedTop } from "../../lib/api";
import { useResource } from "../../lib/useResource";
import { fill, formatLocale, strings } from "../../strings";
import type { SnackbarNotice } from "../../ui/Snackbar";
import { useModerator } from "../moderation/useModerator";

/*
 * The owner's top of the feed (Danylo, 11.12.2026; Designer's brief, section
 * 3; CONTRACT, Feed top): up to three lists first in Community, each for a
 * day, a week, a month or for good. The choice is saved whole, in its order,
 * at every change: there is no draft to lose.
 */

export const DAY_MS = 24 * 60 * 60 * 1000;

/** How long a list stays on top; a week unless the owner says otherwise. */
export type Term = "day" | "week" | "month" | "noEnd";
export const TERMS: readonly Term[] = ["day", "week", "month", "noEnd"];
export const DEFAULT_TERM: Term = "week";

/** The contract's own: 1, 7 and 30 days from now. */
const TERM_DAYS: Record<Exclude<Term, "noEnd">, number> = { day: 1, week: 7, month: 30 };

export const untilOf = (term: Term, nowMs: number): number | null =>
  term === "noEnd" ? null : nowMs + TERM_DAYS[term] * DAY_MS;

export const termLabel = (term: Term): string => strings.feedTop[term];

/** "18 Dec", in the reader's way of writing dates. */
export const shortDate = (millis: number): string =>
  new Intl.DateTimeFormat(formatLocale(), { day: "numeric", month: "short" }).format(millis);

/** "until 18 Dec", or "No end". */
export const untilText = (untilMs: number | null): string =>
  untilMs === null
    ? strings.feedTop.noEnd
    : fill(strings.feedTop.until, { date: shortDate(untilMs) });

/** Whether a choice still holds at [nowMs]: the server dropped it from the feed once its time ended. */
export const inForce = (entry: FeedTopChoice & { active?: boolean }, nowMs: number): boolean =>
  entry.active !== false && (entry.untilMs === null || entry.untilMs > nowMs);

/**
 * What a save sends: the choices in force, in their order. One whose time
 * ended is gone from the feed for good, and its end could not be sent again.
 */
export const keptChoices = (
  entries: readonly (FeedTopChoice & { active?: boolean })[],
  nowMs: number,
): FeedTopChoice[] =>
  entries.filter((entry) => inForce(entry, nowMs)).map(({ id, untilMs }) => ({ id, untilMs }));

/** One entry moved to another place; the others keep their order. */
export function moveEntry<T>(entries: readonly T[], from: number, to: number): T[] {
  const entry = entries[from];
  if (entry === undefined) return [...entries];
  const target = Math.max(0, Math.min(to, entries.length - 1));
  const next = entries.filter((_, at) => at !== from);
  next.splice(target, 0, entry);
  return next;
}

/** What the owner is told when a change is refused. */
export function troubleOf(error: ApiError): string {
  switch (error.kind) {
    case "feedTopFull":
      return strings.feedTop.limit;
    case "notShown":
      return strings.feedTop.notShown;
    case "notYours":
      return strings.feedTop.ownerOnly;
    default:
      return strings.feedTop.saveFailed;
  }
}

export interface FeedTopDeps {
  load: () => Promise<FeedTop>;
  save: (lists: readonly FeedTopChoice[]) => Promise<FeedTop>;
  now: () => number;
}

export const feedTopDeps: FeedTopDeps = { load: loadFeedTop, save: saveFeedTop, now: Date.now };

export type PinOutcome =
  | { kind: "pinned"; untilMs: number | null }
  | { kind: "already" }
  | { kind: "refused"; text: string };

/**
 * "Pin to feed top" from a list's menu: the list joins the end of the top
 * for a week, the brief's default. A fourth is not added: the owner unpins
 * one first, in the Feed top pane.
 */
export async function pinToFeedTop(
  id: string,
  deps: FeedTopDeps = feedTopDeps,
): Promise<PinOutcome> {
  try {
    const top = await deps.load();
    const nowMs = deps.now();
    const kept = keptChoices(top.lists, nowMs);
    if (kept.some((choice) => choice.id === id)) return { kind: "already" };
    if (kept.length >= top.max) return { kind: "refused", text: strings.feedTop.limit };
    const untilMs = untilOf(DEFAULT_TERM, nowMs);
    await deps.save([...kept, { id, untilMs }]);
    return { kind: "pinned", untilMs };
  } catch (reason: unknown) {
    return { kind: "refused", text: troubleOf(errorOf(reason)) };
  }
}

/** The words a pin from a menu ends in. */
export const pinText = (outcome: PinOutcome): string =>
  outcome.kind === "pinned"
    ? outcome.untilMs === null
      ? strings.feedTop.saved
      : fill(strings.feedTop.pinned, { date: shortDate(outcome.untilMs) })
    : outcome.kind === "already"
      ? strings.feedTop.alreadyPinned
      : outcome.text;

/**
 * Whether the person here is the owner, for a menu's owner-only entry. Only
 * staff are asked (the reports' answer already says who is), and the sections
 * answer names the role; anybody else is never asked anything more.
 */
export function useIsOwner(load: () => Promise<AdminSections> = loadAdminSections): boolean {
  const { account } = useSession();
  const moderator = useModerator();
  const uid = account?.kind === "signedIn" ? account.uid : null;
  const key = uid !== null && moderator.status === "yes" ? uid : "";
  const loadFor = useCallback(
    (asked: string): Promise<AdminSections | null> =>
      asked === "" ? Promise.resolve(null) : load(),
    [load],
  );
  const { state } = useResource(key, loadFor);
  return key !== "" && state.status === "ready" && state.value?.role === "owner";
}

export interface PinProps {
  listId: string;
  notify: (notice: SnackbarNotice) => void;
  deps?: FeedTopDeps;
  /** Opens the Feed top pane from the notice; none where the admin is open already. */
  open?: () => void;
}

/** Where Featured is managed now: Community's Top of feed (pages/AdminPage, useAdminRole PANES). */
export const FEED_TOP_PANE_PATH = "/admin/community";

/**
 * Pins a list to the feed's top for a week and says how it went, with a way
 * into the Feed top pane, where its term and place are changed.
 */
export function usePinToTop({ listId, notify, deps = feedTopDeps, open }: PinProps) {
  const [busy, setBusy] = useState(false);
  const pin = () => {
    if (busy) return;
    setBusy(true);
    void pinToFeedTop(listId, deps).then((outcome) => {
      setBusy(false);
      const settled = outcome.kind !== "refused" || outcome.text === strings.feedTop.limit;
      notify({
        text: pinText(outcome),
        ...(open !== undefined && settled
          ? { action: { text: strings.admin.community.openCommunity, onClick: open } }
          : {}),
      });
    });
  };
  return { pin, busy };
}

/** A list's id in a pasted link: `…/l/{id}`, the site's address of a list. */
export const linkedListId = (text: string): string | null =>
  /\/l\/([A-Za-z0-9]{1,40})(?:[/?#]|$)/.exec(text.trim())?.[1] ?? null;

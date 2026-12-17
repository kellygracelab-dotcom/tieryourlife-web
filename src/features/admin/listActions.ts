import { useCallback, useState } from "react";
import type { FeedTop, FeedTopChoice } from "../../api/admin";
import { NO_MARKS, type MarkChange, type Marks, type StaffListRow } from "../../api/communityAdmin";
import { errorOf, type ApiError } from "../../api/errors";
import { loadFeedTop, saveFeedTop, saveListMarks } from "../../lib/api";
import { isEditorial } from "../../lib/editorial";
import { fill, strings } from "../../strings";
import type { SnackbarNotice } from "../../ui/Snackbar";
import { DAY_MS, keptChoices, shortDate } from "./feedTop";

/*
 * One list menu for the admin's Community tab, its List stats and the Lists
 * pane (Designer's BRIEF v2, 17.12.2026, section 5; CONTRACT, The Community
 * tab): Remove from New, Keep off the home page, Make it a Staff pick, Pin to
 * top and Open the list. Every action applies at once, and its notice offers
 * Undo for five seconds; there is no Publish.
 */

const words = () => strings.admin.community;

/** How long the Undo stays (BRIEF v2, Rules). */
export const UNDO_MS = 5000;

/** Pin to top makes a list Featured for a week (BRIEF v2, section 2). */
export const PIN_DAYS = 7;

/** The menu's three switches. */
export type MarkSwitch = "new" | "home" | "pick";

/** What a switch sends, and what sends it back as it was. */
export function switchChange(
  marks: Marks,
  which: MarkSwitch,
): { change: MarkChange; undo: MarkChange } {
  switch (which) {
    case "new":
      return { change: { offNew: !marks.offNew }, undo: { offNew: marks.offNew } };
    case "home":
      // Keeping a list off the home page takes its Staff pick away: Undo gives it back.
      return {
        change: { offHome: !marks.offHome },
        undo: marks.staffPick
          ? { offHome: marks.offHome, staffPick: true }
          : { offHome: marks.offHome },
      };
    case "pick":
      return { change: { staffPick: !marks.staffPick }, undo: { staffPick: marks.staffPick } };
  }
}

/** The notice after a switch: what the list is now. */
export function switchedText(before: Marks, which: MarkSwitch, title: string): string {
  const text =
    which === "new"
      ? before.offNew
        ? words().putBackInNewDone
        : words().removedFromNew
      : which === "home"
        ? before.offHome
          ? words().shownOnHome
          : words().keptOffHome
        : before.staffPick
          ? words().removedStaffPick
          : words().madeStaffPick;
  return fill(text, { title });
}

/** Why a mark or a pin was refused, in the admin's words. */
export function refusalText(error: ApiError): string {
  switch (error.kind) {
    case "offHome":
      return words().offHomeRefused;
    case "houseList":
      return words().houseRefused;
    case "feedTopFull":
      return words().featuredFull;
    case "notShown":
      return words().notShown;
    case "notYours":
      return words().featuredOwnerOnly;
    default:
      return words().markFailed;
  }
}

/** A list the menu acts on: its id and title, and whether it is the house's. */
export interface MenuList {
  id: string;
  title: string;
  /** A house list has no Staff pick item at all (BRIEF v2, section 5). */
  house: boolean;
}

/**
 * Whether a summary is the house's, when no marks say so: a house list comes
 * anonymous, with no author at all (QA 17.12, D2), or under the house's uid.
 */
export const houseOf = (
  list: { authorUid?: string | null; anonymous?: boolean } | null | undefined,
): boolean => list != null && isEditorial(list);

export interface ListActionsDeps {
  saveMarks: (id: string, change: MarkChange) => Promise<StaffListRow>;
  loadFeedTop: () => Promise<FeedTop>;
  saveFeedTop: (lists: readonly FeedTopChoice[]) => Promise<FeedTop>;
  now: () => number;
}

export const listActionsDeps: ListActionsDeps = {
  saveMarks: saveListMarks,
  loadFeedTop,
  saveFeedTop,
  now: Date.now,
};

export interface ListActions {
  /** The marks known for a list: those it came with, or those an action left. */
  marksOf: (id: string, fallback?: Partial<Marks> | null) => Marks;
  /**
   * A list's place in Popular: the one the last mark's answer gave, else the one
   * read with the list. Keep off the home page hides it, Undo or Show on the
   * home page gives it back at once (Proxy #271, QA 17.12 B1).
   */
  placeOf: (id: string, read: number | null) => number | null;
  /** Marks read with a list (feed-top rows, admin lists, kept-out chips), kept for its menu. */
  remember: (rows: readonly { id: string; marks: Partial<Marks> }[]) => void;
  /**
   * Turn a switch from the marks the menu shows: the item's words and what it
   * sends come from the same marks, so a list marked before the page loaded is
   * switched back, not marked again (QA 17.12, D3).
   */
  flip: (list: MenuList, which: MarkSwitch, shown: Marks) => void;
  /** Pin to top: Featured for a week, at the end of the owner's choice. */
  pin: (list: MenuList) => void;
  busy: ReadonlySet<string>;
}

/**
 * The list menu's actions, sharing one record of marks so a list's menu says
 * what was done to it anywhere on the page. `onMarks` hears every list whose
 * marks changed, `onFeedTop` every new Featured choice: the preview redraws
 * from them at once.
 */
export function useListActions({
  notify,
  deps = listActionsDeps,
  onMarks,
  onFeedTop,
}: {
  notify: (notice: SnackbarNotice) => void;
  deps?: ListActionsDeps;
  onMarks?: (row: StaffListRow) => void;
  onFeedTop?: (top: FeedTop) => void;
}): ListActions {
  const [known, setKnown] = useState<Readonly<Record<string, Marks>>>({});
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const [places, setPlaces] = useState<Readonly<Record<string, number | null>>>({});
  const placeOf = useCallback(
    (id: string, read: number | null): number | null => (id in places ? places[id]! : read),
    [places],
  );
  // An Undo sends the change it was made with, so nothing here waits on a newer record.
  const marksOf = useCallback(
    (id: string, fallback?: Partial<Marks> | null): Marks =>
      known[id] ?? { ...NO_MARKS, ...(fallback ?? {}) },
    [known],
  );

  const remember = useCallback((rows: readonly { id: string; marks: Partial<Marks> }[]) => {
    if (rows.length === 0) return;
    setKnown((before) => {
      const next = { ...before };
      for (const row of rows) next[row.id] = { ...NO_MARKS, ...row.marks };
      return next;
    });
  }, []);

  const hold = (id: string, on: boolean) =>
    setBusy((before) => {
      const next = new Set(before);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  const send = (id: string, change: MarkChange): Promise<StaffListRow> => {
    hold(id, true);
    return deps.saveMarks(id, change).then(
      (row) => {
        hold(id, false);
        setKnown((before) => ({ ...before, [id]: row }));
        setPlaces((before) => ({ ...before, [id]: row.popularPlace }));
        onMarks?.(row);
        return row;
      },
      (reason: unknown) => {
        hold(id, false);
        throw reason;
      },
    );
  };

  const refused = (reason: unknown) => notify({ text: refusalText(errorOf(reason)) });

  const flip = (list: MenuList, which: MarkSwitch, shown: Marks) => {
    if (busy.has(list.id)) return;
    const before = known[list.id] ?? shown;
    const { change, undo } = switchChange(before, which);
    send(list.id, change).then(
      () =>
        notify({
          text: switchedText(before, which, list.title),
          ms: UNDO_MS,
          action: {
            text: words().undo,
            onClick: () =>
              void send(list.id, undo).then(() => notify({ text: words().undone }), refused),
          },
        }),
      refused,
    );
  };

  /** The Featured choice without [id], in its order. */
  const unpin = async (id: string): Promise<void> => {
    const top = await deps.loadFeedTop();
    const kept = keptChoices(top.lists, deps.now()).filter((choice) => choice.id !== id);
    // Saved first: an absent onFeedTop?.() would skip its argument, the save with it.
    const saved = await deps.saveFeedTop(kept);
    onFeedTop?.(saved);
  };

  const pin = (list: MenuList) => {
    if (busy.has(list.id)) return;
    hold(list.id, true);
    void (async () => {
      try {
        const top = await deps.loadFeedTop();
        const nowMs = deps.now();
        const kept = keptChoices(top.lists, nowMs);
        if (kept.some((choice) => choice.id === list.id)) {
          notify({ text: words().alreadyFeatured });
          return;
        }
        if (kept.length >= top.max) {
          notify({ text: words().featuredFull });
          return;
        }
        const untilMs = nowMs + PIN_DAYS * DAY_MS;
        const saved = await deps.saveFeedTop([...kept, { id: list.id, untilMs }]);
        onFeedTop?.(saved);
        notify({
          text: fill(words().pinned, { title: list.title, date: shortDate(untilMs) }),
          ms: UNDO_MS,
          action: {
            text: words().undo,
            onClick: () =>
              void unpin(list.id).then(() => notify({ text: words().undone }), refused),
          },
        });
      } catch (reason: unknown) {
        refused(reason);
      } finally {
        hold(list.id, false);
      }
    })();
  };

  return { marksOf, placeOf, remember, flip, pin, busy };
}

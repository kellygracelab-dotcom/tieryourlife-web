import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { ReportReason, ReportRequest, SubjectTarget } from "../../api/community";
import { errorOf } from "../../api/errors";
import { givenAuthorName } from "../../api/types";
import { isEditorial } from "../../lib/editorial";
import { fill, strings } from "../../strings";
import { sayOnTheSite } from "../../ui/siteNotice";
import type { SnackbarNotice } from "../../ui/Snackbar";
import { isAuthorHidden, isListHidden } from "./hidden";
import { ReportDialog, type ReportState, type ReportWords } from "./ReportDialog";
import { useHidden } from "./useHidden";
import { noticeOf } from "../../ui/unchecked";

export type Report = (listId: string, request: ReportRequest) => Promise<void>;
/** Sends a report about a person or a thing of theirs (`POST /lists/report`). */
export type ReportSubject = (target: SubjectTarget, request: ReportRequest) => Promise<void>;

/** What hiding or reporting a list takes of it. */
export interface Reportable {
  id: string;
  title: string;
  authorUid: string;
  authorName: string;
  /** The backend's "Anonymous" stands for a name never given (types.ts givenAuthorName). */
  authorNameMissing?: boolean;
  anonymous?: boolean;
}

/**
 * A person or a thing of theirs, reported to staff (CONTRACT, Reports
 * addressed to a person or a thing of theirs, 03.12.2026): nothing is hidden
 * by the report itself, staff decide.
 */
export interface ReportableSubject {
  target: SubjectTarget;
  /** Whose it is, as the place shows them; null for somebody with no name. */
  name: string | null;
}

interface ReportingDeps {
  report: Report;
  /** Needed only where a person or a thing of theirs can be reported. */
  reportSubject?: ReportSubject;
  /** Says that a report did not go through, where the place says things. */
  notify: (notice: SnackbarNotice) => void;
  /** The receipt was closed, or the author hidden from it: a list's own page leaves then, as the app's does. */
  onDone?: () => void;
}

/** What a report takes out of sight that was in sight before it. */
interface Hides {
  list: boolean;
  author: boolean;
}

type What = { kind: "list"; list: Reportable } | { kind: "subject"; subject: ReportableSubject };

interface Current {
  what: What;
  /** What the form's note begins with: the card whose words are reported. */
  note?: string | undefined;
  state: ReportState;
}

/** Who may be hidden along with it, by uid and name; nobody for a list with no author. */
function authorOf(what: What): { uid: string; name: string } | null {
  if (what.kind === "subject") {
    const { subject } = what;
    const { target, name } = subject;
    return name === null || target.kind === "link" ? null : { uid: target.uid, name };
  }
  const { list } = what;
  // An editorial list has no author to hide, and a snapshot without the uid nobody to hide by.
  return isEditorial(list) || list.authorUid === ""
    ? null
    : { uid: list.authorUid, name: givenAuthorName(list).trim() || strings.profile.someone };
}

/** The dialog's words for what is reported; a list's are the dialog's own. */
function wordsOf(what: What): ReportWords | undefined {
  if (what.kind === "list") return undefined;
  const { target } = what.subject;
  const name = what.subject.name ?? strings.profile.someone;
  return {
    title:
      target.kind === "author"
        ? fill(strings.report.titlePerson, { name })
        : target.kind === "avatar"
          ? fill(strings.report.titlePhoto, { name })
          : strings.report.titleRanking,
    body: strings.report.subjectBody,
    byHand: strings.report.subjectByHand,
    sentTitle: strings.report.subjectSentTitle,
    sentBody: strings.report.subjectSentBody,
  };
}

const sameWhat = (a: What, b: What): boolean =>
  a.kind === "list"
    ? b.kind === "list" && a.list.id === b.list.id
    : b.kind === "subject" && JSON.stringify(a.subject.target) === JSON.stringify(b.subject.target);

export interface Reporting {
  /** The form's note begins with `note`, when given. */
  start: (list: Reportable, note?: string) => void;
  /** Reports a ranking, a person or their face; needs `reportSubject`. */
  startSubject: (subject: ReportableSubject) => void;
  /** The report dialog, wherever the place mounts it; nothing while no report is under way. */
  dialog: ReactNode;
  /** Says a late answer where the reader is: in the place while it is there, else on the site. */
  tell: (notice: SnackbarNotice) => void;
}

/**
 * Reporting a list, the same from its page as from a card, as the app's
 * CommunityListViewModel.report does it, and a ranking, a person or their
 * face the same way. A guest reports too: the proxy takes the report from the
 * guest's anonymous account, so nobody is asked to sign in. A list is hidden
 * here the moment the report goes, and the author too when that was ticked;
 * the form waits, its Report busy, and turns into the receipt only once the
 * server took the report (audit WB11). Should it not go through, what it hid
 * comes back, so it can be reported again, and the place says so; no receipt
 * was shown. A list hidden before the report stays hidden. Once the reader has
 * left the place, the site says it instead, on whatever page the reader is on
 * now.
 */
export function useReporting({ report, reportSubject, notify, onDone }: ReportingDeps): Reporting {
  const { hidden, hideList, showList, hideAuthor, showAuthor } = useHidden();
  const [current, setCurrent] = useState<Current | null>(null);
  // The receipt's Done took the reader away: the place, and its snackbar, are gone.
  const left = useRef(false);
  // The place itself is gone: the reader went elsewhere before the answer came.
  const gone = useRef(false);
  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
    };
  }, []);
  const tell = useCallback(
    (notice: SnackbarNotice) => (gone.current ? sayOnTheSite(notice) : notify(notice)),
    [notify],
  );

  const open = useCallback((what: What, note?: string) => {
    left.current = false;
    setCurrent({ what, note, state: "open" });
  }, []);
  const start = useCallback(
    (list: Reportable, note?: string) => open({ kind: "list", list }, note),
    [open],
  );
  const startSubject = useCallback(
    (subject: ReportableSubject) => open({ kind: "subject", subject }),
    [open],
  );
  const close = useCallback(() => setCurrent(null), []);

  /**
   * Hides what the report hides and sends it. Only what this report hid comes
   * back when it fails: a list or an author hidden before it stays hidden.
   */
  const file = (what: What, request: ReportRequest, hides: Hides) => {
    const author = authorOf(what);
    if (what.kind === "list" && hides.list) hideList({ id: what.list.id, title: what.list.title });
    if (author !== null && hides.author) hideAuthor(author);
    const sent =
      what.kind === "list"
        ? report(what.list.id, request)
        : reportSubject === undefined
          ? Promise.reject(new Error("No way to report a person here."))
          : reportSubject(what.subject.target, request);
    const asked = (now: Current | null) => now !== null && sameWhat(now.what, what);
    sent.then(
      // The receipt only now: the server has the report.
      () =>
        setCurrent((now) =>
          asked(now) && now?.state === "sending" ? { what, state: "sent" } : now,
        ),
      (reason: unknown) => {
        if (what.kind === "list" && hides.list) showList(what.list.id);
        if (author !== null && hides.author) showAuthor(author.uid);
        // The form that waited for the answer goes; the place says what happened.
        setCurrent((now) => (asked(now) && now?.state === "sending" ? null : now));
        const elsewhere = left.current || gone.current;
        const say = elsewhere ? sayOnTheSite : notify;
        const error = errorOf(reason);
        // A moderator reporting staff: only the owner may. Sending it again would not help.
        if (error.kind === "targetIsModerator") {
          say({
            text: what.kind === "list" ? strings.report.staffList : strings.report.staffSubject,
          });
          return;
        }
        // The day's new reports are used up (since 19.11.2026): sending it again now would not help.
        if (error.kind === "tooManyRequests" && error.code === "REPORT_DAILY_LIMIT") {
          say({ text: strings.report.dailyLimit });
          return;
        }
        // The ranking was withdrawn, the face changed, the person has nothing up any more.
        if (what.kind === "subject" && error.kind === "notFound") {
          say({ text: strings.report.subjectGone });
          return;
        }
        if (elsewhere) {
          // Wherever the reader is now: Try again sends the same report again.
          sayOnTheSite(
            noticeOf(error, {
              text: strings.report.failed,
              action: { text: strings.feed.tryAgain, onClick: () => file(what, request, hides) },
            }),
          );
        } else {
          notify(
            noticeOf(error, {
              text: strings.report.failed,
              action: {
                text: strings.feed.tryAgain,
                onClick: () => open(what, request.note ?? undefined),
              },
            }),
          );
        }
      },
    );
  };

  if (current === null) return { start, startSubject, dialog: null, tell };
  const { what } = current;
  const author = authorOf(what);

  const send = (reason: ReportReason, note: string | null, alsoAuthor: boolean) => {
    setCurrent({ ...current, state: "sending" });
    file(
      what,
      { reason, note },
      {
        list: what.kind === "list" && !isListHidden(hidden, what.list.id),
        author: alsoAuthor && author !== null && !isAuthorHidden(hidden, author.uid),
      },
    );
  };

  const done = () => {
    if (onDone !== undefined) left.current = true;
    close();
    onDone?.();
  };

  // A list's page leaves after its receipt; a ranking or a person reported there does not.
  const finish = what.kind === "list" ? done : close;
  const dialog = (
    <ReportDialog
      state={current.state}
      words={wordsOf(what)}
      note={current.note}
      authorName={author?.name ?? null}
      send={send}
      onHideAuthor={() => {
        if (author !== null) hideAuthor(author);
        finish();
      }}
      // While the report is on its way the form waits for the answer: it cannot be undone now.
      onClose={
        current.state === "sent" ? finish : current.state === "sending" ? () => undefined : close
      }
    />
  );
  return { start, startSubject, dialog, tell };
}

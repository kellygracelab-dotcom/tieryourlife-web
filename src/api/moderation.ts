import type { ApiClient } from "./client";
import { REPORT_REASONS, type ReportReason, type StaffTarget } from "./community";

/** How long a ban can be, in the moderator's words; null bans nobody. */
export const BAN_LENGTHS = ["week", "month", "three_months", "six_months", "forever"] as const;
export type BanLength = (typeof BAN_LENGTHS)[number];

/** One list in the queue, with everything said about it. Newest first. */
export interface QueuedList {
  listId: string;
  listTitle: string;
  authorName: string;
  authorUid: string | null;
  authorPhotoUrl: string | null;
  /**
   * Published without a name. The proxy then leaves the author out for a
   * moderator; the owner may still get the name, as in the list of lists.
   */
  anonymous?: boolean;
  coverImageUrl: string | null;
  reasons: ReportReason[];
  notes: string[];
  reportCount: number;
  newestAtMs: number;
  /** Out of the feed while it waits to be looked at. */
  hidden: boolean;
  /** Looked at once and kept, so later complaints no longer hide it. */
  reviewed: boolean;
  /** How many cards show their author's words; the words are read apart (listNotes.ts). */
  noteCards?: number;
}

/**
 * One person or thing of theirs in the queue (CONTRACT, since 03.12.2026):
 * a ranking, an author or the face they are shown with, with everything said
 * about it. `target` goes back to the server exactly as it came.
 */
export interface QueuedSubject {
  kind: StaffTarget["kind"];
  target: StaffTarget;
  /** The list a ranking is of; null for a person or a face. */
  listId: string | null;
  uid: string;
  /** As the reporters saw it; may be empty. */
  name: string;
  /** For a face, the face complained about. */
  photoUrl: string | null;
  reasons: ReportReason[];
  notes: string[];
  reportCount: number;
  newestAtMs: number;
  /** A ranking withdrawn since it was reported. */
  gone: boolean;
  /** The shared link whose cards were reported (since 26.12.2026): /r/{linkCode} shows them. */
  linkCode?: string;
}

export interface ReportsQueue {
  reports: QueuedList[];
  /** Absent from a backend older than 03.12.2026. */
  subjects?: QueuedSubject[];
}

const SUBJECT_KINDS: readonly string[] = ["ranking", "author", "avatar"];

const text = (value: unknown): string | null => (typeof value === "string" ? value : null);

/** The target as the server gave it, when it is one this site knows how to send back. */
function targetOf(value: unknown): StaffTarget | null {
  if (typeof value !== "object" || value === null) return null;
  const raw = value as Record<string, unknown>;
  const uid = text(raw.uid);
  if (uid === null || uid === "") return null;
  if (raw.kind === "author" || raw.kind === "avatar") return { ...raw, kind: raw.kind, uid };
  const listId = text(raw.listId);
  if (raw.kind === "ranking" && listId !== null && listId !== "") {
    return { ...raw, kind: "ranking", listId, uid };
  }
  return null;
}

/** The rows the site can show and settle; anything else from a newer server is left out. */
export function subjectsOf(value: unknown): QueuedSubject[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((row: unknown): QueuedSubject[] => {
    if (typeof row !== "object" || row === null) return [];
    const raw = row as Record<string, unknown>;
    const target = targetOf(raw.target);
    if (target === null || typeof raw.kind !== "string" || !SUBJECT_KINDS.includes(raw.kind)) {
      return [];
    }
    const strings = (list: unknown) =>
      Array.isArray(list) ? list.filter((one): one is string => typeof one === "string") : [];
    return [
      {
        kind: target.kind,
        target,
        listId: text(raw.listId),
        uid: text(raw.uid) ?? target.uid,
        name: text(raw.name) ?? "",
        photoUrl: text(raw.photoUrl),
        reasons: strings(raw.reasons).filter((reason): reason is ReportReason =>
          (REPORT_REASONS as readonly string[]).includes(reason),
        ),
        notes: strings(raw.notes),
        reportCount: typeof raw.reportCount === "number" ? raw.reportCount : 0,
        newestAtMs: typeof raw.newestAtMs === "number" ? raw.newestAtMs : 0,
        gone: raw.gone === true,
        ...(text(raw.linkCode) ? { linkCode: text(raw.linkCode)! } : {}),
      },
    ];
  });
}

/** The queue; 403 NOT_YOURS for anyone but the moderator. */
export async function loadReports(client: ApiClient): Promise<ReportsQueue> {
  const body = await client.request<{ reports: QueuedList[]; subjects?: unknown }>(
    "GET",
    "/lists/reports",
  );
  return { reports: body.reports, subjects: subjectsOf(body.subjects) };
}

export type SubjectDecision = "dismiss" | "takedown";

/**
 * Staff's decision on a person or a thing of theirs: dismiss drops its
 * reports; takedown withdraws a ranking or removes a face, and bans when
 * asked. A person is taken down by a ban only, so their takedown needs one.
 */
export function settleSubject(
  client: ApiClient,
  target: StaffTarget,
  decision: SubjectDecision,
  ban: BanLength | null = null,
): Promise<void> {
  if (decision === "takedown" && target.kind === "author" && ban === null) {
    return Promise.reject(new Error("A person is taken down by a ban: choose its length."));
  }
  const body =
    decision === "takedown" && ban !== null ? { target, decision, ban } : { target, decision };
  return client.request<void>("POST", "/lists/report/settle", { body });
}

/** Takes the list down for good and, when asked, bans its author. */
export function takeDownList(client: ApiClient, id: string, ban: BanLength | null): Promise<void> {
  return client.request<void>("POST", `/lists/${encodeURIComponent(id)}/takedown`, {
    body: { ban },
  });
}

/** Leaves the list up; its complaints are answered and no longer hide it. */
export function leaveListUp(client: ApiClient, id: string): Promise<void> {
  return client.request<void>("POST", `/lists/${encodeURIComponent(id)}/dismiss`);
}

import type { ApiClient } from "./client";
import { summaryOf } from "./lists";
import type { ListSummary } from "./types";

/*
 * The admin's Community tab (CONTRACT, The Community tab: New, the home page,
 * Staff pick, Popular and list statistics; Proxy #264, 17.12.2026): the marks
 * staff put on a list, the lists kept out of New, the figures of each list
 * and a quick look at section and topic pictures. Every route is staff only.
 */

/** What staff decided about one list, as the list menu shows it. */
export interface Marks {
  /** «Remove from New»: everywhere else as before. */
  offNew: boolean;
  /** «Keep off the home page»: not in New, Featured or the general feed. */
  offHome: boolean;
  /** «Staff pick»: a person's list only, never while kept off the home page. */
  staffPick: boolean;
  /** Marketing's shelf of a house list, shown and never edited here. */
  houseShelf: number | null;
  /** A house list: no Staff pick for it. */
  house: boolean;
  popularScore: number | null;
  popularPlace: number | null;
}

export const NO_MARKS: Marks = {
  offNew: false,
  offHome: false,
  staffPick: false,
  houseShelf: null,
  house: false,
  popularScore: null,
  popularPlace: null,
};

/** One list as staff see it: its card (null once withdrawn), its marks and its score. */
export interface StaffListRow extends Marks {
  id: string;
  title: string;
  withdrawn: boolean;
  list: ListSummary | null;
  publishedAt: number | null;
  underReview?: boolean;
  awaitingApproval?: boolean;
}

/** Only what is sent changes; `houseShelf` is the owner's alone and never sent from here. */
export type MarkChange = Partial<Pick<Marks, "offNew" | "offHome" | "staffPick">>;

const bool = (value: unknown): boolean => value === true;
const count = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) ? value : null;

/** The marks of an answer, read with care: anything missing is off. */
export function marksOf(raw: unknown): Marks {
  const sent = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  return {
    offNew: bool(sent.offNew),
    offHome: bool(sent.offHome),
    staffPick: bool(sent.staffPick),
    houseShelf: count(sent.houseShelf),
    house: bool(sent.house),
    popularScore: count(sent.popularScore),
    popularPlace: count(sent.popularPlace),
  };
}

export function staffRowOf(raw: unknown): StaffListRow {
  const sent = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  const list =
    typeof sent.list === "object" && sent.list !== null
      ? summaryOf(sent.list as ListSummary)
      : null;
  return {
    ...marksOf(sent),
    id: String(sent.id ?? ""),
    title: typeof sent.title === "string" ? sent.title : (list?.title ?? ""),
    withdrawn: bool(sent.withdrawn),
    list,
    publishedAt: count(sent.publishedAt),
    ...(sent.underReview === true ? { underReview: true } : {}),
    ...(sent.awaitingApproval === true ? { awaitingApproval: true } : {}),
  };
}

/**
 * PUT /lists/admin/marks/{id}: answers the list's row with its marks now.
 * 409 HOUSE_LIST (a Staff pick on a house list), 409 OFF_HOME (a Staff pick
 * on a list kept off the home page), 404 NOT_FOUND.
 */
export async function saveMarks(
  client: ApiClient,
  id: string,
  change: MarkChange,
): Promise<StaffListRow> {
  return staffRowOf(
    await client.request<unknown>("PUT", `/lists/admin/marks/${encodeURIComponent(id)}`, {
      body: change,
    }),
  );
}

/** GET /lists/admin/kept-out: the lists out of New or off the home page, by title. */
export async function loadKeptOut(client: ApiClient): Promise<StaffListRow[]> {
  const answer = await client.request<{ lists?: unknown[] }>("GET", "/lists/admin/kept-out");
  return (answer.lists ?? []).map(staffRowOf);
}

/** The periods of List stats; `custom` is two dates. */
export const STATS_PERIODS = ["7", "30", "90", "all", "custom"] as const;
export type StatsPeriod = (typeof STATS_PERIODS)[number];

export type StatsWho = "all" | "people" | "house";
export const STATS_MARKS = ["staffPick", "offNew", "offHome", "shelf", "new", "featured"] as const;
export type StatsMark = (typeof STATS_MARKS)[number];
export const STATS_SORTS = [
  "opened",
  "took",
  "rankings",
  "share",
  "score",
  "change",
  "published",
  "title",
] as const;
export type StatsSort = (typeof STATS_SORTS)[number];

/** Which days: one of the server's periods, or two dates (YYYY-MM-DD, UTC). */
export type StatsWindow = { period: Exclude<StatsPeriod, "custom"> } | { from: string; to: string };

export interface ListStatsQuery {
  window: StatsWindow;
  who?: StatsWho;
  section?: string | null;
  mark?: StatsMark | null;
  sort?: StatsSort;
  order?: "desc" | "asc";
  offset?: number;
  limit?: number;
}

/** A list's figures for the period, against the same days before. */
export interface Figures {
  opened: number;
  took: number;
  rankings: number;
  /** (took + rankings) / opened, null under 20 openings: a dash. */
  share: number | null;
  fromNew: number;
  fromFeatured: number;
  previous: {
    opened: number;
    took: number;
    rankings: number;
    share: number | null;
    place: number | null;
  } | null;
  /** Places up are positive; "new" when it had none before; null when not counted. */
  placeChange: number | "new" | null;
}

export type StatsRow = StaffListRow & Figures & { inNew: boolean; featured: boolean };

export interface StatsSummary {
  publishedByPeople: number;
  passedIntoNew: number;
  authors: number;
  openedPeople: number;
  openedHouse: number;
  listsTaken: number;
  lists: number;
  openedFromNew: number;
  openedFromFeatured: number;
}

export interface Days {
  from: string | null;
  to: string;
  todayIsPartial?: boolean;
}

export interface ListStats {
  period: Days;
  previous: Days | null;
  summary: StatsSummary;
  previousSummary: StatsSummary | null;
  total: number;
  lists: StatsRow[];
  nextOffset: number | null;
}

const num = (value: unknown): number => count(value) ?? 0;

function figuresOf(raw: Record<string, unknown>): Figures {
  const previous =
    typeof raw.previous === "object" && raw.previous !== null
      ? (raw.previous as Record<string, unknown>)
      : null;
  return {
    opened: num(raw.opened),
    took: num(raw.took),
    rankings: num(raw.rankings),
    share: count(raw.share),
    fromNew: num(raw.fromNew),
    fromFeatured: num(raw.fromFeatured),
    previous:
      previous === null
        ? null
        : {
            opened: num(previous.opened),
            took: num(previous.took),
            rankings: num(previous.rankings),
            share: count(previous.share),
            place: count(previous.place),
          },
    placeChange:
      raw.placeChange === "new"
        ? "new"
        : typeof raw.placeChange === "number"
          ? raw.placeChange
          : null,
  };
}

function summaryFiguresOf(raw: unknown): StatsSummary {
  const sent = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  return {
    publishedByPeople: num(sent.publishedByPeople),
    passedIntoNew: num(sent.passedIntoNew),
    authors: num(sent.authors),
    openedPeople: num(sent.openedPeople),
    openedHouse: num(sent.openedHouse),
    listsTaken: num(sent.listsTaken),
    lists: num(sent.lists),
    openedFromNew: num(sent.openedFromNew),
    openedFromFeatured: num(sent.openedFromFeatured),
  };
}

const daysOf = (raw: unknown): Days | null => {
  if (typeof raw !== "object" || raw === null) return null;
  const sent = raw as Record<string, unknown>;
  if (typeof sent.to !== "string") return null;
  return {
    from: typeof sent.from === "string" ? sent.from : null,
    to: sent.to,
    ...(sent.todayIsPartial === true ? { todayIsPartial: true } : {}),
  };
};

const windowQuery = (window: StatsWindow): Record<string, string> =>
  "period" in window ? { period: window.period } : { from: window.from, to: window.to };

/** GET /lists/admin/list-stats: the table, its five numbers and the period before. */
export async function loadListStats(client: ApiClient, query: ListStatsQuery): Promise<ListStats> {
  const answer = await client.request<Record<string, unknown>>("GET", "/lists/admin/list-stats", {
    query: {
      ...windowQuery(query.window),
      ...(query.who === undefined || query.who === "all" ? {} : { who: query.who }),
      ...(query.section ? { section: query.section } : {}),
      ...(query.mark ? { mark: query.mark } : {}),
      sort: query.sort ?? "opened",
      order: query.order ?? "desc",
      ...(query.offset ? { offset: String(query.offset) } : {}),
      ...(query.limit === undefined ? {} : { limit: String(query.limit) }),
    },
  });
  const rows = Array.isArray(answer.lists) ? (answer.lists as Record<string, unknown>[]) : [];
  return {
    period: daysOf(answer.period) ?? { from: null, to: "" },
    previous: daysOf(answer.previous),
    summary: summaryFiguresOf(answer.summary),
    previousSummary:
      answer.previousSummary === null || answer.previousSummary === undefined
        ? null
        : summaryFiguresOf(answer.previousSummary),
    total: num(answer.total),
    lists: rows.map((row) => ({
      ...staffRowOf(row),
      ...figuresOf(row),
      inNew: row.inNew === true,
      featured: row.featured === true,
    })),
    nextOffset: count(answer.nextOffset),
  };
}

/** One day of a list's chart. */
export interface StatsDay {
  day: string;
  opened: number;
  took: number;
  rankings: number;
  fromNew: number;
  fromFeatured: number;
  inNew: boolean;
  featured: boolean;
  place: number | null;
  estimated?: boolean;
}

export type OneListStats = StaffListRow &
  Figures & { period: Days; previousPeriod: Days | null; days: StatsDay[] };

/** GET /lists/admin/list-stats/{id}: the page of one list, with its last 90 days, oldest first. */
export async function loadOneListStats(
  client: ApiClient,
  id: string,
  window: StatsWindow,
): Promise<OneListStats> {
  const answer = await client.request<Record<string, unknown>>(
    "GET",
    `/lists/admin/list-stats/${encodeURIComponent(id)}`,
    { query: windowQuery(window) },
  );
  const days = Array.isArray(answer.days) ? (answer.days as Record<string, unknown>[]) : [];
  return {
    ...staffRowOf(answer),
    ...figuresOf(answer),
    period: daysOf(answer.period) ?? { from: null, to: "" },
    previousPeriod: daysOf(answer.previousPeriod),
    days: days.map((day) => ({
      day: String(day.day ?? ""),
      opened: num(day.opened),
      took: num(day.took),
      rankings: num(day.rankings),
      fromNew: num(day.fromNew),
      fromFeatured: num(day.fromFeatured),
      inNew: day.inNew === true,
      featured: day.featured === true,
      place: count(day.place),
      ...(day.estimated === true ? { estimated: true } : {}),
    })),
  };
}

/** How a section's or topic's picture looks: narrower than 1200 px, or dark. */
export interface PictureLook {
  width: number;
  height: number;
  luminance: number;
  dim: boolean;
  narrow: boolean;
  ok: boolean;
}

/** The most addresses one check takes. */
export const PICTURE_CHECKS_MAX = 60;

/**
 * POST /lists/admin/picture-checks: each address's look, in the order asked;
 * null for a picture not the service's own or not readable.
 */
export async function checkPictures(
  client: ApiClient,
  urls: readonly string[],
): Promise<Map<string, PictureLook | null>> {
  const looks = new Map<string, PictureLook | null>();
  for (let start = 0; start < urls.length; start += PICTURE_CHECKS_MAX) {
    const part = urls.slice(start, start + PICTURE_CHECKS_MAX);
    const answer = await client.request<{ checks?: { url?: unknown; check?: unknown }[] }>(
      "POST",
      "/lists/admin/picture-checks",
      { body: { urls: part } },
    );
    for (const one of answer.checks ?? []) {
      if (typeof one.url !== "string") continue;
      const check = one.check as Record<string, unknown> | null | undefined;
      looks.set(
        one.url,
        check === null || check === undefined || typeof check !== "object"
          ? null
          : {
              width: num(check.width),
              height: num(check.height),
              luminance: num(check.luminance),
              dim: check.dim === true,
              narrow: check.narrow === true,
              ok: check.ok === true,
            },
      );
    }
  }
  return looks;
}

/** The words the server found in a waiting list, by topic: the «Alcohol?» chip. */
export type AdultTopic = "alcohol" | "tobacco" | "drugs" | "gambling";
export interface ApprovalHint {
  topic: AdultTopic;
  word: string;
}

const TOPICS: readonly string[] = ["alcohol", "tobacco", "drugs", "gambling"];

export function hintOf(raw: unknown): ApprovalHint | null {
  if (typeof raw !== "object" || raw === null) return null;
  const { topic, word } = raw as Record<string, unknown>;
  return typeof topic === "string" && TOPICS.includes(topic)
    ? { topic: topic as AdultTopic, word: typeof word === "string" ? word : "" }
    : null;
}

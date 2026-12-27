import type { Ranking } from "../api/rank";
import type { SectionStats, Topic } from "../api/sections";
import type { PublishedList } from "../api/types";

/** A section's page, or one of its topics': what the live answers bring, as a guest gets them. */
export interface SectionPreload {
  section: SectionStats;
  topics: Topic[];
  /** The topic whose page it is; null for the section's own. */
  topic: string | null;
  /** Popular's first page there, checked where it is drawn. */
  lists: unknown;
  nextCursor: unknown;
}

/** Nothing to draw at a link's address: its owner turned it off, or there is no such link. */
export interface NoRanking {
  off: boolean;
  /** The list a link turned off was of, while everybody may open it. */
  listId: string | null;
}

export type Preload =
  /** [end]: what stands under a house list's board, read where it is drawn (lib/listEnd.ts). */
  | { kind: "list"; list: PublishedList; end?: unknown }
  | { kind: "ranking"; ranking: Ranking }
  | ({ kind: "noRanking"; code: string } & NoRanking)
  | ({ kind: "section" } & SectionPreload);

export const PRELOAD_ID = "tyl-preload";

// The page function tucks the data a page will draw into the HTML, so the
// board can appear before any token has been fetched. Read once, then trusted
// only for the id it was made for, and only on the page it came with: once
// the tab has been somewhere else, the list may have changed or gone since,
// and an owner checking their Update would see the old one.
let cached: Preload | null | undefined;
let spent = false;

/** The tab left the page it was served with: from now on, every list and ranking is asked for. */
export function spendPreload(): void {
  spent = true;
}

export function readPreload(doc: Document = document): Preload | null {
  if (spent) return null;
  if (cached !== undefined) return cached;
  const text = doc.getElementById(PRELOAD_ID)?.textContent ?? null;
  cached = parsePreload(text);
  return cached;
}

export function parsePreload(text: string | null): Preload | null {
  if (text === null) return null;
  try {
    const parsed: unknown = JSON.parse(text);
    if (parsed === null || typeof parsed !== "object") return null;
    const { kind, list, end, ranking } = parsed as Partial<Record<string, unknown>>;
    if (kind === "list" && isRecord(list) && typeof list.id === "string") {
      return {
        kind,
        list: list as unknown as PublishedList,
        ...(end === undefined ? {} : { end }),
      };
    }
    if (kind === "ranking" && isRecord(ranking) && typeof ranking.code === "string") {
      return { kind, ranking: ranking as unknown as Ranking };
    }
    const { code, off, listId } = parsed as Record<string, unknown>;
    if (kind === "noRanking" && typeof code === "string") {
      return { kind, code, off: off === true, listId: typeof listId === "string" ? listId : null };
    }
    const { section, topics, topic, lists, nextCursor } = parsed as Record<string, unknown>;
    if (kind === "section" && isRecord(section) && typeof section.id === "string") {
      return {
        kind,
        // Its zeros are only filled in: the answer has no counts of a section's.
        section: {
          listCount: 0,
          followerCount: 0,
          newThisWeek: 0,
          collage: [],
          ...section,
          following: false,
        } as unknown as SectionStats,
        topics: (Array.isArray(topics) ? topics : []).filter(
          (one): one is Topic => isRecord(one) && typeof one.id === "string",
        ),
        topic: typeof topic === "string" ? topic : null,
        lists,
        nextCursor: nextCursor ?? null,
      };
    }
    return null;
  } catch {
    return null;
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object";

export function preloadedList(id: string): PublishedList | null {
  const preload = readPreload();
  return preload?.kind === "list" && preload.list.id === id ? preload.list : null;
}

export function preloadedRanking(code: string): Ranking | null {
  const preload = readPreload();
  return preload?.kind === "ranking" && preload.ranking.code === code ? preload.ranking : null;
}

/** What the page of list [id] came with to stand under its board; undefined when it brought none. */
export function preloadedListEnd(id: string): unknown {
  const preload = readPreload();
  return preload?.kind === "list" && preload.list.id === id ? preload.end : undefined;
}

/** What the page says instead of a ranking, when it has none to show. */
export function preloadedNoRanking(code: string): NoRanking | null {
  const preload = readPreload();
  return preload?.kind === "noRanking" && preload.code === code ? preload : null;
}

/** What the page of section [id] came with, on that page or on one of its topics'. */
export function preloadedSection(id: string): SectionPreload | null {
  const preload = readPreload();
  return preload?.kind === "section" && preload.section.id === id ? preload : null;
}

export function resetPreloadForTests(): void {
  cached = undefined;
  spent = false;
}

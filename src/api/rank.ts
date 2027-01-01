import type { AccountAction, ApiClient } from "./client";
import type { AddedCard } from "./community";
import { ApiFailure } from "./errors";
import { itemsOf, tiersOf } from "./lists";
import type { PublishedItem, PublishedList, PublishedTier } from "./types";

export interface RankingSnapshot {
  title: string;
  /** The list stands without an author, and the ranking names nobody. */
  editorial?: boolean;
  authorName: string;
  authorPhotoUrl: string | null;
  category: string;
  tiers: PublishedTier[];
  items: PublishedItem[];
  /** A house list's words in other languages, kept with the ranking; absent on older ones. */
  translations?: PublishedList["translations"];
  names?: PublishedList["names"];
  /** The language the list was written in; absent where it is not known. */
  language?: string;
}

/**
 * The words a reader gave the tiers, one per tier, null where a tier keeps
 * the list's own: a version started from another reader's placing keeps them.
 */
export type TierWords = readonly (string | null)[];

export interface Ranking {
  code: string;
  listId: string;
  listAvailable: boolean;
  snapshot: RankingSnapshot;
  rows: number[][];
  poolOrder?: number[];
  /** How many of the last cards are the person's own, not the list's; absent for none. */
  ownCards?: number;
  /** Some of its cards are games from IGDB, which the page then names; absent for none. */
  igdb?: boolean;
  createdAt: number;
  /** Set when the caller's account keeps this ranking; pages made before it asked never carry it. */
  yours?: boolean;
}

export interface SavedRanking {
  code: string;
  claimToken: string;
}

/** How long the server asks a second save to wait (Retry-After on 429 BUSY). */
export const BUSY_WAIT_MS = 2000;

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * One save at a time per person (429 BUSY, QA S32): a save sent within the
 * pause after another waits it out once, so a quick Finish again is not
 * shown as a failure. A second refusal is the answer.
 */
export async function onceMoreWhenBusy<T>(
  save: () => Promise<T>,
  wait: (ms: number) => Promise<void> = pause,
): Promise<T> {
  try {
    return await save();
  } catch (reason) {
    const busy =
      reason instanceof ApiFailure &&
      reason.error.kind === "tooManyRequests" &&
      reason.error.code === "BUSY";
    if (!busy) throw reason;
    await wait(BUSY_WAIT_MS);
    return save();
  }
}

/** A card of one's own a link shows; `key` is its lasting name, the board's own. */
export type OwnLinkCard = AddedCard & { key: string };

/**
 * One's own arrangement whole, as a link keeps it (CONTRACT-part2): the
 * list's cards by their place in it, and `N + k` for `ownCards.keys[k]`.
 * `version` is the list's updatedAt as they were placed on it: the server
 * refuses them (409 LIST_CHANGED) once the list was republished since.
 */
export interface LinkBody {
  version: number;
  rows: number[][];
  poolOrder: number[];
  removed?: number[];
  /** Tiers other than the list's; `tierLabels` where only the words are one's own. */
  tiers?: Pick<PublishedTier, "label" | "caption" | "colorLight" | "colorDark">[];
  tierLabels?: TierWords;
  ownCards?: { revision: number; keys: string[] };
  /** Without a press alone: the set of own cards this browser knows the link to have, null for none. */
  knownRevision?: number | null;
}

export function keepRanking(
  client: ApiClient,
  listId: string,
  body: LinkBody,
): Promise<SavedRanking> {
  return onceMoreWhenBusy(() =>
    client.request<SavedRanking>("POST", "/api/rank", {
      body: { listId, ...body },
    }),
  );
}

/** The same link says this arrangement now. It may go as the page is left, and then outlives it. */
export function changeRanking(client: ApiClient, code: string, body: LinkBody): Promise<unknown> {
  return onceMoreWhenBusy(() =>
    client.request("PUT", `/api/rank/${encodeURIComponent(code)}`, { body, keepalive: true }),
  );
}

/** One's own cards for links to a list, checked and copied by the backend, in place of the ones kept before. */
export async function keepOwnCards(
  client: ApiClient,
  listId: string,
  cards: readonly OwnLinkCard[],
  action: AccountAction,
): Promise<{ revision: number }> {
  return client.request("PUT", `/lists/${encodeURIComponent(listId)}/shared-cards/mine`, {
    body: { addedCards: cards },
    action,
  });
}

/** Read as an account when there is one, so the answer can say whether it is yours. */
export async function loadRanking(
  client: ApiClient,
  code: string,
  asAccount = false,
): Promise<Ranking> {
  return rankingOf(
    await client.request<Ranking>(
      "GET",
      `/api/rank/${encodeURIComponent(code)}`,
      asAccount ? {} : { auth: "appCheckOnly" },
    ),
  );
}

/**
 * A ranking as the site draws it, however it arrived: rows that are not rows
 * are none, and the list's snapshot is read as a list is, so one field gone
 * wrong leaves the rest drawn instead of the page.
 */
export function rankingOf(ranking: Ranking): Ranking {
  const snapshot: Partial<RankingSnapshot> =
    ranking.snapshot !== null && typeof ranking.snapshot === "object" ? ranking.snapshot : {};
  return {
    ...ranking,
    rows: Array.isArray(ranking.rows)
      ? ranking.rows.map((row: unknown) => (Array.isArray(row) ? (row as number[]) : []))
      : [],
    snapshot: {
      ...snapshot,
      title: typeof snapshot.title === "string" ? snapshot.title : "",
      authorName: typeof snapshot.authorName === "string" ? snapshot.authorName : "",
      authorPhotoUrl: typeof snapshot.authorPhotoUrl === "string" ? snapshot.authorPhotoUrl : null,
      category: typeof snapshot.category === "string" ? snapshot.category : "",
      tiers: tiersOf(snapshot.tiers),
      items: itemsOf(snapshot.items),
    },
  };
}

export function rearrangeRanking(
  client: ApiClient,
  code: string,
  rows: readonly (readonly number[])[],
  poolOrder?: readonly number[],
): Promise<{ code: string }> {
  return onceMoreWhenBusy(() =>
    client.request<{ code: string }>("PUT", `/api/rank/${encodeURIComponent(code)}`, {
      body: {
        ...(poolOrder === undefined ? {} : { poolOrder }),
        rows: rows.map((row) => [...row]),
      },
    }),
  );
}

export function claimKept(
  client: ApiClient,
  code: string,
  claimToken: string,
): Promise<{ code: string }> {
  return client.request<{ code: string }>("PATCH", `/api/rank/${encodeURIComponent(code)}`, {
    body: { claimToken },
  });
}

/** Turns a link off for good: the account that keeps it may, or the guest who made it. */
export function removeRanking(client: ApiClient, code: string, claimToken?: string): Promise<void> {
  return client.request<void>("DELETE", `/api/rank/${encodeURIComponent(code)}`, {
    ...(claimToken ? { body: { claimToken } } : {}),
  });
}

export interface RankingSummary {
  code: string;
  listId: string;
  title: string;
  authorName: string;
  authorPhotoUrl: string | null;
  category: string;
  placed: number;
  itemCount: number;
  imageUrl: string | null;
  createdAt: number;
}

export interface MyRankings {
  rankings: RankingSummary[];
  // The server stops at a fixed number; true means there were rankings beyond it.
  more: boolean;
}

export function loadMyRankings(client: ApiClient): Promise<MyRankings> {
  return client.request<MyRankings>("GET", "/api/me/rankings");
}

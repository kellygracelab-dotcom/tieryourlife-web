import { errorOf } from "../../api/errors";
import type { MyRankings, Ranking, SavedRanking, TierWords } from "../../api/rank";
import {
  claimKept,
  keepRanking,
  loadMyRankings,
  loadRanking,
  rearrangeRanking,
  removeRanking,
} from "../../lib/api";
import { siteOrigin } from "../../lib/links";
import type { KeyValueStore } from "../../lib/storage";
import { forgetKept, keptBy, readKept, writeKept, type KeptRanking } from "./kept";

type Rows = readonly (readonly number[])[];

/** One's own arrangement of a list by the list's cards, as a link keeps it. */
export interface Arranged {
  listId: string;
  /** The list's updatedAt: the rows' numbers mean that version's cards. */
  version: number;
  cards: readonly { title: string; imageUrl: string | null }[];
  /** The list's own words for its tiers, and the person's. */
  tiers: readonly string[];
  labels: readonly string[];
  rows: number[][];
  /** Every card of the list in no tier, in order. */
  pool: number[];
  /** Cards of one's own in the arrangement, and the list's cards taken out of it: a link cannot say either yet. */
  own: number;
  off: number;
}

/** Why an arrangement can have no link: its list is gone, its tiers are not the list's, no card of the list is placed. */
export type NoLink = "gone" | "tiers" | "empty";

export interface LinkApi {
  keep: (
    listId: string,
    rows: Rows,
    version: number,
    labels: TierWords | undefined,
    pool: readonly number[],
  ) => Promise<SavedRanking>;
  change: (
    code: string,
    rows: Rows,
    labels: TierWords | undefined,
    pool: readonly number[],
  ) => Promise<unknown>;
  read: (code: string, asAccount: boolean) => Promise<Ranking>;
  mine: () => Promise<MyRankings>;
  claim: (code: string, claimToken: string) => Promise<unknown>;
  remove: (code: string) => Promise<void>;
}

const site: LinkApi = {
  keep: keepRanking,
  change: rearrangeRanking,
  read: loadRanking,
  mine: loadMyRankings,
  claim: claimKept,
  remove: removeRanking,
};

export const rankingPath = (code: string): string => `/r/${code}`;
export const rankingAddress = (code: string): string => `${siteOrigin()}${rankingPath(code)}`;

/**
 * The link the person here made for their ranking of a list. One finished
 * before 14.11.2026 is not one until it is shared again: it was another day's.
 */
export function linkMadeFor(
  store: KeyValueStore,
  listId: string,
  who: string | null | undefined,
): string | null {
  const kept = keptBy(readKept(store, listId), who);
  return kept?.link === true ? kept.code : null;
}

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** Whether a kept ranking was made of the very cards the list has now: then its numbers still mean them. */
const ofTheseCards = ({ snapshot }: Ranking, { cards, tiers }: Arranged): boolean =>
  snapshot.tiers.length === tiers.length &&
  same(
    snapshot.items.map(({ title, imageUrl }) => [title, imageUrl]),
    cards.map(({ title, imageUrl }) => [title, imageUrl]),
  );

/** The words to send where the link says others: none for a tier that stays as it is there. */
function wordsFor(labels: readonly string[], there: readonly string[]): TierWords | undefined {
  const words = labels.map((label, at) => (label === there[at] ? null : label));
  return words.every((word) => word === null) ? undefined : words;
}

/** A link of this person's for the list that can be changed in place, and its tiers' words. */
async function linkToChange(
  arranged: Arranged,
  owner: string | null,
  kept: KeptRanking | null,
  api: LinkApi,
): Promise<{ code: string; claimToken: string; labels: readonly string[] } | null> {
  if (kept !== null) {
    // A guest's, and the person has signed in since: it becomes the account's first.
    if (owner !== null && kept.claimedBy === undefined) await api.claim(kept.code, kept.claimToken);
    if (kept.version === arranged.version && kept.labels !== undefined)
      return { ...kept, labels: kept.labels };
    const ranking = await api.read(kept.code, owner !== null);
    return ofTheseCards(ranking, arranged)
      ? { ...kept, labels: ranking.snapshot.tiers.map((tier) => tier.label) }
      : null;
  }
  if (owner === null) return null;
  // Made on another device: one arrangement has one link.
  const { rankings } = await api.mine();
  const made = rankings.find((ranking) => ranking.listId === arranged.listId);
  if (made === undefined) return null;
  const ranking = await api.read(made.code, true);
  return ranking.yours === true && ofTheseCards(ranking, arranged)
    ? {
        code: made.code,
        claimToken: "",
        labels: ranking.snapshot.tiers.map((tier) => tier.label),
      }
    : null;
}

/**
 * The code of the link to one's own arrangement, saying it as it is now: the
 * same link for the same list, changed in place, and a new one only when
 * there is none or the author has changed the list's cards since. Called
 * from a press alone: before it the server knows nothing.
 */
export async function saveLink(
  arranged: Arranged,
  owner: string | null,
  store: KeyValueStore,
  api: LinkApi = site,
): Promise<string> {
  const { listId, version, rows, pool, labels, tiers } = arranged;
  const kept = keptBy(readKept(store, listId), owner);
  if (
    kept?.version === version &&
    same(kept.rows, rows) &&
    same(kept.pool, pool) &&
    same(kept.labels, labels)
  )
    return kept.code;
  const keep = (code: string, claimToken: string) => {
    writeKept(store, listId, {
      code,
      claimToken,
      ...(owner !== null && { claimedBy: owner }),
      rows,
      pool,
      labels: [...labels],
      version,
      link: true,
    });
    return code;
  };
  try {
    const there = await linkToChange(arranged, owner, kept, api);
    if (there !== null) {
      await api.change(there.code, rows, wordsFor(labels, there.labels), pool);
      return keep(there.code, there.claimToken);
    }
  } catch (reason) {
    // Turned off elsewhere, or somebody else's by now: a new one is made.
    const { kind } = errorOf(reason);
    if (kind !== "notFound" && kind !== "notYours" && kind !== "conflict") throw reason;
  }
  const made = await api.keep(listId, rows, version, wordsFor(labels, tiers), pool);
  return keep(made.code, made.claimToken);
}

/** Turns an account's link off for good: its address opens nothing after that. */
export async function turnLinkOff(
  code: string,
  listId: string,
  store: KeyValueStore,
  api: LinkApi = site,
): Promise<void> {
  try {
    await api.remove(code);
  } catch (reason) {
    if (errorOf(reason).kind !== "notFound") throw reason;
  }
  forgetKept(store, listId, code);
}

import { errorOf, type ApiError } from "../../api/errors";
import { ApiFailure } from "../../api/errors";
import type { LinkBody, MyRankings, OwnLinkCard, SavedRanking } from "../../api/rank";
import { captureAccountAction } from "../../lib/accountAction";
import {
  changeRanking,
  claimKept,
  keepOwnCards,
  keepRanking,
  loadMyRankings,
  removeRanking,
} from "../../lib/api";
import { siteOrigin } from "../../lib/links";
import type { KeyValueStore } from "../../lib/storage";
import { forgetKept, keptBy, readKept, writeKept, type KeptRanking } from "./kept";
import { fromHere, type VersionHere } from "./version";

/** One's own arrangement of a list, as a link keeps it: `count + k` in the rows and the pool is `own[k]`. */
export interface Arranged extends Pick<LinkBody, "tiers" | "tierLabels"> {
  listId: string;
  /** The list's updatedAt: the numbers mean that version's cards. */
  version: number;
  /** How many cards the list has. */
  count: number;
  rows: number[][];
  pool: number[];
  /** The list's cards the person took away. */
  removed: number[];
  own: OwnLinkCard[];
  /** Cards of one's own past what a link takes. */
  over: number;
  /** Which version of the person's this is (./version.ts): the link follows it from then on. */
  from?: string;
}

/** Why an arrangement can have no link: its list is gone, or no card is placed. */
export type NoLink = "gone" | "empty";

export interface LinkApi {
  keep: (listId: string, body: LinkBody) => Promise<SavedRanking>;
  change: (code: string, body: LinkBody) => Promise<unknown>;
  cards: (
    listId: string,
    cards: readonly OwnLinkCard[],
    owner: string,
  ) => Promise<{ revision: number }>;
  mine: () => Promise<MyRankings>;
  claim: (code: string, claimToken: string) => Promise<unknown>;
  remove: (code: string, claimToken?: string) => Promise<void>;
}

const site: LinkApi = {
  keep: keepRanking,
  change: changeRanking,
  cards: async (listId, cards, owner) => {
    const action = captureAccountAction(owner);
    if (action === null) throw new ApiFailure({ kind: "notSignedIn" });
    return keepOwnCards(listId, cards, action);
  },
  mine: loadMyRankings,
  claim: claimKept,
  remove: removeRanking,
};

export const rankingPath = (code: string): string => `/r/${code}`;
export const rankingAddress = (code: string): string => `${siteOrigin()}${rankingPath(code)}`;

/** The person's link for the list, one made by Share: a ranking finished before 14.11.2026 was another day's. */
function linkOf(
  store: KeyValueStore,
  listId: string,
  who: string | null | undefined,
): KeptRanking | null {
  const kept = keptBy(readKept(store, listId), who);
  return kept?.link === true ? kept : null;
}

export const linkMadeFor = (
  store: KeyValueStore,
  listId: string,
  who: string | null | undefined,
): string | null => linkOf(store, listId, who)?.code ?? null;

/** The link's code where the version on the page is the one it was made from, else null. */
export function linkFrom(
  store: KeyValueStore,
  listId: string,
  who: string | null | undefined,
  at: VersionHere,
): string | null {
  const kept = linkOf(store, listId, who);
  return kept !== null && fromHere(kept, at) ? kept.code : null;
}

/** The link's version changed here, and the link does not say it yet. */
export function noteUnsent(
  store: KeyValueStore,
  listId: string,
  who: string | null,
  at: VersionHere,
): void {
  const kept = linkOf(store, listId, who);
  if (kept === null || !fromHere(kept, at)) return;
  if (kept.unsent !== true || kept.from !== at.version)
    writeKept(store, listId, { ...kept, from: at.version, unsent: true });
}

export const hasUnsent = (
  store: KeyValueStore,
  listId: string,
  who: string | null,
  at: VersionHere,
): boolean =>
  linkFrom(store, listId, who, at) !== null && linkOf(store, listId, who)!.unsent === true;

/**
 * The version on the page became `to`, as a draft saved to one's lists: a
 * link made from it goes with it. True when it did.
 */
export function linkMoves(
  store: KeyValueStore,
  listId: string,
  who: string | null,
  at: VersionHere,
  to: string,
): boolean {
  const kept = linkOf(store, listId, who);
  if (kept === null || !fromHere(kept, at)) return false;
  writeKept(store, listId, { ...kept, from: to });
  return true;
}

/**
 * The version on the page was saved as the copy `uid`: a link to it is now to
 * the copy, and one to the copy has the change to say. Gives the way back.
 */
export function linkSaved(
  store: KeyValueStore,
  listId: string,
  who: string | null,
  at: VersionHere,
  uid: string,
): () => void {
  const saved = { version: uid, copy: uid };
  const moved = linkMoves(store, listId, who, at, uid);
  if (!moved) noteUnsent(store, listId, who, saved);
  return () => {
    if (moved) linkMoves(store, listId, who, saved, at.version);
    else noteUnsent(store, listId, who, saved);
  };
}

/**
 * Whether the person has a link to the list that shows another version than
 * the one on the page, one made on another device too: it is never changed
 * without their being told.
 */
export async function showsAnother(
  store: KeyValueStore,
  listId: string,
  who: string | null,
  at: VersionHere,
  api: LinkApi = site,
): Promise<boolean> {
  const kept = linkOf(store, listId, who);
  if (kept !== null) return !fromHere(kept, at);
  if (who === null || at.version === at.copy) return false;
  return (await api.mine()).rankings.some((ranking) => ranking.listId === listId);
}

/** A ranking shown to all says the same by its link, but for a link that shows another version. */
export async function saveLinkAlong(
  arranged: Arranged,
  at: VersionHere,
  owner: string,
  store: KeyValueStore,
  api: LinkApi = site,
): Promise<void> {
  if (await showsAnother(store, arranged.listId, owner, at, api)) return;
  await saveLink({ ...arranged, from: at.version }, owner, store, api);
}

/** The arrangement with these of its own cards, and none of the others. */
function bodyWith(arranged: Arranged, own: readonly OwnLinkCard[]): LinkBody {
  const { version, count, removed, tiers, tierLabels } = arranged;
  const at = new Map(own.map(({ key }, k) => [key, count + k]));
  const numbered = (cards: readonly number[]) =>
    cards.flatMap((card) =>
      card < count ? card : (at.get(arranged.own[card - count]!.key) ?? []),
    );
  return {
    version,
    rows: arranged.rows.map(numbered),
    poolOrder: numbered(arranged.pool),
    ...(removed.length === 0 ? {} : { removed }),
    ...(tiers === undefined ? {} : { tiers }),
    ...(tierLabels === undefined ? {} : { tierLabels }),
  };
}

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** The link is not this person's to change any more: turned off, erased, or an account's by now. */
const isNoMore = ({ kind }: ApiError): boolean =>
  kind === "notFound" || kind === "linkOff" || kind === "notYours";

/** One at a time: what was arranged last is what the link says, whichever answer is slower. */
let turn: Promise<unknown> = Promise.resolve();
function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const mine = turn.then(work);
  turn = mine.catch(() => undefined);
  return mine;
}

/** The link that says one's arrangement of the list now, when there is one to change. */
async function linkToChange(
  listId: string,
  owner: string | null,
  kept: KeptRanking | null,
  api: LinkApi,
): Promise<{ code: string; claimToken: string } | null> {
  if (kept !== null) {
    // A guest's, and the person has signed in since: it becomes the account's first.
    if (owner !== null && kept.claimedBy === undefined) await api.claim(kept.code, kept.claimToken);
    return kept;
  }
  if (owner === null) return null;
  // Made on another device: one arrangement has one link.
  const { rankings } = await api.mine();
  const made = rankings.find((ranking) => ranking.listId === listId);
  return made === undefined ? null : { code: made.code, claimToken: "" };
}

/**
 * Says the arrangement with these own cards by the person's link; null when
 * there is none and none may be made. `press`: the person asked for it, having
 * been told who sees their cards, so a link may be made and the cards kept.
 */
async function say(
  arranged: Arranged,
  own: readonly OwnLinkCard[],
  owner: string | null,
  store: KeyValueStore,
  api: LinkApi,
  kept: KeptRanking | null,
  press: boolean,
): Promise<string | null> {
  const { listId, version, rows } = arranged;
  const body = bodyWith(arranged, own);
  const said = JSON.stringify([body, own]);
  // Kept elsewhere, the cards may say something else there: a press sends them.
  const elsewhere = kept?.own?.keys !== undefined;
  const from = press ? arranged.from : (kept?.from ?? arranged.from);
  if (kept?.said === said && !(press && elsewhere)) {
    if (kept.unsent === true || kept.from !== from)
      writeKept(store, listId, { ...kept, from, unsent: undefined });
    return kept.code;
  }
  const keepCards = async (): Promise<KeptRanking["own"]> =>
    own.length === 0 || owner === null
      ? undefined
      : { revision: (await api.cards(listId, own, owner)).revision, cards: [...own] };
  // Without a press the set kept with the last one stays as it is, and the link names fewer of it.
  let cards: KeptRanking["own"];
  if (!press)
    cards =
      own.length === 0 || kept?.own === undefined
        ? undefined
        : { ...kept.own, ...(elsewhere && { cards: [...own] }) };
  else cards = !elsewhere && same(kept?.own?.cards ?? [], own) ? kept?.own : await keepCards();
  /** Sent with one's own cards as they are kept; kept again once when the server has others. */
  const send = async <T>(write: (whole: LinkBody) => Promise<T>): Promise<T> => {
    const whole = (): LinkBody => ({
      ...body,
      ...(cards !== undefined && {
        ownCards: { revision: cards.revision, keys: own.map(({ key }) => key) },
      }),
      ...(!press && { knownRevision: kept?.own?.revision ?? null }),
    });
    try {
      return await write(whole());
    } catch (reason) {
      if (!press || errorOf(reason).kind !== "ownCardsGone") throw reason;
      cards = await keepCards();
      return write(whole());
    }
  };
  const keep = ({ code, claimToken }: SavedRanking) => {
    writeKept(store, listId, {
      code,
      claimToken,
      ...(owner !== null && { claimedBy: owner }),
      rows,
      version,
      said,
      ...(cards !== undefined && { own: cards }),
      ...(from !== undefined && { from }),
      link: true,
    });
    return code;
  };
  // The one this browser knows, and then, if it is no more, the account's own made elsewhere since.
  for (const known of kept !== null && owner !== null && press ? [kept, null] : [kept]) {
    try {
      const there = await linkToChange(listId, owner, known, api);
      if (there !== null) {
        await send((whole) => api.change(there.code, whole));
        return keep(there);
      }
    } catch (reason) {
      const error = errorOf(reason);
      if (!isNoMore(error) && error.kind !== "conflict") throw reason;
      if (!press) {
        if (kept !== null && isNoMore(error)) forgetKept(store, listId, kept.code);
        return null;
      }
    }
  }
  return press ? keep(await send((whole) => api.keep(listId, whole))) : null;
}

/**
 * The code of the link to one's own arrangement, saying it as it is now: the
 * same link for the same list, changed in place, and a new one only when
 * there is none. Called from a press alone: before it the server knows
 * nothing. A guest's link has none of their own cards: those take an account.
 */
export function saveLink(
  arranged: Arranged,
  owner: string | null,
  store: KeyValueStore,
  api: LinkApi = site,
): Promise<string> {
  return inTurn(async () => {
    const kept = keptBy(readKept(store, arranged.listId), owner);
    const own = owner === null ? [] : arranged.own;
    return (await say(arranged, own, owner, store, api, kept, true))!;
  });
}

/** Refusals of one's own cards that the same press again would only meet again. */
const REFUSED: readonly ApiError["kind"][] = [
  "invalid",
  "pictureRefused",
  "tooLarge",
  "ownCardsGone",
];

/**
 * The link as `saveLink` makes it; and when the server does not take the
 * cards of one's own, a link to the list's cards as they are arranged, with
 * how many it leaves out (`unseen`): the person is told, and is not left
 * without a link (26.12.2026). A failure that may pass, a limit and a ban
 * are thrown as they were.
 */
export async function saveLinkAsFar(
  arranged: Arranged,
  owner: string | null,
  store: KeyValueStore,
  api: LinkApi = site,
): Promise<{ code: string; unseen: number }> {
  try {
    return { code: await saveLink(arranged, owner, store, api), unseen: 0 };
  } catch (reason) {
    const { rows, poolOrder: pool = [] } = bodyWith(arranged, []);
    const without = rows.some((row) => row.length > 0);
    if (owner === null || arranged.own.length === 0 || !without) throw reason;
    if (!REFUSED.includes(errorOf(reason).kind)) throw reason;
    const code = await saveLink({ ...arranged, rows, pool, own: [] }, owner, store, api);
    return { code, unseen: arranged.own.length };
  }
}

/**
 * A link already made says what the person changed since, without a press.
 * No link is ever made here, and no card of one's own goes that did not go
 * with a press: the person was told of those alone.
 */
export function refreshLink(
  arranged: Arranged,
  owner: string | null,
  store: KeyValueStore,
  api: LinkApi = site,
): Promise<void> {
  return inTurn(async () => {
    const kept = linkOf(store, arranged.listId, owner);
    if (kept === null) return;
    // Copied from another version while this one waited to be sent.
    if (kept.from !== undefined && arranged.from !== undefined && kept.from !== arranged.from)
      return;
    const here = new Set(arranged.own.map(({ key }) => key));
    const sayWith = async (now: KeptRanking) => {
      const keys = now.own?.keys;
      const own =
        keys === undefined
          ? (now.own?.cards ?? []).filter(({ key }) => here.has(key))
          : arranged.own.filter(({ key }) => keys.includes(key));
      // What is placed may be new cards alone: the link keeps what it showed last.
      if (bodyWith(arranged, own).rows.every((row) => row.length === 0)) return;
      await say(arranged, own, owner, store, api, now, false);
    };
    try {
      await sayWith(kept);
    } catch (reason) {
      const error = errorOf(reason);
      if (error.kind !== "ownCardsGone") throw reason;
      // Pressed on another device since: its cards stay, by the keys the boards share. Taken
      // down: the link goes on without them. No photo goes again without a press.
      const now: KeptRanking = {
        ...kept,
        said: undefined,
        unsent: true,
        own: error.ownCards && { ...error.ownCards, cards: [] },
      };
      writeKept(store, arranged.listId, now);
      await sayWith(now);
    }
  });
}

/** Turns the link off for good: its address says so to whoever opens it after that. */
export function turnLinkOff(
  code: string,
  listId: string,
  store: KeyValueStore,
  api: LinkApi = site,
): Promise<void> {
  return inTurn(async () => {
    const kept = readKept(store, listId);
    try {
      await api.remove(code, kept?.code === code ? kept.claimToken : undefined);
    } catch (reason) {
      const { kind } = errorOf(reason);
      if (kind !== "notFound" && kind !== "linkOff") throw reason;
    }
    forgetKept(store, listId, code);
  });
}

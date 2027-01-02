import type { CoverFocus } from "./coverFocus";
import type { AccountAction, ApiClient } from "./client";
import type { PictureAttribution } from "./pictureAttribution";

/**
 * The copy of the person's boards their account keeps (`/boards` in the
 * backend): not the published snapshot but the board itself, pool and trash
 * included, under the uid the device gave it.
 */

/** Limits shared with the board sync service. */
export const MAX_BOARD_ITEMS = 2000;
export const MAX_PLAY_ANSWERS = 14_000;
/** A list's name and each card's, as the service cleans them. */
export const MAX_TITLE_LENGTH = 80;

export interface KeptTier {
  uid: string;
  position: number;
  label: string;
  caption: string | null;
  colorLight: string;
  colorDark: string;
  isPool: boolean;
}

export interface BoardOrigin {
  listId: string;
  version: number;
}
export type RankingChoice = "offered" | "private" | "ranking";

/** A person's own words on a card, for nobody else's eyes; the times are in milliseconds. */
export interface CardNote {
  text: string;
  createdAt: number;
  updatedAt: number;
}

export interface KeptItem {
  sourceIndex?: number;
  uid: string;
  pictureId: string | null;
  tierUid: string;
  position: number;
  title: string;
  imageUrl: string | null;
  /** Left out when the picture names nobody; the backend keeps it out of the fingerprint. */
  credit?: string | null;
  /**
   * Left out on a card without one. The account keeps it so a card picked on
   * one device publishes with its page link from another; not in the fingerprint.
   */
  attribution?: PictureAttribution;
  /** Where the card's picture is looked at (CONTRACT, Cover focus); null for its default. */
  pictureFocus?: CoverFocus | null;
  /**
   * The person's own words (CONTRACT of 02.01.2027). Sent: the words, null to
   * take them off, left out to leave what the account has. Answered: only the words.
   */
  note?: CardNote | null;
  /** The thing itself in its catalogue, `tmdb:movie:603`, whatever its picture; not in the fingerprint. */
  catalogueId?: string | null;
  source: string;
  deletedAt: number | null;
}

/** The index names enough for a device to decide whether it needs the board itself. */
/**
 * Why a board is gone from the account (CONTRACT, DELETE /boards/{uid}, since
 * 15.11.2026): `forever` when its owner deleted it for good, so every device
 * deletes its copy too; `cloud` when only the account's copy went, the back-up
 * switched off, and the devices keep theirs.
 */
export type Removal = "forever" | "cloud";

export interface KeptBoardEntry {
  uid: string;
  revision: number;
  updatedAt: number;
  deviceName: string | null;
  deleted: boolean;
  /** On a marker only; one from before the account kept it reads as `cloud`. */
  removal?: Removal;
  fingerprint: string | null;
  title: string;
  itemCount: number;
  /** How many cards have words of the person's own, the trash with them; absent when none do. */
  notes?: number;
  /**
   * The star (CONTRACT, Favourites, Proxy #194): when the board was starred,
   * null once unstarred, and when that last changed. Both present or both
   * absent; absent while no device has sent a star for the board.
   */
  favouritedAt?: number | null;
  favouriteChangedAt?: number;
}

/**
 * A game of Play in progress, as the board document carries it between the
 * app and the site (agreed with the app's SavedGame): the engine's spec and
 * answers by card index, and which tiers the cards came from.
 */
export interface SyncedPlay {
  kind: "swiss" | "hill" | "bracket" | "smart" | "quick" | "place" | "edges";
  count: number;
  seed: number;
  refine: boolean;
  /** The cards' uids in game order: engine index i is ids[i]. */
  ids: string[];
  history: [number, number, number | null][];
  /**
   * Quick sort only, and always there (Proxy #272): an answer a card shown,
   * in the order the seed shuffles them, its place in `into` or -1 for a
   * skip. `history` holds the duels after them, inside the first tier.
   */
  sorted?: number[];
  /** The Swiss round reached; 0 for the other games. */
  round: number;
  startedAt: number;
  /**
   * Smart, and always there: the tiers it sorts the cards into, 1 to count,
   * fixed when it starts as the seed is (Proxy #154). Quick sort and the
   * games over a placed board: as many as `into` names.
   */
  tiers?: number;
  /** "edges" only, and always there (Proxy #272): how many of `ids` are each `into` tier's, from the top. */
  groups?: number[];
  /** The tiers the cards came from, the pool's uid among them; absent for the whole board. */
  scope?: string[];
  /** Present, and true, only with exactly one tier in scope: the game only orders that tier. */
  keepTier?: true;
  /**
   * "Place into" (Proxy #272): the tiers the result goes into, by uid from
   * the top, never the pool; absent for all of them. Never with `keepTier`,
   * always with Quick sort, 2 to 6 of them, and with "place" and "edges", 2
   * or more.
   */
  into?: string[];
  /** Present, and true, only with `into`: one group more is cut below them, and stays in the pool. */
  leaveRest?: true;
}

/** The most tiers a game may name. */
const MAX_PLAY_TIERS = 64;

const isTierUid = (value: unknown): value is string =>
  typeof value === "string" && value.trim() !== "" && value.length <= 100;

/**
 * Where a game of a known kind puts its result, as strictly as the account
 * reads it: nothing for every tier, null when the fields contradict each
 * other, since leaving one out would put the cards elsewhere than was chosen.
 */
export function placeIntoOf(source: {
  into?: unknown;
  leaveRest?: unknown;
  keepTier?: unknown;
}): Pick<SyncedPlay, "into" | "leaveRest"> | null {
  const { into } = source;
  const leaveRest = source.leaveRest ?? false;
  if (typeof leaveRest !== "boolean") return null;
  if (into === undefined || into === null) return leaveRest ? null : {};
  if (!Array.isArray(into) || into.length < 1 || into.length > MAX_PLAY_TIERS) return null;
  if (!into.every(isTierUid) || new Set(into).size !== into.length) return null;
  if (source.keepTier === true) return null;
  return leaveRest ? { into, leaveRest: true } : { into };
}

export interface KeptBoard {
  uid: string;
  revision: number;
  updatedAt: number;
  deviceName: string | null;
  deleted: boolean;
  /** On a marker only, as in the index. */
  removal?: Removal;
  fingerprint: string | null;
  title: string;
  displayMode: string;
  category: string | null;
  coverImageUrl: string | null;
  coverImageUrls: string[];
  /** The cover as one of the person's own photos, by id; absent from an older account. */
  coverPictureId?: string | null;
  /** Which part of the single cover shows; absent for the middle (CONTRACT, Cover focus). */
  coverFocus?: CoverFocus | null;
  authorName: string | null;
  publishedId: string | null;
  /**
   * What the board knows of its list (CONTRACT, Boards, since 14.12.2026):
   * the revision its content was last sent at or found the same as, and the
   * topic the list's last answer named. Absent when the account keeps none.
   */
  publishedRevision?: number | null;
  topicId?: string | null;
  deletedAt: number | null;
  /** Kept only when true: published with no name or face. */
  anonymous?: boolean;
  takenFrom?: string | null;
  origin?: BoardOrigin | null;
  rankingChoice?: RankingChoice | null;
  /** A game of a kind this site does not know goes back as it came. */
  play?: SyncedPlay | Readonly<Record<string, unknown>> | null;
  tiers: KeptTier[];
  items: KeptItem[];
  /**
   * The star (CONTRACT, Favourites, Proxy #194): when the board was starred,
   * null once unstarred, and when that last changed. Both present or both
   * absent; absent while no device has sent a star for the board.
   */
  favouritedAt?: number | null;
  favouriteChangedAt?: number;
}

/** A write says what it was based on; the account refuses one that has moved on since, handing the stored board back. */
export interface KeepBoardRequest {
  /** The revision this write was made on; absent on a first write, as CONTRACT says. */
  basedOn?: number;
  deviceName: string | null;
  fingerprint: string;
  title: string;
  displayMode: string;
  category: string | null;
  coverImageUrl: string | null;
  coverImageUrls: string[];
  /** Always said: null when the cover is not an own photo, so the account drops an old one. */
  coverPictureId: string | null;
  /** Always said: null for the middle, a collage or no cover, so the account drops an old one. */
  coverFocus: CoverFocus | null;
  authorName: string | null;
  publishedId: string | null;
  /**
   * Sent with the content they were learnt for (CONTRACT, Boards, since
   * 14.12.2026); left out, the account keeps its own while `publishedId` is the same.
   */
  publishedRevision?: number | null;
  topicId?: string | null;
  deletedAt: number | null;
  anonymous?: boolean;
  takenFrom?: string | null;
  origin?: BoardOrigin | null;
  rankingChoice?: RankingChoice | null;
  /** A game of a kind this site does not know goes back as it came. */
  play?: SyncedPlay | Readonly<Record<string, unknown>> | null;
  tiers: KeptTier[];
  items: KeptItem[];
  /**
   * The star, sent together and only by a device that knows when it last
   * changed: the account keeps the later change, and keeps both out of the
   * fingerprint. Left out, the account keeps the star it has.
   */
  favouritedAt?: number | null;
  favouriteChangedAt?: number;
}

export interface KeptBoardIndex {
  boards: KeptBoardEntry[];
  next: string | null;
}

/*
 * Each of these may be bound to the account a sync run started for (`action`):
 * its token, a retry's refreshed one included, is that account's, and a call
 * once another account is here is not sent at all (audit WB02/W03, 03.12).
 */
const as = (action: AccountAction | undefined) => (action === undefined ? {} : { action });

export function loadBoardIndex(
  client: ApiClient,
  after: string | null = null,
  action?: AccountAction,
): Promise<KeptBoardIndex> {
  return client.request<KeptBoardIndex>("GET", "/boards", {
    query: after === null ? {} : { after },
    ...as(action),
  });
}

export function loadKeptBoard(
  client: ApiClient,
  uid: string,
  action?: AccountAction,
): Promise<KeptBoard> {
  const path = `/boards/${encodeURIComponent(uid)}`;
  return action === undefined
    ? client.request<KeptBoard>("GET", path)
    : client.request<KeptBoard>("GET", path, { action });
}

/**
 * The account's answer to a write: the revision it keeps the board at, and
 * the catalogue pictures it now shows from our shared copies (CONTRACT,
 * Catalogue pictures on a board), each catalogue address to its copy's.
 */
export interface KeptAnswer {
  uid: string;
  revision: number;
  /** Absent when the account named none. */
  copies?: ReadonlyMap<string, string>;
}

const isHttps = (value: unknown): value is string => {
  if (typeof value !== "string" || !value.startsWith("https://")) return false;
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
};

/**
 * `copies` as the account sent it, read with care: an object of https
 * addresses to https addresses, anything else in it left out; null when
 * nothing is left. A Map, so no address can be mistaken for an object's own key.
 */
export function copiesOf(raw: unknown): ReadonlyMap<string, string> | null {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return null;
  const copies = new Map<string, string>();
  for (const [from, to] of Object.entries(raw as Record<string, unknown>)) {
    if (isHttps(from) && isHttps(to) && from !== to) copies.set(from, to);
  }
  return copies.size === 0 ? null : copies;
}

export async function keepBoard(
  client: ApiClient,
  uid: string,
  request: KeepBoardRequest,
  action?: AccountAction,
): Promise<KeptAnswer> {
  const answer = await client.request<{ uid: string; revision: number; copies?: unknown }>(
    "PUT",
    `/boards/${encodeURIComponent(uid)}`,
    { body: request, ...as(action) },
  );
  const copies = copiesOf(answer.copies);
  return {
    uid: answer.uid,
    revision: answer.revision,
    ...(copies === null ? {} : { copies }),
  };
}

/** Leaves a marker rather than nothing, saying why, so the other devices know what to do with theirs. */
export function forgetBoard(
  client: ApiClient,
  uid: string,
  removal: Removal,
  action?: AccountAction,
): Promise<void> {
  return client.request<void>("DELETE", `/boards/${encodeURIComponent(uid)}`, {
    query: { removal },
    ...as(action),
  });
}

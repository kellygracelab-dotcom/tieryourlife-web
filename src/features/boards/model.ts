import {
  MAX_BOARD_ITEMS,
  MAX_TITLE_LENGTH,
  type CardNote,
  type SyncedPlay,
  type BoardOrigin,
  type RankingChoice,
} from "../../api/boards";
import {
  attributionField,
  withEditorCredit,
  withoutEditorCredit,
  type EditorCredit,
  type PictureAttribution,
} from "../../api/pictureAttribution";
import { PICTURE_CREDIT_LIMIT, creditOf } from "../../api/pictureCredit";
import type { UpdateRefusal } from "../../api/types";
export { creditOf } from "../../api/pictureCredit";
import { roundedFocus, sameFocus, type CoverFocus } from "../../lib/coverFocus";
import { holds } from "../../lib/locale";
import { hasPicture } from "../../lib/cardText";
import { currentLocale } from "../../strings";

/**
 * A board of the person's own, the way the phone keeps one: tiers with a
 * pool among them, cards that sit in a tier at a position, a trash that is a
 * time on the card or the board rather than a second place. The shape is the
 * one the account keeps (`/boards` in the backend), so a board written here
 * and one written by the phone are the same document; the few fields the
 * backend never sees are marked.
 */

export type ItemSource = "MANUAL" | "TMDB" | "GENERATED";
/**
 * How the board is drawn, by the phone's names for it (its
 * `TierListDisplayMode`): rows that wrap, one strip per tier that scrolls
 * sideways, or one ranked column. The account keeps the name as it is.
 */
export type DisplayMode = "WRAP" | "HORIZONTAL_SCROLL" | "FLAT_RANKED";
export const DISPLAY_MODES: readonly DisplayMode[] = ["WRAP", "HORIZONTAL_SCROLL", "FLAT_RANKED"];

/**
 * A word inside the list's section, as the feed knows it; or a new one this
 * person named, which has no id until a publish sends it and waits for a
 * moderator after that, as on the phone.
 */
export interface BoardTopic {
  /** Null for a name the backend has not seen yet: the next publish proposes it. */
  id: string | null;
  name: string;
  /** Proposed and not yet decided by a moderator. */
  waiting?: boolean;
  /**
   * Learnt from the backend's answer (a moderator moved the list into it),
   * not chosen here: a publish says nothing of it, so the move holds. Chosen
   * in List settings, it is the person's again.
   */
  learned?: boolean;
}

/** The phone's and the backend's bounds on a topic's name. */
export const TOPIC_NAME = { min: 1, max: 40 } as const;

/** A name fit to propose: spaces tidied, one to forty characters (犬 is one, Proxy #134), a letter or a digit in it. Null otherwise. */
export function cleanTopicName(raw: string): string | null {
  const name = raw.replace(/\s+/g, " ").trim();
  if (name.length < TOPIC_NAME.min || name.length > TOPIC_NAME.max) return null;
  return /[\p{L}\p{N}]/u.test(name) ? name : null;
}

/** Whether a topic is a name proposed here and not sent yet, or sent and still waiting. */
export const isWaitingTopic = (topic: BoardTopic | null): boolean =>
  topic !== null && (topic.id === null || topic.waiting === true);

export interface BoardTier {
  uid: string;
  position: number;
  label: string;
  caption: string | null;
  colorLight: string;
  colorDark: string;
  isPool: boolean;
}

export interface BoardItem {
  sourceIndex?: number;
  uid: string;
  /** A picture of the person's own, kept in their account by this id. */
  pictureId: string | null;
  tierUid: string;
  position: number;
  title: string;
  imageUrl: string | null;
  /** The photographer the picture's license asks to name; null for none. Not part of the fingerprint. */
  credit: string | null;
  /**
   * Where the picture came from and whom it names (CONTRACT,
   * PictureAttribution); absent on a card without one. It is the picture's:
   * kept, synced and published with it, and gone with it. Not part of the fingerprint.
   */
  attribution?: PictureAttribution;
  /**
   * Which part of the card's picture its tile shows (CONTRACT, Cover focus):
   * absent for the picture's default. It is the picture's: gone with it.
   */
  pictureFocus?: CoverFocus;
  /**
   * The person's own words on the card, for them alone (notes.ts): null when
   * taken off here, absent when this device knows of none. Kept apart from the
   * board on this device, and never a part of anything that goes out.
   */
  note?: CardNote | null;
  /**
   * What the card is in the catalogue it was found in, `tmdb:movie:603`; it
   * stays when the picture changes. Kept in the account, never published, not
   * in the fingerprint.
   */
  catalogueId?: string;
  source: ItemSource;
  /** When it went to the trash; null while it is on the board. */
  deletedAt: number | null;
}

export interface Board {
  uid: string;
  title: string;
  displayMode: DisplayMode;
  /** The section's id, any the backend knows, or one of the person's own still waiting; null before one is chosen. */
  category: string | null;
  coverImageUrl: string | null;
  coverImageUrls: string[];
  /**
   * The person's own photo the cover shows, by id, as the account keeps it:
   * a card's picture, or one the phone took from its gallery. The address in
   * coverImageUrl is only where this browser shows it from (QA A13).
   */
  coverPictureId: string | null;
  /**
   * Which part of the single cover picture shows (CONTRACT, Cover focus),
   * kept in the account and published with the list. Absent for the middle;
   * meaningless for a collage or no cover, and dropped when the cover changes.
   */
  coverFocus?: CoverFocus;
  authorName: string | null;
  publishedId: string | null;
  /**
   * The revision of the list `publishedId` this board's content was last sent
   * at or found the same as (CONTRACT, An Update's outcome): its next
   * `baseRevision`. Kept in the account with the content it was learnt for,
   * so another device, a new install or a restore knows which version the
   * board is edited from. Absent when not known. Never part of the fingerprint.
   */
  publishedRevision?: number;
  /**
   * The topic the list's last answer named, kept in the account with
   * `publishedRevision` (null for none); absent when not known.
   */
  publishedTopicId?: string | null;
  /** When the whole board went to the trash; null while it is in use. */
  deletedAt: number | null;
  tiers: BoardTier[];
  items: BoardItem[];
  /** This device's: when the board last changed, for the order of the list. Never sent. */
  editedAt: number;
  /**
   * When it was starred, so starred boards keep an order among themselves;
   * null when it is not. Kept in the account with `favouriteChangedAt`, so the
   * star follows a signed-in person between devices (23.11.2026). Never part
   * of the fingerprint and never an edit: the edit time and Update stay.
   */
  favouritedAt: number | null;
  /**
   * When the star last changed, starred or not, on whichever device changed
   * it: the later change wins between devices. Absent on a board whose star
   * never changed since the account kept it; one starred before then counts
   * from its `favouritedAt` (favouriteChangedAtOf).
   */
  favouriteChangedAt?: number;
  /** This device's: the device a copy came from after a conflict, or null. Never sent. */
  arrivedFrom: string | null;
  /** This device's: the edit time the published copy was sent at, so "behind" can be told. Never sent. */
  publishedEditedAt: number | null;
  /** On this device only: the verified public URL for these local cover pictures and crops. */
  publishedCollage?: { key: string; url: string };
  /**
   * This device's: `publishedEditedAt` is the list's own time, guessed for a
   * board that came from the account, not the time this device sent it. The
   * board saved after a publish is a few seconds later than its list, so the
   * guess reads as behind: the list is read to tell, and when it shows the
   * board as it is, the time becomes the board's own (QA, 23.11). Never sent.
   */
  publishedEditedAtGuessed?: true;
  /** This device's, as on the phone: the topic the list goes out under. Never kept in the account. */
  topic: BoardTopic | null;
  /**
   * This device's: the person took the topic off since the last publish, so
   * the next one says so. Without it no topic is said at all, and the list
   * keeps the one it has, a moderator's move into a topic too. Never kept in the account.
   */
  topicOff?: boolean;
  /**
   * Published with no name or face, before 16.11.2026: kept in the account
   * when true, as the phone keeps it. Never sent with a publish any more.
   */
  anonymous: boolean;
  /**
   * The published list the board was saved
   * from, backed up with the board so a copy on another device still credits it.
   */
  takenFrom: string | null;
  origin?: BoardOrigin;
  rankingChoice?: RankingChoice;
  /**
   * This device's: the list the board is out as one's ranking of, when the
   * backend kept a publish as that; publishedId stays null then. Never kept in the account.
   */
  rankingOf: string | null;
  /**
   * This device's: the backend kept the last publish or Update out of the
   * feed until a moderator looks (`underReview`), so its link answers 404 to
   * everybody. Absent otherwise. Never kept in the account.
   */
  heldForReview?: boolean;
  /**
   * This device's: the list is out by its link but in no feed until staff
   * approve it (CONTRACT, Approval before the feed, 26.11.2026), as the last
   * publish answer or `lists/mine` said. Absent otherwise. Never kept in the account.
   */
  awaitingApproval?: boolean;
  /**
   * This device's: the last Update was kept but waits for staff, so others
   * still see the list as it was (CONTRACT, Updates held for staff,
   * 29.11.2026), as the last publish answer or `lists/mine` said. Absent
   * otherwise. Never kept in the account.
   */
  updateUnderReview?: boolean;
  /**
   * This device's: staff refused the last Update, and why, as `lists/mine`
   * said; others see the list as it was. Absent otherwise, and from the next
   * publish on. Never kept in the account.
   */
  updateRefused?: UpdateRefusal;
  /** A game of Play in progress, kept in the account as the app keeps it; null when none is. */
  play: SyncedPlay | null;
  /**
   * A game of a kind this site does not know yet, as the account sent it, so
   * writing the board back never ends a game another device is playing.
   * Absent otherwise; a game started here takes its place.
   */
  otherPlay?: Readonly<Record<string, unknown>>;
  /**
   * This device's: when it last wrote the game in `play`, and which game that
   * was (its stamp, from Play's syncedGames). Only a game this device wrote
   * last, untouched for 30 days, ever ends here, as the account and the phone
   * count; a game from the account or another device says nothing of its age
   * here. Absent otherwise. Never kept in the account, never in the
   * fingerprint.
   */
  playSavedAt?: { at: number; play: string };
  /**
   * A house board's only: the editor's credit for its cover, null to take it
   * off, tied to the one cover picture it was given for, so another cover
   * does not carry it. Absent says nothing, and the list keeps its own.
   * Never kept in the account.
   */
  coverCredit?: CoverCredit;
}

/** The editor's credit for a house board's cover, and the cover picture it is for. */
export interface CoverCredit {
  url: string;
  credit: EditorCredit | null;
}

/** What a card is made from: enough for a tile. */
export interface CardDraft {
  title: string;
  imageUrl: string | null;
  pictureId?: string | null;
  /** The photographer the picture's license asks to name. */
  credit?: string | null;
  /** The picture's attribution; none is kept on a card without a picture. */
  attribution?: PictureAttribution | null;
  /** Where the picture is looked at; none for its default. */
  pictureFocus?: CoverFocus | null;
  /** What it is in the catalogue it was found in. */
  catalogueId?: string | null;
  source?: ItemSource;
}

export interface TierDraft {
  label: string;
  caption: string | null;
  colorLight: string;
  colorDark: string;
}

/** The backend's ceilings, the same as for a published list. */
export const BOARD_LIMITS = {
  title: MAX_TITLE_LENGTH,
  caption: 60,
  tiers: 20,
  items: MAX_BOARD_ITEMS,
  credit: PICTURE_CREDIT_LIMIT,
} as const;

/**
 * Ranked tiers a board may have. The account counts the pool among a
 * board's tiers, where a published list sends none: a board with the full
 * twenty ranked was refused on every back-up, and never kept.
 */
export const MAX_RANKED_TIERS = BOARD_LIMITS.tiers - 1;

/** The phone's five tiers and its pool, light and dark (its `DefaultTierColors`). */
export const DEFAULT_TIER_DRAFTS: readonly TierDraft[] = [
  { label: "S", caption: null, colorLight: "#B03A32", colorDark: "#F1948C" },
  { label: "A", caption: null, colorLight: "#C06A25", colorDark: "#E9A867" },
  { label: "B", caption: null, colorLight: "#B88A00", colorDark: "#D8C05A" },
  { label: "C", caption: null, colorLight: "#3F7F55", colorDark: "#7FC393" },
  { label: "D", caption: null, colorLight: "#3C6E99", colorDark: "#86B8DE" },
];

export const POOL_COLOURS = { colorLight: "#DAD7E0", colorDark: "#46464F" } as const;

/**
 * The name the phone keeps on its pool. The site never shows it, but the
 * account refuses a tier with no name, so a board with a nameless pool
 * would never leave this device.
 */
export const POOL_LABEL = "Unranked";

export type NextUid = () => string;

/** Spaces tidied and at most `max` UTF-16 units, cut between whole characters: an emoji is never halved. */
const clip = (text: string, max: number): string => {
  const cut = text.replace(/\s+/g, " ").trim().slice(0, max);
  return (/[\uD800-\uDBFF]$/.test(cut) ? cut.slice(0, -1) : cut).trimEnd();
};

/**
 * A title with a mark after it that tells it from another board of the same
 * name. The mark is the point, so the title gives way: the account keeps
 * only so many characters and would cut the mark off, leaving two boards of
 * one name on every other device.
 */
export function markedTitle(title: string, mark: string): string {
  return `${clip(title, BOARD_LIMITS.title - mark.length - 1)} ${mark}`;
}

const captionOf = (caption: string | null): string | null => {
  if (caption === null) return null;
  const clean = clip(caption, BOARD_LIMITS.caption).trim();
  return clean.length === 0 ? null : clean;
};

/** A new board: five lettered tiers and an empty pool, the way the phone starts one. */
export function newBoard(uid: string, title: string, now: number, nextUid: NextUid): Board {
  const tiers: BoardTier[] = DEFAULT_TIER_DRAFTS.map((tier, position) => ({
    uid: nextUid(),
    position,
    ...tier,
    isPool: false,
  }));
  tiers.push({
    uid: nextUid(),
    position: tiers.length,
    label: POOL_LABEL,
    caption: null,
    ...POOL_COLOURS,
    isPool: true,
  });
  return {
    uid,
    title: clip(title, BOARD_LIMITS.title),
    displayMode: "WRAP",
    category: null,
    coverImageUrl: null,
    coverImageUrls: [],
    coverPictureId: null,
    authorName: null,
    publishedId: null,
    takenFrom: null,
    rankingOf: null,
    deletedAt: null,
    tiers,
    items: [],
    editedAt: now,
    favouritedAt: null,
    arrivedFrom: null,
    publishedEditedAt: null,
    topic: null,
    anonymous: false,
    play: null,
  };
}

const byPosition = <T extends { position: number }>(a: T, b: T): number => a.position - b.position;

/** The tiers cards are ranked into, in their order; the pool is not one of them. */
export const rankedTiers = (board: Board): BoardTier[] =>
  board.tiers.filter((tier) => !tier.isPool).sort(byPosition);

/** The pool. A board always has one; a stored board without one is given one when read. */
export const poolTier = (board: Board): BoardTier | null =>
  board.tiers.find((tier) => tier.isPool) ?? null;

/** The cards on the board, trash left out, in no particular order. */
export const liveItems = (board: Board): BoardItem[] =>
  board.items.filter((item) => item.deletedAt === null);

/**
 * The cards an account keeps in a board's trash besides its live ones. The
 * site trashes no card itself, but a board from the phone may bring some.
 */
export const BOARD_TRASH_LIMIT = 2000;

/** What the account would refuse a board for, before it is sent. */
export type BeyondAccount = "tooManyTiers" | "tooManyCards" | "tooManyTrashed";

/**
 * The account's own count, so a board it would refuse is named here instead
 * of going up on every run: twenty tiers with the pool among them, up to
 * 2000 live cards, and up to 2000 more in the trash. Null when it fits.
 */
export function beyondAccount(board: Board): BeyondAccount | null {
  if (board.tiers.length > BOARD_LIMITS.tiers) return "tooManyTiers";
  const live = liveItems(board).length;
  if (live > BOARD_LIMITS.items) return "tooManyCards";
  if (board.items.length - live > BOARD_TRASH_LIMIT) return "tooManyTrashed";
  return null;
}

/** The cards of one tier, trash left out, in their order. */
export const itemsIn = (board: Board, tierUid: string): BoardItem[] =>
  liveItems(board)
    .filter((item) => item.tierUid === tierUid)
    .sort(byPosition);

export const rankedCount = (board: Board): number => {
  const pool = poolTier(board)?.uid;
  return liveItems(board).filter((item) => item.tierUid !== pool).length;
};

export const poolCount = (board: Board): number => {
  const pool = poolTier(board)?.uid;
  return pool === undefined ? 0 : liveItems(board).filter((item) => item.tierUid === pool).length;
};

/** How many cards each ranked tier holds, in tier order: the bar on the board's card. */
export const tierShares = (board: Board): { color: string; colorDark: string; count: number }[] =>
  rankedTiers(board).map((tier) => ({
    color: tier.colorLight,
    colorDark: tier.colorDark,
    count: itemsIn(board, tier.uid).length,
  }));

/** An address only the device that made it can open: a phone's picture not sent yet. */
const DEVICE_ONLY = /^(blob:|content:|file:)/i;

/**
 * A card's picture as the site can draw it, or null for a card without one:
 * no address, an empty one, or one only another device can open (a board
 * synced from a phone may keep such a card). The board shows that card as
 * its name; a collage leaves it out rather than draw a blank tile (night W7).
 */
export const pictureOfCard = (card: Pick<BoardItem, "imageUrl">): string | null =>
  card.imageUrl === null || card.imageUrl.trim() === "" || DEVICE_ONLY.test(card.imageUrl)
    ? null
    : card.imageUrl;

/** The first few pictures on the board, for its card: only cards that have one. */
export function previewsOf(board: Board, limit = 6): string[] {
  const seen = new Set<string>();
  const pictures: string[] = [];
  const ranked = rankedTiers(board).flatMap((tier) => itemsIn(board, tier.uid));
  const pool = poolTier(board);
  const inPool = pool === null ? [] : itemsIn(board, pool.uid);
  for (const item of [...ranked, ...inPool]) {
    const picture = pictureOfCard(item);
    if (picture === null || seen.has(picture)) continue;
    seen.add(picture);
    pictures.push(picture);
    if (pictures.length === limit) break;
  }
  return pictures;
}

const touched = (board: Board, now: number): Board => ({ ...board, editedAt: now });

/** The cards of one tier numbered 0, 1, 2… in the order given. */
const renumbered = (items: readonly BoardItem[]): BoardItem[] =>
  items.map((item, position) => (item.position === position ? item : { ...item, position }));

/** Every tier's cards numbered afresh, trash keeping its place by its old number. */
function tidy(board: Board): Board {
  const items: BoardItem[] = [];
  for (const tier of board.tiers) {
    const live = board.items.filter((item) => item.tierUid === tier.uid && item.deletedAt === null);
    items.push(...renumbered([...live].sort(byPosition)));
  }
  const trashed = board.items.filter((item) => item.deletedAt !== null);
  return { ...board, items: [...items, ...trashed] };
}

/** A title emptied keeps the old one, as on the phone. */
export function rename(board: Board, title: string, now: number): Board {
  const next = clip(title, BOARD_LIMITS.title);
  return next === "" || next === board.title ? board : touched({ ...board, title: next }, now);
}

/** A topic lives inside one section: another section leaves the list without one. */
export const setCategory = (board: Board, category: string | null, now: number): Board =>
  category === board.category ? board : touched({ ...board, category, topic: null }, now);

const sameTopic = (a: BoardTopic | null, b: BoardTopic | null): boolean =>
  a === null || b === null
    ? a === b
    : a.id === b.id &&
      (a.id !== null || a.name === b.name) &&
      (a.waiting ?? false) === (b.waiting ?? false) &&
      (a.learned ?? false) === (b.learned ?? false);

/** Sent: a topic taken off is off on the list, and the next publish need not say so again. */
export function topicSent(board: Board): Board {
  if (board.topicOff === undefined) return board;
  const { topicOff: _sent, ...rest } = board;
  return rest;
}

/** The topic goes out with the next publish, so a new one leaves the published copy behind. */
export const setTopic = (board: Board, topic: BoardTopic | null, now: number): Board =>
  sameTopic(topic, board.topic)
    ? board
    : touched(
        topic === null ? { ...board, topic, topicOff: true } : { ...topicSent(board), topic },
        now,
      );

/**
 * What the backend made of the board's topic: a proposed name has an id once
 * it is sent, and a waiting one may since have been decided. The published
 * copy has it already, so the board is not behind it.
 */
export const settleTopic = (board: Board, topic: BoardTopic | null): Board =>
  sameTopic(topic, board.topic) ? board : { ...board, topic };

export const setDisplayMode = (board: Board, displayMode: DisplayMode, now: number): Board =>
  displayMode === board.displayMode ? board : touched({ ...board, displayMode }, now);

/**
 * Starring is a time rather than a flag, so starred boards keep an order.
 * `now` is when the star changed, so the later change wins between devices.
 * Not an edit of the list: the edit time stays, and Update with it.
 */
export const setFavourite = (board: Board, at: number | null, now: number): Board =>
  at === board.favouritedAt ? board : { ...board, favouritedAt: at, favouriteChangedAt: now };

/**
 * When the star last changed, as it goes to the account; null when it never
 * did. A star from before the account kept it counts from when it was given,
 * so it goes up once and a later change on another device still wins over it.
 */
export const favouriteChangedAtOf = (board: Board): number | null =>
  board.favouriteChangedAt ?? board.favouritedAt;

/**
 * The star as the account has it, taken only when it changed later than the
 * one here; a copy that says nothing of the star leaves this one alone. Only
 * the star moves: not the edit time, not the fingerprint.
 */
export function takeFavourite(
  board: Board,
  favouritedAt: number | null,
  changedAt: number | undefined,
): Board {
  if (changedAt === undefined) return board;
  const own = favouriteChangedAtOf(board);
  if (own !== null && changedAt <= own) return board;
  return { ...board, favouritedAt, favouriteChangedAt: changedAt };
}

/**
 * The own photo a cover of these pictures shows, by id: only a cover of one
 * picture, which is a card's own photo or the one the account already named.
 */
export function coverPictureOf(board: Board, pictures: readonly string[]): string | null {
  const [only] = pictures;
  if (pictures.length !== 1 || only === undefined) return null;
  const card = board.items.find(
    (item) => item.deletedAt === null && item.pictureId !== null && item.imageUrl === only,
  );
  if (card !== undefined) return card.pictureId;
  return only === board.coverImageUrl ? board.coverPictureId : null;
}

/**
 * No pictures leave the cover to the cards, one is the cover itself, two to
 * six make a collage. Another cover drops the editor's credit for the old one.
 */
export function setCover(board: Board, pictures: readonly string[], now: number): Board {
  const chosen = [...new Set(pictures)].slice(0, 6);
  if (
    chosen.join("\n") === board.coverImageUrls.join("\n") &&
    (chosen.length > 0 || (board.coverPictureId === null && board.coverImageUrl === null))
  )
    return board;
  // Another picture starts in the middle: the old one's place says nothing of it.
  const { coverCredit, coverFocus: _placed, ...uncredited } = board;
  return touched(
    {
      ...uncredited,
      ...(chosen.length === 1 && coverCredit?.url === chosen[0] ? { coverCredit } : {}),
      coverImageUrls: chosen,
      coverImageUrl: chosen.length === 1 ? (chosen[0] ?? null) : null,
      coverPictureId: coverPictureOf(board, chosen),
    },
    now,
  );
}

/** The cover is one picture, by address or as an own photo: the only kind a focus places. */
export const hasSingleCover = (board: Board): boolean =>
  board.coverImageUrls.length === 1 ||
  (board.coverImageUrls.length === 0 && (board.coverPictureId ?? board.coverImageUrl) !== null);

/** Where the single cover is looked at; null for its default, a collage or no cover. */
export function coverFocusOf(board: Board): CoverFocus | null {
  const focus = board.coverFocus;
  return focus === undefined || !hasSingleCover(board) ? null : focus;
}

/**
 * Another part of the single cover to show; null takes the focus off, and
 * the cover shows as its shape has it (Adjust cover gives null for that).
 */
export function setCoverFocus(board: Board, focus: CoverFocus | null, now: number): Board {
  if (!hasSingleCover(board)) return board;
  const next = focus === null ? null : roundedFocus(focus);
  if (sameFocus(coverFocusOf(board), next)) return board;
  const { coverFocus: _was, ...rest } = board;
  return touched(next === null ? rest : { ...rest, coverFocus: next }, now);
}

/** Published, updated or taken down: the published copy now reflects the board as it stands. */
export const setPublished = (
  board: Board,
  publishedId: string | null,
  authorName: string | null,
  now: number,
): Board => ({
  ...unguessed(
    unheld(unawaited(unreviewed(publishedId === board.publishedId ? board : unbased(board)))),
  ),
  publishedId,
  rankingOf: null,
  authorName,
  editedAt: now,
  publishedEditedAt: publishedId === null ? null : now,
});

/** Another list or none: what the board knew of its list's versions is not this one's. */
const unbased = (board: Board): Board => {
  if (board.publishedRevision === undefined && board.publishedTopicId === undefined) return board;
  const { publishedRevision: _revision, publishedTopicId: _topic, ...rest } = board;
  return rest;
};

/**
 * The board's content stands on this revision of its list, the topic the
 * answer named with it (CONTRACT, An Update's outcome). Not an edit.
 */
export const setPublishedBase = (
  board: Board,
  revision: number | undefined,
  topicId?: string | null,
): Board => ({
  ...board,
  ...(revision === undefined ? {} : { publishedRevision: revision }),
  ...(topicId === undefined ? {} : { publishedTopicId: topicId }),
});

/** Sent from here: its time of sending is known, not guessed. */
const unguessed = (board: Board): Board => {
  if (board.publishedEditedAtGuessed === undefined) return board;
  const { publishedEditedAtGuessed: _guessed, ...rest } = board;
  return rest;
};

/**
 * A board whose sending time was guessed, found the same as its list: it went
 * out as it is, and nothing is left for Update.
 */
export const sentAsItIs = (board: Board): Board => ({
  ...unguessed(board),
  publishedEditedAt: board.editedAt,
});

/** The board without the hold: a fresh answer, or none, says whether it still waits. */
const unheld = (board: Board): Board => {
  if (board.heldForReview === undefined) return board;
  const { heldForReview: _held, ...rest } = board;
  return rest;
};

/** The board without the wait for approval: a fresh answer, or none, says whether it still waits. */
const unawaited = (board: Board): Board => setAwaiting(board, false);

/** Waiting for staff's approval before the feed or not, as the backend last said. */
export const setAwaiting = (board: Board, waits: boolean): Board => {
  if (waits) return board.awaitingApproval === true ? board : { ...board, awaitingApproval: true };
  if (board.awaitingApproval === undefined) return board;
  const { awaitingApproval: _waits, ...rest } = board;
  return rest;
};

/** The board without its Update's review: a fresh answer, or none, says what became of it. */
const unreviewed = (board: Board): Board => setUpdateReview(board, false, null);

/**
 * Its last Update waiting for staff, refused with a reason, or neither, as
 * the backend last said (CONTRACT, Updates held for staff).
 */
export const setUpdateReview = (
  board: Board,
  waits: boolean,
  refused: UpdateRefusal | null,
): Board => {
  const kept = refused === null ? null : { reason: refused.reason, at: refused.at };
  if (
    (board.updateUnderReview === true) === waits &&
    sameRefusal(board.updateRefused ?? null, kept)
  ) {
    return board;
  }
  const { updateUnderReview: _waits, updateRefused: _refused, ...rest } = board;
  return {
    ...rest,
    ...(waits ? { updateUnderReview: true } : {}),
    ...(kept === null ? {} : { updateRefused: kept }),
  };
};

export const sameRefusal = (a: UpdateRefusal | null, b: UpdateRefusal | null): boolean =>
  a === b || (a !== null && b !== null && a.reason === b.reason && a.at === b.at);

/** Held for a moderator or not, as the backend's answer to a publish or Update said. */
export const setHeld = (board: Board, held: boolean): Board =>
  held ? { ...board, heldForReview: true } : unheld(board);

/**
 * Out as one's ranking of the list it was saved from, or no longer: the
 * backend's answer to a copy published as it came. The author's name stays,
 * since the cards are still theirs.
 */
export const setRanking = (board: Board, listId: string | null, now: number): Board => ({
  ...unguessed(unheld(unawaited(unreviewed(board)))),
  publishedId: null,
  rankingOf: listId,
  ...(board.takenFrom !== null
    ? { rankingChoice: listId !== null ? ("ranking" as const) : ("private" as const) }
    : {}),
  editedAt: now,
  publishedEditedAt: listId === null ? null : now,
});

/** Out in public: as a list of its own, or as one's ranking of another. */
export const isOut = (board: Board): boolean =>
  board.publishedId !== null || board.rankingOf !== null;

/**
 * Somebody else's list saved here: taken from their list, or still carrying
 * their name, and not made one's own by publishing it. Out as one's ranking of
 * it, it is still theirs: Your lists says Public on it, and its filter keeps it.
 */
export const isSavedCopy = (board: Board): boolean =>
  board.publishedId === null && (board.takenFrom !== null || board.authorName !== null);

/** Whether the board moved on since its published copy was sent. */
export const isBehind = (board: Board): boolean =>
  isOut(board) && board.publishedEditedAt !== null && board.editedAt > board.publishedEditedAt;

/** Insert new cards before the existing pool, keeping their input order. */
export function addToPool(
  board: Board,
  drafts: readonly CardDraft[],
  now: number,
  nextUid: NextUid,
  beforeExisting?: ReadonlySet<string>,
): Board {
  const pool = poolTier(board);
  if (pool === null || drafts.length === 0) return board;
  const room = BOARD_LIMITS.items - liveItems(board).length;
  const taken = drafts.slice(0, Math.max(0, room));
  if (taken.length === 0) return board;
  const existing = itemsIn(board, pool.uid);
  // A progressive batch keeps inserting before the cards present when it began.
  // Another single add can still take the front while a batch picture is loading.
  const boundary = beforeExisting ? existing.findIndex((item) => beforeExisting.has(item.uid)) : 0;
  const at = boundary < 0 ? existing.length : boundary;
  let position = at;
  const added: BoardItem[] = taken.flatMap((draft) => {
    const title = clip(draft.title, BOARD_LIMITS.title).trim();
    // A card with a picture may have no name; one without needs one.
    if (title.length === 0 && !hasPicture(draft)) return [];
    return [
      {
        uid: nextUid(),
        pictureId: draft.pictureId ?? null,
        tierUid: pool.uid,
        position: position++,
        title,
        imageUrl: draft.imageUrl,
        credit: creditOf(draft.credit),
        ...attributionField(draft.imageUrl, draft.attribution),
        ...(draft.imageUrl === null || (draft.pictureFocus ?? null) === null
          ? {}
          : { pictureFocus: draft.pictureFocus! }),
        ...(draft.catalogueId == null ? {} : { catalogueId: draft.catalogueId }),
        source: draft.source ?? "MANUAL",
        deletedAt: null,
      },
    ];
  });
  if (added.length === 0) return board;
  const positions = new Map(existing.map((item, i) => [item.uid, i < at ? i : i + added.length]));
  const items = board.items.map((item) => {
    const next = positions.get(item.uid);
    return next === undefined || item.position === next ? item : { ...item, position: next };
  });
  return touched({ ...board, items: [...items, ...added] }, now);
}

/** A card's picture, all that goes with it: where it is shown from, our copy's id, whom it names. */
export interface CardPicture {
  imageUrl: string | null;
  pictureId: string | null;
  credit: string | null;
  attribution?: PictureAttribution | null;
  /** Where the picture is looked at; none for its default. */
  pictureFocus?: CoverFocus | null;
  source: ItemSource;
}

/** The picture a card has now, to give back by Undo. */
export const pictureOf = (item: BoardItem): CardPicture => ({
  imageUrl: item.imageUrl,
  pictureId: item.pictureId,
  credit: item.credit,
  attribution: item.attribution ?? null,
  pictureFocus: item.pictureFocus ?? null,
  source: item.source,
});

/**
 * Another picture on a card: its name and its place stay, only its picture
 * and what goes with it change. A cover that showed the old picture shows
 * the new one in its place, unless another card still shows the old.
 */
export function setPicture(
  board: Board,
  itemUid: string,
  picture: CardPicture,
  now: number,
): Board {
  const card = board.items.find((item) => item.uid === itemUid && item.deletedAt === null);
  if (card === undefined) return board;
  const { attribution: _was, pictureFocus: placed, ...rest } = card;
  // The same picture again (a link's answer that came twice, or late) keeps
  // the place chosen on it meanwhile; a focus said with the picture (Undo's)
  // is the one it goes with.
  const same = picture.imageUrl === card.imageUrl && picture.pictureId === card.pictureId;
  const focus =
    picture.imageUrl === null
      ? null
      : picture.pictureFocus !== undefined
        ? picture.pictureFocus
        : same
          ? (placed ?? null)
          : null;
  const changed: BoardItem = {
    ...rest,
    imageUrl: picture.imageUrl,
    pictureId: picture.pictureId,
    credit: creditOf(picture.credit),
    ...attributionField(picture.imageUrl, picture.attribution),
    // A focus is its own picture's: another picture starts at its default.
    ...(focus === null ? {} : { pictureFocus: focus }),
    source: picture.source,
  };
  const items = board.items.map((item) => (item === card ? changed : item));
  const next = touched({ ...board, items }, now);
  const old = card.imageUrl;
  if (
    old === null ||
    !board.coverImageUrls.includes(old) ||
    items.some((i) => i.imageUrl === old)
  ) {
    return next;
  }
  const cover = board.coverImageUrls.map((url) =>
    url === old && picture.imageUrl !== null ? picture.imageUrl : url,
  );
  return setCover(
    next,
    cover.filter((url) => url !== old),
    now,
  );
}

/**
 * Another part of a card's picture to show on its tile; null puts back the
 * picture's default (Adjust picture gives null for that). A card without a
 * picture has none.
 */
export function setPictureFocus(
  board: Board,
  itemUid: string,
  focus: CoverFocus | null,
  now: number,
): Board {
  const card = board.items.find((item) => item.uid === itemUid && item.deletedAt === null);
  if (card === undefined || card.imageUrl === null) return board;
  const next = focus === null ? null : roundedFocus(focus);
  if (sameFocus(card.pictureFocus ?? null, next)) return board;
  const { pictureFocus: _was, ...rest } = card;
  const changed: BoardItem = next === null ? rest : { ...rest, pictureFocus: next };
  return touched(
    { ...board, items: board.items.map((item) => (item === card ? changed : item)) },
    now,
  );
}

/**
 * Another name on a card, within the length a card is made with: its picture
 * and its place stay. A card with a picture may lose its name and show the
 * picture alone; one without keeps the old name when it is emptied.
 */
export function renameItem(board: Board, itemUid: string, title: string, now: number): Board {
  const card = board.items.find((item) => item.uid === itemUid && item.deletedAt === null);
  const next = clip(title, BOARD_LIMITS.title).trim();
  if (card === undefined || next === card.title) return board;
  if (next === "" && !hasPicture(card)) return board;
  // Under another name it may be another thing: only a card that had none stays what it was found as.
  const { catalogueId: known, ...bare } = card;
  const named = {
    ...bare,
    ...(known === undefined || card.title !== "" ? {} : { catalogueId: known }),
    title: next,
  };
  return touched(
    { ...board, items: board.items.map((item) => (item === card ? named : item)) },
    now,
  );
}

/** Where each card's picture is looked at, by its address: a collage cell cut as its card is. */
export function cardFocusByPicture(board: Board): Map<string, CoverFocus> {
  const found = new Map<string, CoverFocus>();
  for (const item of board.items) {
    if (item.deletedAt !== null || item.imageUrl === null || item.pictureFocus === undefined)
      continue;
    if (!found.has(item.imageUrl)) found.set(item.imageUrl, item.pictureFocus);
  }
  return found;
}

/**
 * A house editor's own credit on a card's picture, or, with null, the credit
 * taken off. A card without a picture has nothing to credit.
 */
export function setCardCredit(
  board: Board,
  itemUid: string,
  credit: EditorCredit | null,
  now: number,
): Board {
  const card = board.items.find((item) => item.uid === itemUid && item.deletedAt === null);
  if (card === undefined || card.imageUrl === null) return board;
  let attribution: PictureAttribution;
  if (credit !== null) {
    attribution = withEditorCredit(card.attribution, credit, card.pictureId !== null);
  } else if (card.attribution?.manual === true) {
    attribution = withoutEditorCredit(card.attribution);
  } else return board;
  const items = board.items.map((item) => (item === card ? { ...item, attribution } : item));
  return touched({ ...board, items }, now);
}

/**
 * A house editor's own credit on the cover, or, with null, the cover's credit
 * taken off: only a cover of one picture has one.
 */
export function setCoverCredit(board: Board, credit: EditorCredit | null, now: number): Board {
  const [url] = board.coverImageUrls;
  if (board.coverImageUrls.length !== 1 || url === undefined) return board;
  return touched({ ...board, coverCredit: { url, credit } }, now);
}

/** The editor's credit for the board's cover as it stands; undefined says nothing of it. */
export function coverCreditOf(board: Board): EditorCredit | null | undefined {
  const [url] = board.coverImageUrls;
  const kept = board.coverCredit;
  return board.coverImageUrls.length === 1 && kept !== undefined && kept.url === url
    ? kept.credit
    : undefined;
}

/** A card to the front of the pool, the rest after it in their order: a card just made is seen first. */
export function toPoolFront(board: Board, itemUid: string, now: number): Board {
  const pool = poolTier(board);
  return pool === null ? board : moveItem(board, itemUid, pool.uid, 0, now);
}

/** A card to a tier at a place among its cards; past the end means last. The same move again changes nothing. */
export function moveItem(
  board: Board,
  itemUid: string,
  toTierUid: string,
  toPosition: number,
  now: number,
): Board {
  const moved = board.items.find((item) => item.uid === itemUid && item.deletedAt === null);
  if (moved === undefined || !board.tiers.some((tier) => tier.uid === toTierUid)) return board;
  const target = itemsIn(board, toTierUid).filter((item) => item.uid !== itemUid);
  const at = Math.max(0, Math.min(toPosition, target.length));
  if (moved.tierUid === toTierUid && itemsIn(board, toTierUid)[at]?.uid === itemUid) return board;
  target.splice(at, 0, { ...moved, tierUid: toTierUid });
  const others = board.items.filter(
    (item) => item.uid !== itemUid && !(item.tierUid === toTierUid && item.deletedAt === null),
  );
  return touched(tidy({ ...board, items: [...others, ...renumbered(target)] }), now);
}

/**
 * The whole arrangement at once, from the board on screen: one row of card
 * uids per ranked tier, in tier order. Cards in no row are in the pool, in
 * the order they had, unless `poolOrder` gives the pool's as drawn: those
 * cards then take the pool's places among them in that order, and a card it
 * does not name (one added meanwhile) keeps its place. Nothing changed means
 * the same board back.
 */
export function arrangeItems(
  board: Board,
  rows: readonly (readonly string[])[],
  now: number,
  poolOrder?: readonly string[],
): Board {
  const pool = poolTier(board);
  if (pool === null) return board;
  const tiers = rankedTiers(board);
  const place = new Map<string, { tierUid: string; position: number }>();
  tiers.forEach((tier, index) => {
    (rows[index] ?? []).forEach((uid, position) => {
      if (!place.has(uid)) place.set(uid, { tierUid: tier.uid, position });
    });
  });
  const tierOrder = new Map([pool, ...tiers].map((tier, i) => [tier.uid, i]));
  const unplaced = liveItems(board)
    .filter((item) => !place.has(item.uid))
    .sort(
      (a, b) =>
        (tierOrder.get(a.tierUid) ?? Infinity) - (tierOrder.get(b.tierUid) ?? Infinity) ||
        a.position - b.position,
    );
  const inPool = reorderedSlots(
    unplaced.map((item) => item.uid),
    poolOrder ?? [],
  );
  inPool.forEach((uid, position) => place.set(uid, { tierUid: pool.uid, position }));

  let changed = false;
  const items = board.items.map((item) => {
    const to = item.deletedAt === null ? place.get(item.uid) : undefined;
    if (to === undefined || (to.tierUid === item.tierUid && to.position === item.position)) {
      return item;
    }
    changed = true;
    return { ...item, ...to };
  });
  return changed ? touched({ ...board, items }, now) : board;
}

/**
 * The cards in their order, with the ones `order` names put in its order
 * into the places those same cards held: the others stay where they were.
 */
function reorderedSlots(cards: readonly string[], order: readonly string[]): string[] {
  const present = new Set(cards);
  const named = [...new Set(order)].filter((uid) => present.has(uid));
  const moving = new Set(named);
  let next = 0;
  return cards.map((uid) => (moving.has(uid) ? named[next++]! : uid));
}

/**
 * Off the board for good: only lists go to the trash, a card does not. Undo
 * hands the card to putBack, which puts it where it was.
 */
export function removeItem(board: Board, itemUid: string, now: number): Board {
  const gone = board.items.find((item) => item.uid === itemUid);
  if (gone === undefined) return board;
  const items = board.items.filter((item) => item.uid !== itemUid);
  // Its picture leaves the cover with it, unless another card still shows it:
  // a card taken off the list must not stay its public face.
  const coverImageUrls =
    gone.imageUrl === null || items.some((item) => item.imageUrl === gone.imageUrl)
      ? board.coverImageUrls
      : board.coverImageUrls.filter((url) => url !== gone.imageUrl);
  const { coverFocus: _placed, ...unplaced } = board;
  return touched(
    tidy({
      ...(coverImageUrls === board.coverImageUrls ? board : unplaced),
      items,
      ...(coverImageUrls === board.coverImageUrls
        ? {}
        : {
            coverImageUrls,
            coverImageUrl: coverImageUrls.length === 1 ? (coverImageUrls[0] ?? null) : null,
            coverPictureId: coverPictureOf({ ...board, items }, coverImageUrls),
          }),
    }),
    now,
  );
}

/**
 * A removed card back, for Undo: where it was, as restoreItem places it. Its
 * picture goes back into the cover it left, `cover` being the cover's pictures
 * before the removal: Undo puts the board back as it was, and the next Update
 * must not publish a collage short of it.
 */
export function putBack(
  board: Board,
  card: BoardItem,
  now: number,
  cover: readonly string[] = [],
): Board {
  if (board.items.some((item) => item.uid === card.uid)) return board;
  const back = restoreItem(
    { ...board, items: [...board.items, { ...card, deletedAt: now }] },
    card.uid,
    now,
  );
  const picture = card.imageUrl;
  if (picture === null || !cover.includes(picture) || back.coverImageUrls.includes(picture)) {
    return back;
  }
  // In its old place among the pictures still chosen; the rest keep their order.
  const before = cover.slice(0, cover.indexOf(picture));
  const at = back.coverImageUrls.filter((url) => before.includes(url)).length;
  const coverImageUrls = [...back.coverImageUrls];
  coverImageUrls.splice(at, 0, picture);
  return setCover(back, coverImageUrls, now);
}

/** Back where it was, or at the end of its tier if the place has since been taken; to the pool if the tier is gone. */
export function restoreItem(board: Board, itemUid: string, now: number): Board {
  const item = board.items.find((card) => card.uid === itemUid && card.deletedAt !== null);
  if (item === undefined) return board;
  const tierUid = board.tiers.some((tier) => tier.uid === item.tierUid)
    ? item.tierUid
    : (poolTier(board)?.uid ?? item.tierUid);
  const row = itemsIn(board, tierUid);
  const at = Math.min(item.position, row.length);
  row.splice(at, 0, { ...item, tierUid, deletedAt: null });
  const others = board.items.filter(
    (card) => card.uid !== itemUid && !(card.tierUid === tierUid && card.deletedAt === null),
  );
  return touched(tidy({ ...board, items: [...others, ...renumbered(row)] }), now);
}

// The trash and back leave the last edit as it was, as the phone's do: a list
// restored or undone goes back to its place in Recent, not to the top.
export const trashBoard = (board: Board, now: number): Board =>
  board.deletedAt === null ? { ...board, deletedAt: now } : board;

export const restoreBoard = (board: Board): Board =>
  board.deletedAt === null ? board : { ...board, deletedAt: null };

/** S, A, B, C, D, then E, F, … past the letters, a number. */
export function nextTierLabel(board: Board): string {
  const taken = new Set(rankedTiers(board).map((tier) => tier.label.trim().toUpperCase()));
  for (const letter of "SABCDEFGHIJKLMNOPQRTUVWXYZ") {
    if (!taken.has(letter)) return letter;
  }
  return String(rankedTiers(board).length + 1);
}

/** A tier at the end of the ranked ones; the pool stays last. */
export function addTier(board: Board, draft: TierDraft, now: number, nextUid: NextUid): Board {
  const ranked = rankedTiers(board);
  if (ranked.length >= MAX_RANKED_TIERS) return board;
  const label = clip(draft.label, BOARD_LIMITS.title).trim();
  if (label.length === 0) return board;
  const tier: BoardTier = {
    uid: nextUid(),
    position: ranked.length,
    label,
    caption: captionOf(draft.caption),
    colorLight: draft.colorLight,
    colorDark: draft.colorDark,
    isPool: false,
  };
  const pool = poolTier(board);
  const tiers = [
    ...ranked,
    tier,
    ...(pool === null ? [] : [{ ...pool, position: ranked.length + 1 }]),
  ];
  return touched({ ...board, tiers }, now);
}

export function editTier(board: Board, tierUid: string, draft: TierDraft, now: number): Board {
  const tier = board.tiers.find((t) => t.uid === tierUid);
  if (tier === undefined || tier.isPool) return board;
  const label = clip(draft.label, BOARD_LIMITS.title).trim();
  if (label.length === 0) return board;
  const next: BoardTier = {
    ...tier,
    label,
    caption: captionOf(draft.caption),
    colorLight: draft.colorLight,
    colorDark: draft.colorDark,
  };
  if (
    next.label === tier.label &&
    next.caption === tier.caption &&
    next.colorLight === tier.colorLight &&
    next.colorDark === tier.colorDark
  ) {
    return board;
  }
  return touched({ ...board, tiers: board.tiers.map((t) => (t.uid === tierUid ? next : t)) }, now);
}

/**
 * The tier goes; its cards go to the pool after the ones there. Its cards in
 * the trash go there too, still in the trash, as on the phone: a card naming
 * a tier the board no longer has is dropped when the board is read, and the
 * account refuses such a board.
 */
export function removeTier(board: Board, tierUid: string, now: number): Board {
  const tier = board.tiers.find((t) => t.uid === tierUid);
  const pool = poolTier(board);
  if (tier === undefined || tier.isPool || pool === null || rankedTiers(board).length <= 1) {
    return board;
  }
  let position = itemsIn(board, pool.uid).length;
  const live = board.items.map((item) =>
    item.tierUid === tierUid && item.deletedAt === null
      ? { ...item, tierUid: pool.uid, position: position++ }
      : item,
  );
  const items = live.map((item) =>
    item.tierUid === tierUid ? { ...item, tierUid: pool.uid, position: position++ } : item,
  );
  const tiers = board.tiers
    .filter((t) => t.uid !== tierUid)
    .sort(byPosition)
    .map((t, index) => ({ ...t, position: index }));
  return touched({ ...board, tiers, items }, now);
}

/** The tier back where it stood, with the cards it had. The undo of removeTier. */
export function restoreTier(
  board: Board,
  tier: BoardTier,
  itemUids: readonly string[],
  now: number,
): Board {
  if (
    board.tiers.some((t) => t.uid === tier.uid) ||
    rankedTiers(board).length >= MAX_RANKED_TIERS
  ) {
    return board;
  }
  const ranked = rankedTiers(board);
  const at = Math.min(tier.position, ranked.length);
  ranked.splice(at, 0, { ...tier, isPool: false });
  const pool = poolTier(board);
  const tiers = [
    ...ranked.map((t, index) => ({ ...t, position: index })),
    ...(pool === null ? [] : [{ ...pool, position: ranked.length }]),
  ];
  const back = new Map(itemUids.map((uid, position) => [uid, position]));
  const items = board.items.map((item) => {
    const position = item.deletedAt === null ? back.get(item.uid) : undefined;
    return position === undefined ? item : { ...item, tierUid: tier.uid, position };
  });
  return touched(tidy({ ...board, tiers, items }), now);
}

/** Everything stands in the board's one tier, with nothing in the pool: no tiers to speak of yet. */
export const hasOneFullTier = (board: Board): boolean => {
  const [tier, second] = rankedTiers(board);
  const pool = poolTier(board);
  return (
    tier !== undefined &&
    second === undefined &&
    pool !== null &&
    itemsIn(board, pool.uid).length === 0 &&
    itemsIn(board, tier.uid).length > 0
  );
};

/** A tier just as the site makes it, under one of the standard names: nobody has renamed or recoloured it. */
const isStandard = (tier: BoardTier): boolean =>
  DEFAULT_TIER_DRAFTS.some(
    (draft) =>
      draft.label === tier.label &&
      draft.caption === tier.caption &&
      draft.colorLight === tier.colorLight &&
      draft.colorDark === tier.colorDark,
  );

/**
 * S to D for a board of one tier (Play's "Place into S–D", design brief of
 * 22.12), top to bottom as the app has them: the board's own tier stays under
 * the letters, or stands for its letter when it is named by one. `left` is
 * that own tier when it is no letter: a game sorts its cards out of it. Null
 * for a board of any other shape.
 */
export function standardRows(
  board: Board,
): { rows: (BoardTier | TierDraft)[]; left: string | null } | null {
  const [own] = rankedTiers(board);
  if (own === undefined || !hasOneFullTier(board)) return null;
  const name = own.label.trim().toUpperCase();
  const letters = DEFAULT_TIER_DRAFTS.map((draft) => (draft.label === name ? own : draft));
  return letters.includes(own)
    ? { rows: letters, left: null }
    : { rows: [...letters, own], left: own.uid };
}

/** The board with the tiers of standardRows it lacks, empty; `added` is which those are, `uidOf` their ids by letter. */
export function addStandardTiers(
  board: Board,
  now: number,
  uidOf: (letter: string) => string,
): { board: Board; added: string[] } {
  const standard = standardRows(board);
  const pool = poolTier(board);
  if (standard === null || pool === null) return { board, added: [] };
  const added: string[] = [];
  const ranked = standard.rows.map((row, position): BoardTier => {
    if ("uid" in row) return { ...row, position };
    const uid = uidOf(row.label);
    added.push(uid);
    return { uid, position, ...row, isPool: false };
  });
  const tiers = [...ranked, { ...pool, position: ranked.length }];
  return { board: touched(tidy({ ...board, tiers }), now), added };
}

/**
 * Without those of `uids` that are still as addStandardTiers made them: empty,
 * the trash counted, and not renamed. The same board when none is.
 */
export function withoutAddedTiers(board: Board, uids: readonly string[], now: number): Board {
  const filled = new Set(board.items.map((item) => item.tierUid));
  const gone = new Set(
    rankedTiers(board)
      .filter((tier) => uids.includes(tier.uid) && !filled.has(tier.uid) && isStandard(tier))
      .map((tier) => tier.uid),
  );
  if (gone.size === 0 || gone.size === rankedTiers(board).length) return board;
  const tiers = board.tiers
    .filter((tier) => !gone.has(tier.uid))
    .sort((a, b) => a.position - b.position)
    .map((tier, position) => ({ ...tier, position }));
  return touched(tidy({ ...board, tiers }), now);
}

/** The ranked tiers in a new order; one not named keeps to the end, the pool stays last. */
export function reorderTiers(board: Board, orderedUids: readonly string[], now: number): Board {
  const ranked = rankedTiers(board);
  const wanted = orderedUids.filter((uid, index) => orderedUids.indexOf(uid) === index);
  const ordered = [
    ...wanted.flatMap((uid) => ranked.filter((tier) => tier.uid === uid)),
    ...ranked.filter((tier) => !wanted.includes(tier.uid)),
  ];
  if (ordered.every((tier, index) => tier.uid === ranked[index]?.uid)) return board;
  const pool = poolTier(board);
  const tiers = [
    ...ordered.map((tier, index) => ({ ...tier, position: index })),
    ...(pool === null ? [] : [{ ...pool, position: ordered.length }]),
  ];
  return touched({ ...board, tiers }, now);
}

// ---- The list of boards -----------------------------------------------------

/** Your lists in order of the last touch, by name, by most ranked, or by most still in the pool. */
export type BoardSort = "recent" | "name" | "ranked" | "pool";
export const BOARD_SORTS: readonly BoardSort[] = ["recent", "name", "ranked", "pool"];

/** All of them, the ones still being ranked, the public ones, or copies of somebody else's list. */
export type BoardShow = "all" | "inProgress" | "public" | "saved";
export const BOARD_SHOWS: readonly BoardShow[] = ["all", "inProgress", "public", "saved"];

export interface BoardFilters {
  show?: BoardShow;
  /** Words from the search field: case-insensitive, anywhere in the name. */
  query?: string;
}

export interface BoardArrangement {
  favourites: Board[];
  rest: Board[];
}

/**
 * In progress: something waits in the pool, or nothing is ranked yet. Saved
 * from others: a copy of somebody's list, which publishing makes one's own.
 */
const shows = (board: Board, show: BoardShow): boolean => {
  switch (show) {
    case "inProgress":
      return poolCount(board) > 0 || rankedCount(board) === 0;
    case "public":
      return isOut(board);
    case "saved":
      return isSavedCopy(board);
    default:
      return true;
  }
};

const keeps = (board: Board, filters: BoardFilters): boolean => {
  if (board.deletedAt !== null || !shows(board, filters.show ?? "all")) return false;
  const needle = filters.query?.trim() ?? "";
  return needle === "" || holds(board.title, needle);
};

/** By last touch, then by uid: two boards made in the same millisecond still have to sit somewhere. */
const byRecent = (a: Board, b: Board): number =>
  b.editedAt - a.editedAt || b.uid.localeCompare(a.uid);

const comparator = (sort: BoardSort) => (a: Board, b: Board) => {
  switch (sort) {
    case "name":
      // In the site's language, not the browser's: Polish puts Ć after C, English beside it.
      return (
        a.title.localeCompare(b.title, currentLocale(), { sensitivity: "base" }) || byRecent(a, b)
      );
    case "ranked":
      return rankedCount(b) - rankedCount(a) || byRecent(a, b);
    case "pool":
      return poolCount(b) - poolCount(a) || byRecent(a, b);
    default:
      return byRecent(a, b);
  }
};

/**
 * Starred first, newest star on top, then the rest in the chosen order. The
 * phone's `BoardOrder`: a filter never reshuffles what stays on screen.
 */
export function arrangeBoards(
  boards: readonly Board[],
  sort: BoardSort,
  filters: BoardFilters = {},
): BoardArrangement {
  const kept = boards.filter((board) => keeps(board, filters));
  const favourites = kept
    .filter((board) => board.favouritedAt !== null)
    .sort((a, b) => (b.favouritedAt ?? 0) - (a.favouritedAt ?? 0));
  const rest = kept.filter((board) => board.favouritedAt === null).sort(comparator(sort));
  return { favourites, rest };
}

/**
 * Headings only when both groups show and nothing narrows the list: under a
 * filter or a search the screen is an answer, and pinning something above it
 * is a second question nobody asked.
 */
export const shouldGroup = (arrangement: BoardArrangement, narrowed: boolean): boolean =>
  !narrowed && arrangement.favourites.length > 0 && arrangement.rest.length > 0;

export const isNarrowed = (filters: BoardFilters): boolean =>
  (filters.show ?? "all") !== "all" || (filters.query?.trim() ?? "") !== "";

// ---- The trash --------------------------------------------------------------

export interface TrashEntry {
  board: Board;
  deletedAt: number;
  itemCount: number;
}

/**
 * Deleted boards, newest first. Only lists go to the trash: a card trashed on
 * a device from before stays hidden, and goes when the trash is emptied.
 */
export function trashEntriesOf(boards: readonly Board[]): TrashEntry[] {
  return boards
    .filter((board) => board.deletedAt !== null)
    .map((board) => ({
      board,
      deletedAt: board.deletedAt ?? 0,
      itemCount: liveItems(board).length,
    }))
    .sort((a, b) => b.deletedAt - a.deletedAt);
}

/**
 * Cards in the trash on boards that are not: a device from before, or the
 * phone, trashed them. The trash does not list them, but emptying it clears
 * them, and a board with too many is not backed up until it does (QA W52).
 */
export function trashedCardCount(boards: readonly Board[]): number {
  return boards
    .filter((board) => board.deletedAt === null)
    .reduce((n, board) => n + board.items.filter((item) => item.deletedAt !== null).length, 0);
}

/** Every board without its trash, and every trashed board gone: what emptying the trash leaves. */
export function withoutTrash(boards: readonly Board[]): Board[] {
  return boards.flatMap((board) => {
    if (board.deletedAt !== null) return [];
    const items = board.items.filter((item) => item.deletedAt === null);
    return [items.length === board.items.length ? board : { ...board, items }];
  });
}

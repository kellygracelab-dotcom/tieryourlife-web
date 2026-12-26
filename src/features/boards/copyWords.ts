import type { PublishedList } from "../../api/types";
import { pictureKey } from "../../lib/samePicture";
import type { KeyValueStore } from "../../lib/storage";
import { listIn, titleIn } from "../../lib/translated";
import { liveItems, rankedTiers, type Board } from "./model";
import type { BoardsRepository } from "./repository";

/**
 * A copy of somebody's list speaks the reader's language (Danylo, 26.12.2026),
 * whatever language it was saved in. Its own words stay as they were saved:
 * these are only drawn in their place, wherever a name is still the list's,
 * in any of its languages. A name the person gave is nobody's to translate.
 */
type Pair = readonly [saved: string, shown: string];

export interface CopyWords {
  title?: Pair;
  /** By the card's uid. */
  cards: Record<string, Pair>;
  /** By the tier's uid. */
  tiers: Record<string, { label?: Pair; caption?: Pair }>;
}

/** A copy that is only its owner's: once it is a list of its own, its words are what everybody reads. */
const isCopy = (board: Board): boolean => board.takenFrom !== null && board.publishedId === null;

const words = (value: string | null | undefined) => (value ?? "").replace(/\s+/g, " ").trim();

/** Every wording of one text of the list: as written, and in each of its languages. */
function saysOneOf(list: PublishedList, written: string, saved: string): boolean {
  const said = words(saved);
  if (said === "") return false;
  if (words(written) === said) return true;
  return Object.values(list.translations ?? {}).some((kept) => words(kept?.[written]) === said);
}

/** What to draw instead of the copy's own words, for a reader of `locale`. */
export function copyWordsOf(board: Board, list: PublishedList, locale: string): CopyWords {
  const found: CopyWords = { cards: {}, tiers: {} };
  if (!isCopy(board) || board.takenFrom !== list.id) return found;
  const read = listIn(list, locale);

  const names = [list.title, ...Object.values(list.names ?? {})];
  if (
    names.some((name) => words(name) === words(board.title)) ||
    saysOneOf(list, list.title, board.title)
  ) {
    const shown = titleIn(read, locale);
    if (shown !== board.title) found.title = [board.title, shown];
  }

  // A card knows its place in the list while the list is at the version it was
  // saved from; after that, a card of the list is the one with its picture.
  const sameVersion = board.origin?.version === list.updatedAt;
  const byPicture = new Map<string | null, number[]>();
  if (!sameVersion)
    list.items.forEach((item, at) => {
      const picture = pictureKey(item.imageUrl);
      const others = byPicture.get(picture);
      if (others) others.push(at);
      else byPicture.set(picture, [at]);
    });
  // A copy that keeps places has them on the list's cards alone: the others are one's own.
  const placed = board.items.some((item) => item.sourceIndex !== undefined);
  for (const card of liveItems(board)) {
    if (placed && card.sourceIndex === undefined) continue;
    const places =
      sameVersion && card.sourceIndex !== undefined
        ? [card.sourceIndex]
        : (byPicture.get(pictureKey(card.imageUrl)) ??
          (sameVersion ? list.items.map((_, at) => at) : []));
    const at = places.find((place) => {
      const item = list.items[place];
      return item !== undefined && saysOneOf(list, item.title, card.title);
    });
    const shown = at === undefined ? undefined : read.items[at]?.title;
    if (shown !== undefined && shown !== card.title) found.cards[card.uid] = [card.title, shown];
  }

  rankedTiers(board).forEach((tier, index) => {
    // The tier at the same place first: two tiers may bear one name.
    const at = [index, ...list.tiers.keys()].find((place) => {
      const theirs = list.tiers[place];
      return theirs !== undefined && saysOneOf(list, theirs.label, tier.label);
    });
    const written = at === undefined ? undefined : list.tiers[at];
    const shown = at === undefined ? undefined : read.tiers[at];
    if (written === undefined || shown === undefined) return;
    const label = shown.label === tier.label ? undefined : ([tier.label, shown.label] as const);
    const caption =
      tier.caption !== null &&
      written.caption !== null &&
      shown.caption !== null &&
      shown.caption !== tier.caption &&
      saysOneOf(list, written.caption, tier.caption)
        ? ([tier.caption, shown.caption] as const)
        : undefined;
    if (label ?? caption)
      found.tiers[tier.uid] = { ...(label && { label }), ...(caption && { caption }) };
  });
  return found;
}

const swap = (text: string, pair: Pair | undefined, from: 0 | 1): string =>
  pair !== undefined && text === pair[from] ? pair[from === 0 ? 1 : 0] : text;

function swapped(board: Board, by: CopyWords, from: 0 | 1): Board {
  if (!isCopy(board)) return board;
  let changed = false;
  const say = (text: string, pair: Pair | undefined) => {
    const next = swap(text, pair, from);
    if (next !== text) changed = true;
    return next;
  };
  const title = say(board.title, by.title);
  const items = board.items.map((item) => {
    const next = say(item.title, by.cards[item.uid]);
    return next === item.title ? item : { ...item, title: next };
  });
  const tiers = board.tiers.map((tier) => {
    const pairs = by.tiers[tier.uid];
    if (pairs === undefined) return tier;
    const label = say(tier.label, pairs.label);
    const caption = tier.caption === null ? null : say(tier.caption, pairs.caption);
    return label === tier.label && caption === tier.caption ? tier : { ...tier, label, caption };
  });
  return changed ? { ...board, title, items, tiers } : board;
}

const drawn = new WeakMap<Board, { by: CopyWords; board: Board }>();

/** The copy as it is drawn: the same object for the same board and words. */
export function inWords(board: Board, by: CopyWords | null): Board {
  if (by === null) return board;
  const before = drawn.get(board);
  if (before?.by === by) return before.board;
  const next = swapped(board, by, 0);
  drawn.set(board, { by, board: next });
  return next;
}

/** The copy as it is kept: a word only drawn goes back to the one it was drawn for. */
export const asSaved = (board: Board, by: CopyWords | null): Board =>
  by === null ? board : swapped(board, by, 1);

/** The boards as the reader sees them; what is kept through it keeps its own words. */
export const wordedBoards = (
  boards: BoardsRepository,
  wordsOf: (uid: string) => CopyWords | null,
): BoardsRepository => ({
  ...boards,
  get: (uid) => {
    const board = boards.get(uid);
    return board === null ? null : inWords(board, wordsOf(uid));
  },
  save: (board) => boards.save(asSaved(board, wordsOf(board.uid))),
  saveAll: (all) => boards.saveAll(all.map((board) => asSaved(board, wordsOf(board.uid)))),
});

const KEY = "tyl:copy-words:";
const read = new WeakMap<KeyValueStore, Map<string, { raw: string; words: CopyWords | null }>>();

const isPair = (value: unknown): value is Pair =>
  Array.isArray(value) && value.length === 2 && value.every((text) => typeof text === "string");

function wordsIn(raw: string, locale: string): CopyWords | null {
  try {
    const kept = JSON.parse(raw) as { locale?: unknown; words?: Partial<CopyWords> } | null;
    const { title, cards, tiers } = kept?.words ?? {};
    if (kept?.locale !== locale || typeof cards !== "object" || typeof tiers !== "object")
      return null;
    if (title !== undefined && !isPair(title)) return null;
    if (!Object.values(cards).every(isPair)) return null;
    if (!Object.values(tiers).every((tier) => tier !== null && typeof tier === "object"))
      return null;
    return { ...(title && { title }), cards, tiers };
  } catch {
    return null;
  }
}

/** The words this device found for a copy when it was last opened in this language. */
export function readCopyWords(store: KeyValueStore, uid: string, locale: string): CopyWords | null {
  const raw = store.read(KEY + uid);
  if (raw === null) return null;
  let known = read.get(store);
  if (known === undefined) read.set(store, (known = new Map()));
  const at = `${locale}:${uid}`;
  const before = known.get(at);
  if (before?.raw === raw) return before.words;
  const words = wordsIn(raw, locale);
  known.set(at, { raw, words });
  return words;
}

/** Kept for the shelf and for a list that cannot be reached: a page can do without. */
export function keepCopyWords(
  store: KeyValueStore,
  uid: string,
  locale: string,
  found: CopyWords,
): void {
  const none =
    found.title === undefined &&
    Object.keys(found.cards).length === 0 &&
    Object.keys(found.tiers).length === 0;
  if (none) {
    if (store.read(KEY + uid) !== null) store.remove(KEY + uid);
    return;
  }
  const raw = JSON.stringify({ locale, words: found });
  if (store.read(KEY + uid) === raw) return;
  if (store.tryWrite) store.tryWrite(KEY + uid, raw);
  else store.write(KEY + uid, raw);
}

/** Words of copies no longer kept here go too. */
export function forgetCopyWords(store: KeyValueStore, kept: ReadonlySet<string>): void {
  for (const key of store.keys?.() ?? [])
    if (key.startsWith(KEY) && !kept.has(key.slice(KEY.length))) store.remove(key);
}

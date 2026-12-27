import type { PublishedList } from "../../api/types";
import { pairCards, sameWords, type CardWords } from "../../lib/sameCards";
import { samePictureAddress } from "../../lib/samePicture";
import type { KeyValueStore } from "../../lib/storage";
import { unsavedBoardKey, writeUnsaved } from "../../lib/unsavedKeys";
import {
  BOARD_LIMITS,
  liveItems,
  poolTier,
  removeItem,
  type Board,
  type BoardItem,
  type NextUid,
} from "./model";
import { boardFromList } from "./publish";
import { parseBoard } from "./repository";

/** The saved copy a version was begun over: which board, and as it was edited then. */
export interface CopyStamp {
  uid: string;
  editedAt: number;
}

export const stampOf = (copy: Board | null): CopyStamp | null =>
  copy === null ? null : { uid: copy.uid, editedAt: copy.editedAt };

export const sameStamp = (a: CopyStamp | null, b: CopyStamp | null): boolean =>
  a?.uid === b?.uid && a?.editedAt === b?.editedAt;

/** The version of the list a board was arranged over: its cards tell it from the next one. */
export interface ListSeen {
  version: number;
  cards: CardWords[];
}

export const seenOf = (list: PublishedList): ListSeen => ({
  version: list.updatedAt,
  cards: list.items.map(({ title, imageUrl }) => ({ title, imageUrl })),
});

/** One's own version of somebody else's list, not saved to one's lists. */
export interface UnsavedVersion {
  board: Board;
  seen: ListSeen;
  /** Null when it was begun with no copy in one's lists. */
  copy: CopyStamp | null;
  /** A card of one's own was taken off it. */
  ownOff?: boolean;
  /** Tells it from one begun after it was given up (ranking/version.ts). */
  begun?: string;
}

export function keepUnsaved(
  store: KeyValueStore,
  listId: string,
  owner: string | null,
  { board, seen, copy, ownOff, begun }: UnsavedVersion,
  now: number,
): void {
  const cards = seen.cards.map(({ title, imageUrl }) => [title, imageUrl]);
  writeUnsaved(
    store,
    unsavedBoardKey(listId, owner),
    // The time first: which list was touched last is read without the rest (unsavedKeys).
    JSON.stringify({
      at: now,
      version: seen.version,
      copy,
      ...(ownOff && { ownOff }),
      ...(begun !== undefined && { begun }),
      cards,
      board,
    }),
  );
}

export const dropUnsaved = (store: KeyValueStore, listId: string, owner: string | null): void =>
  store.remove(unsavedBoardKey(listId, owner));

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** The version kept for this person, checked and not trusted; null when there is none. */
export function loadUnsaved(
  store: KeyValueStore,
  listId: string,
  owner: string | null,
): UnsavedVersion | null {
  let kept: unknown;
  try {
    kept = JSON.parse(store.read(unsavedBoardKey(listId, owner)) ?? "null");
  } catch {
    return null;
  }
  if (!isRecord(kept) || typeof kept.version !== "number" || !Array.isArray(kept.cards))
    return null;
  const board = parseBoard(kept.board, owner);
  if (board === null || board.takenFrom !== listId) return null;
  const cards = kept.cards.map((card: unknown): CardWords => {
    const [title, imageUrl]: unknown[] = Array.isArray(card) ? card : [];
    return {
      title: typeof title === "string" ? title : "",
      imageUrl: typeof imageUrl === "string" ? imageUrl : null,
    };
  });
  const copy = isRecord(kept.copy) ? kept.copy : {};
  return {
    board,
    seen: { version: kept.version, cards },
    copy:
      typeof copy.uid === "string" && typeof copy.editedAt === "number"
        ? { uid: copy.uid, editedAt: copy.editedAt }
        : null,
    ...(kept.ownOff === true && { ownOff: true }),
    ...(typeof kept.begun === "string" && { begun: kept.begun }),
  };
}

const sameSeen = (a: ListSeen, b: ListSeen): boolean =>
  a.version === b.version &&
  a.cards.length === b.cards.length &&
  a.cards.every(
    (card, i) =>
      card.title === b.cards[i]!.title && samePictureAddress(card.imageUrl, b.cards[i]!.imageUrl),
  );

/**
 * A board arranged over another version of the list, on the list as it is now:
 * the author's new cards at the end of Cards left, the ones they took away
 * gone, every other card where it was. The tiers stay the reader's, their
 * number, words and colours, and so do the cards the reader added, and a name
 * or a picture the reader gave a card of the list.
 */
export function onListNow(
  { board, seen, copy }: UnsavedVersion,
  list: PublishedList,
  now: number,
  nextUid: NextUid,
): Board {
  const is = seenOf(list);
  if (sameSeen(seen, is)) return board;
  // The same version in other words (another language, a picture's new address): the same places.
  const to =
    seen.version === is.version && seen.cards.length === is.cards.length
      ? is.cards.map((_, i) => i)
      : pairCards(seen.cards, is.cards);

  const was = placesOf(board, seen);
  const live = liveItems(board);
  const own = live.filter((card) => !was.has(card.uid));
  const taken = new Set(to.filter((at) => at !== null));
  const fresh = is.cards.flatMap((_, at) => (taken.has(at) ? [] : [at]));
  // A card the reader had added, and the author since: one card, where the reader has it.
  const joined = pairCards(
    own,
    fresh.map((at) => is.cards[at]!),
  );
  const ownAt = new Map<string, number>();
  own.forEach((card, i) => {
    const at = joined[i];
    if (at != null) ownAt.set(card.uid, fresh[at]!);
  });

  const { items: cards, ...source } = boardFromList(list, null, now, nextUid);
  const gone: string[] = [];
  const items = board.items.map((item): BoardItem => {
    const { sourceIndex: _before, ...card } = item;
    const before = was.get(item.uid);
    if (before === undefined) {
      const at = ownAt.get(item.uid);
      return at === undefined ? card : { ...card, sourceIndex: at };
    }
    const at = to[before];
    const next = at == null ? undefined : cards[at];
    if (at == null || next === undefined) {
      gone.push(item.uid);
      return card;
    }
    const old = seen.cards[before]!;
    const { attribution: _source, pictureFocus: _focus, ...bare } = card;
    return {
      ...(card.pictureId === null && samePictureAddress(card.imageUrl, old.imageUrl)
        ? {
            ...bare,
            imageUrl: next.imageUrl,
            credit: next.credit,
            ...(next.attribution && { attribution: next.attribution }),
            ...(next.pictureFocus && { pictureFocus: next.pictureFocus }),
          }
        : card),
      title: sameWords(card.title, old.title) ? next.title : card.title,
      sourceIndex: at,
    };
  });
  const pool = poolTier(board);
  const joinedAt = new Set(ownAt.values());
  const room = Math.max(0, BOARD_LIMITS.items - live.length + gone.length);
  const arrived =
    pool === null
      ? []
      : fresh
          .filter((at) => !joinedAt.has(at))
          .slice(0, room)
          .map((at, i) => ({
            ...cards[at]!,
            tierUid: pool.uid,
            position: live.length + i,
          }));
  const merged = gone.reduce((left, uid) => removeItem(left, uid, now), {
    ...board,
    items: [...items, ...arrived],
  });
  const { title, category, authorName, coverImageUrl, coverImageUrls } = source;
  return {
    ...merged,
    // What a copy in one's lists is called and shows is the person's own.
    ...(copy === null && { title, category, authorName, coverImageUrl, coverImageUrls }),
    origin: { listId: list.id, version: list.updatedAt },
  };
}

/**
 * The list's cards the reader took off their version, by their places in the
 * list. Nothing is kept for it: they are the ones the board has not got. Only
 * over the very version of the list the board is of: over another, a card the
 * author has added since would be taken for one of them.
 */
export function takenOff(board: Board, list: PublishedList): number[] {
  if (board.takenFrom !== list.id || board.origin?.version !== list.updatedAt) return [];
  const here = new Set(placesOf(board, seenOf(list)).values());
  return list.items.flatMap((_, at) => (here.has(at) ? [] : [at]));
}

/** Those cards back, at the end of Cards left, as many as the board has room for. */
export function putAllBack(
  board: Board,
  list: PublishedList,
  now: number,
  nextUid: NextUid,
): Board {
  const pool = poolTier(board);
  const live = liveItems(board).length;
  const places = takenOff(board, list).slice(0, Math.max(0, BOARD_LIMITS.items - live));
  if (pool === null || places.length === 0) return board;
  const { items } = boardFromList(list, null, now, nextUid);
  const cards = places.map((at, i) => ({ ...items[at]!, tierUid: pool.uid, position: live + i }));
  return { ...board, editedAt: now, items: [...board.items, ...cards] };
}

/** Each of the board's cards that is the list's, by its place in the version `seen`. */
function placesOf(board: Board, seen: ListSeen): Map<string, number> {
  const at = new Map<string, number>();
  const used = new Set<number>();
  const live = liveItems(board);
  if (board.origin?.version === seen.version) {
    for (const { uid, sourceIndex } of live) {
      if (sourceIndex === undefined || used.has(sourceIndex) || !seen.cards[sourceIndex]) continue;
      at.set(uid, sourceIndex);
      used.add(sourceIndex);
    }
  }
  // A copy saved from an older version, or one that came from the account without the places.
  const rest = live.filter((card) => !at.has(card.uid));
  const free = seen.cards.flatMap((_, i) => (used.has(i) ? [] : [i]));
  pairCards(
    rest,
    free.map((i) => seen.cards[i]!),
  ).forEach((found, i) => {
    if (found !== null) at.set(rest[i]!.uid, free[found]!);
  });
  return at;
}

/** The version as a board of its own, for one begun over a copy that is in one's lists no longer. */
export function withoutCopy(
  board: Board,
  list: PublishedList,
  now: number,
  nextUid: NextUid,
): Board {
  const { title, category, tiers, items, origin } = board;
  return {
    ...boardFromList(list, null, now, nextUid),
    ...{ title, category, tiers, items },
    ...(origin && { origin }),
  };
}

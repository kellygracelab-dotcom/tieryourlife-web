import type { CardNote } from "../../api/boards";
import { cleanNote, NOTE_KEPT_LIMIT } from "../../lib/noteText";
import type { Board, BoardItem } from "./model";

/**
 * A person's own words on a card of their list (CONTRACT of 02.01.2027): only
 * they ever see them. They are kept and synced with the board, and are no part
 * of what goes out: not of a publish, an Update, a link, a picture or a count.
 *
 * On a card `note` says one of three things: the words, null for none left
 * here (they were taken off), and nothing at all when this device does not know,
 * as with a board kept before the site knew of them. What is not known is never
 * sent as taken off.
 */
export type { CardNote };

const time = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.floor(value) : null;

/** A note read from the account or this device, or null for anything that is not one. */
export function noteOf(raw: unknown): CardNote | null {
  if (raw === null || typeof raw !== "object") return null;
  const { text, createdAt, updatedAt } = raw as Record<string, unknown>;
  if (typeof text !== "string" || text.trim() === "") return null;
  const updated = time(updatedAt) ?? time(createdAt);
  if (updated === null) return null;
  return { text, createdAt: Math.min(time(createdAt) ?? updated, updated), updatedAt: updated };
}

/**
 * The card's words changed, or taken off with nothing but spaces left. No edit
 * of the list: its edit time stays, so Update is not offered for it and the
 * list keeps its place in Recent.
 */
export function setNote(board: Board, itemUid: string, text: string, now: number): Board {
  const words = cleanNote(text);
  let changed = false;
  const items = board.items.map((item): BoardItem => {
    if (item.uid !== itemUid) return item;
    const was = item.note ?? null;
    if (words === "") {
      if (was === null) return item;
      changed = true;
      return { ...item, note: null };
    }
    if (was?.text === words) return item;
    changed = true;
    return { ...item, note: { text: words, createdAt: was?.createdAt ?? now, updatedAt: now } };
  });
  return changed ? { ...board, items } : board;
}

/** How many of a board's cards have words, those in the trash too: they would go with it. */
export const notedCount = (board: Board): number => board.items.filter((item) => item.note).length;

/** How many would go as the trash is emptied: all of a deleted list's, and the cards taken off a live one. */
export const notedGoing = (board: Board): number =>
  board.items.filter((item) => item.note && (board.deletedAt ?? item.deletedAt) !== null).length;

/** The words on the cards drawn, in the order they are drawn; "" for a card without. */
export function notesOf(board: Board, uids: readonly string[]): { uid: string; text: string }[] {
  const words = new Map(board.items.map((item) => [item.uid, item.note?.text ?? ""]));
  return uids.map((uid) => ({ uid, text: words.get(uid) ?? "" }));
}

/** The board with nothing said of any card's words: what of it can go out or be compared. */
export function withoutNotes(board: Board): Board {
  if (!board.items.some((item) => "note" in item)) return board;
  return { ...board, items: board.items.map(({ note: _own, ...item }): BoardItem => item) };
}

/**
 * Stands in for a card's words in what this device and the account last agreed
 * on: enough to tell whether they changed since, without a second copy of them.
 */
export function noteMark(text: string): string {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const unit = text.charCodeAt(i);
    a = Math.imul(a ^ unit, 2654435761);
    b = Math.imul(b ^ unit, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return `${text.length}:${(b >>> 0).toString(36)}${(a >>> 0).toString(36)}`;
}

/** The marks of a board's words by card; a card without any is not among them. */
export type NoteMarks = Readonly<Record<string, string>>;

export const noteMarks = (board: {
  items: readonly { uid: string; note?: CardNote | null }[];
}): NoteMarks =>
  Object.fromEntries(
    board.items.flatMap((item) => (item.note ? [[item.uid, noteMark(item.note.text)]] : [])),
  );

/**
 * Whether the words here are not the ones last agreed on. With nothing agreed
 * on, any here are news; a card whose words this device does not know is not.
 */
export function notesChanged(board: Board, agreed: NoteMarks | undefined): boolean {
  return board.items.some((item) => {
    if (item.note === undefined) return false;
    const was = agreed?.[item.uid];
    return item.note === null ? was !== undefined : was !== noteMark(item.note.text);
  });
}

/** Two devices' words on one card, or null when together they are more than the account takes. */
function together(here: CardNote, there: CardNote): CardNote | null {
  const times = {
    createdAt: Math.min(here.createdAt, there.createdAt),
    updatedAt: Math.max(here.updatedAt, there.updatedAt),
  };
  // One with the other in it: put together again, the words would double.
  if (there.text.includes(here.text)) return { text: there.text, ...times };
  if (here.text.includes(there.text)) return { text: here.text, ...times };
  // Written at one time the account's go first, so every device gets the same.
  const [first, second] = here.updatedAt > there.updatedAt ? [here, there] : [there, here];
  const text = `${first.text}\n\n${second.text}`;
  return text.length > NOTE_KEPT_LIMIT ? null : { text, ...times };
}

/**
 * The cards' words of two versions of one board, card by card (CONTRACT, 5):
 * changed on one side they are that side's; changed on both, nothing written
 * is dropped. `agreed` is what both had last; absent, everything that differs
 * counts as changed on both. Given for each card of either version; null when
 * some card's would not fit together, and then both versions have to stay.
 */
export function mergedNotes(
  here: Board,
  there: Board,
  agreed: NoteMarks | undefined,
): ReadonlyMap<string, CardNote | null> | null {
  const theirs = new Map(there.items.map((item) => [item.uid, item.note ?? null]));
  const merged = new Map<string, CardNote | null>(theirs);
  for (const item of here.items) {
    const mine = item.note ?? null;
    const other = theirs.get(item.uid);
    if (other === undefined) {
      merged.set(item.uid, mine);
      continue;
    }
    if (item.note === undefined || (mine === null && other === null)) continue;
    const same = (note: CardNote | null) =>
      agreed !== undefined && agreed[item.uid] === (note ? noteMark(note.text) : undefined);
    if (mine?.text !== other?.text && same(mine)) continue;
    if (mine?.text !== other?.text && same(other)) {
      merged.set(item.uid, mine);
      continue;
    }
    if (mine === null || other === null) {
      merged.set(item.uid, mine ?? other);
      continue;
    }
    const both = together(mine, other);
    if (both === null) return null;
    merged.set(item.uid, both);
  }
  return merged;
}

/**
 * Whether the words of a card were written since the agreement in `from`, and
 * the other version has no such card any more: taking that one would drop them.
 */
export function wordsLost(from: Board, to: Board, agreed: NoteMarks | undefined): boolean {
  const there = new Set(to.items.map((item) => item.uid));
  return from.items.some(
    (item) => item.note && !there.has(item.uid) && agreed?.[item.uid] !== noteMark(item.note.text),
  );
}

/** The board with these words on its cards; a card not named keeps its own. */
export const withNotes = (board: Board, notes: ReadonlyMap<string, CardNote | null>): Board => ({
  ...board,
  items: board.items.map((item) => {
    const note = notes.get(item.uid);
    return note === undefined ? item : { ...item, note };
  }),
});

/** Whether two versions say the same on every card, whenever it was written. */
export function sameNotes(one: Board, other: Board): boolean {
  const a = noteMarks(one);
  const b = noteMarks(other);
  const uids = Object.keys(a);
  return uids.length === Object.keys(b).length && uids.every((uid) => a[uid] === b[uid]);
}

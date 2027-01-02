import type { NotesChoice, NotesToSend, OwnListNote, OwnListNotes } from "../../api/listNotes";
import type { PublishRequest } from "../../api/lists";
import { cleanNote } from "../../lib/noteText";
import type { SeenBy } from "../tierboard/cardNotes";
import { itemsIn, liveItems, poolTier, rankedTiers, type Board } from "./model";

/**
 * Whether others see a person's words on the cards of their published list
 * (CONTRACT and DESIGN «Показать мои мысли», 02.01.2027). The choice and the
 * words shown are the server's, kept beside the list; the board knows nothing
 * of them, so neither its fingerprint nor its syncing changes. Here is what
 * follows from the two put together. Nothing goes out that the person was not
 * asked about: what the server was not told by name, it does not show.
 */

/** A card and its words as they were when the person answered for them. */
export type Words = ReadonlyMap<string, string>;

/** What the person answered before an Update that has not gone through yet: asked once, sent again as it was. */
export interface Answered {
  /** To be shown, with the words they were asked about. */
  show: Words;
  /** Kept to themselves, hidden with the same Update. */
  keep: readonly string[];
}

export const NOT_ANSWERED: Answered = { show: new Map(), keep: [] };

/** The words on the cards of the list, by card; a card in the trash goes nowhere. */
export function wordsOn(board: Board): Map<string, string> {
  return new Map(
    liveItems(board).flatMap((item) => (item.note ? [[item.uid, item.note.text] as const] : [])),
  );
}

const byCard = (notes: readonly OwnListNote[]): Map<string, string> =>
  new Map(notes.map((note) => [note.card, note.text]));

/** What others see once the Update that waits is through, or see now when none waits. */
const publishedWords = (own: OwnListNotes): Map<string, string> => byCard(own.waiting ?? own.notes);

/** The words that are to be seen: every card's that was not hidden. */
function unhidden(board: Board, own: NotesChoice): Map<string, string> {
  const hidden = new Set(own.hidden);
  return new Map([...wordsOn(board)].filter(([card]) => !hidden.has(card)));
}

/** The thoughts others would see for the first time: the question before Update is about them. */
export function newThoughts(board: Board, own: OwnListNotes): Map<string, string> {
  const out = publishedWords(own);
  return new Map([...unhidden(board, own)].filter(([card]) => !out.has(card)));
}

/** Whether what others see differs from the cards: Update then has the words to send. */
export function thoughtsBehind(board: Board, own: OwnListNotes | null): boolean {
  if (own === null || own.show !== true) return false;
  const out = publishedWords(own);
  const wanted = unhidden(board, own);
  return out.size !== wanted.size || [...wanted].some(([card, text]) => out.get(card) !== text);
}

/** The question an Update has to put first. */
export type Question =
  /** Nothing was chosen for this list yet. */
  | { kind: "first"; words: Words }
  /** They are shown, and there are new ones. */
  | { kind: "more"; words: Words }
  /** Show to others was pressed on a card's page: no Update was asked for, so the window says it goes. */
  | { kind: "card"; words: Words; card: string };

/** What Show to others on one card's page asks about: every card's words but those hidden, and this one's. */
export function questionFrom(board: Board, own: OwnListNotes, card: string): Question | null {
  const hidden = own.hidden.filter((one) => one !== card);
  const words = unhidden(board, { ...own, hidden });
  return words.has(card) ? { kind: "card", words, card } : null;
}

/**
 * What is left of the answers once the choice is [own]: turned off, or a card
 * hidden since, its words are new again, and an old yes does not stand for them.
 */
export function answeredUnder(answered: Answered, own: NotesChoice): Answered {
  if (own.show !== true) return NOT_ANSWERED;
  const hidden = new Set(own.hidden);
  return {
    show: new Map([...answered.show].filter(([card]) => !hidden.has(card))),
    keep: answered.keep.filter((card) => !hidden.has(card)),
  };
}

/** What is left of them once a send that began with [sent] is through: those given since. */
export const answeredSince = (answered: Answered, sent: Answered): Answered => ({
  show: new Map([...answered.show].filter(([card, text]) => sent.show.get(card) !== text)),
  keep: answered.keep.filter((card) => !sent.keep.includes(card)),
});

const answeredFor = (words: Words, answered: Answered): boolean => {
  const kept = new Set(answered.keep);
  return [...words].every(([card, text]) => kept.has(card) || answered.show.get(card) === text);
};

/** What to ask before an Update goes out; null when it may go as it is. */
export function questionFor(
  board: Board,
  own: OwnListNotes | null,
  answered: Answered = NOT_ANSWERED,
): Question | null {
  if (own === null || own.show === false) return null;
  const words = own.show === null ? unhidden(board, own) : newThoughts(board, own);
  if (words.size === 0 || (own.show === true && answeredFor(words, answered))) return null;
  return { kind: own.show === null ? "first" : "more", words };
}

/** The cards in the order a publish sends them, so each card's words name its place. */
function sentCards(board: Board): string[] {
  const pool = poolTier(board);
  return [...rankedTiers(board), ...(pool === null ? [] : [pool])].flatMap((tier) =>
    itemsIn(board, tier.uid).map((item) => item.uid),
  );
}

const placed = (board: Board, words: Words): OwnListNote[] =>
  sentCards(board).flatMap((card, at) => {
    const text = words.get(card);
    return text === undefined ? [] : [{ at, card, text }];
  });

/**
 * The words an Update sends: those others see already, as the cards have them
 * now, and the new ones the person answered for, as they were then. A thought
 * nobody was asked about stays home and is asked about next time. Undefined
 * sends none of it: what is shown, if anything, stays as it is.
 */
export function thoughtsToSend(
  board: Board,
  own: OwnListNotes | null,
  answered: Answered = NOT_ANSWERED,
): NotesToSend | undefined {
  if (own === null || own.show !== true) return undefined;
  const out = publishedWords(own);
  const kept = new Set(answered.keep);
  const words = new Map(
    [...unhidden(board, own)].filter(
      ([card, text]) => !kept.has(card) && (out.has(card) || answered.show.get(card) === text),
    ),
  );
  const hide = answered.keep.filter((card) => !own.hidden.includes(card));
  return { cards: placed(board, words), ...(hide.length === 0 ? {} : { hide }) };
}

/** What a first publication says of them: the switch as it stands; nothing when no card has any. */
export function thoughtsToPublish(board: Board, show: boolean): NotesToSend | undefined {
  const words = wordsOn(board);
  return words.size === 0 ? undefined : { show, cards: show ? placed(board, words) : [] };
}

/** An Update or a publish as its answer says it landed. */
export interface Landed {
  sent: NotesToSend | undefined;
  /** The answer's own word: which places came out, and the choice as it is now. */
  said: unknown;
  /** It waits for staff: others still see what they saw. */
  waits: boolean;
}

/**
 * The author's view after a send, from its answer: what came out is what was
 * sent and the server kept. Hidden or turned off while the answer was on its
 * way, the later word stands.
 */
export function afterSend(own: OwnListNotes | null, { sent, said, waits }: Landed): OwnListNotes {
  const { version, show, cards, hidden } = (said ?? {}) as {
    version?: unknown;
    show?: unknown;
    cards?: unknown;
    hidden?: unknown;
  };
  const before = own ?? { version: 0, show: null, hidden: [], notes: [], waiting: null };
  const places = new Set(Array.isArray(cards) ? cards : []);
  const out =
    sent === undefined ? (own?.notes ?? []) : sent.cards.filter((note) => places.has(note.at));
  const choice = {
    version: typeof version === "number" ? version : before.version,
    show: typeof show === "boolean" ? show : before.show,
    hidden: Array.isArray(hidden)
      ? hidden.filter((one): one is string => typeof one === "string")
      : before.hidden,
  };
  const landed: OwnListNotes = waits
    ? { ...choice, notes: before.notes, waiting: out }
    : { ...choice, notes: out, waiting: null };
  return choice.version < before.version
    ? afterChoice(landed, { version: before.version, show: before.show, hidden: before.hidden })
    : landed;
}

/** The author's view after the choice changed: what was hidden or turned off is gone for others at once. */
export function afterChoice(own: OwnListNotes, choice: NotesChoice): OwnListNotes {
  const hidden = new Set(choice.hidden);
  const left = (notes: readonly OwnListNote[]) =>
    choice.show === true ? notes.filter((note) => !hidden.has(note.card)) : [];
  return {
    ...choice,
    notes: left(own.notes),
    waiting: own.waiting === null ? null : left(own.waiting),
  };
}

/** How many cards the switch speaks of, each way they can be seen (DESIGN, 1). */
export interface ThoughtCounts {
  /** Every card with words. */
  all: number;
  /** Others see its words, or the earlier ones of it. */
  seen: number;
  /** Goes out with the next Update. */
  next: number;
  /** Waits for staff. */
  check: number;
  hidden: number;
}

export function thoughtCounts(
  board: Board,
  own: OwnListNotes | null,
  /** A list a moderator still holds: nobody sees anything of it yet. */
  held = false,
  /** Kept to themselves with the next Update: those do not come out with it. */
  keep: readonly string[] = [],
): ThoughtCounts {
  const all = wordsOn(board);
  if (own === null) return { all: all.size, seen: 0, next: 0, check: 0, hidden: 0 };
  const seen = byCard(own.notes);
  return {
    all: all.size,
    seen: held ? 0 : seen.size,
    next: [...newThoughts(board, own).keys()].filter((card) => !keep.includes(card)).length,
    check: held ? seen.size : (own.waiting ?? []).filter((note) => !seen.has(note.card)).length,
    hidden: own.hidden.filter((card) => all.has(card)).length,
  };
}

/**
 * Who sees the words of a card as they are in its field now. `own` is null for
 * a list not published, where nobody can. A list a moderator still holds shows
 * nobody anything: what it has comes out after the check.
 */
export function seenBy(
  card: string,
  draft: string,
  own: OwnListNotes | null,
  held = false,
): SeenBy {
  if (own === null || own.show !== true) return "private";
  const text = cleanNote(draft);
  if (own.hidden.includes(card)) return text === "" ? "private" : "hidden";
  const now = own.notes.find((note) => note.card === card)?.text;
  const soon = own.waiting?.find((note) => note.card === card)?.text;
  if (text === "") {
    if (now !== undefined) return held ? "afterCheck" : "erased";
    return soon === undefined ? "afterUpdate" : "afterCheck";
  }
  if (now === text) return held ? "afterCheck" : "everyone";
  if (soon === text) return now === undefined ? "afterCheck" : "olderCheck";
  return now === undefined || held ? "afterUpdate" : "older";
}

/** The request with the words in it, apart from its cards, which never carry any. */
export const withThoughts = <T extends PublishRequest>(
  request: T,
  notes: NotesToSend | undefined,
): T => (notes === undefined ? request : { ...request, notes });

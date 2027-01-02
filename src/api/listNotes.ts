import type { AccountAction, ApiClient } from "./client";

/**
 * An author's words on the cards of a published list, shown to everybody by
 * their own choice (CONTRACT «Показать мои мысли», 02.01.2027). They lie
 * apart from the list: a list says only which of its cards have some
 * (`PublishedList.notes`), and this asks for the words themselves, for the
 * list's own page and nothing else.
 */

/** The words on one card of a list, by the card's place in its `items`. */
export interface ListNote {
  at: number;
  text: string;
}

/** Words of an Update waiting for staff; `was` is what people see on the card now, null for none. */
export interface HeldNote extends ListNote {
  was: string | null;
}

/** The same to their author, who knows the card by its uid on the board. */
export interface OwnListNote extends ListNote {
  card: string;
}

/** What a reader is given. */
export interface ListNotes {
  /** Moves on with every change of what is shown: another number than the list's own means read again. */
  version: number;
  notes: ListNote[];
}

/** What the author chose, as the server keeps it beside the list. */
export interface NotesChoice {
  version: number;
  /** Null while nothing was chosen yet: others see none, and the first question may be asked. */
  show: boolean | null;
  /** The cards hidden one by one, by their uid on the board. */
  hidden: string[];
}

export interface OwnListNotes extends NotesChoice {
  /** What everybody sees now. */
  notes: OwnListNote[];
  /** The words of an Update waiting for staff; null when none waits. */
  waiting: OwnListNote[] | null;
}

/** What goes with a publish or an Update: every text to be seen after it, each named by the client. */
export interface NotesToSend {
  /** A new publication alone: the switch as it stood, off included. */
  show?: boolean;
  cards: OwnListNote[];
  /** Kept to oneself with this Update. */
  hide?: string[];
}

/** One change of the choice: what hides is always taken, what shows only over the last `version`. */
export type NotesChange =
  | { show: false }
  | { hide: string[] }
  | { show: true; version: number; unhide?: string[] }
  | { unhide: string[]; version: number };

const whole = (value: unknown): number | null =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;

const uidsOf = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((one): one is string => typeof one === "string") : [];

/** The choice as the server says it, from an answer or a 409; null for anything that is not one. */
export function notesChoiceOf(value: unknown): NotesChoice | null {
  if (value === null || typeof value !== "object") return null;
  const { version, show, hidden } = value as Record<string, unknown>;
  const at = whole(version);
  if (at === null) return null;
  return { version: at, show: typeof show === "boolean" ? show : null, hidden: uidsOf(hidden) };
}

/** Which cards of a list have words to read, as the list says; null for none. */
export function notedCardsOf(value: unknown): { version: number; cards: number[] } | null {
  if (value === null || typeof value !== "object") return null;
  const { version, cards } = value as Record<string, unknown>;
  const at = whole(version);
  if (at === null || !Array.isArray(cards)) return null;
  const places = cards.filter((one): one is number => whole(one) !== null);
  return places.length === 0 ? null : { version: at, cards: places };
}

const notesOf = (value: unknown): ListNote[] =>
  Array.isArray(value)
    ? value.flatMap((one: unknown) => {
        if (one === null || typeof one !== "object") return [];
        const { at, text } = one as Record<string, unknown>;
        const place = whole(at);
        return place === null || typeof text !== "string" || text.trim() === ""
          ? []
          : [{ at: place, text }];
      })
    : [];

/** The words of an Update for staff: as they would be, each with what people see on that card now. */
export const heldNotesOf = (value: unknown): HeldNote[] =>
  Array.isArray(value)
    ? value.flatMap((one: unknown) => {
        const [note] = notesOf([one]);
        const was = (one as { was?: unknown } | null)?.was;
        return note === undefined ? [] : [{ ...note, was: typeof was === "string" ? was : null }];
      })
    : [];

const ownNotesOf = (value: unknown): OwnListNote[] =>
  Array.isArray(value)
    ? value.flatMap((one: unknown) => {
        const [note] = notesOf([one]);
        const card = (one as { card?: unknown } | null)?.card;
        return note === undefined || typeof card !== "string" ? [] : [{ ...note, card }];
      })
    : [];

const pathOf = (id: string): string => `/lists/${encodeURIComponent(id)}/notes`;

/** The words of a list for whoever reads it, a guest too. */
export async function loadListNotes(client: ApiClient, id: string): Promise<ListNotes> {
  const answer = await client.request<Record<string, unknown>>("GET", pathOf(id), {
    auth: "reader",
  });
  // Its author, whose Update waits for staff, reads the list as sent: its places are the waiting words'.
  const shown = Array.isArray(answer.waiting) ? answer.waiting : answer.notes;
  return { version: whole(answer.version) ?? 0, notes: notesOf(shown) };
}

/** The words of one's own list, with the choice about them and those still waiting for staff. */
export async function loadOwnListNotes(
  client: ApiClient,
  id: string,
  action?: AccountAction,
): Promise<OwnListNotes> {
  const answer = await client.request<Record<string, unknown>>("GET", pathOf(id), { action });
  return {
    ...(notesChoiceOf(answer) ?? { version: 0, show: null, hidden: [] }),
    notes: ownNotesOf(answer.notes),
    waiting: Array.isArray(answer.waiting) ? ownNotesOf(answer.waiting) : null,
  };
}

/** Turns the words off or on, or hides or brings back single cards: at once, with no Update. */
export async function changeListNotes(
  client: ApiClient,
  id: string,
  change: NotesChange,
  action?: AccountAction,
): Promise<NotesChoice> {
  const answer = await client.request<unknown>("PUT", pathOf(id), { body: change, action });
  const choice = notesChoiceOf(answer);
  // Without the choice in it the answer confirms nothing, and nothing may be said as done.
  if (choice === null) throw new Error("The answer names no choice");
  return choice;
}

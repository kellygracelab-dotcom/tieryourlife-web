import { createContext } from "react";
import type { PublishedItem, PublishedTier } from "../../api/types";
import { cardLabel } from "../../lib/cardText";
import { fill, strings } from "../../strings";

/** Who sees the words of one card (DESIGN «Показать мои мысли», 3). */
export type SeenBy =
  | "private"
  /** Others see these very words. */
  | "everyone"
  /** They go out with the next Update. */
  | "afterUpdate"
  /** Others see the words as they were before the last edit. */
  | "older"
  /** Taken off here; others still see them until the next Update. */
  | "erased"
  /** Sent, and waiting for staff; others see none of them, or the earlier ones. */
  | "afterCheck"
  | "olderCheck"
  /** Kept back by themselves while the list's others are shown. */
  | "hidden";

/** Who sees the words on the cards of a list, and the ways to change it. */
export interface NotesSeen {
  /** By a card's words as its field has them now; null while the server has not said. */
  by: (uid: string, words: string) => SeenBy | null;
  /** The list's words are shown: writing says who will read it in place of Saved. */
  shown: boolean;
  /** The card's change on its way, or why it did nothing. */
  state: (uid: string) => "busy" | "stillSeen" | "notSaved" | "changed" | null;
  hide: (uid: string) => void;
  unhide: (uid: string) => void;
  /** Asks about showing the whole list's, from this card; null where there is nowhere to show them. */
  showOthers: ((uid: string) => void) | null;
  /** The card is left: what was said of a press that failed goes. */
  settle: (uid: string) => void;
}

/** The owner's own words on the cards of their list; only a board of one's own has them. */
export interface CardNotes {
  /** The board's cards by their number: the uid each is kept under, and its words, "" for none. */
  cards: readonly { uid: string; text: string }[];
  /** False when the browser would not keep them. */
  write: (uid: string, text: string) => boolean;
  /** Left out, nobody else can see them: a list that is not published. */
  seen?: NotesSeen | undefined;
}

/** A card as its own page shows it: what is on it, where it stands and what its owner wrote. */
export interface OpenCard {
  uid: string;
  /** Its number on the board. */
  item: number;
  title: string;
  url: string | null;
  /** The tier it is in, or null while it is left unplaced. */
  tier: PublishedTier | null;
  text: string;
}

/** Every card in the board's order, the tiers from the top and then the cards left: the way the arrows go. */
export function openCards(
  items: readonly PublishedItem[],
  tiers: readonly PublishedTier[],
  rows: readonly (readonly number[])[],
  pool: readonly number[],
  notes: CardNotes["cards"],
): OpenCard[] {
  const cards: OpenCard[] = [];
  const add = (item: number, tier: PublishedTier | null) => {
    const card = items[item];
    const own = notes[item];
    if (card === undefined || own === undefined) return;
    cards.push({ ...own, item, title: card.title, url: card.imageUrl, tier });
  };
  tiers.forEach((tier, index) => rows[index]?.forEach((item) => add(item, tier)));
  pool.forEach((item) => add(item, null));
  return cards;
}

/** The cards of a list with words of its author to read, by their numbers, and the way to the page with them. */
export interface CardsToRead {
  cards: ReadonlySet<number>;
  open: (item: number) => void;
}

/**
 * Opens a card by its number: on a list of one's own every one of them, its
 * page or its panel beside the board; on somebody else's those with words to
 * read (`noted`). Null where no card has a page.
 */
export const CardOpening = createContext<{ open: (item: number) => void; noted: boolean } | null>(
  null,
);

/** A card as a screen reader hears it on the board: its name, and that its owner wrote something on it. */
export const saidCard = (title: string, noted: boolean): string =>
  noted ? fill(strings.note.has, { name: cardLabel(title) }) : cardLabel(title);

import { createContext } from "react";
import type { PublishedItem, PublishedTier } from "../../api/types";
import { cardLabel } from "../../lib/cardText";
import { fill, strings } from "../../strings";

/** The owner's own words on the cards of their list; only a board of one's own has them. */
export interface CardNotes {
  /** The board's cards by their number: the uid each is kept under, and its words, "" for none. */
  cards: readonly { uid: string; text: string }[];
  /** False when the browser would not keep them. */
  write: (uid: string, text: string) => boolean;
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

/** Opens a card of one's own list by its number: its page, or its panel beside the board. Null elsewhere. */
export const CardOpening = createContext<((item: number) => void) | null>(null);

/** A card as a screen reader hears it on the board: its name, and that its owner wrote something on it. */
export const saidCard = (title: string, noted: boolean): string =>
  noted ? fill(strings.note.has, { name: cardLabel(title) }) : cardLabel(title);

import { createContext } from "react";
import type { PublishedItem, PublishedTier } from "../../api/types";
import type { PictureFacts } from "./AboutPicture";

/** A card as the large view shows it: what is on it and where it stands. */
export interface ViewedCard {
  /** Its number on the list. */
  item: number;
  title: string;
  url: string;
  facts: PictureFacts;
  /** The tier it is in, or null while it is left unplaced. */
  tier: PublishedTier | null;
}

/**
 * The cards with a picture in the order they are seen on the board: the
 * tiers from the top, each from its start, then the cards left. One without
 * a picture has nothing to show large and is passed over, uncounted.
 */
export function viewedCards(
  items: readonly PublishedItem[],
  tiers: readonly PublishedTier[],
  rows: readonly (readonly number[])[],
  pool: readonly number[],
): ViewedCard[] {
  const cards: ViewedCard[] = [];
  const add = (item: number, tier: PublishedTier | null) => {
    const card = items[item];
    if (card === undefined || card.imageUrl === null) return;
    const facts = { attribution: card.attribution ?? null, credit: card.credit ?? null };
    cards.push({ item, title: card.title, url: card.imageUrl, facts, tier });
  };
  tiers.forEach((tier, index) => rows[index]?.forEach((item) => add(item, tier)));
  pool.forEach((item) => add(item, null));
  return cards;
}

/** Asks for a card's large picture before its view is opened (pictureAhead.ts), by the card's number. */
export const CardViewAhead = createContext<((item: number) => void) | null>(null);

/**
 * The board's way to show a card's picture large, by the card's number; `over`
 * says the view lies over the card's own window, which it goes back to. Null
 * where no board offers it.
 */
export const CardViewing = createContext<((item: number, over?: boolean) => void) | null>(null);

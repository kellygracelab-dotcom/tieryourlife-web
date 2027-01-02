import type { HeldUpdate } from "../../api/admin";
import type { ListNotes } from "../../api/listNotes";
import type { PublishedList, PublishedTier } from "../../api/types";

/** The words on one card as staff read them, and the card they are on. */
export interface CardText {
  at: number;
  title: string;
  url: string | null;
  tier: PublishedTier | null;
  text: string;
  /** What people see on it now, where an Update would change it; null otherwise. */
  was: string | null;
}

function placedTexts(
  list: PublishedList,
  texts: readonly { at: number; text: string; was?: string | null }[],
): CardText[] {
  return texts.flatMap(({ at, text, was = null }) => {
    const card = list.items[at];
    if (card === undefined) return [];
    const tier = card.tierIndex == null ? null : (list.tiers[card.tierIndex] ?? null);
    return [{ at, title: card.title, url: card.imageUrl, tier, text, was }];
  });
}

/** What an Update brings alone: words new or changed, not those people see already. */
export const updateTexts = ({ after, texts }: HeldUpdate<PublishedList>): CardText[] =>
  placedTexts(
    after,
    texts.filter(({ text, was }) => text !== was),
  );

/**
 * Every text a list shows. The two are asked for apart: of two versions, a
 * text could stand on another card, so they are not put together.
 */
export function listTexts(list: PublishedList, notes: ListNotes): CardText[] {
  if (list.notes !== undefined && list.notes.version !== notes.version) {
    throw new Error("The words changed while they were read");
  }
  return placedTexts(list, notes.notes);
}

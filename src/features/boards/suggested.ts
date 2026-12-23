import type { Category } from "../../api/types";

/**
 * Popular cards for the first list (UX review of 23.12, item 6): a list begun
 * at "Start with" with Films, Games or Books offers the first cards of the
 * house's own list on it. Only this much comes with the pages; the cards, how
 * they are kept and how they are drawn load for such a list alone
 * (suggestedParts.ts).
 */

/** Says in a new list's address that it was begun at one of those three. */
export const START_PARAM = "start";

/** The house lists whose first cards are offered, by the new list's section. */
const POPULAR = {
  film_tv: "U2agP2mKlTwD2H1srEMI",
  games: "dASUJSZvXBH3RnsV3kr1",
  books: "BMqZt2LBLnabhNDGTpA9",
} as const satisfies Partial<Record<Category, string>>;

export type PopularSection = keyof typeof POPULAR;

export const popularSectionOf = (category: string | null): PopularSection | null =>
  category !== null && Object.hasOwn(POPULAR, category) ? (category as PopularSection) : null;

export const popularListOf = (section: PopularSection): string => POPULAR[section];

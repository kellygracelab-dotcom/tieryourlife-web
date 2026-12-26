import { pictureKey } from "./samePicture";

/** What a card of a published list is told by: it has no id of its own. */
export interface CardWords {
  title: string;
  imageUrl: string | null;
}

export const sameWords = (a: string, b: string): boolean => tidy(a) === tidy(b);

const tidy = (value: string): string => value.replace(/\s+/g, " ").trim();

/**
 * The cards of one version of a list found in another, as the app finds them:
 * by the name with the picture, then by the name alone, then by the picture
 * alone. Each card is taken once, so two of one name stay two. The answer has,
 * for every card of `from`, its place in `to`, or null when it is not there.
 */
export function pairCards(from: readonly CardWords[], to: readonly CardWords[]): (number | null)[] {
  const found: (number | null)[] = from.map(() => null);
  const taken = new Set<number>();
  const passes: ((card: CardWords) => string | null)[] = [
    (card) => JSON.stringify([tidy(card.title), pictureKey(card.imageUrl)]),
    (card) => tidy(card.title) || null,
    (card) => pictureKey(card.imageUrl) || null,
  ];
  for (const keyOf of passes) {
    const free = new Map<string, number[]>();
    to.forEach((card, at) => {
      const key = taken.has(at) ? null : keyOf(card);
      if (key !== null) free.set(key, [...(free.get(key) ?? []), at]);
    });
    from.forEach((card, i) => {
      const key = found[i] === null ? keyOf(card) : null;
      const at = key === null ? undefined : free.get(key)?.shift();
      if (at === undefined) return;
      found[i] = at;
      taken.add(at);
    });
  }
  return found;
}

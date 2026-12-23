import { errorOf } from "../../api/errors";
import type { PublishedItem, PublishedList } from "../../api/types";
import { loadStarterList } from "../../lib/api";

import { localStorageStore, type KeyValueStore } from "../../lib/storage";
import type { CardDraft } from "./model";

/** How many cards are offered, the first of the list that have a picture. */
export const STARTER_CARDS = 12;
/** How long the answer serves this device before it is asked for again. */
export const STARTER_KEPT_MS = 24 * 60 * 60 * 1000;

/** One card offered: what the list says of it, and its name in the languages the list has. */
export type StarterCard = Pick<
  PublishedItem,
  "title" | "credit" | "attribution" | "pictureFocus"
> & {
  imageUrl: string;
  names?: Partial<Record<string, string>>;
};

export const starterKey = (listId: string): string => `tyl:starter:${listId}`;

/** The cards a list offers: the first twelve with a picture, in its order. */
export function starterCardsOf(list: PublishedList): StarterCard[] {
  return list.items
    .filter((item): item is PublishedItem & { imageUrl: string } => Boolean(item.imageUrl))
    .slice(0, STARTER_CARDS)
    .map(({ title, imageUrl, credit, attribution, pictureFocus }) => {
      const names = Object.fromEntries(
        Object.entries(list.translations ?? {}).flatMap(([locale, words]) => {
          const name = words?.[title];
          return typeof name === "string" && name.trim() !== "" ? [[locale, name]] : [];
        }),
      );
      return {
        title,
        imageUrl,
        ...(credit === undefined ? {} : { credit }),
        ...(attribution === undefined ? {} : { attribution }),
        ...(pictureFocus === undefined ? {} : { pictureFocus }),
        ...(Object.keys(names).length === 0 ? {} : { names }),
      };
    });
}

export const starterTitle = (card: StarterCard, locale: string): string =>
  card.names?.[locale] ?? card.title;

/**
 * An ordinary card of the person's made from one offered: its name in their
 * language, its picture and whose it is. Nothing says which list it came
 * from, so the board is not a ranking of that list.
 */
export const draftOf = (card: StarterCard, locale: string): CardDraft => ({
  title: starterTitle(card, locale),
  imageUrl: card.imageUrl,
  credit: card.credit ?? null,
  attribution: card.attribution ?? null,
  pictureFocus: card.pictureFocus ?? null,
  source: "MANUAL",
});

/** What this device kept less than a day ago, or null. */
function keptCards(store: KeyValueStore, key: string, now: number): StarterCard[] | null {
  const text = store.read(key);
  if (text === null) return null;
  try {
    const { at, cards } = JSON.parse(text) as { at?: unknown; cards?: unknown };
    if (typeof at !== "number" || now < at || now - at >= STARTER_KEPT_MS) return null;
    if (!Array.isArray(cards) || cards.length === 0) return null;
    const whole = cards.every(
      (card: Partial<StarterCard> | null) =>
        typeof card?.title === "string" && typeof card.imageUrl === "string",
    );
    return whole ? (cards as StarterCard[]) : null;
  } catch {
    return null;
  }
}

/** Reads on their way, by list: a page that asks again meanwhile gets the same answer. */
const asked = new Map<string, Promise<PublishedList>>();

function readOnce(
  listId: string,
  load: (id: string) => Promise<PublishedList>,
): Promise<PublishedList> {
  const going = asked.get(listId);
  if (going !== undefined) return going;
  const read = load(listId).finally(() => asked.delete(listId));
  asked.set(listId, read);
  return read;
}

/**
 * The cards to offer from a house list: this device's copy for a day, else
 * the backend's. A list that is gone takes the copy with it. Whatever fails
 * fails quietly: the caller then offers nothing.
 */
export async function starterCards(
  listId: string,
  load: (id: string) => Promise<PublishedList> = loadStarterList,
  store: KeyValueStore = localStorageStore,
  now: () => number = Date.now,
): Promise<StarterCard[]> {
  const key = starterKey(listId);
  const kept = keptCards(store, key, now());
  if (kept !== null) return kept;
  try {
    const cards = starterCardsOf(await readOnce(listId, load));
    if (cards.length > 0) {
      const text = JSON.stringify({ at: now(), cards });
      // Refused, it is asked for again next time; not a trouble worth telling.
      if (store.tryWrite) store.tryWrite(key, text);
      else store.write(key, text);
    }
    return cards;
  } catch (reason) {
    if (errorOf(reason).kind === "notFound") store.remove(key);
    throw reason;
  }
}

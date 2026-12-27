import type { Response } from "express";
import type { Firestore } from "firebase-admin/firestore";
import { LISTS_ALIKE } from "./listsAlike";
import { LIST_TEXTS } from "./listTexts";
import { AS_WRITTEN } from "./previewWords";
import { shownPages, type HouseCard, type HouseList, type Shown } from "./shown";

/*
 * What stands under a house list's board (Designer, 27.12.2026): a few words
 * about the list, and lists like it. The page has both in its HTML, for a
 * reader before the scripts and for a search engine, which finds every house
 * list by these links; the app asks GET /api/similar/{id} when it opened the
 * list without the page, or the page came before the lists were read.
 */

/** Two rows of four on a computer; a phone and a tablet show the first six (ListPageEnd.tsx). */
export const SIMILAR_LISTS = 8;
/** The next list of the round is among as many: every width shows them. */
const SHOWN_EVERYWHERE = 6;

export interface ListEnd {
  /** The language of [text] and of the lists' names. */
  locale: string;
  text: string | null;
  lists: (HouseCard & { names: Record<string, string> })[];
}

/** A round that changes only when a list comes or goes: a topic's lists beside each other, then by id. */
const inRound = (a: HouseList, b: HouseList): number => {
  const [one, other] = [a, b].map((list) => `${list.topicId ?? ""}/${list.id}`) as [string, string];
  return one < other ? -1 : one > other ? 1 : 0;
};

/** The others of [round] from the one after [id] on, the first following the last. */
const after = (round: readonly HouseList[], id: string): HouseList[] => {
  const at = round.findIndex((list) => list.id === id);
  return [...round.slice(at + 1), ...round.slice(0, at)];
};

/**
 * Lists like [id]: those chosen by hand, where there are any and they are
 * still shown, then those of its topic, then those of its section. The one
 * after it in the section's round is always among those every screen shows, so
 * that from any list of a section its links lead round to all of them.
 */
export function similarTo(
  lists: readonly HouseList[],
  id: string,
  alike: Readonly<Record<string, readonly string[]>> = LISTS_ALIKE,
): HouseList[] {
  const self = lists.find((list) => list.id === id);
  if (self === undefined) return [];
  const section = lists.filter((list) => list.category === self.category).sort(inRound);
  const others = after(section, id);
  const next = others[0];
  const byHand = (alike[id] ?? []).flatMap((one) => lists.find((list) => list.id === one) ?? []);
  const near =
    self.topicId === null
      ? []
      : after(
          section.filter((list) => list.topicId === self.topicId),
          id,
        );
  const chosen = [...new Set([...byHand, ...near, ...others])];
  if (next !== undefined && chosen.indexOf(next) >= SHOWN_EVERYWHERE) {
    chosen.splice(chosen.indexOf(next), 1);
    chosen.splice(SHOWN_EVERYWHERE - 1, 0, next);
  }
  return chosen.slice(0, SIMILAR_LISTS);
}

/** What stands under the board of the house list [id], in [locale]; null when it is none of those read. */
export function listEnd(shown: Shown, id: string, locale: string): ListEnd | null {
  if (!shown.lists.some((list) => list.id === id)) return null;
  return {
    locale,
    text: LIST_TEXTS[id]?.[locale] ?? null,
    lists: similarTo(shown.lists, id).map((list) => ({
      ...list.card,
      names:
        locale === AS_WRITTEN || list.names[locale] === undefined
          ? {}
          : { [locale]: list.names[locale] },
    })),
  };
}

/** Ten minutes at the edge: what it is made from is read twice an hour. */
const SIMILAR_CACHE = "public, max-age=0, s-maxage=600";

/** GET /api/similar/{id}?hl=uk: the same for the app, word for word what the list's open page says. For a list that is not the house's, nothing. */
export async function sendListEnd(
  response: Response,
  db: Firestore,
  nowMs: number,
  id: string,
  locale: string,
): Promise<void> {
  const end = listEnd(await shownPages(db, nowMs), id, locale) ?? { locale, text: null, lists: [] };
  response.setHeader("Cache-Control", SIMILAR_CACHE);
  response.status(200).json(end);
}

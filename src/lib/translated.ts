import type { ListSummary, PublishedList } from "../api/types";
import { currentLocale } from "../strings";
import { baseLanguage } from "./locale";

/**
 * A house list in the reader's language (Danylo, 03.11.2026). The house keeps
 * each language as a dictionary from the text as written to the text in that
 * language: a string changed on a republish simply shows as written until it
 * is translated again. Anybody else's list stands in its author's language.
 */
export type Translations = Partial<Record<string, Partial<Record<string, string>>>>;

const textOf = (value: unknown): string | null =>
  typeof value === "string" && value.trim() !== "" ? value : null;

let unspoken: string | null = null;

/** The reader's own language when the site does not speak it (locale.ts unspokenLanguage): told once, as the page opens. */
export function readerSpeaks(language: string | null): void {
  unspoken = language;
}

/** For a list's words: none of its translations, each text as its author wrote it. */
const AUTHORS_WORDS = "";

/**
 * The language a list's own words are read in: the page's, or the author's
 * when it is the reader's own and the site does not speak it. A Persian
 * reader was shown a Persian list in English (31.12.2026). As the page's
 * server reads them (functions/src/previewWords.ts wordsLocale).
 */
export const wordsLocale = (list: Pick<PublishedList, "language">): string =>
  unspoken !== null && unspoken === baseLanguage(list.language) ? AUTHORS_WORDS : currentLocale();

/** A list's title in the language asked for, or as written. */
export function titleIn(list: Pick<ListSummary, "title" | "names">, locale: string): string {
  return textOf(list.names?.[locale]) ?? list.title;
}

/**
 * A whole list, its title, tiers and cards, in the language asked for where it
 * has them. A title of its own in the language counts without any other words,
 * as the page's server reads it (functions/src/previewWords.ts translatorFor):
 * the heading says what the preview said (audit WB29).
 */
export function listIn(list: PublishedList, locale: string): PublishedList {
  const kept = list.translations?.[locale];
  const words = kept !== undefined && kept !== null && typeof kept === "object" ? kept : null;
  const name = textOf(list.names?.[locale]);
  if (words === null && name === null) return list;
  const t = (text: string): string => (words === null ? null : textOf(words[text])) ?? text;
  return {
    ...list,
    title: name ?? t(list.title),
    tiers: list.tiers.map((tier) => ({
      ...tier,
      label: t(tier.label),
      caption: tier.caption === null ? null : t(tier.caption),
    })),
    items: list.items.map((item) => ({ ...item, title: t(item.title) })),
  };
}

import { HOME_WORDS } from "../../functions/src/homeWords";
import { LINK_LOCALE_PARAM } from "./locale";

/**
 * The words in the page's <head> that describe one page to a chat or a
 * crawler: its description, its OpenGraph and Twitter tags, its address in
 * each language and its data. The server writes them for a page opened by its
 * link (functions/src/og.ts and searchEngines.ts); after the app moves on to
 * another page they no longer say what is shown, and a page read again in the
 * browser kept the list's og:title and description on the home page (audit
 * WB29). One place keeps them: the page the app landed on gets the ones it
 * came with back, the home page its own in the reader's language, every other
 * page the site's own description and no tags of another page.
 */

/** index.html's own description, word for word: what every other page says of itself. */
export const SITE_DESCRIPTION = "Rank anything, or take someone else's list and rank it your way.";

/** The tags that belong to one page only. */
const PAGE_TAGS = [
  'meta[property^="og:"]',
  'meta[name^="twitter:"]',
  'link[rel="canonical"]',
  'link[rel="alternate"][hreflang]',
  'script[type="application/ld+json"]',
].join(", ");

/** The title and description of the home page in [locale], where a search engine reads them too. */
export const homeWords = (locale: string) => HOME_WORDS[locale] ?? HOME_WORDS.en!;

/**
 * The home page's own address: with the language when the address names one
 * the site has it in, as functions/src/searchEngines.ts canonicalLink says it
 * for the pages the server draws. This page is a file, the same at every
 * `?hl=`, so the site says it.
 */
export function homeAddress(search: string): string {
  const asked = new URLSearchParams(search).get(LINK_LOCALE_PARAM);
  return asked !== null && asked !== "en" && Object.hasOwn(HOME_WORDS, asked)
    ? `https://tieryourlife.com/?hl=${asked}`
    : "https://tieryourlife.com/";
}

export interface PageHead {
  /**
   * The title the server gave the page the app landed on, which the tab keeps
   * there: a search engine reads it after the app has run. Null when it gave none.
   */
  title: string | null;
  /** The head of the page the app landed on ([landed]), the home page's in [home], or the site's own. */
  show(landed: boolean, home?: { locale: string; search: string }): void;
}

/** Kept as the page came, before the app changes anything. */
export function pageHead(doc: Document = document): PageHead {
  const description = () => doc.head.querySelector<HTMLMetaElement>('meta[name="description"]');
  const came = {
    description: description()?.content ?? SITE_DESCRIPTION,
    tags: [...doc.head.querySelectorAll(PAGE_TAGS)].map((tag) => tag.cloneNode(true) as Element),
  };
  return {
    title: doc.head.querySelector("title[data-page-title]")?.textContent ?? null,
    show(landed, home) {
      for (const tag of doc.head.querySelectorAll(PAGE_TAGS)) tag.remove();
      const meta = description();
      if (meta !== null) {
        meta.content =
          home !== undefined
            ? homeWords(home.locale).description
            : landed
              ? came.description
              : SITE_DESCRIPTION;
      }
      if (landed) doc.head.append(...came.tags.map((tag) => tag.cloneNode(true)));
      if (home !== undefined) {
        const canonical = doc.createElement("link");
        canonical.rel = "canonical";
        canonical.href = homeAddress(home.search);
        doc.head.append(canonical);
      }
    },
  };
}

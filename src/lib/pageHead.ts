import { HOME_WORDS } from "../../functions/src/homeWords";
import { localeOfHome } from "./homePath";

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
 * The home page's own address, the one its file names too
 * (config/search-pages.ts): /uk its own, and the plain one whatever else the
 * address says, an old link's `?hl=` included.
 */
export const homeAddress = (pathname: string): string =>
  `https://tieryourlife.com/${localeOfHome(pathname) ?? ""}`;

export interface PageHead {
  /**
   * The title the server gave the page the app landed on, which the tab keeps
   * there: a search engine reads it after the app has run. Null when it gave none.
   */
  title: string | null;
  /** The head of the page the app landed on ([landed]), the home page's in [home], or the site's own. */
  show(landed: boolean, home?: { locale: string; pathname: string }): void;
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
        // The file's own, where the app landed on it, is not said twice.
        doc.head.querySelector('link[rel="canonical"]')?.remove();
        const canonical = doc.createElement("link");
        canonical.rel = "canonical";
        canonical.href = homeAddress(home.pathname);
        doc.head.append(canonical);
      }
    },
  };
}

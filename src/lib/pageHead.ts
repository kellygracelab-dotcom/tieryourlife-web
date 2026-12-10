/**
 * The words in the page's <head> that describe one page to a chat or a
 * crawler: its description and its OpenGraph and Twitter tags. The server
 * writes them for a list's or a ranking's page opened by its link
 * (functions/src/og.ts); after the app moves on to another page they no longer
 * say what is shown, and a page read again in the browser kept the list's
 * og:title and description on the home page (audit WB29). One place keeps
 * them: the page the app landed on gets the ones it came with back, every
 * other page the site's own description and no tags of another page.
 */

/** index.html's own description, word for word: what every other page says of itself. */
export const SITE_DESCRIPTION = "Rank anything, or take someone else's list and rank it your way.";

/** The tags that belong to one page only. */
const PAGE_TAGS = 'meta[property^="og:"], meta[name^="twitter:"]';

export interface PageHead {
  /** The head of the page the app landed on ([landed]), or the site's own. */
  show(landed: boolean): void;
}

/** Kept as the page came, before the app changes anything. */
export function pageHead(doc: Document = document): PageHead {
  const description = () => doc.head.querySelector<HTMLMetaElement>('meta[name="description"]');
  const came = {
    description: description()?.content ?? SITE_DESCRIPTION,
    tags: [...doc.head.querySelectorAll(PAGE_TAGS)].map((tag) => tag.cloneNode(true) as Element),
  };
  return {
    show(landed) {
      for (const tag of doc.head.querySelectorAll(PAGE_TAGS)) tag.remove();
      const meta = description();
      if (meta !== null) meta.content = landed ? came.description : SITE_DESCRIPTION;
      if (landed) doc.head.append(...came.tags.map((tag) => tag.cloneNode(true)));
    },
  };
}

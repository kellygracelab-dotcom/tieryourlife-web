/**
 * What a page says to a search engine (audit WB30): whether it may be shown,
 * its one address in each language, and what stands on it as data. Pure:
 * searchPages.ts and pages.ts read the documents, config/search-pages.ts makes
 * the home page at build time with the same words.
 */

import { escapeHtml, scriptJson, SITE_NAME } from "./og";
import { AS_WRITTEN, fill, PREVIEW_LOCALES, say, translatorFor, wordsFor } from "./previewWords";
import { SEARCH_OPEN } from "./searchOpen";
import { listSoughtAs, searchWordsFor, type TitleAndDescription } from "./searchWords";

/** The site's one address (pages.ts SITE_HOST). */
export const SITE = "https://tieryourlife.com";

/** The shell's own line; a page that may be shown goes out without it. */
const NOINDEX = /[ \t]*<meta\s+name="robots"\s+content="noindex"\s*\/?>\r?\n?/;

export const withoutNoindex = (html: string): string => html.replace(NOINDEX, "");

/**
 * A page's one address in [locale]: the plain one in English, which is also
 * what a visitor without a language gets, and `?hl=` in every other language.
 */
export const addressIn = (path: string, locale: string): string =>
  `${SITE}${path}${locale === AS_WRITTEN ? "" : `?hl=${encodeURIComponent(locale)}`}`;

/** The languages a page has addresses in, English first. */
export const everyLocale = (): string[] => [
  AS_WRITTEN,
  ...PREVIEW_LOCALES.filter((locale) => locale !== AS_WRITTEN),
];

/** `hreflang` for every language the page is in, and `x-default`, the plain address. */
export function alternateLinks(path: string, locales: readonly string[]): string[] {
  return [
    ...locales.map(
      (locale) =>
        `<link rel="alternate" hreflang="${escapeHtml(locale)}" href="${escapeHtml(addressIn(path, locale))}" />`,
    ),
    `<link rel="alternate" hreflang="x-default" href="${escapeHtml(addressIn(path, AS_WRITTEN))}" />`,
  ];
}

/**
 * The address a page names as its own: the language its address asked for,
 * when the page is in it, else the plain one, whatever a reader's browser
 * speaks.
 */
export const canonicalLink = (
  path: string,
  language: { locale: string; named: boolean },
  locales: readonly string[],
): string => {
  const locale = language.named && locales.includes(language.locale) ? language.locale : AS_WRITTEN;
  return `<link rel="canonical" href="${escapeHtml(addressIn(path, locale))}" />`;
};

/** The languages a house list is in: English, as written, and each its title was translated into. */
export function localesOfList(title: unknown, translations: unknown, names: unknown): string[] {
  if (typeof title !== "string") return [AS_WRITTEN];
  const missing = "";
  return everyLocale().filter(
    (locale) =>
      locale === AS_WRITTEN ||
      translatorFor(translations, names, locale).title(missing) !== missing ||
      hasWord(translations, locale, title),
  );
}

const hasWord = (translations: unknown, locale: string, text: string): boolean => {
  if (translations === null || typeof translations !== "object") return false;
  const words = (translations as Record<string, unknown>)[locale];
  if (words === null || typeof words !== "object") return false;
  const word = (words as Record<string, unknown>)[text];
  return typeof word === "string" && word.trim() !== "";
};

export interface Crumb {
  name: string;
  path: string;
}

const jsonLd = (value: Record<string, unknown>): string =>
  `<script type="application/ld+json">${scriptJson({ "@context": "https://schema.org", ...value })}</script>`;

/** Where the page stands: the site, its section, its topic, itself. */
export const breadcrumbs = (crumbs: readonly Crumb[], locale: string): string =>
  jsonLd({
    "@type": "BreadcrumbList",
    itemListElement: crumbs.map((crumb, at) => ({
      "@type": "ListItem",
      position: at + 1,
      name: crumb.name,
      item: addressIn(crumb.path, locale),
    })),
  });

/** A house list's cards by name, in the order the page shows them. */
export const itemList = (name: string, items: readonly string[]): string =>
  jsonLd({
    "@type": "ItemList",
    name,
    numberOfItems: items.length,
    itemListElement: items.map((item, at) => ({
      "@type": "ListItem",
      position: at + 1,
      name: item,
    })),
  });

/** The site by its name, on the home page. */
export const webSite = (): string =>
  jsonLd({ "@type": "WebSite", name: SITE_NAME, url: `${SITE}/` });

/** Past this a search engine cuts a title off, and the site's name is what may go. */
export const TITLE_LENGTH = 60;

/** The page's title with the site's name after it, where both fit and it does not name it already. */
export function siteTitle(title: string): string {
  const full = `${title} · ${SITE_NAME}`;
  return title.includes(SITE_NAME) || [...full].length > TITLE_LENGTH ? title : full;
}

/** A title that already says it is a tier list, in one of the site's languages. */
const SAYS_TIER_LIST =
  /tier[\s-]*list|tierlist|tier[\s-]*lista|(?:тир|тір|тиер)[\s-]*л[иі]ст|ティア|تير\s*ليست/i;

/** Past this a description is cut off too. */
export const DESCRIPTION_LENGTH = 155;

/** The first of [lines] that is no longer than [length], else the last. */
const fitting = (lines: readonly string[], length: number): string =>
  lines.find((line) => [...line].length <= length) ?? lines.at(-1) ?? "";

/** [write] with as many of the first three [names] as leave the description its length. */
const naming = (
  locale: string,
  names: readonly string[],
  atLeast: number,
  write: (names: string) => string,
): string =>
  fitting(
    [3, 2, 1, 0]
      .filter((count) => count >= atLeast)
      .map((count) => write(names.slice(0, count).join(searchWordsFor(locale).comma))),
    DESCRIPTION_LENGTH,
  );

/** What a house list's page says of it: its title as the page shows it, and its cards there. */
export interface ListToShow {
  id: string;
  title: string;
  count: number;
  /** The names of its cards, in the order shown. */
  cards: readonly string[];
}

/** A house list's: its own title as it is when it says "tier list" already. */
export function listWords(locale: string, list: ListToShow): TitleAndDescription {
  const { list: words, space } = searchWordsFor(locale);
  const title = listSoughtAs(list.id, locale, list.title);
  const asks = /[?？؟]\s*$/.test(title);
  const values = { title, cards: say(locale, wordsFor(locale).cards, list.count) };
  return {
    title: SAYS_TIER_LIST.test(title)
      ? title
      : fitting(
          [asks ? words.question : words.title, ...(asks ? [] : [words.short]), "{title}"].map(
            (line) => fill(locale, line, values),
          ),
          TITLE_LENGTH,
        ),
    description: naming(locale, list.cards, 0, (names) =>
      [
        fill(locale, asks ? words.startQuestion : words.start, values),
        ...(names === "" ? [] : [fill(locale, words.names, { names })]),
        words.end,
      ].join(space),
    ),
  };
}

/** A section's or a topic's, with the first of its house [lists] by name. */
export function placeWords(
  locale: string,
  name: string,
  lists: readonly string[],
): TitleAndDescription {
  const { place } = searchWordsFor(locale);
  return {
    title: fitting([fill(locale, place.title, { name }), name], TITLE_LENGTH),
    description: naming(locale, lists, 1, (names) =>
      fill(locale, place.description, { lists: names }),
    ),
  };
}

export interface ShownPage {
  path: string;
  words: TitleAndDescription;
  language: { locale: string; named: boolean };
  /** The languages the page is really in. */
  locales: readonly string[];
  /** Breadcrumbs and what else stands on the page as data. */
  data: readonly string[];
}

/** Marks the title the server gave, which the site keeps in the tab (src/lib/pageHead.ts). */
const PAGE_TITLE = "data-page-title";

/**
 * [html] as a page search engines may show: its title and description, its
 * address in each language and its data, and without `noindex` once the site
 * is [open]. Everything but that last goes out while it is still closed, so
 * the live pages can be looked at first.
 */
export function forSearchEngines(
  html: string,
  page: ShownPage,
  open: boolean = SEARCH_OPEN,
): string {
  const head = [
    canonicalLink(page.path, page.language, page.locales),
    ...alternateLinks(page.path, page.locales),
    ...page.data,
  ].join("\n    ");
  const description = `<meta name="description" content="${escapeHtml(page.words.description)}" />`;
  const titled = html
    .replace(
      /<title\b[^>]*>[^<]*<\/title>/,
      () => `<title ${PAGE_TITLE}>${escapeHtml(siteTitle(page.words.title))}</title>`,
    )
    .replace(/<meta\s+name="description"\s+content="[^"]*"\s*\/?>/, () => description)
    .replace("</head>", () => `    ${head}\n  </head>`);
  return open ? withoutNoindex(titled) : titled;
}

export interface SitemapEntry {
  path: string;
  /** The languages the page is in. */
  locales: readonly string[];
  /** When what stands on it last changed; none where nobody keeps that. */
  changedAt?: number;
}

/** Every address a search engine may show, one a language, as a sitemap. */
export function sitemapXml(entries: readonly SitemapEntry[]): string {
  const urls = entries.flatMap(({ path, locales, changedAt }) =>
    locales.map(
      (locale) =>
        `<url><loc>${escapeHtml(addressIn(path, locale))}</loc>${
          changedAt === undefined
            ? ""
            : `<lastmod>${new Date(changedAt).toISOString().slice(0, 10)}</lastmod>`
        }</url>`,
    ),
  );
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join("\n")}\n</urlset>\n`;
}

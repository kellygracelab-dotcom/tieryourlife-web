import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Plugin } from "vite";
import { held, pageFirstPaint, withFirstPaint } from "../functions/src/firstPaint.ts";
import { HOME_WORDS } from "../functions/src/homeWords.ts";
import { escapeHtml, withLanguage } from "../functions/src/og.ts";
import { AS_WRITTEN } from "../functions/src/previewWords.ts";
import {
  addressIn,
  alternateLinks,
  canonicalLink,
  everyLocale,
  SITE,
  siteTitle,
  webSite,
  withoutNoindex,
} from "../functions/src/searchEngines.ts";
import { SEARCH_OPEN } from "../functions/src/searchOpen.ts";
import { HOME_LISTS, HOME_PAINT_WORDS, HOME_SECTIONS } from "./home-words.ts";

/*
 * The site's own pages (audit WB30). app.html is index.html as it is written:
 * what Hosting gives for every address without a page of its own, and the
 * shell the function draws lists and sections in; it says noindex. index.html
 * itself is only the home page then, and the home page has a file and an
 * address in each other language: /uk, /de. Each says what the site is before
 * any script: its title and description, its addresses in every language, and
 * what stands on it. Once search is open (functions/src/searchOpen.ts) they no
 * longer say noindex, and robots.txt names the sitemap.
 */

/** The home page's address in each language but English, each a file of its own (firebase.json): "/uk". */
export const homeFiles = (): { locale: string; path: string; file: string }[] =>
  everyLocale()
    .filter((locale) => locale !== AS_WRITTEN)
    .map((locale) => ({ locale, path: `/${locale}`, file: `${locale}.html` }));

/** Where a page's link leads, in the language of the page it stands on. */
const linkTo = (path: string, locale: string): string =>
  escapeHtml(addressIn(path, locale).slice(SITE.length));

/** The sections as the app's grid has them, without the pictures: each a link in its section's colours. */
function sectionTiles(locale: string): string {
  const tiles = HOME_SECTIONS.map(
    ({ id, tint, names }) =>
      `<a class="section-tile section-tile--pictured" href="${linkTo(`/s/${id}`, locale)}" style="--tint-light: ${tint.light}; --tint-dark: ${tint.dark}">` +
      `<span class="section-tile__label"><span class="ms section-tile__icon"></span>` +
      `<span class="section-tile__name">${escapeHtml(names[locale] ?? names.en!)}</span></span></a>`,
  );
  const words = HOME_PAINT_WORDS[locale]!;
  return `<nav class="sections-grid" style="${GRID_COLUMNS}" aria-label="${escapeHtml(words.sections)}">${tiles.join("")}</nav>`;
}

/** How many tiles a row keeps the rows even at each width (src/features/sections/model.ts evenRows; the test holds them together). */
export const GRID_COLUMNS = "--cols-5: 4; --cols-6: 6; --cols-12: 11";

/** The lists as the app's cards stand while their pictures are on the way: the title in its place. */
const listCards = (locale: string): string =>
  HOME_LISTS.map(
    ({ id, titles }) =>
      `<li><article class="list-card list-card--authorless">` +
      `<a class="list-card__main" href="${linkTo(`/l/${id}`, locale)}"><span class="art"></span>` +
      `<span class="list-card__text"><bdi class="list-card__title">${escapeHtml(titles[locale] ?? titles.en!)}</bdi></span></a>` +
      `<span class="list-card__body"></span></article></li>`,
  ).join("");

/**
 * What a guest sees until the app takes over, laid out by the app's own
 * classes where the app draws the same: the first line, the sections, a dozen
 * lists and the paragraph about the site. Seen by everybody it is written
 * for: nothing here is for search engines alone.
 */
function homePaint(locale: string): string {
  const words = HOME_PAINT_WORDS[locale]!;
  return pageFirstPaint(
    "home",
    `<div class="home" lang="${locale}"><section class="home__intro"><h1 class="home__hero">${escapeHtml(words.hero)}</h1>` +
      held("div", "search-box", `<input type="search" disabled />`) +
      `</section>` +
      sectionTiles(locale) +
      `<section class="home__popular" aria-labelledby="popular"><div class="home__heading"><h2 id="popular">${escapeHtml(words.popular)}</h2>` +
      `<p>${escapeHtml(words.popularNote)}</p></div><ul class="feed">${listCards(locale)}</ul></section>` +
      `<p class="home__about">${escapeHtml(HOME_WORDS[locale]!.intro)}</p></div>`,
    linkTo("/", locale),
  );
}

/** The home page in [locale] made of the site's [shell]: a file for each address it has. */
export function homePage(
  shell: string,
  locale: string = AS_WRITTEN,
  open: boolean = SEARCH_OPEN,
): string {
  const { title, description } = HOME_WORDS[locale]!;
  const head = [
    // The English file answers every `/?hl=` too: those old links name the plain address.
    canonicalLink("/", { locale, named: true }, everyLocale()),
    ...alternateLinks("/", everyLocale()),
    webSite(),
  ].join("\n    ");
  const html = withFirstPaint(
    locale === AS_WRITTEN ? shell : withLanguage(shell, locale),
    homePaint(locale),
  )
    .replace(/<title>[^<]*<\/title>/, () => `<title>${escapeHtml(siteTitle(title))}</title>`)
    .replace(
      /<meta\s+name="description"\s+content="[^"]*"\s*\/?>/,
      () => `<meta name="description" content="${escapeHtml(description)}" />`,
    )
    .replace("</head>", () => `    ${head}\n  </head>`);
  return open ? withoutNoindex(html) : html;
}

export const robotsTxt = (written: string, open: boolean = SEARCH_OPEN): string =>
  open ? `${written.trimEnd()}\n\nSitemap: ${SITE}/sitemap.xml\n` : written;

export function searchPages(): Plugin {
  return {
    name: "search-pages",
    apply: "build",
    enforce: "post",
    generateBundle: {
      order: "post",
      handler(_options, bundle) {
        const page = bundle["index.html"];
        if (page?.type !== "asset") throw new Error("The build has no index.html.");
        const shell =
          typeof page.source === "string" ? page.source : new TextDecoder().decode(page.source);
        this.emitFile({ type: "asset", fileName: "app.html", source: shell });
        for (const { locale, file } of homeFiles()) {
          this.emitFile({ type: "asset", fileName: file, source: homePage(shell, locale) });
        }
        page.source = homePage(shell);
      },
    },
    // public/robots.txt is copied before the bundle is written.
    async writeBundle({ dir }) {
      if (dir === undefined) return;
      const file = join(dir, "robots.txt");
      await writeFile(file, robotsTxt(await readFile(file, "utf8")));
    },
  };
}

/**
 * `vite preview` as Hosting serves the build (firebase.json): app.html for
 * every page without a file of its own, where preview gives the home page,
 * and /uk its uk.html.
 */
export function previewShell(): Plugin {
  return {
    name: "preview-shell",
    configurePreviewServer(server) {
      server.middlewares.use((request, _response, next) => {
        const { pathname } = new URL(request.url ?? "/", "http://localhost");
        const page = request.headers.accept?.includes("text/html") === true;
        const home = homeFiles().find(({ path }) => path === pathname);
        if (home !== undefined) request.url = `/${home.file}`;
        else if (page && pathname !== "/" && !pathname.includes(".")) request.url = "/app.html";
        next();
      });
    },
  };
}

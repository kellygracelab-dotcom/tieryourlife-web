import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Plugin } from "vite";
import { pageFirstPaint, withFirstPaint } from "../functions/src/firstPaint.ts";
import { HOME_WORDS } from "../functions/src/homeWords.ts";
import { escapeHtml } from "../functions/src/og.ts";
import {
  alternateLinks,
  everyLocale,
  SITE,
  siteTitle,
  webSite,
  withoutNoindex,
} from "../functions/src/searchEngines.ts";
import { SEARCH_OPEN } from "../functions/src/searchOpen.ts";

/*
 * The site's two pages (audit WB30). app.html is index.html as it is written:
 * what Hosting gives for every address without a page of its own, and the
 * shell the function draws lists and sections in; it says noindex. index.html
 * itself is only the home page then, and says what the site is before any
 * script: its title and description, its addresses in every language, its
 * first line and a paragraph about the site. Once search is open (functions/src/searchOpen.ts) it no longer
 * says noindex, and robots.txt names the sitemap.
 */

/** The home page's first line in English (src/strings/en.ts home.hero; the test holds the two together). */
export const HERO = "Rank anything, or take someone else’s list and rank it your way.";

/** The home page made of the site's [shell]. */
export function homePage(shell: string, open: boolean = SEARCH_OPEN): string {
  const { title, description, intro } = HOME_WORDS.en!;
  const head = [...alternateLinks("/", everyLocale()), webSite()].join("\n    ");
  const paint = pageFirstPaint(
    "home",
    `<div class="home"><section class="home__intro"><h1 class="home__hero">${escapeHtml(HERO)}</h1></section>` +
      // The app draws it under the lists, for a guest; here only read, not seen.
      `<p class="visually-hidden">${escapeHtml(intro)}</p></div>`,
  );
  const html = withFirstPaint(shell, paint)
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
 * every page without a file of its own, where preview gives the home page.
 */
export function previewShell(): Plugin {
  return {
    name: "preview-shell",
    configurePreviewServer(server) {
      server.middlewares.use((request, _response, next) => {
        const { pathname } = new URL(request.url ?? "/", "http://localhost");
        const page = request.headers.accept?.includes("text/html") === true;
        if (page && pathname !== "/" && !pathname.includes(".")) request.url = "/app.html";
        next();
      });
    },
  };
}

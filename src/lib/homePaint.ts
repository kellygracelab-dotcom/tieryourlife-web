/*
 * The sections the home page came with in its own HTML
 * (config/search-pages.ts), read off it before the app takes its place: the
 * app stands them in the same places until the live ones come, or they would
 * go grey in between. Nothing where they were not shown: the page is in
 * another language than the app, or somebody is signed in here (index.css).
 */

export interface PaintedTile {
  id: string;
  name: string;
  tint: { light: string; dark: string };
}

export interface HomePaint {
  sections: PaintedTile[];
}

let painted: HomePaint | null = null;

/** Reads the page as it came, for an app that opens in [locale]. */
export function readHomePaint(locale: string, doc: Document = document): void {
  painted = null;
  const { otherLanguage, signedIn } = doc.documentElement.dataset;
  if (otherLanguage !== undefined || signedIn !== undefined) return;
  const home = doc.querySelector(`[data-first-paint="home"] .home[lang="${locale}"]`);
  if (home === null) return;
  painted = {
    sections: [...home.querySelectorAll<HTMLAnchorElement>("a.section-tile")].map((tile) => ({
      id: decodeURIComponent(new URL(tile.href).pathname.split("/")[2] ?? ""),
      name: tile.textContent?.trim() ?? "",
      tint: {
        light: tile.style.getPropertyValue("--tint-light").trim(),
        dark: tile.style.getPropertyValue("--tint-dark").trim(),
      },
    })),
  };
}

export const homePaint = (): HomePaint | null => painted;

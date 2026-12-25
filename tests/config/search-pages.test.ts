import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { HERO, homePage, robotsTxt, searchPages } from "../../config/search-pages";
import { HOME_WORDS } from "../../functions/src/homeWords";
import { SEARCH_OPEN } from "../../functions/src/searchOpen";
import { en } from "../../src/strings/en";

const shell = readFileSync("index.html", "utf8");
const NOINDEX = 'name="robots" content="noindex"';

describe("the home page and every other page (audit WB30)", () => {
  it("says what the site is before any script, and names its address in every language", () => {
    const page = homePage(shell, true);
    expect(page).toContain("<title>Tier List Maker with Ready-Made Lists · TierYourLife</title>");
    expect(page.match(/<title>/g)).toHaveLength(1);
    expect(page.match(/name="description"/g)).toHaveLength(1);
    expect(page).toContain(`<h1 class="home__hero">${HERO}</h1>`);
    expect(page).toContain(HOME_WORDS.en!.intro);
    expect(page.match(/hreflang="/g)).toHaveLength(12);
    // One file for every ?hl=: the site itself says which address it is (src/lib/pageHead.ts).
    expect(page).not.toContain('rel="canonical"');
  });

  it("holds the line the app draws there", () => {
    expect(HERO).toBe(en.home.hero);
  });

  it("may be shown only once search is open; the shell of every other page never", () => {
    expect(homePage(shell, true)).not.toContain(NOINDEX);
    expect(homePage(shell, false)).toContain(NOINDEX);
    expect(homePage(shell).includes(NOINDEX)).toBe(!SEARCH_OPEN);
    expect(shell).toContain(NOINDEX);
  });

  it("names the sitemap in robots.txt with the same switch", () => {
    const written = readFileSync("public/robots.txt", "utf8");
    expect(robotsTxt(written, false)).toBe(written);
    expect(robotsTxt(written, true)).toMatch(
      /\nAllow: \/\n\nSitemap: https:\/\/tieryourlife\.com\/sitemap\.xml\n$/,
    );
  });

  it("builds app.html as the shell is, and index.html as the home page", () => {
    const page = { type: "asset", source: shell };
    const emitted: { fileName?: string; source?: unknown }[] = [];
    const { generateBundle } = searchPages() as unknown as {
      generateBundle: { handler: (options: unknown, bundle: unknown) => void };
    };
    generateBundle.handler.call(
      { emitFile: (file: (typeof emitted)[number]) => emitted.push(file) },
      {},
      { "index.html": page },
    );
    expect(emitted).toEqual([{ type: "asset", fileName: "app.html", source: shell }]);
    expect(page.source).toBe(homePage(shell));
  });
});

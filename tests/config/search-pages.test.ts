import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { HOME_PAINT_WORDS, HOME_SECTIONS } from "../../config/home-words";
import {
  GRID_COLUMNS,
  homeFiles,
  homePage,
  robotsTxt,
  searchPages,
} from "../../config/search-pages";
import { HOME_WORDS } from "../../functions/src/homeWords";
import { SEARCH_OPEN } from "../../functions/src/searchOpen";
import { evenRows } from "../../src/features/sections/model";
import { homeAddress } from "../../src/lib/pageHead";
import { START_LISTS } from "../../src/lib/startLists";
import { LOCALES } from "../../src/lib/locale";
import { loadStrings, strings } from "../../src/strings";

const shell = readFileSync("index.html", "utf8");
const NOINDEX = 'name="robots" content="noindex"';
const OTHERS = LOCALES.filter((locale) => locale !== "en");
/** The page read as a browser reads it. */
const read = (locale: string) =>
  new DOMParser().parseFromString(homePage(shell, locale, true), "text/html");

describe("the home page and every other page (audit WB30)", () => {
  it.each(LOCALES)("says in its own HTML what stands on it, in %s", async (locale) => {
    await loadStrings(locale);
    const page = read(locale);
    expect(page.documentElement.lang).toBe(locale);
    expect(page.documentElement.dir === "rtl").toBe(locale === "ar");
    expect(page.querySelectorAll("title")).toHaveLength(1);
    expect(page.title).toContain(HOME_WORDS[locale]!.title);
    expect(page.querySelectorAll('meta[name="description"]')).toHaveLength(1);
    // The words the app draws there, so nothing changes under the reader's eye.
    expect(page.querySelector("h1.home__hero")?.textContent).toBe(strings.home.hero);
    expect(page.querySelector("nav.sections-grid")?.getAttribute("aria-label")).toBe(
      strings.home.categories,
    );
    expect(page.querySelector(".home__heading h2")?.textContent).toBe(strings.sections.popular);
    expect(page.querySelector(".home__heading p")?.textContent).toBe(strings.home.popularNote);
    // Popular has places alone: only the live feed knows its lists.
    expect(page.querySelector(".home__popular .feed")?.textContent).toBe("");
    expect(page.querySelector(".home__start h2")?.textContent).toBe(strings.home.startLists);
    expect(page.querySelector(".home__about")?.textContent).toBe(HOME_WORDS[locale]!.intro);
    // Written for people: nothing is there for a search engine alone.
    expect(page.querySelector("#root .visually-hidden")).toBeNull();
  });

  it.each(LOCALES)("leads to the sections and the lists in its own language, %s", (locale) => {
    const page = read(locale);
    const language = locale === "en" ? "" : `?hl=${locale}`;
    const links = (selector: string) =>
      [...page.querySelectorAll(selector)].map((link) => link.getAttribute("href"));
    expect(links("a.section-tile")).toEqual(HOME_SECTIONS.map(({ id }) => `/s/${id}${language}`));
    expect(links(".home__start a.chip")).toEqual(
      START_LISTS.map(({ id }) => `/l/${id}${language}`),
    );
    for (const { names } of HOME_SECTIONS) expect(names[locale]).toBeTruthy();
    for (const { titles } of START_LISTS) expect(titles[locale]).toBeTruthy();
    expect(HOME_PAINT_WORDS[locale]).toBeDefined();
  });

  it("names the same addresses on every page, and itself as its own", () => {
    const alternates = (locale: string) =>
      [...read(locale).querySelectorAll("link[hreflang]")].map((link) => [
        link.getAttribute("hreflang"),
        link.getAttribute("href"),
      ]);
    const english = alternates("en");
    expect(english).toHaveLength(LOCALES.length + 1);
    expect(Object.fromEntries(english)).toMatchObject({
      en: "https://tieryourlife.com/",
      uk: "https://tieryourlife.com/uk",
      "pt-BR": "https://tieryourlife.com/pt-BR",
      "x-default": "https://tieryourlife.com/",
    });
    for (const locale of LOCALES) {
      expect(alternates(locale)).toEqual(english);
      const own = read(locale).querySelectorAll('link[rel="canonical"]');
      expect(own).toHaveLength(1);
      expect(own[0]!.getAttribute("href")).toBe(Object.fromEntries(english)[locale]);
      expect(own[0]!.getAttribute("href")).toBe(homeAddress(locale === "en" ? "/" : `/${locale}`));
    }
  });

  it("keeps the sections in the app's rows", () => {
    expect(GRID_COLUMNS).toBe(
      Object.entries(evenRows(HOME_SECTIONS.length))
        .map(([name, value]) => `${name}: ${value}`)
        .join("; "),
    );
  });

  it("has a rule and headers of its own in Hosting for every language, and no other address", () => {
    const { hosting } = JSON.parse(readFileSync("firebase.json", "utf8")) as {
      hosting: {
        target: string;
        rewrites: { source: string; destination?: string }[];
        headers: { source?: string; headers: unknown }[];
      }[];
    };
    const site = hosting.find(({ target }) => target === "web")!;
    const homes = site.rewrites.filter(({ destination }) =>
      homeFiles().some(({ file }) => destination === `/${file}`),
    );
    expect(homes.map(({ source }) => source).sort()).toEqual(OTHERS.map((one) => `/${one}`).sort());
    for (const { source, destination } of homes) expect(destination).toBe(`${source}.html`);
    expect(site.rewrites.at(-1)).toEqual({ source: "**", destination: "/app.html" });
    // Community's first screen is asked for with each of them, as with the plain one.
    const headersOf = (source: string) =>
      site.headers.find((one) => one.source === source)?.headers ?? null;
    const languages = homes.map(({ source }) => source.slice(1)).join("|");
    expect(headersOf(`/@(${languages})`)).toEqual(headersOf("/"));
    expect(headersOf("/")).not.toBeNull();
    for (const { file } of homeFiles()) expect(existsSync(`public/${file}`)).toBe(false);
  });

  it("may be shown only once search is open; the shell of every other page never", () => {
    for (const locale of ["en", "uk"]) {
      expect(homePage(shell, locale, true)).not.toContain(NOINDEX);
      expect(homePage(shell, locale, false)).toContain(NOINDEX);
      expect(homePage(shell, locale).includes(NOINDEX)).toBe(!SEARCH_OPEN);
    }
    expect(shell).toContain(NOINDEX);
  });

  it("names the sitemap in robots.txt with the same switch", () => {
    const written = readFileSync("public/robots.txt", "utf8");
    expect(robotsTxt(written, false)).toBe(written);
    expect(robotsTxt(written, true)).toMatch(
      /\nAllow: \/\n\nSitemap: https:\/\/tieryourlife\.com\/sitemap\.xml\n$/,
    );
  });

  it("builds app.html as the shell is, index.html as the home page, and one in each other language", () => {
    const page = { type: "asset", source: shell };
    const emitted: { fileName?: string; source?: unknown }[] = [];
    const { generateBundle } = searchPages() as unknown as {
      generateBundle: { handler: (options: unknown, bundle: unknown) => void };
    };
    const order = homeFiles().map(({ file }) => file);
    generateBundle.handler.call(
      { emitFile: (file: (typeof emitted)[number]) => emitted.push(file) },
      {},
      { "index.html": page },
    );
    expect(emitted).toEqual([
      { type: "asset", fileName: "app.html", source: shell },
      ...OTHERS.map((locale) => ({
        type: "asset",
        fileName: `${locale}.html`,
        source: homePage(shell, locale),
      })).sort((a, b) => order.indexOf(a.fileName) - order.indexOf(b.fileName)),
    ]);
    expect(page.source).toBe(homePage(shell));
  });
});

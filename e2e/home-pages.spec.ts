import { expect, test, type Page } from "@playwright/test";
import { HOME_PAINT_WORDS, HOME_SECTIONS } from "../config/home-words";
import { aboutPaint } from "../functions/src/aboutPaint";
import { withFirstPaint } from "../functions/src/firstPaint";
import { withLanguage } from "../functions/src/og";
import { START_LISTS } from "../src/lib/startLists";
import { list, mockBackend } from "./fixtures";
import { shot, signIn } from "./signedIn";

/*
 * The home page as its files have it, one a language (config/search-pages.ts):
 * the sections and a dozen lists stand in the page itself, a person sees them
 * before the scripts, and the app draws the same in the same places.
 */

/** A live list as Popular's answer has it. */
const LIVE = {
  authorUid: list.authorUid,
  authorName: list.authorName,
  authorPhotoUrl: null,
  category: list.category,
  itemCount: list.itemCount,
  coverImageUrl: null,
  previewImages: [],
  tierColors: list.tierColors,
  updatedAt: list.updatedAt,
  takeCount: list.takeCount,
};

/** Everything the app would read, waiting for ever: the page is what it came with. */
async function silent(page: Page) {
  await mockBackend(page);
  await page.route(
    (url) => /^\/(lists|boards|api)(\/|$)/.test(url.pathname),
    () => {},
  );
}

/** The app's scripts held back until told, so the page can be looked at before them. */
async function heldBack(page: Page) {
  let letGo = () => {};
  const waited = new Promise<void>((resolve) => (letGo = resolve));
  await page.route("**/assets/*.js", async (route) => {
    await waited;
    await route.continue();
  });
  return () => letGo();
}

/** WebKit takes no picture while the scripts are held. */
const shotBefore = async (page: Page, name: string) => {
  if (page.context().browser()?.browserType().name() !== "webkit")
    await shot(page, `${name}-before-${test.info().project.name}`);
};

/** The page's letters are in; WebKit calls them ready only once every script is, so not longer than a moment. */
const fonts = (page: Page) =>
  page.evaluate(async () => {
    const soon = new Promise((resolve) => setTimeout(resolve, 1500));
    await Promise.race([document.fonts.ready, soon]);
  });

const WATCHED = [
  "h1",
  ".sections-grid > :first-child",
  ".sections-grid > :nth-child(5)",
  ".sections-grid > :last-child",
  ".home__heading h2",
  ".home__heading p",
  ".feed > :first-child .list-card__text",
  ".feed > :last-child",
  ".home__start h2",
  ".home__start li:first-child a",
  ".home__start li:last-child a",
  ".home__about",
];
const places = (page: Page, watched: readonly string[]) =>
  page.evaluate(
    (selectors) =>
      selectors.map((selector) => {
        const box = document.querySelector(selector)!.getBoundingClientRect();
        return [selector, ...[box.x, box.y, box.width, box.height].map((n) => Math.round(n))];
      }),
    watched,
  );

test.describe("without scripts", () => {
  test.use({ javaScriptEnabled: false });

  for (const locale of ["en", "uk", "ar"]) {
    test(`the page leads to every section and list, ${locale}`, async ({ page }) => {
      await page.goto(locale === "en" ? "/" : `/${locale}`);
      const hl = locale === "en" ? "" : `?hl=${locale}`;
      await expect(page.locator("html")).toHaveAttribute("lang", locale);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(
        HOME_PAINT_WORDS[locale]!.hero,
      );
      for (const [path, name] of [
        ...HOME_SECTIONS.map(({ id, names }) => [`/s/${id}`, names[locale]!]),
        ...START_LISTS.map(({ id, titles }) => [`/l/${id}`, titles[locale]!]),
      ]) {
        const link = page.locator(`main a[href="${path}${hl}"]`);
        await expect(link).toHaveText(name!);
        await expect(link).toBeVisible();
      }
    });
  }
});

test.describe("an English browser", () => {
  test.use({ locale: "en-US" });

  for (const path of ["/", "/uk", "/ja", "/ar"]) {
    test(`${path}: the app draws over the page what stood there`, async ({ page }) => {
      await silent(page);
      const go = await heldBack(page);
      await page.goto(path, { waitUntil: "commit" });
      const paint = page.locator('[data-first-paint="home"]');
      await expect(paint.locator(".home__about")).toBeAttached();
      await fonts(page);
      const before = await places(page, WATCHED);
      const words = await page.locator("main").innerText();
      await shotBefore(page, `home${path.replace("/", "-")}`);
      go();
      await expect(page.getByRole("search").last()).toBeVisible();
      await expect(paint).toHaveCount(0);
      await fonts(page);
      expect(await places(page, WATCHED)).toEqual(before);
      expect(await page.locator("main").innerText()).toContain(words.split("\n").at(-1)!);
      await shot(page, `home${path.replace("/", "-")}-after-${test.info().project.name}`);
      expect(new URL(page.url()).pathname).toBe(path);
    });
  }

  // The Coordinator's word of 27.12: a name read before the scripts is not
  // swapped for another when the live lists come, nor does it move away.
  for (const [width, height] of [
    [360, 740],
    [390, 844],
    [768, 1024],
    [1280, 800],
    [1920, 1080],
    [2560, 1300],
  ] as const) {
    test(`the names seen before the scripts stay when the live lists come, ${width}`, async ({
      page,
    }) => {
      await mockBackend(page);
      let answer = () => {};
      const asked = new Promise<void>((resolve) => (answer = resolve));
      const live = Array.from({ length: 20 }, (_, n) => ({
        ...LIVE,
        id: `live${n}`,
        title: `Live ${n + 1}`,
      }));
      await page.route("**/lists?**", async (route) => {
        await asked;
        await route.fulfill({ json: { lists: live, nextCursor: "p2" } });
      });
      await page.setViewportSize({ width, height });
      const go = await heldBack(page);
      await page.goto("/uk", { waitUntil: "commit" });
      const names = page.locator(".home__start li a");
      await expect(names).toHaveCount(START_LISTS.length);
      await fonts(page);
      const titles = START_LISTS.map((one) => one.titles.uk!);
      const links = page.locator('main a[href^="/l/"]');
      expect(await links.allInnerTexts()).toEqual(titles);
      const row = () =>
        page.locator(".home__start").evaluate((one) => Math.round(one.getBoundingClientRect().top));
      const before = await row();
      go();
      await expect(page.locator("[data-first-paint]")).toHaveCount(0);
      expect(await links.allInnerTexts()).toEqual(titles);
      answer();
      await expect(page.locator(".home .feed > li[data-list]").first()).toBeVisible();
      expect(await names.allInnerTexts()).toEqual(titles);
      // Out of sight it may move; in sight it may not.
      if (before < height) expect(Math.abs((await row()) - before)).toBeLessThanOrEqual(1);
      else expect(await row()).toBeGreaterThanOrEqual(height);
      await page.locator(".home__start").scrollIntoViewIfNeeded();
      await shot(page, `start-${width}-${test.info().project.name}`);
    });
  }

  test("/uk is the home page in Ukrainian, and the choice kept here is not touched", async ({
    page,
  }) => {
    await mockBackend(page);
    await page.addInitScript(() => localStorage.setItem("tyl:locale", "de"));
    const asked = page.waitForRequest("**/api/home");
    await page.goto("/uk");
    await asked;
    const html = page.locator("html");
    await expect(html).toHaveAttribute("lang", "uk");
    await expect(page.locator("[data-first-paint]")).toHaveCount(0);
    await expect(page).toHaveTitle(/Створити tier list онлайн/);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      "href",
      "https://tieryourlife.com/uk",
    );
    await expect(page.locator("link[hreflang]")).toHaveCount(12);
    expect(await page.evaluate(() => localStorage.getItem("tyl:locale"))).toBe("de");
    // The bar and the tabs know it for the home page.
    await expect(page.locator('.site-tabs__tab[href="/"]').first()).toHaveAttribute(
      "aria-current",
      "page",
    );
    // From page to page the language stays the tab's, a reload included.
    await page.locator('main a[href="/s/anime"]').click();
    await expect(page).toHaveURL(/\/s\/anime$/);
    await page.reload();
    await expect(html).toHaveAttribute("lang", "uk");
    // And the plain page is as it was: in the language chosen here.
    await page.goto("/");
    await expect(html).toHaveAttribute("lang", "de");
  });

  test("an old /?hl=uk opens as before, at its own address", async ({ page }) => {
    await silent(page);
    const go = await heldBack(page);
    await page.goto("/?hl=uk", { waitUntil: "commit" });
    // The file is in English: its words wait for the app's.
    await expect(page.locator(".home__about")).toBeHidden();
    await expect(page.locator("a.section-tile").first()).toBeHidden();
    go();
    await expect(page.locator("html")).toHaveAttribute("lang", "uk");
    await expect(page.locator("[data-first-paint]")).toHaveCount(0);
    expect(new URL(page.url()).search).toBe("?hl=uk");
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      "href",
      "https://tieryourlife.com/",
    );
  });

  test("an address that is no language's stays unknown", async ({ page }) => {
    await mockBackend(page);
    for (const path of ["/en", "/xx", "/UK"]) {
      await page.goto(path);
      await expect(page.locator(".not-found")).toBeVisible();
    }
  });

  test("nothing under the first line stands for somebody signed in", async ({ page }) => {
    await signIn(page);
    await page.addInitScript(() =>
      localStorage.setItem("tyl:signedIn", JSON.stringify({ displayName: "D", photoUrl: null })),
    );
    const go = await heldBack(page);
    await page.goto("/", { waitUntil: "commit" });
    await expect(page.locator("h1.home__hero")).toBeVisible();
    await expect(page.locator("a.section-tile").first()).toBeHidden();
    go();
    await expect(page.locator(".home-tabs")).toBeVisible();
  });

  test("/about has its words before the app, and keeps them in place", async ({ page }) => {
    await silent(page);
    await page.route("**/about", async (route) => {
      if (route.request().resourceType() !== "document") return route.fallback();
      const shell = await (await route.fetch()).text();
      return route.fulfill({
        contentType: "text/html; charset=utf-8",
        body: withFirstPaint(withLanguage(shell, "en"), aboutPaint("en")),
      });
    });
    const go = await heldBack(page);
    await page.goto("/about", { waitUntil: "commit" });
    const watched = [1, 2, 3, 4].map((n) => `.about__card:nth-of-type(${n})`);
    await expect(page.locator(watched[3]!)).toBeVisible();
    await fonts(page);
    const before = await places(page, ["h1", ...watched]);
    await shotBefore(page, "about");
    const seen = page.evaluate(
      () =>
        new Promise<number>((resolve) => {
          let least = Infinity;
          new MutationObserver(() => {
            least = Math.min(least, document.querySelectorAll("h1").length);
            if (document.querySelector("[data-first-paint]") === null) resolve(least);
          }).observe(document.body, { childList: true, subtree: true });
        }),
    );
    go();
    // Never without its words: the app waits for the page's piece (src/App.tsx).
    expect(await seen).toBe(1);
    expect(await places(page, ["h1", ...watched])).toEqual(before);
    await shot(page, `about-after-${test.info().project.name}`);
  });
});

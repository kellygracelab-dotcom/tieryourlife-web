import { expect, test, type Page, type Route } from "@playwright/test";
import { list, LIST_ID, mockBackend } from "./fixtures";

/*
 * What QA found on the night of 27.12.2026: pages that jumped as their parts
 * came, a list called Other in a new browser, and targets too low for a finger.
 */

const IDS = ["anime", "film_tv", "games", "music", "books", "food", "sport", "people"];
const SECTIONS = [...IDS, "animals", "cars", "other"].map((id, at) => ({
  id,
  name: id === "animals" ? "Animals" : id,
  status: "approved",
  icon: "category",
  hue: at * 30,
  listCount: 20 - at,
  followerCount: 0,
  newThisWeek: 0,
  collage: [],
  following: false,
}));
const TOPICS = Array.from({ length: 27 }, (_, at) => ({
  id: `t${at}`,
  name: `Topic ${at}`,
  section: "film_tv",
  status: "approved",
  listCount: 1,
  followerCount: 27 - at,
  following: false,
  mergedInto: null,
}));
const LISTS = Array.from({ length: 8 }, (_, at) => ({
  id: `l${at}`,
  title: `List ${at}`,
  authorUid: "u1",
  authorName: "Ann",
  authorPhotoUrl: null,
  anonymous: false,
  category: "film_tv",
  itemCount: 12,
  coverImageUrl: null,
  previewImages: [],
  tierColors: ["#b03a32"],
  updatedAt: 0,
  takeCount: 0,
}));

const after = (ms: number, json: unknown) => async (route: Route) => {
  await new Promise((resolve) => setTimeout(resolve, ms));
  await route.fulfill({ json }).catch(() => undefined);
};

interface Waits {
  sections?: number;
  topics?: number;
  lists?: number;
}

async function mocked(page: Page, { sections = 0, topics = 0, lists = 0 }: Waits = {}) {
  await mockBackend(page);
  await page.route("**/lists/stats", (route) => route.fulfill({ status: 204 }));
  await page.route("**/api/home*", (route) => route.abort());
  await page.route(
    /\/lists\/lists(\?|$)|\/lists\?/,
    after(lists, { lists: LISTS, nextCursor: null }),
  );
  await page.route(/\/lists\/fresh/, (route) => route.fulfill({ json: { lists: [] } }));
  await page.route(/\/sections(\?|$)/, after(sections, { sections: SECTIONS }));
  await page.route(/\/topics(\?|$)/, after(topics, { topics: TOPICS }));
}

/** Where an element's top stands in every frame it is seen in, from the page's first. */
const watchTop = (page: Page, selector: string) =>
  page.addInitScript((wanted) => {
    const tops: number[] = [];
    (window as unknown as { tops: number[] }).tops = tops;
    const look = () => {
      const element = document.querySelector(wanted);
      const top =
        element !== null && getComputedStyle(element).visibility === "visible"
          ? element.getBoundingClientRect().top
          : undefined;
      if (top !== undefined && tops.at(-1) !== Math.round(top)) tops.push(Math.round(top));
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  }, selector);
const tops = (page: Page) => page.evaluate(() => (window as unknown as { tops: number[] }).tops);

test.describe("at a set size", () => {
  test.skip(({ isMobile }) => isMobile, "Each size is set here, once.");

  // The page's own HTML has the sections by name where it is in the reader's
  // language; elsewhere the app draws their places, empty (src/lib/homePaint.ts).
  for (const width of [390, 768, 1024, 1280]) {
    for (const [path, waiting] of [
      ["/", 0],
      ["/uk", 0],
      ["/?hl=uk", 11],
    ] as const) {
      test(`Popular stays where it stood while the sections come, ${path} ${width}`, async ({
        page,
      }) => {
        await page.setViewportSize({ width, height: 900 });
        await watchTop(page, "#popular");
        await mocked(page, { sections: 700 });
        await page.goto(path);
        await expect(page.locator("[data-first-paint]")).toHaveCount(0);
        await expect(page.locator(".section-tile--blank")).toHaveCount(waiting);
        // The live ones have their icons; the page's own keep only the room.
        await expect(page.locator(".home a .section-tile__icon:not(:empty)")).toHaveCount(11);
        await page.waitForTimeout(300);
        expect(await tops(page)).toHaveLength(1);
      });
    }
  }

  for (const width of [390, 768, 1280]) {
    test(`a section's lists stay where they stood while its topics come, ${width}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await watchTop(page, ".section-sort");
      await mocked(page, { topics: 700 });
      await page.goto("/s/film_tv");
      await expect(page.locator(".section-placeholder__tile").first()).toBeVisible();
      await expect(page.locator(".topic-tiles__more")).toBeVisible();
      await page.waitForTimeout(300);
      expect(await tops(page)).toHaveLength(1);
    });
  }

  // The number kept from the last visit may be an old one: the lists then move
  // once at most, by the rows it was wrong by, and stand still the time after.
  for (const width of [390, 1280])
    for (const [was, now, moves] of [
      [1, 1, 0],
      [27, 25, 0],
      [27, 1, 1],
      [1, 27, 1],
      [0, 27, 1],
      [27, 0, 1],
    ] as const) {
      test(`a section that had ${was} topics and has ${now}, ${width}`, async ({ page }) => {
        await page.setViewportSize({ width, height: 900 });
        await watchTop(page, ".section-sort");
        await mocked(page);
        let many: number = was;
        await page.route(/\/topics(\?|$)/, (route) =>
          after(700, { topics: TOPICS.slice(0, many) })(route),
        );
        const visit = async () => {
          // With no topics nothing on the page tells «not asked yet» from «none».
          const answered = page.waitForResponse(/\/topics(\?|$)/);
          await page.goto("/s/film_tv");
          await answered;
          await expect(page.locator("a.topic-tile")).toHaveCount(many);
          await expect(page.locator(".section-topics .section-placeholder__pill")).toHaveCount(0);
          await page.waitForTimeout(300);
          return (await tops(page)).length - 1;
        };
        await visit();
        many = now;
        expect(await visit(), "the visit it changed by").toBe(moves);
        expect(await visit(), "the visit after").toBe(0);
      });
    }

  for (const width of [390, 1280])
    for (const [topics, sections] of [
      [600, 0],
      [0, 600],
      [1800, 0],
    ] as const) {
      test(`the lists found stay where they came, ${width}, topics ${topics} ms and sections ${sections} ms late`, async ({
        page,
      }) => {
        await page.setViewportSize({ width, height: 900 });
        await watchTop(page, ".feed:not(.feed--loading)");
        await mocked(page, { topics, sections });
        await page.goto("/search?q=music");
        await expect(page.locator(".topic-tile").first()).toBeVisible({ timeout: 10_000 });
        await expect(page.locator(".feed:not(.feed--loading) .list-card")).toHaveCount(8);
        await page.waitForTimeout(300);
        expect(await tops(page)).toHaveLength(1);
        // Late by more than a second, the topics are under the lists.
        const topic = (await page.locator(".topic-tiles").boundingBox())!;
        const lists = (await page.locator(".feed").boundingBox())!;
        expect(topic.y > lists.y).toBe(topics > 1000);
      });
    }

  test("the section chips are one row that swipes up to 959 px", async ({ page }) => {
    await mocked(page);
    await page.goto("/search?q=music");
    const chips = page.locator(".search__chips");
    await expect(chips.locator(".chip")).toHaveCount(12);
    for (const width of [320, 600, 768, 915, 959, 960, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      const rows = await chips
        .locator(".chip")
        .evaluateAll(
          (all) => new Set(all.map((one) => Math.round(one.getBoundingClientRect().top))).size,
        );
      expect(rows, `${width}`).toBe(1);
      const over = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(over, `${width}`).toBe(0);
    }
  });

  test("the words searched wear no ring when they take the focus", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await mocked(page);
    await page.goto("/");
    await page.getByRole("main").getByRole("searchbox").fill("music");
    await page.keyboard.press("Enter");
    const title = page.locator(".search__title");
    await expect(title).toBeFocused();
    await expect(title).toHaveCSS("outline-style", "none");
  });

  for (const locale of ["en-US", "uk-UA", "es-ES", "de-DE", "ar"]) {
    test.describe(locale, () => {
      test.use({ locale });

      test("the five ways to start stand in one row, or three and two", async ({ page }) => {
        await mocked(page);
        await page.goto("/b");
        const starts = page.locator(".boards__start");
        await expect(starts).toHaveCount(5);
        for (const [width, rows] of [
          [600, [3, 2]],
          [650, [3, 2]],
          [699, [3, 2]],
          [700, [5]],
          [1280, [5]],
          [2560, [5]],
        ] as const) {
          await page.setViewportSize({ width, height: 900 });
          const found = await starts.evaluateAll((all) => {
            const at = all.map((one) => Math.round(one.getBoundingClientRect().top));
            return [...new Set(at)].map((top) => at.filter((one) => one === top).length);
          });
          expect(found, `${width}`).toEqual(rows);
        }
      });
    });
  }

  test.describe("in a browser new to the site", () => {
    test.use({ storageState: { cookies: [], origins: [] } });

    for (const width of [390, 1280]) {
      test(`a list names its own section, never Other, ${width}`, async ({ page }) => {
        await page.setViewportSize({ width, height: 844 });
        await mocked(page, { sections: 700 });
        await page.route(`**/lists/${LIST_ID}`, (route) =>
          route.fulfill({ json: { ...list, category: "animals" } }),
        );
        await page.goto(`/l/${LIST_ID}`);
        const line = page.locator(".list-head__count").first();
        await expect(line).toHaveText(/^\s*\d+ cards/);
        await expect(line).toContainText("Animals · ");
      });
    }
  });
});

test("what is drawn low takes a finger over 44 px", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mocked(page);
  /** How far up and down from its middle a press still lands on it, in px. */
  const reach = (selector: string) =>
    page
      .locator(selector)
      .first()
      .evaluate((element) => {
        element.scrollIntoView({ block: "center" });
        const { left, width, top, height } = element.getBoundingClientRect();
        const x = left + Math.min(width / 2, 20);
        const middle = Math.round(top + height / 2);
        const lands = (y: number) => {
          const hit = document.elementFromPoint(x, y);
          const label = hit?.closest("label");
          return element.contains(hit) || (label != null && label.htmlFor === element.id);
        };
        let up = middle;
        let down = middle;
        while (lands(up - 1)) up -= 1;
        while (lands(down + 1)) down += 1;
        return down - up + 1;
      });
  await page.goto("/");
  await expect(page.locator(".list-card__author").first()).toBeVisible();
  for (const selector of [".brand", ".search-box__go", ".foot a", ".list-card__author"]) {
    await expect.poll(() => reach(selector), { message: selector }).toBeGreaterThanOrEqual(43);
  }
  // The title's own words still open the list, not its author.
  const title = page.locator(".list-card__title").first();
  await title.click({ position: { x: 20, y: 34 } });
  await expect(page).toHaveURL(/\/l\/l0/);

  await page.goto("/s/film_tv");
  await expect(page.locator(".section-sort select")).toBeVisible();
  await expect.poll(() => reach(".section-sort select")).toBeGreaterThanOrEqual(43);
  await page.goto("/s");
  await expect(page.locator(".all-sections__order select")).toBeVisible();
  await expect.poll(() => reach(".all-sections__order select")).toBeGreaterThanOrEqual(43);
  await page.goto("/search?q=music");
  await expect(page.locator(".search__chips .chip")).toHaveCount(12);
  await expect.poll(() => reach(".search__chips .chip")).toBeGreaterThanOrEqual(43);
  await page.goto("/b");
  await expect.poll(() => reach(".boards__start")).toBeGreaterThanOrEqual(43);

  await page.goto("/settings");
  const usage = page.locator("#usage-switch");
  await expect(usage).toBeChecked();
  await expect.poll(() => reach("#usage-switch")).toBeGreaterThanOrEqual(47);
  const row = (await page.locator(".settings__switch").boundingBox())!;
  await page.mouse.click(row.x + row.width - 20, row.y + 5);
  await expect(usage).not.toBeChecked();
  await usage.click();
  await expect(usage).toBeChecked();
});

import { expect, test, type Page } from "@playwright/test";
import { list, LIST_ID, mockBackend } from "./fixtures";

/*
 * What the walk of 27.12.2026 found broken at one width or height or another
 * (the Designer's list): each checked at the sizes it was broken at.
 */

const CARDS = Array.from({ length: 29 }, (_, at) => ({
  title: `Card ${at}`,
  imageUrl: null,
  tierIndex: at % list.tiers.length,
}));

/** Its answers from here; what a page asks besides is refused at once, as in CI. */
async function mocked(page: Page) {
  await mockBackend(page);
  await page.route("**/lists/stats", (route) => route.fulfill({ status: 204 }));
  await page.route(`**/lists/${LIST_ID}`, (route) =>
    route.fulfill({ json: { ...list, itemCount: CARDS.length, items: CARDS } }),
  );
}

const box = async (page: Page, selector: string) => {
  const found = await page.locator(selector).first().boundingBox();
  expect(found, selector).not.toBeNull();
  return found!;
};

/** Nothing on the page is wider than the window. */
const expectNoOverflow = (page: Page, at: string) =>
  expect
    .poll(
      () =>
        page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        ),
      { message: at },
    )
    .toBe(0);

test.describe("at a set size", () => {
  test.skip(({ isMobile }) => isMobile, "Each size is set here, once.");

  for (const locale of ["uk-UA", "de-DE", "ar"]) {
    test.describe(locale, () => {
      test.use({ locale });

      test("Play's Start is in sight in a low window, and the rest scrolls above it", async ({
        page,
      }) => {
        await mocked(page);
        await page.emulateMedia({ reducedMotion: "reduce" });
        await page.goto(`/l/${LIST_ID}`);
        await page.locator(".play-button").click();
        const sheet = page.locator(".play-sheet");
        await expect(sheet).toBeVisible();
        for (const [width, height] of [
          [320, 568],
          [844, 390],
          [915, 412],
          [1366, 600],
        ] as const) {
          const at = `${width}x${height}`;
          await page.setViewportSize({ width, height });
          await sheet.evaluate((element) => element.scrollTo(0, 0));
          await expect(page.locator(".play-start"), at).toBeInViewport({ ratio: 1 });
          await expect(page.locator(".play-tile").first(), at).toBeInViewport({ ratio: 0.9 });
          // Read to its end, the warning and Cancel are clear of Start's row.
          await sheet.evaluate((element) => element.scrollTo(0, element.scrollHeight));
          await expect(page.locator(".play-start"), at).toBeInViewport({ ratio: 1 });
          const row = await box(page, width < 600 ? ".play-go" : ".play-sheet__actions");
          const warning = await box(page, ".play-warning");
          expect(warning.y + warning.height, at).toBeLessThanOrEqual(row.y);
          const cancel = await box(page, ".play-sheet__actions > .btn");
          if (width < 600) expect(cancel.y + cancel.height, at).toBeLessThanOrEqual(row.y);
          else expect(cancel.y, at).toBeGreaterThanOrEqual(row.y);
        }
      });

      test("a new list's head is one row on a tablet, and its pool's field shows its words", async ({
        page,
      }) => {
        await mocked(page);
        await page.goto("/new");
        await expect(page.locator(".first-cards, #card-input").first()).toBeVisible();
        for (const width of [600, 768, 839]) {
          await page.setViewportSize({ width, height: 900 });
          await expect(page.locator(".first-cards")).toBeVisible();
          await expect(async () => {
            const middles = [];
            for (const part of [".list-head__back", ".list-head__title", ".view-button"]) {
              const { y, height } = await box(page, `.list-head ${part}`);
              middles.push(y + height / 2);
            }
            expect(Math.max(...middles) - Math.min(...middles), `${width}`).toBeLessThan(6);
          }).toPass({ timeout: 5_000 });
          await expectNoOverflow(page, `${width}`);
        }
        for (const width of [844, 900, 1024, 1060, 1099, 1100, 1150, 1199, 1366]) {
          await page.setViewportSize({ width, height: 700 });
          const field = page.locator("#card-input");
          await expect(field).toBeVisible();
          const cut = await field.evaluate((input: HTMLInputElement) => {
            const pen = document.createElement("canvas").getContext("2d")!;
            pen.font = getComputedStyle(input).font;
            return pen.measureText(input.placeholder).width - input.clientWidth;
          });
          expect(cut, `${width}`).toBeLessThanOrEqual(0);
        }
      });
    });
  }

  test("an address with nothing on it says so in the middle, with two ways on", async ({
    page,
  }) => {
    await mocked(page);
    await page.goto("/nothing-is-here");
    const ways = page.locator(".not-found__ways a");
    await expect(ways).toHaveCount(2);
    for (const width of [320, 700, 1280]) {
      await page.setViewportSize({ width, height: 700 });
      const title = await box(page, ".not-found__title");
      expect(Math.abs(title.x + title.width / 2 - width / 2), `${width}`).toBeLessThan(10);
      const [first, second] = [
        (await ways.nth(0).boundingBox())!,
        (await ways.nth(1).boundingBox())!,
      ];
      expect(first.height, `${width}`).toBeGreaterThanOrEqual(width < 600 ? 48 : 40);
      if (width < 400) expect(second.y).toBeGreaterThan(first.y + first.height);
      else expect(second.y).toBe(first.y);
      await expectNoOverflow(page, `${width}`);
    }
    await ways.nth(1).click();
    await expect(page).toHaveURL(/\/search$/);
  });

  test("the trash is beside Your lists at 320 px", async ({ page }) => {
    await mocked(page);
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto("/b");
    const title = await box(page, ".boards__title");
    const trash = await box(page, ".boards__actions");
    expect(trash.x).toBeGreaterThanOrEqual(title.x + title.width);
    expect(Math.abs(trash.y + trash.height / 2 - (title.y + title.height / 2))).toBeLessThan(16);
    await expectNoOverflow(page, "320");
  });

  test("a low window gives a section's picture 128 px, its name and Follow in one row", async ({
    page,
  }) => {
    await mocked(page);
    await page.setViewportSize({ width: 844, height: 390 });
    await page.goto("/s/games");
    const head = await box(page, ".section-head");
    expect(head.height).toBeLessThanOrEqual(130);
    const name = await box(page, ".section-head__name");
    const follow = await box(page, ".section-head .follow");
    expect(follow.x).toBeGreaterThanOrEqual(name.x + name.width);
    expect(follow.y).toBeLessThan(name.y + name.height);
  });

  test("a search shows two rows of topics, then the lists", async ({ page }) => {
    await mocked(page);
    await page.route("**/lists/topics?*", (route) =>
      route.fulfill({
        json: {
          topics: Array.from({ length: 60 }, (_, at) => ({
            id: `t${at}`,
            name: `Marvel ${at}`,
            section: "film_tv",
            status: "approved",
            listCount: 1,
          })),
        },
      }),
    );
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/search?q=marvel");
    const more = page.locator(".topic-tiles__more");
    await expect(more).toHaveAttribute("aria-expanded", "false");
    await expect(page.locator(".topic-tile:visible")).toHaveCount(4);
    await more.click();
    await expect(page.locator(".topic-tile:visible")).toHaveCount(60);
  });

  test("eleven sections stand in rows as even as they go", async ({ page }) => {
    await mocked(page);
    const ids = ["anime", "games", "film_tv", "music", "books", "food", "sport"];
    await page.route("**/lists/sections", (route) =>
      route.fulfill({
        json: {
          sections: [...ids, "people", "animals", "cars", "other"].map((id, at) => ({
            id,
            name: id,
            status: "approved",
            icon: "category",
            hue: at * 30,
            listCount: 20 - at,
            followerCount: 0,
            newThisWeek: 0,
            collage: [],
            following: false,
          })),
        },
      }),
    );
    await page.goto("/s");
    for (const [width, rows] of [
      [1000, [4, 4, 3]],
      [1280, [6, 5]],
      [1440, [6, 5]],
    ] as const) {
      await page.setViewportSize({ width, height: 900 });
      await expect
        .poll(
          () =>
            page.locator(".all-sections__grid > *").evaluateAll((tiles) => {
              const tops = tiles.map((tile) => tile.getBoundingClientRect().top);
              return [...new Set(tops)].map((top) => tops.filter((one) => one === top).length);
            }),
          { message: `${width}` },
        )
        .toEqual(rows);
    }
  });

  test.describe("to a newcomer", () => {
    test.use({ storageState: { cookies: [], origins: [] } });

    test("a phone held sideways has the tip at its foot, beside the pool's field", async ({
      page,
    }) => {
      await mocked(page);
      await page.setViewportSize({ width: 844, height: 390 });
      await page.goto(`/l/${LIST_ID}`);
      await page.locator("#card-input").focus();
      const tip = page.locator(".tip");
      await expect(tip).toBeVisible({ timeout: 15_000 });
      await expect(async () => {
        const strip = await box(page, ".tip");
        expect(Math.round(390 - strip.y - strip.height)).toBe(16);
        const field = await box(page, ".editor__field");
        expect(strip.x + strip.width).toBeLessThanOrEqual(field.x);
      }).toPass({ timeout: 5_000 });
      // Its bold words are the font's own weight, not a smeared one.
      await expect(tip.locator("strong").first()).toHaveCSS("font-weight", "500");
    });

    test("a new list's first card on a phone is explained by itself, without a tip over the tiers", async ({
      page,
    }) => {
      await mocked(page);
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto("/new");
      await expect(page.locator(".first-cards")).toBeVisible();
      // A tip comes a second after its place does.
      await page.waitForTimeout(2_000);
      await expect(page.locator(".tip")).toHaveCount(0);
      await page.setViewportSize({ width: 1280, height: 800 });
      await expect(page.locator(".tip")).toBeVisible({ timeout: 10_000 });
    });
  });
});

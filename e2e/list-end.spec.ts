import { expect, test, type Page } from "@playwright/test";
import { listFirstPaint, withFirstPaint } from "../functions/src/firstPaint";
import { listEndPaint } from "../functions/src/listEndPaint";
import { renderPage } from "../functions/src/og";
import { LIST_ID, list as fixtureList, mockBackend } from "./fixtures";
import { shot } from "./signedIn";

/*
 * Under a house list's board: a few words about it and lists like it
 * (Designer, 27.12.2026), in the page the function sends and from the app.
 */

const NAMES = ["Fast food chains", "Pizza kinds", "Christmas food around the world", "Soups"];
const like = (at: number) => ({
  id: `like${at}`,
  title: NAMES[at % NAMES.length]!,
  names: {},
  authorUid: "tyl-editorial",
  authorName: "TierYourLife",
  authorPhotoUrl: null,
  anonymous: false,
  category: "film_tv",
  itemCount: 12 + at,
  coverImageUrl: null,
  previewImages: [],
  tierColors: ["#b03a32", "#c06a25"],
  updatedAt: 0,
  takeCount: 0,
});
const TEXT =
  "The food nearly everyone has tried: pizza, sushi, porridge, pickles. No restaurant knowledge needed, only your own taste. Skip what you haven’t eaten and argue about the rest.";
const endOf = (count: number, text: string | null = TEXT) => ({
  locale: "en",
  text,
  lists: Array.from({ length: count }, (_, at) => like(at)),
});
const house = {
  ...fixtureList,
  authorUid: "tyl-editorial",
  authorName: "TierYourLife",
  anonymous: false,
  basedOn: null,
  // Every card of the house's has a picture.
  items: fixtureList.items.map((item, at) => ({
    ...item,
    imageUrl: `https://tieryourlife.com/img/original/published/abc/picture${at}`,
  })),
};
const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);
const AS_WRITTEN = { title: (title: string) => title, word: (text: string) => text };

/** The list's page as the function sends it, with [end] in it or without. */
async function serve(page: Page, end: ReturnType<typeof endOf> | null) {
  const asked: string[] = [];
  await mockBackend(page);
  await page.route("**/img/**", (route) =>
    route.fulfill({ contentType: "image/png", body: PIXEL }),
  );
  await page.route(`**/lists/${LIST_ID}*`, (route) => route.fulfill({ json: house }));
  await page.route("**/api/similar/**", (route) => {
    asked.push(new URL(route.request().url()).pathname);
    return route.fulfill({ json: endOf(8, "Asked for.") });
  });
  await page.route(`**/l/${LIST_ID}`, async (route) => {
    if (route.request().resourceType() !== "document") return route.fallback();
    const shell = await (await route.fetch()).text();
    const body = renderPage(
      withFirstPaint(shell, listFirstPaint(house, AS_WRITTEN, true, "", listEndPaint(end))),
      {
        title: house.title,
        description: "",
        image: null,
        url: `https://tieryourlife.com/l/${LIST_ID}`,
      },
      { kind: "list", list: house, ...(end === null ? {} : { end }) },
    );
    return route.fulfill({ contentType: "text/html; charset=utf-8", body });
  });
  return asked;
}

const block = (page: Page) => page.getByTestId("list-end");
const boxOf = async (page: Page, selector: string) =>
  (await page.locator(selector).first().boundingBox())!;

test.describe("without scripts", () => {
  test.use({ javaScriptEnabled: false });

  test("the words and a link to each list are in the page, as many seen as the app shows", async ({
    page,
  }) => {
    await serve(page, endOf(8));
    await page.goto(`/l/${LIST_ID}`);
    await expect(page.getByText(TEXT)).toBeVisible();
    await expect(page.getByRole("heading", { level: 2, name: "Similar lists" })).toBeVisible();
    await expect(page.locator(".list-end a")).toHaveCount(8);
    const seen = page.viewportSize()!.width < 840 ? 6 : 8;
    await expect(page.locator(".list-end li:visible")).toHaveCount(seen);
  });
});

test("the app keeps them under the board, unasked, and a card opens its list from the top", async ({
  page,
}) => {
  const asked = await serve(page, endOf(8));
  await page.goto(`/l/${LIST_ID}`);
  await expect(page.locator("[data-first-paint]")).toHaveCount(0);
  await expect(block(page).getByText(TEXT)).toBeVisible();
  expect(asked).toEqual([]);
  await block(page).getByRole("link", { name: "Soups" }).first().scrollIntoViewIfNeeded();
  await page.route("**/lists/like3*", (route) =>
    route.fulfill({ json: { ...house, id: "like3", title: "Soups" } }),
  );
  await block(page).getByRole("link", { name: "Soups" }).first().click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Soups");
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  // That list came without a page of its own: its end is asked for.
  await expect(block(page).getByText("Asked for.")).toBeVisible();
  expect(asked).toEqual(["/api/similar/like3"]);
});

test("a long list opened inside the site asks for them only near the board's end", async ({
  page,
}) => {
  const asked = await serve(page, null);
  const long = {
    ...house,
    itemCount: 400,
    items: Array.from({ length: 400 }, (_, at) => ({
      ...house.items[0]!,
      title: `Card ${at}`,
      tierIndex: at % house.tiers.length,
    })),
  };
  await page.route(`**/lists/${LIST_ID}*`, (route) => route.fulfill({ json: long }));
  await page.unroute(`**/l/${LIST_ID}`);
  await page.goto(`/l/${LIST_ID}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(house.title);
  await page.waitForTimeout(500);
  const far = await page.evaluate(
    () => document.documentElement.scrollHeight > 3 * window.innerHeight,
  );
  expect(far).toBe(true);
  expect(asked).toEqual([]);
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect(block(page).getByText("Asked for.")).toBeVisible();
  expect(asked).toEqual([`/api/similar/${LIST_ID}`]);
});

test.describe("at a set size", () => {
  test.skip(({ isMobile }) => isMobile, "Each size is set here, once.");

  for (const [width, columns, cards] of [
    [320, 2, 6],
    [360, 2, 6],
    [599, 2, 6],
    [600, 3, 6],
    [768, 3, 6],
    [840, 4, 8],
    [1280, 4, 8],
    [1920, 6, 6],
  ] as const) {
    test(`whole rows in the board's column, nothing under the tray, ${width}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await serve(page, endOf(8));
      await page.goto(`/l/${LIST_ID}`);
      await expect(page.locator("[data-first-paint]")).toHaveCount(0);
      await expect(block(page).locator("li")).toHaveCount(cards);
      const across = await block(page)
        .locator("li")
        .evaluateAll((all) => {
          const top = all[0]!.getBoundingClientRect().top;
          return all.filter((one) => Math.abs(one.getBoundingClientRect().top - top) < 2).length;
        });
      expect(across).toBe(columns);

      const board = await boxOf(page, "section.ranking");
      const tiers = await boxOf(page, ".ranking .board");
      const end = await boxOf(page, ".list-end");
      const text = await boxOf(page, ".list-end__about");
      expect(end.x).toBeGreaterThanOrEqual(Math.min(board.x, tiers.x) - 1);
      expect(text.width).toBeLessThanOrEqual(640);
      const heading = await boxOf(page, ".list-end__heading");
      const row = await boxOf(page, ".list-end .feed");
      expect(Math.round(heading.y - text.y - text.height)).toBe(width < 600 ? 24 : 32);
      expect(Math.round(row.y - heading.y - heading.height)).toBe(width < 600 ? 12 : 16);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
      ).toBeLessThanOrEqual(0);

      await page.evaluate(() => {
        const about = document.querySelector(".list-end__about")!;
        window.scrollBy(0, about.getBoundingClientRect().top - 240);
      });
      await shot(page, `list-end-${width}`);

      // Scrolled to the end, the last card stands clear of the tray.
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      const last = (await block(page).locator("li").last().boundingBox())!;
      const covered = await page.evaluate(
        ([x, y]) => document.elementFromPoint(x!, y!)?.closest(".list-end") === null,
        [last.x + last.width / 2, Math.min(last.y + last.height - 4, 795)],
      );
      expect(covered).toBe(false);
    });
  }

  test("three lists are a row on a tablet and none on a computer; the words stay", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 768, height: 800 });
    await serve(page, endOf(3));
    await page.goto(`/l/${LIST_ID}`);
    await expect(block(page).locator("li")).toHaveCount(3);
    const whole = (await block(page).boundingBox())!.height;
    await page.setViewportSize({ width: 1280, height: 800 });
    await expect(block(page).locator("li")).toHaveCount(0);
    await expect(block(page).getByRole("heading")).toHaveCount(0);
    await expect(block(page).getByText(TEXT)).toBeVisible();
    // No room is left where the row would be.
    const text = (await page.locator(".list-end__about").boundingBox())!.height;
    expect(Math.abs((await block(page).boundingBox())!.height - text)).toBeLessThanOrEqual(1);
    await page.setViewportSize({ width: 768, height: 800 });
    await expect(block(page).locator("li")).toHaveCount(3);
    expect((await block(page).boundingBox())!.height).toBeCloseTo(whole, 0);
  });

  for (const width of [314, 315, 360, 365, 366, 412, 417, 468, 519, 570, 599, 768, 1280]) {
    test(`the page's own block stands where the app draws it, ${width}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await serve(page, endOf(8));
      await page.goto(`/l/${LIST_ID}`);
      await expect(page.locator("[data-first-paint]")).toHaveCount(0);
      const app = await boxOf(page, "#root .list-end");
      const rows = await boxOf(page, "#root .list-end .feed");
      await page.evaluate(
        (markup) => {
          const root = document.getElementById("root")!;
          const probe = document.createElement("div");
          probe.id = "probe";
          probe.innerHTML = markup;
          root.before(probe);
          root.style.display = "none";
        },
        listFirstPaint(house, AS_WRITTEN, true, "", listEndPaint(endOf(8))),
      );
      const own = await boxOf(page, "#probe .list-end");
      const ownRows = await boxOf(page, "#probe .list-end .feed");
      expect(Math.abs(own.x - app.x)).toBeLessThanOrEqual(1);
      expect(Math.abs(own.y - app.y)).toBeLessThanOrEqual(2);
      expect(Math.abs(own.width - app.width)).toBeLessThanOrEqual(1);
      expect(Math.abs(ownRows.y - own.y - (rows.y - app.y))).toBeLessThanOrEqual(1);
      expect(Math.abs(ownRows.height - rows.height)).toBeLessThanOrEqual(2);
    });
  }
});

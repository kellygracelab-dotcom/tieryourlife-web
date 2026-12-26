import { expect, test, type Page } from "@playwright/test";
import { mockBackend } from "./fixtures";

/*
 * Danylo, 26.12.2026: back in Your lists the covers were blurred until the
 * page was loaded again. A board's glued collage was drawn for the size its
 * tile first had, and kept without the screen's density: a wider window or a
 * zoomed page stretched the small one.
 */

const boards = Array.from({ length: 3 }, (_, n) => ({
  uid: `sharp-${n}`,
  title: `Sharp ${n}`,
  editedAt: 2_000_000 - n,
  tiers: [
    { uid: "s", label: "S", isPool: false, position: 0, colorLight: "#b03a32" },
    { uid: "pool", label: "Pool", isPool: true, position: 1 },
  ],
  items: Array.from({ length: 4 }, (_, i) => ({
    uid: `c${i}`,
    title: `Card ${i}`,
    imageUrl: `https://pics.test/${n}-${i}.svg`,
    tierUid: "s",
    position: i,
    deletedAt: null,
  })),
}));

/** The first tile's art now: glued in one, and how many of its pixels there are to one of the screen's. */
const art = (page: Page) =>
  page.evaluate(() => {
    const tile = document.querySelector<HTMLElement>("[data-shelf]");
    const image = tile?.querySelector<HTMLImageElement>("img.art__picture, .art__picture img");
    if (tile == null) return null;
    const glued = tile.hasAttribute("data-glued");
    if (!glued || image == null || image.naturalWidth === 0) return { glued, pixels: null };
    const { width } = tile.getBoundingClientRect();
    return { glued, pixels: image.naturalWidth / (width * Math.min(devicePixelRatio, 2)) };
  });
const sharp = async (page: Page) =>
  expect
    .poll(async () => {
      const now = await art(page);
      // Its cards' own pictures are sharp; glued, it has a pixel for each of the screen's.
      return (
        now !== null && (!now.glued || (now.pixels !== null && Math.abs(now.pixels - 1) < 0.02))
      );
    })
    .toBe(true);
const glued = (page: Page) => expect.poll(async () => (await art(page))?.glued).toBe(true);

/** Out of Your lists and back, as the person went. */
async function awayAndBack(page: Page) {
  await page.locator('a[href="/"]').first().click();
  await expect(page.locator("[data-shelf]")).toHaveCount(0);
  await page.goBack();
  await expect(page.locator("[data-shelf]").first()).toBeVisible();
}

test("Your lists' covers are sharp in a wider window and on a zoomed page", async ({
  page,
  context,
  browserName,
  hasTouch,
}) => {
  test.skip(hasTouch, "a window that changes its size");
  await mockBackend(page);
  await page.route("https://pics.test/**", (route) =>
    route.fulfill({
      contentType: "image/svg+xml",
      headers: { "access-control-allow-origin": "*" },
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"><rect width="800" height="600" fill="#497bcb"/></svg>',
    }),
  );
  await page.addInitScript((all) => {
    for (const board of all) localStorage.setItem(`tyl:board:${board.uid}`, JSON.stringify(board));
  }, boards);
  await page.setViewportSize({ width: 640, height: 900 });
  await page.goto("/b");
  await expect(page.locator("[data-shelf]").first()).toBeVisible();
  await page.waitForTimeout(500);
  await page.reload();
  await glued(page);
  await sharp(page);

  await page.setViewportSize({ width: 500, height: 900 });
  await page.waitForTimeout(500);
  await sharp(page);
  await awayAndBack(page);
  await glued(page);
  await sharp(page);

  if (browserName !== "chromium") return;
  const line = await context.newCDPSession(page);
  await line.send("Emulation.setDeviceMetricsOverride", {
    width: 1200,
    height: 900,
    deviceScaleFactor: 2,
    mobile: false,
  });
  await page.waitForTimeout(500);
  await sharp(page);
  await awayAndBack(page);
  await glued(page);
  await sharp(page);
});

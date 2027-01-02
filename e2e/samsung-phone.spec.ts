import { expect, test, type Page } from "@playwright/test";
import { LIST_ID, list, mockBackend } from "./fixtures";
import { shot } from "./signedIn";

/*
 * A Samsung phone tells a page that it hovers, as with a mouse, though its
 * pointer is a finger (hover: hover, pointer: coarse). The site asked for
 * "hover: none" too before it took a device for a phone, so on one the cards
 * stood under the board at the page's foot, with a mouse's hints (Danylo's
 * phone, 25.12.2026). Chromium is started with that very answer.
 */

test.use({
  viewport: { width: 360, height: 700 },
  userAgent:
    "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/31.0 Chrome/143.0.0.0 Mobile Safari/537.36",
  hasTouch: false,
  isMobile: false,
  launchOptions: {
    args: [
      "--blink-settings=primaryPointerType=2,availablePointerTypes=2,primaryHoverType=2,availableHoverTypes=2",
    ],
  },
});

test.beforeEach(({ browserName }, info) => {
  test.skip(browserName !== "chromium" || info.project.name !== "desktop", "Chromium's own switch");
});

const LABELS = ["S", "A", "B", "C", "D"];
const COLOURS = ["#b03a32", "#c06a25", "#b88a00", "#3f7d53", "#3d6b9c"];

async function open(page: Page) {
  await mockBackend(page);
  await page.route("**/lists/stats", (route) => route.fulfill({ json: {} }));
  await page.route(`**/lists/${LIST_ID}`, (route) =>
    route.fulfill({
      json: {
        ...list,
        title: "Christmas movies",
        itemCount: 30,
        tiers: LABELS.map((label, at) => ({
          label,
          caption: null,
          colorLight: COLOURS[at],
          colorDark: COLOURS[at],
        })),
        items: Array.from({ length: 30 }, (_, at) => ({
          title: `Movie ${at + 1}`,
          imageUrl: null,
          tierIndex: null,
        })),
      },
    }),
  );
  await page.goto(`/l/${LIST_ID}`);
  await expect(page.locator(".pool__add")).toBeVisible();
  // The switch took: this is the answer the phone gives.
  expect(
    await page.evaluate(() => [
      matchMedia("(hover: hover)").matches,
      matchMedia("(pointer: coarse)").matches,
    ]),
  ).toEqual([true, true]);
}

test("a Samsung phone gets the phone's board: the cards in a tray at the window's foot", async ({
  page,
}) => {
  await open(page);
  const tray = page.locator(".pool");
  await expect(tray).toHaveCSS("position", "fixed");
  const box = (await tray.boundingBox())!;
  expect(box.y).toBeLessThan(700);
  expect(box.y + box.height).toBeCloseTo(700, 0);
  // Every card's name is within reach at once, no way down to the pool is offered.
  await expect(page.getByRole("button", { name: "Movie 1", exact: true })).toBeInViewport();
  await expect(page.locator(".ranking__to-pool")).toHaveCount(0);
  // It is told to tap, not to press number keys.
  await expect(page.getByText("Tap a card, then a tier")).toBeVisible();
  await expect(page.locator(".pool__hint--keys")).toBeHidden();
  await shot(page, "samsung-phone");
});

test("a finger scrolls the page over the board, and the tray's cards along their row", async ({
  page,
}) => {
  await open(page);
  const hands = await page.context().newCDPSession(page);
  const swipe = async (x: number, y: number, dx: number, dy: number) => {
    await hands.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x, y }],
    });
    for (let step = 1; step <= 10; step++) {
      await hands.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [{ x: x + (dx * step) / 10, y: y + (dy * step) / 10 }],
      });
      await page.waitForTimeout(16);
    }
    await hands.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  };
  await swipe(200, 420, 0, -200);
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(80);
  const card = (await page.getByRole("button", { name: "Movie 3", exact: true }).boundingBox())!;
  await swipe(card.x + 20, card.y + 30, -120, 0);
  await expect
    .poll(() => page.locator(".pool__items").evaluate((row) => row.scrollLeft))
    .toBeGreaterThan(40);
});

// QA, 02.01.2027: with gestures sent by a cable the card hung over the board for good.
test("a card held by a finger is let go even when the pointer's own end never comes", async ({
  page,
}) => {
  await page.addInitScript(() => {
    for (const type of ["pointerup", "pointercancel"])
      window.addEventListener(type, (event) => event.stopImmediatePropagation(), true);
  });
  await open(page);
  const hands = await page.context().newCDPSession(page);
  const card = (await page.getByRole("button", { name: "Movie 1", exact: true }).boundingBox())!;
  const row = (await page.getByRole("list", { name: "A", exact: true }).boundingBox())!;
  const from = { x: card.x + card.width / 2, y: card.y + card.height / 2 };
  const to = { x: row.x + row.width / 2, y: row.y + row.height / 2 };
  const touch = (type: "touchStart" | "touchMove", at: { x: number; y: number }) =>
    hands.send("Input.dispatchTouchEvent", { type, touchPoints: [at] });
  await touch("touchStart", from);
  await expect(page.locator(".ghost")).toBeVisible();
  for (let step = 1; step <= 10; step++) {
    await touch("touchMove", {
      x: from.x + ((to.x - from.x) * step) / 10,
      y: from.y + ((to.y - from.y) * step) / 10,
    });
  }
  await hands.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await expect(page.locator(".ghost")).toHaveCount(0);
  // In a row of the board: which one, as the rows move under the finger, is the unit test's.
  await expect(
    page.locator(".board > .tier").getByRole("button", { name: "Movie 1", exact: true }),
  ).toBeVisible();
});

// Its dark mode paints a background almost black and spares a shadow; what it
// does cannot be drawn here, only that the shadow is there for it to spare.
test("a tier's colour is a shadow too, and an outline is a grey of its own", async ({ page }) => {
  await open(page);
  await expect(page.locator(".tier__band").first()).toHaveCSS(
    "box-shadow",
    /^rgb\(176, 58, 50\) 0px 0px 0px \d+px inset$/,
  );
  const outline = await page.evaluate(() =>
    getComputedStyle(document.documentElement).getPropertyValue("--line-strong").trim(),
  );
  expect(outline).toBe("#c4c1c7");
  await shot(page, "samsung-after");
});

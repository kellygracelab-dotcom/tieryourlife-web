import { expect, test, type Page } from "@playwright/test";
import { LIST_ID, list, mockBackend } from "./fixtures";

/*
 * The line that says how to place a card names the card picked. A long name
 * wrapped it, the dock's switches fell onto a second line and the cards moved
 * down under the pointer (QA, 23.12.2026). The head now keeps its height
 * whatever is picked: the name is cut short, the words around it are not.
 */

const NAMES = [
  "Up",
  "Home Alone 2: Lost in New York",
  "The Lord of the Rings: The Fellowship of the Ring, the extended edition",
  ...Array.from({ length: 22 }, (_, n) => `Film ${n + 1}`),
];
const films = {
  ...list,
  itemCount: NAMES.length,
  tiers: ["S", "A", "B", "C", "D"].map((label) => ({ ...list.tiers[0]!, label })),
  items: NAMES.map((title) => ({ title, imageUrl: null, tierIndex: null })),
};
const WIDTHS = [1000, 1200, 1280, 1440];

async function open(page: Page, dock: "under" | "beside") {
  await mockBackend(page);
  await page.route(`**/lists/${LIST_ID}`, (route) => route.fulfill({ json: films }));
  await page.addInitScript((kept) => {
    const band = { dock: kept, rows: 1 };
    localStorage.setItem("tyl:pool-dock", JSON.stringify({ wide: band, narrow: band }));
  }, dock);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`/l/${LIST_ID}`);
  await expect(page.locator(".pool__items [data-item]")).toHaveCount(NAMES.length);
  await page.evaluate(() => document.fonts.ready);
}

const card = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

const words = (page: Page) => page.locator(".pool__hint--keys");

/** What stands around the line, in the pool: the cards, the dock's switch and the tools before it. */
const places = (page: Page) =>
  page.evaluate(() => {
    const pool = document.querySelector(".pool")!.getBoundingClientRect();
    const at = (query: string) => {
      const box = document.querySelector(query)!.getBoundingClientRect();
      return [Math.round(box.left), Math.round(box.right), Math.round(box.top - pool.top)];
    };
    return { cards: at(".pool__items"), dock: at(".dock"), tools: at(".pool__tools") };
  });

const LANGUAGES = [
  { locale: "en-US", ends: "or press its number." },
  { locale: "ru-RU", ends: "или нажмите его цифру." },
  { locale: "de-DE", ends: "oder drück ihre Nummer." },
];

for (const { locale, ends } of LANGUAGES) {
  for (const dock of ["under", "beside"] as const) {
    test.describe(`${locale}, the cards ${dock} the board`, () => {
      test.use({ locale });

      test("nothing moves whatever the picked card is called", async ({ page, hasTouch }) => {
        test.skip(hasTouch, "a finger's line has no name in it");
        await open(page, dock);
        // A move first: the tools and the switch stand as they will from here on.
        await card(page, "Film 1").click();
        await page.keyboard.press("1");
        await page.keyboard.press("Escape");
        await expect(page.locator(".pool__items [data-item]")).toHaveCount(NAMES.length - 1);
        for (const width of WIDTHS) {
          await page.setViewportSize({ width, height: 900 });
          // The same card pressed again within 300 ms is a double click, which opens its menu.
          await page.waitForTimeout(400);
          const before = await places(page);
          // Three that wait, and one that stands in a tier.
          for (const name of [...NAMES.slice(0, 3), "Film 1"]) {
            await card(page, name).click();
            await expect(words(page)).toContainText(name.slice(0, 15));
            expect(await places(page), `${width}, ${name}`).toEqual(before);
            if (name !== "Film 1") await expect(words(page)).toContainText(ends);
            if (name.length > 24) await expect(words(page)).toContainText("…");
            // The whole of it is in sight.
            const over = await page
              .locator(".pool__hint-words")
              .evaluate((line) => line.scrollHeight - line.clientHeight);
            expect(over, `${width}, ${name}`).toBeLessThanOrEqual(0);
            await page.keyboard.press("Escape");
          }
        }
      });
    });
  }
}

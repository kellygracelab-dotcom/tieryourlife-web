import { expect, test } from "@playwright/test";
import { LIST_ID, list, mockBackend } from "./fixtures";
import { shot } from "./signedIn";

/*
 * The first line of the panel beside the board, the count and One by one,
 * keeps to the panel in every language (25.12.2026): with a phone on its side
 * the panel is 264 px, and in six languages the button stood out of it.
 */

const LOCALES = ["en", "ru", "uk", "de", "es", "fr", "ja", "pl", "pt-BR", "tr", "ar"];

for (const locale of LOCALES) {
  test.describe(locale, () => {
    test.use({ locale });

    test("the count and One by one stand inside the panel, wide or narrow", async ({ page }) => {
      await mockBackend(page);
      await page.route("**/lists/stats", (route) => route.fulfill({ json: {} }));
      await page.route(`**/lists/${LIST_ID}`, (route) =>
        route.fulfill({
          json: {
            ...list,
            title: "Movies",
            itemCount: 266,
            items: Array.from({ length: 266 }, (_, at) => ({
              title: `Movie ${at}`,
              imageUrl: null,
              tierIndex: null,
            })),
          },
        }),
      );
      for (const { width, height, words } of [
        { width: 844, height: 390, words: false },
        { width: 1440, height: 900, words: true },
      ]) {
        await page.setViewportSize({ width, height });
        await page.goto(`/l/${LIST_ID}`);
        const button = page.locator(".pool .one-toggle");
        await expect(button).toBeVisible();
        // Its name is there for a screen reader where its words are not seen.
        await expect(button).toHaveAccessibleName(/\S/);
        const seen = await page.evaluate(() => {
          const box = (part: string) => document.querySelector(part)!.getBoundingClientRect();
          const pool = box(".pool");
          const [count, toggle] = [box(".pool .pool__title"), box(".pool .one-toggle")];
          const rtl = document.documentElement.dir === "rtl";
          const [first, last] = rtl ? [toggle, count] : [count, toggle];
          return {
            before: first.left - pool.left,
            between: last.left - first.right,
            after: pool.right - last.right,
            words: box(".pool .one-toggle__label").width > 2,
            page: document.documentElement.scrollWidth,
          };
        });
        expect(seen.before).toBeGreaterThanOrEqual(8);
        expect(seen.between).toBeGreaterThanOrEqual(8);
        expect(seen.after).toBeGreaterThanOrEqual(8);
        expect(seen.words).toBe(words);
        expect(seen.page).toBe(width);
        await shot(page, `side-head-${locale}-${width}`);
      }
      // One card at a time, the same button takes it back.
      await page.setViewportSize({ width: 844, height: 390 });
      await page.locator(".pool .one-toggle").click();
      await expect(page.locator(".one")).toBeVisible();
      await page.locator(".pool .one-toggle").click();
      await expect(page.locator(".one")).toHaveCount(0);
    });
  });
}

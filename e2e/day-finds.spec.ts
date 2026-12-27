import { expect, test, type Page } from "@playwright/test";
import { CODE, list, LIST_ID, mockBackend } from "./fixtures";
import { shot } from "./signedIn";

/*
 * The small finds of 27.12.2026 (QA Q5, Q12, Q15), as the Designer decided them.
 */

async function mocked(page: Page) {
  await mockBackend(page);
  await page.route("**/lists/stats", (route) => route.fulfill({ status: 204 }));
}

test.skip(({ isMobile }) => isMobile, "Each size is set here, once.");

for (const locale of ["en-US", "uk-UA", "de-DE", "es-ES", "pt-BR", "ar", "ja-JP"]) {
  test.describe(locale, () => {
    test.use({ locale });

    test("the front page's title keeps its lines when the font comes", async ({ page }) => {
      await mocked(page);
      await page.goto("/");
      const title = page.locator(".home__hero");
      await expect(title).toBeVisible();
      await expect(page.locator("[data-first-paint]")).toHaveCount(0);
      await page.evaluate(() => document.fonts.ready);
      for (const width of [600, 640, 660, 699]) {
        await page.setViewportSize({ width, height: 900 });
        const heights = await title.evaluate((one: HTMLElement) =>
          ["", "Arial", "system-ui", "Segoe UI"].map((font) => {
            one.style.fontFamily = font;
            return one.getBoundingClientRect().height;
          }),
        );
        expect(new Set(heights).size, `${width}: ${heights.join(" ")}`).toBe(1);
      }
      await title.evaluate((one: HTMLElement) => one.style.removeProperty("font-family"));
      await page.setViewportSize({ width: 640, height: 900 });
      await shot(page, `Q12-${locale}`);
    });

    test("the way into others' rankings takes a finger's 44", async ({ page }) => {
      await mocked(page);
      await page.route(`**/lists/${LIST_ID}`, (route) =>
        route.fulfill({ json: { ...list, authorUid: "tyl-editorial", rankingCount: 1 } }),
      );
      await page.goto(`/l/${LIST_ID}`);
      const link = page.locator(".list-head__rankings");
      for (const width of [320, 360, 390, 599]) {
        await page.setViewportSize({ width, height: 800 });
        await expect(link, `${width}`).toBeVisible();
        const seen = await link.evaluate((one) => {
          const words = one.getClientRects()[0]!;
          const x = words.left + words.width / 2;
          const takes = (y: number) => one.contains(document.elementFromPoint(x, y));
          let top = words.top + words.height / 2;
          let bottom = top;
          while (takes(top - 1)) top -= 1;
          while (takes(bottom + 1)) bottom += 1;
          const play = document.querySelector(".list-head .play-button")!;
          const at = play.getBoundingClientRect();
          const own = document.elementFromPoint(at.left + at.width / 2, at.top + 1);
          return { height: bottom - top, play: play.contains(own) };
        });
        expect(seen.height, `${width}`).toBeGreaterThanOrEqual(42);
        expect(seen.play, `${width}`).toBe(true);
      }
      await page.setViewportSize({ width: 360, height: 800 });
      await shot(page, `Q5-${locale}`);
    });

    for (const name of [
      "Олександра Костенко-Вербицька",
      "عبد الرحمن بن محمد بن عبد العزيز القحطاني الطويل",
    ]) {
      test(`a long name on a ranking's page is cut at its end: ${name}`, async ({ page }) => {
        await mocked(page);
        await page.route(`**/api/rank/${CODE}`, (route) =>
          route.fulfill({
            json: {
              ...{ code: CODE, listId: LIST_ID, listAvailable: true, createdAt: 0 },
              ...{ rows: [[0], [1]], snapshot: { ...list, authorName: name }, yours: false },
            },
          }),
        );
        await page.setViewportSize({ width: 320, height: 700 });
        await page.goto(`/r/${CODE}`);
        const cut = page.locator(".list-page__view-name");
        await expect(cut).toHaveText(name);
        await shot(page, `Q15-${locale}-${name.slice(0, 3)}`);
        const seen = await cut.evaluate((one: HTMLElement) => {
          const own = one.getBoundingClientRect();
          const letter = document.createRange();
          letter.setStart(one.firstChild!, 0);
          letter.setEnd(one.firstChild!, 1);
          const first = letter.getBoundingClientRect();
          return {
            cut: one.scrollHeight - one.clientHeight,
            first: first.left >= own.left - 1 && first.right <= own.right + 1,
            room: own.width,
          };
        });
        expect(seen.cut).toBeGreaterThan(0);
        expect(seen.first).toBe(true);
        expect(seen.room).toBeGreaterThan(28);
      });
    }

    test("the ways to start stand in one row, or three and two", async ({ page }) => {
      await mocked(page);
      await page.goto("/b");
      const starts = page.locator(".boards__start");
      await expect(starts).toHaveCount(5);
      for (const width of [locale === "ar" ? 393 : 412, 440, 500, 580, 640, 699, 700, 1024, 1366]) {
        await page.setViewportSize({ width, height: 900 });
        const rows = await starts.evaluateAll((all) => {
          const tops = all.map((one) => Math.round(one.getBoundingClientRect().top));
          return [...new Set(tops)].map((top) => tops.filter((one) => one === top).length);
        });
        expect(["5", "3,2"], `${width}: ${rows.join()}`).toContain(rows.join());
      }
    });
  });
}

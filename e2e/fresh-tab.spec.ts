import { expect, test, type Page } from "@playwright/test";
import { LIST_ID, mockBackend } from "./fixtures";

/*
 * A tab open since before a release ran the old site until it was reloaded by
 * hand (Danylo, 26.12.2026). It learns of the release when looked at again:
 * the next page is loaded whole, and a person who stays is told.
 */

/** The site as a tab finds it: the release now served, and the minutes since the tab opened. */
async function site(page: Page) {
  const served = { sha: "one", script: null as string | null };
  await page.route("**/web-release.json", (route) => route.fulfill({ json: { sha: served.sha } }));
  await page.route(
    (url) => url.pathname === "/",
    async (route) => {
      if (served.script === null || route.request().resourceType() !== "fetch")
        return route.fallback();
      await route.fulfill({
        contentType: "text/html",
        body: `<script type="module" src="${served.script}"></script>`,
      });
    },
  );
  let loads = 0;
  page.on("load", () => loads++);
  return {
    loads: () => loads,
    release: async () => {
      served.sha = "two";
      served.script = "/assets/index-next.js";
      await page.clock.fastForward("06:00");
      await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    },
  };
}
const notice = (page: Page) => page.locator(".snackbar");

for (const locale of ["en", "uk"]) {
  test(`an old tab says a new version is ready, keeps the cards, and loads it: ${locale}`, async ({
    page,
  }) => {
    await mockBackend(page);
    await page.addInitScript((locale) => localStorage.setItem("tyl:locale", locale), locale);
    await page.clock.install();
    const tab = await site(page);
    await page.goto(`/l/${LIST_ID}`);
    await page.getByRole("button", { name: "The Witch", exact: true }).first().click();
    await page.keyboard.press("1");
    const placed = page.locator(".tier").first().locator(".tile");
    await expect(placed).toHaveCount(2);
    await tab.release();
    await expect(notice(page)).toContainText(
      locale === "en" ? "A new version of the site is ready" : "Готова нова версія сайту",
      { timeout: 15_000 },
    );
    expect(tab.loads()).toBe(1);
    await notice(page)
      .getByRole("button", { name: locale === "en" ? "Reload" : "Перезавантажити" })
      .click();
    await expect.poll(() => tab.loads()).toBe(2);
    await expect(placed).toHaveCount(2);
  });
}

test("the next page opened in an old tab is loaded whole, and the one after is not", async ({
  page,
}) => {
  await mockBackend(page);
  await page.clock.install();
  const tab = await site(page);
  await page.goto(`/l/${LIST_ID}`);
  await expect(page.locator(".tile").first()).toBeVisible();
  await tab.release();
  await expect(notice(page)).toBeVisible({ timeout: 15_000 });
  await page.getByRole("link", { name: "TierYourLife", exact: true }).first().click();
  await expect.poll(() => new URL(page.url()).pathname, { timeout: 15_000 }).toBe("/");
  await expect.poll(() => tab.loads(), { timeout: 15_000 }).toBe(2);
  await page.locator('a[href="/s/games"]').first().click();
  await expect.poll(() => new URL(page.url()).pathname).toBe("/s/games");
  expect(tab.loads()).toBe(2);
});

import { expect, test, type Page } from "@playwright/test";
import { list, mockBackend } from "./fixtures";

// Audit WB24. A guest has no account menu, and the foot that held Settings is
// a whole feed away: the bar leads to Settings too (WU07). On a phone the two
// tabs stay whole in every language at 320 and 360 px (WU09).

const summary = (n: number) => ({
  id: `feed${n}`,
  title: `${list.title} ${n}`,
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
});

/** The paths the dev server passes on to the backend (vite.config.ts). */
const BACKEND_PATHS = /^\/(lists|boards|adoptGuestCredits|3\/search|api|img)(\/|$)/;

/**
 * Every request the page makes is answered here: no backend listens in CI,
 * and one may answer on a desk. The site's own files go through; everything
 * else is a 404 unless a fixture answers it.
 */
async function guestBackend(page: Page) {
  const origin = new URL(test.info().project.use.baseURL!).origin;
  await page.route(
    () => true,
    (route) => {
      const url = new URL(route.request().url());
      if (url.origin === origin && !BACKEND_PATHS.test(url.pathname)) return route.fallback();
      return route.fulfill({ status: 404, json: {} });
    },
  );
  const signIns: string[] = [];
  page.on("request", (request) => {
    if (/accounts:signInWith|accounts:signInWithIdp/.test(request.url())) {
      signIns.push(request.url());
    }
  });
  await mockBackend(page);
  // The visit's counts go as the page unloads, where Chromium may pass them by
  // the routes above (e2e/usage.spec.ts): not sent here at all.
  await page.addInitScript(() => localStorage.setItem("tyl:usageOff", "1"));
  // A long feed: Popular has page after page of lists, so the foot is far down.
  await page.route("**/lists?**", (route) => {
    const after = new URL(route.request().url()).searchParams.get("after");
    const from = after === null ? 0 : Number(after.replace("feed", "")) + 1;
    return route.fulfill({
      json: {
        lists: Array.from({ length: 20 }, (_, n) => summary(from + n)),
        nextCursor: `feed${from + 19}`,
      },
    });
  });
  return signIns;
}

test("guestCanReachLanguageFromNavigation", async ({ page }) => {
  // A short window: what is below the first screen is out of reach without scrolling.
  const width = page.viewportSize()!.width;
  await page.setViewportSize({ width, height: 560 });
  const signIns = await guestBackend(page);
  await page.goto("/");
  const feed = page.getByRole("list", { name: "Popular" });
  await expect(feed.locator(":scope > li").nth(15)).toBeAttached();
  // The foot, the old way to Settings, is screens away.
  const foot = await page.getByRole("contentinfo").boundingBox();
  expect(foot!.y).toBeGreaterThan(560 * 3);

  const bar = page.getByRole("banner");
  const phone = width < 600;
  if (phone) {
    // A phone's bar has room for the person icon alone: its menu has Sign in and Settings.
    await expect(bar.getByRole("button", { name: "Sign in" })).toHaveCount(0);
    await bar.getByLabel("Your account").click();
    await expect(bar.getByRole("button", { name: "Sign in" })).toBeVisible();
  } else {
    // Wider, Sign in in words and Settings as the icon beside it.
    await expect(bar.getByRole("button", { name: "Sign in" })).toBeVisible();
  }
  await bar.getByRole("link", { name: "Settings" }).click();
  await expect(page).toHaveURL("/settings");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Settings");
  await expect(page.getByText("Sign in to keep your lists on every device.")).toBeVisible();

  // The language, here, without signing in.
  if (phone) await page.getByRole("button", { name: "Language" }).click();
  await page
    .getByRole("radiogroup", { name: "Language" })
    .getByRole("radio", { name: "Русский" })
    .click();
  await expect(page.locator("html")).toHaveAttribute("lang", "ru");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Настройки");

  // And the help.
  await page.getByRole("button", { name: /Как это работает/ }).click();
  await expect(page.getByRole("dialog", { name: "Как это работает" })).toBeVisible();

  // Still a guest all along.
  await expect(
    page.getByText("Войдите, чтобы ваши списки были на всех устройствах."),
  ).toBeVisible();
  expect(signIns).toEqual([]);
});

// One browser is enough to measure the bar's words, at the widths that matter.
const TAB_LOCALES = ["ru", "uk", "en", "ar"] as const;

// One test a language, so a slow runner has the whole time for its four pages.
for (const locale of TAB_LOCALES) {
  test(`russianTabsFitAtMinimumWidth: ${locale}`, async ({ page, browserName }) => {
    test.skip(
      browserName !== "chromium" || page.viewportSize()!.width >= 600,
      "measured once, on the phone's Chromium",
    );
    await guestBackend(page);
    await page.goto("/about");
    await page.evaluate((chosen) => localStorage.setItem("tyl:locale", chosen), locale);
    for (const width of [320, 360]) {
      await page.setViewportSize({ width, height: 640 });
      for (const path of ["/", "/b"]) {
        await page.goto(path);
        await expect(page.locator("html")).toHaveAttribute("lang", locale);
        const tabs = page.getByRole("banner").getByRole("navigation").getByRole("link");
        await expect(tabs).toHaveCount(2);
        await page.evaluate(() => document.fonts.ready);
        const measured = await tabs.evaluateAll((all) =>
          all.map((tab) => {
            const box = tab.getBoundingClientRect();
            const line = getComputedStyle(tab, "::after");
            return {
              text: tab.textContent,
              whole: tab.scrollWidth <= tab.clientWidth,
              inside: box.left >= 0 && box.right <= window.innerWidth,
              here: tab.getAttribute("aria-current") === "page",
              line: line.content !== "none" ? line.height : null,
            };
          }),
        );
        const where = `${locale} ${width} ${path}`;
        for (const tab of measured) {
          expect(tab.whole, `${where}: ${tab.text} whole`).toBe(true);
          expect(tab.inside, `${where}: ${tab.text} inside`).toBe(true);
        }
        // The tab that is here keeps its line under it.
        expect(
          measured.filter((tab) => tab.here).map((tab) => tab.line),
          where,
        ).toEqual(["3px"]);
      }
    }
  });
}

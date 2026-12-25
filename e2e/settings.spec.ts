import { expect, test } from "@playwright/test";
import { mockBackend } from "./fixtures";

// Firebase says who is here some 400 ms after the first paint. The cards a
// guest can use at once — the theme, the language — used to jump 200 px when
// the guest card arrived above them; now a card of the same shape holds the
// place. Measured with the answer held back, so the two states are both seen.
test("the settings page does not jump when the account arrives", async ({ page }) => {
  await mockBackend(page);
  // Firebase's answer waits until the first measurement is taken.
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/identitytoolkit.googleapis.com/**", async (route) => {
    await held;
    await route.fallback();
  });
  await page.goto("/settings");
  // On a phone the language is a row of its own, under the theme's and the colour's.
  const languages =
    page.viewportSize()!.width < 600
      ? page.getByRole("button", { name: "Language" })
      : page.getByRole("heading", { name: "Language" });
  await expect(languages).toBeVisible();
  // Chromium has the account before the first paint (on a phone too, since #73
  // took Firebase's redirect check away), so it never shows the placeholder and
  // nothing can jump; WebKit still takes a moment, which is where this counts.
  const pending = await page.locator(".settings__card[aria-busy]").isVisible();
  test.skip(!pending, "the account was known before the first paint");
  const before = await languages.evaluate((el) => el.getBoundingClientRect().top);

  release();
  await expect(page.getByText("Sign in to keep your lists on every device.")).toBeVisible();
  await expect(page.locator(".settings__card[aria-busy]")).toHaveCount(0);
  const after = await languages.evaluate((el) => el.getBoundingClientRect().top);
  // The shape is the guest card's, not its exact height in every language and width: a
  // line or so may differ. It was 200 px.
  expect(Math.abs(after - before)).toBeLessThanOrEqual(32);
});

// Privacy · About · Settings on one line, and nothing under them: a computer
// has the way to the app in its bar (Danylo, 25.12.2026).
test("the foot has the links in one line, and the way to the app under them on a phone alone", async ({
  page,
}) => {
  await mockBackend(page);
  await page.goto("/settings");
  const foot = page.getByRole("contentinfo");
  const links = foot.locator("a:not(.foot__app)");
  await expect(links).toHaveText(["Privacy", "About", "Settings"]);
  const tops = await links.evaluateAll((all) =>
    all.map((one) => Math.round(one.getBoundingClientRect().top)),
  );
  expect(new Set(tops).size).toBe(1);
  // An iPhone is told nothing of an Android app.
  const apple = await page.evaluate(() => /iPhone|iPad|iPod/.test(navigator.userAgent));
  if (apple) {
    await expect(foot.getByText(/Android/)).toHaveCount(0);
    return;
  }
  const app = foot.getByRole("link", { name: "Android app" });
  if (page.viewportSize()!.width >= 600) {
    await expect(app).toHaveCount(0);
    // No line of its own left behind: the links' line, then the foot's padding.
    const { below, padding } = await foot.evaluate((el) => ({
      below:
        el.getBoundingClientRect().bottom - el.lastElementChild!.getBoundingClientRect().bottom,
      padding: parseFloat(getComputedStyle(el).paddingBottom),
    }));
    expect(Math.abs(below - padding)).toBeLessThanOrEqual(1);
    return;
  }
  await expect(app).toBeVisible();
  expect((await app.boundingBox())!.y).toBeGreaterThan(tops[0]! + 10);
});

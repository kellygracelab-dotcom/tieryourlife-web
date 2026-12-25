import { expect, test, type Page } from "@playwright/test";
import { LIST_ID, list, mockBackend } from "./fixtures";

/*
 * One who came by a link has no page of the site's before this one, and Back
 * with a window open left the site (Coordinator, 25.12.2026: from Reddit all
 * will come so). Back closes what is open, one at a time, and only then leaves.
 */

const BEFORE = "https://before.test/";
const cards = 25;
/** A whole page load over again, on a computer busy with other tests. */
const LOADS = { timeout: 20_000 };

async function arrive(page: Page, path: string) {
  await mockBackend(page);
  await page.route("**/lists/stats", (route) => route.fulfill({ json: {} }));
  await page.route(`**/lists/${LIST_ID}/rankings*`, (route) =>
    route.fulfill({ json: { rankings: [], nextCursor: null } }),
  );
  await page.route(`**/lists/${LIST_ID}`, (route) =>
    route.fulfill({
      json: {
        ...list,
        itemCount: cards,
        items: Array.from({ length: cards }, (_, n) => ({
          title: `Card ${n}`,
          imageUrl: null,
          tierIndex: null,
        })),
      },
    }),
  );
  await page.route(BEFORE, (route) =>
    route.fulfill({ contentType: "text/html", body: "<title>Before</title>before" }),
  );
  await page.setViewportSize({ width: 390, height: 664 });
  await page.goto(BEFORE);
  await page.goto(path);
}

const steps = (page: Page) =>
  page.evaluate(() => (history.state as { backStep?: number } | null)?.backStep ?? 0);
/** The browser's own Back, as a phone's button or gesture asks for it. */
const back = (page: Page) => page.evaluate(() => history.back());
const dialogs = (page: Page) => page.locator("[role='dialog']:visible, .menu[open]");

/** Opened, Back closes it on the same page; opened and closed by Escape, no step is left. */
async function closes(page: Page, open: () => Promise<void>, escape = true) {
  const here = page.url();
  for (const way of escape ? ["back", "escape"] : ["back"]) {
    await open();
    await expect(dialogs(page)).toHaveCount(1);
    await expect.poll(() => steps(page)).toBe(1);
    if (way === "back") await back(page);
    else await page.keyboard.press("Escape");
    await expect(dialogs(page)).toHaveCount(0);
    await expect.poll(() => steps(page)).toBe(0);
    expect(page.url()).toBe(here);
  }
}

const leaves = async (page: Page) => {
  await back(page);
  await expect(page).toHaveURL(BEFORE);
};

const menu = (page: Page) => page.getByLabel("More about this list").locator("visible=true");
const item = (page: Page, name: RegExp) => async () => {
  await menu(page).click();
  await page.locator(".menu[open]").getByText(name).click();
};

test("on a list: the menu and every window a guest opens from it", async ({ page }) => {
  await arrive(page, `/l/${LIST_ID}`);
  await expect(page.locator(".pool .tile").first()).toBeVisible();
  await closes(page, () => menu(page).click());
  await closes(page, item(page, /^Rankings/));
  await closes(page, item(page, /^Report this list/));
  // Following asks a guest to sign in.
  await closes(page, () => page.locator(".follow--chip").click());
  await closes(page, () => page.locator(".play-button").click());
  await closes(page, () => page.locator(".pool__add").click());
  await leaves(page);
});

test("a card's own window", async ({ page, hasTouch }) => {
  test.skip(!hasTouch, "a phone's");
  await arrive(page, `/l/${LIST_ID}`);
  const card = page.locator('.tile[data-item="1"]');
  await expect(card).toBeVisible();
  await closes(page, () =>
    expect(async () => {
      // Two taps have 300 ms between them; a busy machine may be slower once.
      await page.waitForTimeout(400);
      await card.tap();
      await card.tap();
      await expect(page.locator(".move-sheet")).toBeVisible({ timeout: 500 });
    }).toPass({ timeout: 15_000 }),
  );
  await leaves(page);
});

test("a game: Back closes it, the answers given are kept, and it goes on", async ({ page }) => {
  await arrive(page, `/l/${LIST_ID}`);
  const here = page.url();
  await page.locator(".play-button").click();
  await page.locator(".play-sheet label.play-tile", { hasText: "Smart" }).click();
  await page.locator(".play-start").click();
  const pick = page.locator(".duel").getByRole("button", { name: /^Pick / });
  for (let duel = 1; duel <= 3; duel++) {
    await expect(page.getByRole("heading", { name: new RegExp(`^Duel ${duel} of`) })).toBeVisible();
    await pick.first().click();
  }
  await expect(page.getByRole("heading", { name: /^Duel 4 of/ })).toBeVisible();
  const pair = await pick.evaluateAll((all) => all.map((one) => one.getAttribute("aria-label")));
  await expect.poll(() => steps(page)).toBe(1);
  await back(page);
  await expect(page.locator(".duel")).toHaveCount(0);
  await expect.poll(() => steps(page)).toBe(0);
  expect(page.url()).toBe(here);
  await page.locator(".play-button").click();
  await page.locator(".play-sheet").getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("heading", { name: /^Duel 4 of/ })).toBeVisible();
  expect(await pick.evaluateAll((all) => all.map((one) => one.getAttribute("aria-label")))).toEqual(
    pair,
  );
  await back(page);
  await expect(page.locator(".duel")).toHaveCount(0);
  await expect.poll(() => steps(page)).toBe(0);
  await leaves(page);
});

test("in settings", async ({ page }) => {
  await arrive(page, "/settings");
  for (const row of [/^tune/, /^palette/, /How it works/]) {
    await closes(page, () => page.locator(".settings__card, main").getByText(row).first().click());
  }
  await leaves(page);
});

test("a page opened from a menu stands right after this one", async ({ page }) => {
  await arrive(page, `/l/${LIST_ID}`);
  await expect(page.locator(".pool .tile").first()).toBeVisible();
  const here = page.url();
  await menu(page).click();
  await expect.poll(() => steps(page)).toBe(1);
  await page
    .locator(".menu[open]")
    .getByRole("link", { name: /^View danylo/ })
    .click();
  await expect(page).toHaveURL(/\/u\//);
  await back(page);
  await expect(page).toHaveURL(here);
  await expect(page.locator(".pool .tile").first()).toBeVisible();
  await expect(dialogs(page)).toHaveCount(0);
  await leaves(page);
});

test("a page reloaded under an open window has no step left over", async ({ page }) => {
  await arrive(page, `/l/${LIST_ID}`);
  await page.locator(".play-button").click();
  await expect.poll(() => steps(page)).toBe(1);
  await page.reload();
  await expect(page.locator(".pool .tile").first()).toBeVisible(LOADS);
  await expect.poll(() => steps(page)).toBe(0);
  await leaves(page);
});

test("a page reloaded as its menu closes does reload", async ({ page }) => {
  await arrive(page, `/l/${LIST_ID}`);
  await expect(page.locator(".pool .tile").first()).toBeVisible();
  await menu(page).click();
  await expect.poll(() => steps(page)).toBe(1);
  await page.evaluate(() => {
    const open = document.querySelector<HTMLDetailsElement>(".menu[open]")!;
    (window as { before?: boolean }).before = true;
    open.open = false;
    window.location.reload();
  });
  await expect
    .poll(() =>
      page.evaluate(() => (window as { before?: boolean }).before ?? false).catch(() => true),
    )
    .toBe(false);
  await expect(page.locator(".pool .tile").first()).toBeVisible(LOADS);
  await expect.poll(() => steps(page)).toBe(0);
  await leaves(page);
});

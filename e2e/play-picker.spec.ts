import { expect, test, type Locator, type Page } from "@playwright/test";
import { mockBackend } from "./fixtures";

// The Play picker on a short window and its note on leaving (audit WB20: WU06, WU13).
const uid = "qa-play-picker";
const key = "tyl:board:" + uid;
const title = "Picker fixture";
const board = {
  uid,
  title,
  tiers: ["S", "A", "B", "Pool"].map((label, i) => ({
    uid: label,
    label,
    isPool: i === 3,
    position: i,
  })),
  items: Array.from({ length: 25 }, (_, i) => ({
    uid: "c" + i,
    title: "Card " + i,
    imageUrl: "/favicon.svg",
    tierUid: "Pool",
    position: i,
    deletedAt: null,
  })),
};

async function openBoard(page: Page) {
  await mockBackend(page);
  await page.route("**/lists/sections", (r) => r.fulfill({ json: { sections: [] } }));
  await page.route("**/lists/stats", (r) => r.fulfill({ status: 204 }));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addInitScript(
    ({ name, fixture }) => {
      if (!localStorage.getItem(name)) localStorage.setItem(name, JSON.stringify(fixture));
    },
    { name: key, fixture: board },
  );
  await page.goto("/b");
  await page
    .getByRole("link", { name: new RegExp(title) })
    .first()
    .click();
  await expect(page.getByRole("heading", { name: title })).toBeVisible();
}

const answered = (page: Page) =>
  page.evaluate((k) => JSON.parse(localStorage.getItem(k)!).play?.history?.length ?? 0, key);
const play = (page: Page) => page.locator(".play-button");
const duel = (page: Page) => page.locator(".duel");
const picker = (page: Page) => page.locator(".play-sheet");

/** Starts the picker's chosen game, answers `picks` duels and leaves it with the duel's close. */
async function playAndLeave(page: Page, picks: number) {
  await play(page).click();
  await page.locator(".play-start").click();
  await expect(duel(page)).toBeVisible();
  for (let i = 0; i < picks; i++) {
    await page.locator(".duel-card").first().click();
    await expect.poll(() => answered(page)).toBe(i + 1);
  }
  await page.locator("button.duel__icon").first().click();
  // Answered, it stops at Paused first; Continue later is the one way out of it that only keeps the game.
  if (picks > 0) await page.locator(".play-paused .play-outlined").click();
  await expect(duel(page)).toHaveCount(0);
}

const boxOf = async (target: Locator) => {
  const box = await target.boundingBox();
  expect(box).not.toBeNull();
  return box!;
};

test.describe("shortPickerShowsFirstModeBeforeStart", () => {
  // A flip phone's short window, in Russian, whose words run longest of the site's.
  test.use({ locale: "ru-RU", viewport: { width: 360, height: 480 } });

  for (const saved of [false, true]) {
    test(`${saved ? "the saved game comes first and" : "the first game is whole and the next ones show,"} Start ${saved ? "follows all four" : "stays in sight"}`, async ({
      page,
    }) => {
      await openBoard(page);
      if (saved) await playAndLeave(page, 1);
      await play(page).click();
      const sheet = picker(page);
      await expect(sheet).toBeVisible();
      if (saved) await expect(sheet.getByRole("button", { name: "Продолжить" })).toBeVisible();
      // The sheet has come up and stands still.
      await expect
        .poll(async () => (await boxOf(sheet)).y + (await boxOf(sheet)).height)
        .toBeCloseTo(480, 0);

      const tiles = sheet.locator("label.play-tile");
      await expect(tiles).toHaveCount(4);
      const first = await boxOf(tiles.nth(0));
      const second = await boxOf(tiles.nth(1));
      const last = await boxOf(tiles.nth(3));
      const start = await boxOf(sheet.locator(".play-start"));
      const view = await boxOf(sheet);
      if (saved) {
        // Its card and Continue are on screen; the new games come after it.
        const on = await boxOf(sheet.getByRole("button", { name: "Продолжить" }));
        expect(on.y).toBeGreaterThanOrEqual(view.y);
        expect(on.y + on.height).toBeLessThanOrEqual(480);
        expect(first.y).toBeGreaterThan(on.y + on.height);
      } else {
        // The first game is whole on screen.
        expect(first.y).toBeGreaterThanOrEqual(view.y);
        expect(first.y + first.height).toBeLessThanOrEqual(480);
        // The next one shows under it: there is more to see.
        expect(second.y).toBeLessThan(480);
      }
      if (saved) {
        // Start comes after all four games: Continue is the main action here.
        expect(start.y).toBeGreaterThanOrEqual(last.y + last.height);
        expect(start.y).toBeGreaterThanOrEqual(480);
      } else {
        // Start stays at the window's foot: nobody has to look for it (27.12.2026).
        expect(start.y + start.height).toBeLessThanOrEqual(480);
      }

      // The last game is reached by scrolling, and Start starts the one chosen.
      await tiles.nth(3).scrollIntoViewIfNeeded();
      await tiles.nth(3).click();
      await expect(sheet.getByRole("radio", { name: /Турнирная сетка/ })).toBeChecked();
      const startButton = sheet.locator(".play-start");
      await expect(startButton).toContainText("Турнирная сетка");
      await startButton.click();
      await expect(page.getByRole("dialog", { name: "Турнирная сетка" })).toBeVisible();
      await page.locator(".duel-card").first().click();
      await expect
        .poll(() => page.evaluate((k) => JSON.parse(localStorage.getItem(k)!).play?.kind, key))
        .toBe("bracket");
    });
  }
});

test("saveHintMatchesFirstAnsweredTurn", async ({ page }) => {
  await openBoard(page);
  await play(page).click();
  // The note says a game is kept from the first pick on, which is what the picker does.
  await expect(picker(page).locator(".play-kept")).toHaveText(
    "Progress is saved after your first pick.",
  );
  await page.keyboard.press("Escape");
  await expect(picker(page)).toHaveCount(0);

  // Left before the first pick: nothing to resume.
  await playAndLeave(page, 0);
  await play(page).click();
  await expect(picker(page).locator("label.play-tile")).toHaveCount(4);
  await expect(picker(page).getByRole("button", { name: "Continue" })).toHaveCount(0);
  await expect(picker(page).locator(".play-saved")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(picker(page)).toHaveCount(0);

  // Left after one pick: the game is kept and resumes at the next duel.
  await playAndLeave(page, 1);
  await play(page).click();
  const resume = picker(page).getByRole("button", { name: "Continue" });
  await expect(resume).toBeVisible();
  await resume.click();
  await expect(page.getByRole("heading", { name: /Duel 2/ })).toBeVisible();
});

// Design brief of 22.12 (the app's #575): the count is exact and never grows.
test("smartShowsOneExactCount", async ({ page }) => {
  await openBoard(page);
  await play(page).click();
  const tile = (name: string) => picker(page).locator("label.play-tile", { hasText: name });
  await expect(tile("Smart")).toContainText("63 duels, never more");
  await expect(tile("Smart")).toContainText("4\u00a0min");
  await expect(picker(page)).not.toContainText(/about \d/);
  await page.locator(".play-start").click();
  await expect(page.getByRole("heading", { name: "Duel 1 of 63" })).toBeVisible();
  await page.locator(".duel-card").first().click();
  await expect(page.getByRole("heading", { name: "Duel 2 of 63" })).toBeVisible();
});

test("olderSmartGamePastItsCountEndsWithItsResult", async ({ page }) => {
  await openBoard(page);
  // Seventy answers: kept when smart could still ask 84 over 25 cards; it stops at 63 now.
  await page.evaluate((k) => {
    const saved = JSON.parse(localStorage.getItem(k)!);
    saved.play = {
      kind: "smart",
      count: 25,
      seed: 7,
      refine: false,
      ids: Array.from({ length: 25 }, (_, i) => "c" + i),
      history: Array.from({ length: 70 }, (_, i) => {
        const pair = [i % 25, (i + 1 + Math.floor(i / 25)) % 25];
        return [...pair, Math.min(...pair)];
      }),
      round: 0,
      startedAt: Date.now(),
      tiers: 3,
    };
    localStorage.setItem(k, JSON.stringify(saved));
  }, key);
  await page.reload();
  await play(page).click();
  await expect(picker(page).locator(".play-saved__line")).toHaveText("Smart · 70 of 70");
  await picker(page).getByRole("button", { name: "Continue" }).click();
  // No more duels: the result is on the board at once, from all seventy.
  await expect(page.getByText("25 cards placed from 70 duels")).toBeVisible();
  await expect(duel(page)).toHaveCount(0);
  expect(
    await page.evaluate((k) => {
      const { items } = JSON.parse(localStorage.getItem(k)!);
      return items.filter((item: { tierUid: string }) => item.tierUid === "Pool").length;
    }, key),
  ).toBe(0);
});

import { expect, test, type Locator, type Page } from "@playwright/test";
import { LIST_ID, mockBackend } from "./fixtures";

// The Play window, Paused and the end of a game (Designer's brief of 22.12).
const uid = "qa-play-window";
const key = "tyl:board:" + uid;
const title = "Play window fixture";
const tierOf = (label: string, position: number, isPool = false) => ({
  uid: label,
  label,
  isPool,
  position,
});

/** 25 cards, the first `placed` of them in A. */
const boardOf = (placed: number, cards = 25, labels = ["S", "A", "B", "C", "D"]) => ({
  uid,
  title,
  tiers: [...labels.map((label, i) => tierOf(label, i)), tierOf("Pool", labels.length, true)],
  items: Array.from({ length: cards }, (_, i) => ({
    uid: "c" + i,
    title: "Card " + i,
    imageUrl: "/favicon.svg",
    tierUid: i < placed ? (labels[1] ?? labels[0]!) : "Pool",
    position: i,
    deletedAt: null,
  })),
});
type Fixture = ReturnType<typeof boardOf>;

async function openBoard(page: Page, fixture: Fixture) {
  await mockBackend(page);
  await page.route("**/lists/sections", (r) => r.fulfill({ json: { sections: [] } }));
  await page.route("**/lists/stats", (r) => r.fulfill({ status: 204 }));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addInitScript(
    ({ name, stored }) => {
      if (!localStorage.getItem(name)) localStorage.setItem(name, JSON.stringify(stored));
    },
    { name: key, stored: fixture },
  );
  await page.goto("/b");
  await page
    .getByRole("link", { name: new RegExp(title) })
    .first()
    .click();
  await expect(page.getByRole("heading", { name: title })).toBeVisible();
}

const stored = (page: Page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k)!), key);
/** Which tier each card is in, by its uid. */
const placesOf = async (page: Page): Promise<Record<string, string>> =>
  Object.fromEntries(
    (await stored(page)).items.map((item: { uid: string; tierUid: string }) => [
      item.uid,
      item.tierUid,
    ]),
  );
const play = (page: Page) => page.locator(".play-button");
const sheet = (page: Page) => page.getByRole("dialog", { name: "Play", exact: true });
const paused = (page: Page) => page.getByRole("dialog", { name: "Paused" });
const ready = (page: Page) => page.getByRole("dialog", { name: "Your ranking is ready" });
const cards = (page: Page) => page.locator(".duel").getByRole("button", { name: /^Pick / });
const pair = (page: Page) =>
  cards(page).evaluateAll((all) => all.map((card) => card.getAttribute("aria-label")));

async function start(page: Page, game: string) {
  await play(page).click();
  await sheet(page).locator("label.play-tile", { hasText: game }).click();
  await sheet(page)
    .getByRole("button", { name: /^Start (?!over)/ })
    .click();
  await expect(cards(page).first()).toBeVisible();
}

async function answer(page: Page, times: number) {
  const before = (await stored(page)).play?.history?.length ?? 0;
  for (let i = 1; i <= times; i++) {
    const asked = (await page.locator(".duel__title").textContent())!;
    await cards(page)
      .nth(i % 2)
      .click();
    await expect
      .poll(async () => (await stored(page)).play?.history?.length ?? null)
      .toBe(before + i);
    // The next pair has landed: a press before that is not taken.
    await expect(page.locator(".duel__title")).not.toHaveText(asked);
  }
}

const boxOf = async (target: Locator) => {
  const box = await target.boundingBox();
  expect(box).not.toBeNull();
  return box!;
};
const fits = async (target: Locator, height: number) => {
  const box = await boxOf(target);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(height);
};

for (const locale of ["en-US", "de-DE", "ru-RU", "ar"]) {
  test.describe("on a phone of 360 by 800 in " + locale, () => {
    test.use({ locale, viewport: { width: 360, height: 800 } });

    test("the warning, Cancel and Start stand in sight without scrolling", async ({ page }) => {
      await openBoard(page, boardOf(12));
      await play(page).click();
      const window = page.locator(".play-sheet");
      await expect(window.locator(".play-tile")).toHaveCount(4);
      await expect
        .poll(async () => {
          const box = await boxOf(window);
          return Math.round(box.y + box.height);
        })
        .toBe(800);
      const tile = (at: number) => window.locator(".play-tile").nth(at);
      const inSight = async () => {
        for (const part of [
          window.locator(".play-warning"),
          window.locator(".dialog__actions .btn").first(),
          window.locator(".play-start"),
          window.locator(".play-into__row"),
          tile(0),
          tile(1),
        ]) {
          await fits(part, 800);
        }
        // Two games whole above the warning, which stays put; the others may run under it.
        const foot = await boxOf(window.locator(".play-warning"));
        const second = await boxOf(tile(1));
        expect(second.y + second.height).toBeLessThanOrEqual(foot.y);
        return foot;
      };
      await inSight();
      // The tallest it gets: the switch is there too, and the warning names the tiers.
      await window.locator(".play-into__letter").nth(2).click();
      await expect(window.getByRole("switch")).toBeChecked();
      const foot = await inSight();
      // That the game is kept comes after the games, in the scroll with them.
      const kept = window.locator(".play-kept");
      await kept.scrollIntoViewIfNeeded();
      const said = await boxOf(kept);
      const last = await boxOf(tile(3));
      expect(said.y).toBeGreaterThanOrEqual(last.y + last.height);
      expect(said.y + said.height).toBeLessThanOrEqual(foot.y + 1);
      const scroll = window.locator(".play-sheet__scroll");
      expect(await scroll.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
    });
  });
}

test("four games: rows on a phone, two by two from 600", async ({ page }) => {
  await openBoard(page, boardOf(0));
  const spots = async () => {
    const boxes = await Promise.all((await sheet(page).locator(".play-tile").all()).map(boxOf));
    return {
      columns: new Set(boxes.map((box) => Math.round(box.x))).size,
      rows: new Set(boxes.map((box) => Math.round(box.y))).size,
    };
  };
  await page.setViewportSize({ width: 599, height: 900 });
  await play(page).click();
  await expect(sheet(page).locator(".play-tile__name")).toHaveText([
    "Smart",
    "Losers stay",
    "King of the hill",
    "Bracket",
  ]);
  expect(await spots()).toEqual({ columns: 1, rows: 4 });
  for (const width of [600, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await spots()).toEqual({ columns: 2, rows: 2 });
  }
  // The time is the largest thing on a tile.
  const sizes = await sheet(page)
    .locator(".play-tile")
    .first()
    .evaluate((tile) =>
      ["time", "name", "line"].map((part) =>
        parseFloat(getComputedStyle(tile.querySelector(".play-tile__" + part)!).fontSize),
      ),
    );
  expect(sizes[0]).toBeGreaterThan(sizes[1]!);
  expect(sizes[1]).toBeGreaterThan(sizes[2]!);
  // Nothing placed: nothing to warn of.
  await expect(sheet(page).locator(".play-warning")).toHaveCount(0);
});

test("the game chosen last is the one chosen next time", async ({ page }) => {
  await openBoard(page, boardOf(0));
  await play(page).click();
  await expect(sheet(page).getByRole("radio", { name: /Smart/ })).toBeChecked();
  await sheet(page).getByRole("button", { name: "Cancel" }).click();
  await start(page, "Bracket");
  // Nothing answered: the cross just closes.
  await page.getByRole("button", { name: "Quit" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await play(page).click();
  await expect(sheet(page).getByRole("radio", { name: /Bracket/ })).toBeChecked();
  await expect(sheet(page).locator(".play-tile__tick")).toHaveCount(1);
  await expect(sheet(page).locator(".play-saved")).toHaveCount(0);
});

test("stopped part way: the tiers so far on the list, Undo, and the same game goes on", async ({
  page,
}) => {
  await openBoard(page, boardOf(12));
  const before = await placesOf(page);
  await start(page, "Smart");
  await answer(page, 7);
  await expect(page.getByRole("heading", { name: "Duel 8 of 63" })).toBeVisible();
  const next = await pair(page);

  await page.getByRole("button", { name: "Quit" }).click();
  await expect(paused(page)).toContainText("Duel 8 of 63 · your tiers so far");
  await expect(paused(page).getByRole("button", { name: "Put on my list" })).toBeFocused();
  await expect(paused(page).locator(".tier-preview__card--dashed").first()).toBeVisible();
  // Escape goes back to the duel; the cross opens it again.
  await page.keyboard.press("Escape");
  await expect(paused(page)).toHaveCount(0);
  expect(await pair(page)).toEqual(next);
  await page.getByRole("button", { name: "Quit" }).click();
  await paused(page).getByRole("button", { name: "Put on my list" }).click();

  const kept = (await stored(page)).play;
  const met = new Set<string>(
    kept.history.flatMap(([a, b]: number[]) => [kept.ids[a!], kept.ids[b!]]),
  );
  await expect(ready(page)).toContainText(`${met.size} cards placed from 7 of 63 duels`);
  await ready(page).getByRole("button", { name: "See my list" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const after = await placesOf(page);
  for (const [id, tier] of Object.entries(after)) {
    // Met: in a tier. Not met: where it stood, in its tier or in Cards left.
    if (met.has(id)) expect(tier).not.toBe("Pool");
    else expect(tier).toBe(before[id]);
  }
  expect(after).not.toEqual(before);

  await page.locator(".list-head").getByRole("button", { name: "Undo" }).click();
  await expect.poll(() => placesOf(page)).toEqual(before);

  // The game is where it was, after a reload too.
  await page.reload();
  await play(page).click();
  await expect(sheet(page).locator(".play-saved__line")).toHaveText("Smart · 7 of 63");
  await sheet(page).getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("heading", { name: "Duel 8 of 63" })).toBeVisible();
  expect(await pair(page)).toEqual(next);
  expect((await stored(page)).play.history).toEqual(kept.history);
});

test("Back in a duel keeps the game with no window between", async ({ page }) => {
  await openBoard(page, boardOf(0));
  await start(page, "King of the hill");
  await answer(page, 1);
  await page.goBack();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: title })).toBeVisible();
  expect((await stored(page)).play.history).toHaveLength(1);
});

test("“Game saved · Discard” is gone once the game goes on or is put on the list", async ({
  page,
}) => {
  await openBoard(page, boardOf(12));
  await start(page, "Smart");
  await answer(page, 3);
  const notice = page.getByText("Game saved · 3 of 63");
  const later = async () => {
    await page.getByRole("button", { name: "Quit" }).click();
    await paused(page).getByRole("button", { name: "Continue later" }).click();
    await expect(notice).toBeVisible();
    // Held by the pointer, it would stay for as long as this takes.
    await notice.hover();
    await play(page).press("Enter");
  };
  await later();
  await sheet(page).getByRole("button", { name: "Continue" }).press("Enter");
  await expect(cards(page).first()).toBeVisible();
  expect(await notice.count()).toBe(0);
  await later();
  await sheet(page).getByRole("button", { name: "Put on my list now" }).press("Enter");
  await expect(ready(page)).toBeVisible();
  expect(await notice.count()).toBe(0);
  await expect(page.getByRole("button", { name: "Discard" })).toHaveCount(0);
  expect((await stored(page)).play.history).toHaveLength(3);
});

test("a bracket ends on its winner and rough tiers", async ({ page }) => {
  await openBoard(page, boardOf(0, 6));
  await start(page, "Bracket");
  await answer(page, 4);
  await expect(page.getByRole("heading", { name: "Final" })).toBeVisible();
  await expect(page.locator(".duel")).toContainText("Bracket · duel 5 of 5");
  const winner = (await cards(page).first().getAttribute("aria-label"))!.replace(/^Pick /, "");
  await cards(page).first().click();
  await expect(ready(page)).toContainText("6 cards placed from 5 duels");
  await expect(ready(page).locator(".game-ready__winner")).toContainText("Winner");
  await expect(ready(page).locator(".game-ready__winner")).toContainText(winner);
  await expect(ready(page)).toContainText("Rough tiers");
  await expect(ready(page).locator(".tier-preview__card--dashed").first()).toBeVisible();
  await expect(ready(page).getByRole("button", { name: /Refine/ })).toHaveCount(0);
  await expect(ready(page).getByRole("button", { name: "Play again" })).toBeVisible();
});

test("a saved game stands on top of the window with its tiers and the ways on", async ({
  page,
}) => {
  await openBoard(page, boardOf(0));
  await start(page, "Bracket");
  await answer(page, 14);
  await page.getByRole("button", { name: "Quit" }).click();
  await paused(page).getByRole("button", { name: "Continue later" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await play(page).click();
  const card = sheet(page).locator(".play-saved");
  await expect(card).toContainText("Your game · saved today");
  await expect(card.locator(".play-saved__line")).toHaveText("Bracket · round 2 of 5 · 2 of 6");
  await expect(card.locator(".play-saved__counts")).toHaveText(/^So far: S \d+/);
  const tiles = await boxOf(sheet(page).locator(".play-tiles"));
  expect((await boxOf(card)).y).toBeLessThan(tiles.y);
  await expect(sheet(page).getByText("Or a new game")).toBeVisible();

  await sheet(page).getByRole("button", { name: "Put on my list now" }).click();
  await expect(ready(page)).toContainText("cards placed from 14 of 24 duels");
  expect((await stored(page)).play.history).toHaveLength(14);
  await ready(page).getByRole("button", { name: "Play again" }).click();
  await expect(sheet(page).getByRole("button", { name: /^Start over/ })).toHaveCount(1);
  await sheet(page).getByRole("button", { name: "Start over: Bracket" }).click();
  await expect(page.getByRole("heading", { name: "Duel 1 of 24" })).toBeVisible();
});

test("a board of one tier is sorted into S–D, and one Undo takes it all back", async ({ page }) => {
  await openBoard(page, boardOf(40, 40, ["Films"]));
  const before = await placesOf(page);
  const tiers = page.locator(".tier");
  await play(page).click();
  await expect(sheet(page)).toContainText("Fills Films · 100 duels");
  await expect(sheet(page)).toContainText("Play will rearrange all 40 cards.");
  await sheet(page).getByRole("button", { name: "Place into S–D" }).click();
  await expect(sheet(page)).toContainText("Play will rearrange 40 cards into S–D.");
  await expect(sheet(page)).toContainText("Fills S–D · 100 duels");
  // The letters took the button's place: one control for one thing.
  await expect(sheet(page).getByRole("button", { name: "Place into S–D" })).toHaveCount(0);
  await expect(sheet(page).getByRole("button", { name: "Tier S" })).toBeFocused();
  await expect(tiers).toHaveCount(1);
  const begin = sheet(page).getByRole("button", { name: /^Start Smart/ });
  await begin.click();
  await expect(tiers).toHaveCount(6);
  // Closed with nothing answered: they go again.
  await page.getByRole("button", { name: "Quit" }).click();
  await expect(tiers).toHaveCount(1);

  await play(page).click();
  await sheet(page).getByRole("button", { name: "Place into S–D" }).click();
  await begin.click();
  await answer(page, 5);
  // Kept over a reload, with what the game brought.
  await page.reload();
  await expect(tiers).toHaveCount(6);
  await play(page).click();
  await sheet(page).getByRole("button", { name: "Put on my list now" }).click();
  await ready(page).getByRole("button", { name: "See my list" }).click();
  await expect(tiers.nth(5).locator(".tile")).not.toHaveCount(40);
  // On a phone the board is full now, and Undo stands in the folded tray.
  await page.locator(".ranking__undo").click();
  await expect(tiers).toHaveCount(1);
  await expect.poll(() => placesOf(page)).toEqual(before);
  // And the game goes on, into S–D again.
  await play(page).click();
  await sheet(page).getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("heading", { name: "Duel 6 of 100" })).toBeVisible();
  await expect(tiers).toHaveCount(6);
});

test("on a low screen a saved game's window scrolls whole, Start after the tiles", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 664 });
  await openBoard(page, boardOf(12));
  await start(page, "Smart");
  await answer(page, 2);
  await page.goBack();
  await play(page).click();
  const window = page.locator(".play-sheet");
  // The filled button is the card's, in sight; the new game's Start is down the scroll.
  await fits(sheet(page).getByRole("button", { name: "Continue" }), 664);
  const startNew = window.locator(".play-start");
  expect((await boxOf(startNew)).y).toBeGreaterThan(664);
  const last = await boxOf(window.locator(".play-tile").last());
  const warning = await boxOf(window.locator(".play-warning"));
  expect(warning.y).toBeGreaterThanOrEqual(last.y + last.height);
  await startNew.scrollIntoViewIfNeeded();
  await fits(startNew, 664);
});

test("somebody else's list says only one's version changes, at 320 too", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await mockBackend(page);
  await page.goto(`/l/${LIST_ID}`);
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect(sheet(page).locator(".play-warning")).toContainText("Only your version changes.");
  expect(
    await sheet(page).evaluate((el) => {
      const right = el.getBoundingClientRect().right;
      return [...el.querySelectorAll("*")].filter(
        (part) =>
          part.getBoundingClientRect().right > right + 1 &&
          getComputedStyle(part).position !== "absolute",
      ).length;
    }),
  ).toBe(0);
});

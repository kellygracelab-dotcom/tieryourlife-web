import { expect, test, type Page } from "@playwright/test";
import { list, LIST_ID, mockBackend } from "./fixtures";

/*
 * Pick on the list (Designer's brief of 22.12, picture 6): the cards of a game
 * picked on the board itself, one's own or somebody's, with nothing else of
 * the board to press meanwhile.
 */

const UID = "pick-on-list";
const KEY = `tyl:board:${UID}`;

const labels = ["S", "A", "B"];
/** S holds the first four cards, A the next two, B none; the rest are left. */
const placed = (i: number) => (i < 4 ? "S" : i < 6 ? "A" : "Pool");
const boardOf = (count: number, tierOf: (i: number) => string = placed) => ({
  uid: UID,
  title: "Local pick fixture",
  tiers: [...labels, "Pool"].map((label, i) => ({
    uid: label,
    label,
    isPool: label === "Pool",
    position: i,
  })),
  items: Array.from({ length: count }, (_, i) => ({
    uid: `c${i}`,
    title: `Card ${i}`,
    imageUrl: null,
    tierUid: tierOf(i),
    position: i,
    deletedAt: null as number | null,
  })),
});

/** Every request answered here: the fixtures' own, and nothing else leaves the machine. */
async function only(page: Page, baseURL: string | undefined) {
  const origin = new URL(baseURL ?? "http://127.0.0.1").origin;
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin === origin && !/^\/(api|lists)\//.test(url.pathname)) return route.fallback();
    return route.abort();
  });
  await mockBackend(page);
}

async function openOwn(page: Page, baseURL: string | undefined, board = boardOf(9)) {
  await only(page, baseURL);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addInitScript(
    ({ key, value }) => {
      if (localStorage.getItem(key) === null) localStorage.setItem(key, value);
    },
    { key: KEY, value: JSON.stringify(board) },
  );
  // By way of Your lists: Back has a page of the site to go to, and must not.
  await page.route("**/lists/sections", (route) => route.fulfill({ json: { sections: [] } }));
  await page.goto("/b");
  await page
    .getByRole("link", { name: new RegExp(board.title) })
    .first()
    .click();
  await expect(page.getByRole("heading", { name: board.title })).toBeVisible();
}

const play = (page: Page) => page.getByRole("button", { name: "Play", exact: true });
const picking = (page: Page) => page.getByRole("dialog", { name: "Pick cards to play" });
const card = (page: Page, n: number) =>
  picking(page).getByRole("button", { name: `Card ${n}`, exact: true });
const letter = (page: Page, name: RegExp) => picking(page).getByRole("button", { name });
const start = (page: Page) => picking(page).locator(".pick__play");
const hint = (page: Page) => picking(page).locator(".pick__hint");
const picked = (page: Page) =>
  picking(page)
    .locator('[data-card][aria-pressed="true"]')
    .evaluateAll((els) => els.map((el) => el.getAttribute("aria-label")));

async function toThePicking(page: Page) {
  await play(page).click();
  await page.getByRole("button", { name: /Choose cards/ }).click();
  await page.getByRole("button", { name: "Pick on the list" }).click();
  await expect(picking(page)).toBeVisible();
  // The window is gone: there is the board alone.
  await expect(page.getByRole("dialog")).toHaveCount(1);
}

const arrangement = (page: Page) =>
  page.evaluate((key) => {
    const kept = JSON.parse(localStorage.getItem(key)!) as {
      items: { uid: string; tierUid: string; position: number }[];
    };
    return kept.items.map((item) => `${item.uid} ${item.tierUid} ${item.position}`);
  }, KEY);

test("picks cards, a tier and Cards left on one's own board, and plays just those", async ({
  page,
  baseURL,
}) => {
  await openOwn(page, baseURL);
  await toThePicking(page);
  await expect(picking(page).getByRole("status")).toHaveText("0 selected");
  await expect(hint(page)).toHaveText(/^(Tap|Click) cards, or a tier’s letter for all of it/);

  // The letter takes its tier; one card of it let go, and it completes it again; whole, it lets go.
  const s = letter(page, /^Tier S · 4 cards$/);
  await s.click();
  await expect(s).toHaveAttribute("aria-pressed", "true");
  await card(page, 1).click();
  await expect(s).toHaveAttribute("aria-pressed", "mixed");
  await s.click();
  expect(await picked(page)).toEqual(["Card 0", "Card 1", "Card 2", "Card 3"]);
  await s.click();
  expect(await picked(page)).toEqual([]);

  const left = picking(page).getByRole("region", { name: "Cards left" });
  await left.getByRole("button", { name: "Select all 3" }).click();
  expect(await picked(page)).toEqual(["Card 6", "Card 7", "Card 8"]);
  await left.getByRole("button", { name: "Clear selection" }).click();

  for (const n of [0, 4, 7]) await card(page, n).click();
  await start(page).click();
  await expect(page.locator(".play-cards")).toHaveText(/^3 chosen cards/);
  await page.locator("label.play-tile").filter({ hasText: "Bracket" }).click();
  await page.getByRole("button", { name: /^Start/ }).click();
  await page
    .getByRole("button", { name: /^Pick / })
    .first()
    .click();
  // Kept as it always was: the three cards of the whole board.
  await expect
    .poll(() =>
      page.evaluate((key) => {
        const game = (JSON.parse(localStorage.getItem(key)!) as { play?: { ids?: string[] } }).play;
        return [...(game?.ids ?? [])].sort();
      }, KEY),
    )
    .toEqual(["c0", "c4", "c7"]);
});

test("asks for three cards, and names their number everywhere", async ({ page, baseURL }) => {
  await openOwn(page, baseURL);
  await toThePicking(page);
  await expect(start(page)).toBeDisabled();
  for (const n of [0, 4]) {
    await card(page, n).click();
    await expect(hint(page)).toHaveText("Pick at least 3 cards.");
    await expect(start(page)).toBeDisabled();
  }
  await card(page, 5).click();
  await expect(hint(page)).toHaveText(/letter for all of it/);
  await expect(start(page)).toHaveText("Play 3 cards");
  await expect(start(page)).toBeEnabled();
});

test("keeps the choice for the next look; ✕ and Back leave with nothing changed", async ({
  page,
  baseURL,
}) => {
  await openOwn(page, baseURL);
  const before = await arrangement(page);
  await toThePicking(page);
  for (const n of [0, 4, 7]) await card(page, n).click();
  await start(page).click();
  await expect(page.locator(".play-cards")).toHaveText(/^3 chosen cards/);
  await page.getByRole("button", { name: /3 chosen cards/ }).click();
  await page.getByRole("button", { name: "Pick on the list" }).click();
  expect(await picked(page)).toEqual(["Card 0", "Card 4", "Card 7"]);

  // Back leaves the picking, not the page.
  await card(page, 1).click();
  await page.goBack();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(new URL(page.url()).pathname).toBe(`/b/${UID}`);
  await expect(play(page)).toBeFocused();

  await play(page).click();
  await expect(page.locator(".play-cards")).toHaveText(/^3 chosen cards/);
  await page.getByRole("button", { name: /3 chosen cards/ }).click();
  await page.getByRole("button", { name: "Pick on the list" }).click();
  await picking(page).getByRole("button", { name: "Close" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(play(page)).toBeFocused();
  expect(await arrangement(page)).toEqual(before);
});

test("by the keyboard alone: letters, cards, arrows, and Escape", async ({
  page,
  baseURL,
  hasTouch,
}) => {
  test.skip(hasTouch, "a keyboard's way");
  await openOwn(page, baseURL);
  const before = await arrangement(page);
  await toThePicking(page);
  const s = letter(page, /^Tier S/);
  await page.keyboard.press("Tab");
  await expect(picking(page).getByRole("button", { name: "Close" })).toBeFocused();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(s).toBeFocused();
  await expect(s).toHaveCSS("outline-style", "solid");
  await page.keyboard.press("Enter");
  await expect(s).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Tab");
  await expect(card(page, 0)).toBeFocused();
  await expect(card(page, 0)).toHaveCSS("outline-style", "solid");
  await page.keyboard.press("Space");
  await expect(card(page, 0)).toHaveAttribute("aria-pressed", "false");
  await page.keyboard.press("ArrowRight");
  await expect(card(page, 1)).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(card(page, 5)).toBeFocused();
  await page.keyboard.press("ArrowDown");
  // On to Cards left under the tiers.
  await expect(picking(page).locator(".pick__pool [data-card]:focus")).toHaveCount(1);
  // A tier's number, and the board's other keys, place nothing here.
  for (const key of ["1", "2", "Delete", "z"]) await page.keyboard.press(key);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(play(page)).toBeFocused();
  expect(await arrangement(page)).toEqual(before);
});

test("Shift picks the run from the card pressed last", async ({ page, baseURL, hasTouch }) => {
  test.skip(hasTouch, "a mouse's way");
  await openOwn(page, baseURL);
  await toThePicking(page);
  await expect(hint(page)).toHaveText(/Shift-click/);
  await card(page, 2).click();
  await card(page, 7).click({ modifiers: ["Shift"] });
  expect(await picked(page)).toEqual([2, 3, 4, 5, 6, 7].map((n) => `Card ${n}`));
  await expect(start(page)).toHaveText("Play 6 cards");
});

test("nothing of the board moves or opens while cards are picked", async ({ page, baseURL }) => {
  await openOwn(page, baseURL);
  const before = await arrangement(page);
  await toThePicking(page);
  // A drag of a card, and of a tier by its letter, to another tier.
  const to = (await letter(page, /^Tier A/).boundingBox())!;
  for (const held of [card(page, 0), letter(page, /^Tier S/)]) {
    const from = (await held.boundingBox())!;
    await page.mouse.move(from.x + 15, from.y + 15);
    await page.mouse.down();
    await page.mouse.move(to.x + 90, to.y + 40, { steps: 6 });
    await page.mouse.up();
  }
  // No menu by the other button, and nothing of the board's own to press.
  await card(page, 1).click({ button: "right" });
  await expect(page.getByRole("menu")).toHaveCount(0);
  for (const name of ["One by one", "Undo", "Publish"])
    await expect(picking(page).getByRole("button", { name })).toHaveCount(0);
  await expect(picking(page).getByRole("textbox")).toHaveCount(0);
  // What the picking covers is under it.
  const covered = await page
    .locator(".ranking .tile")
    .first()
    .evaluate((el) => {
      const { left, top, width, height } = el.getBoundingClientRect();
      return (
        document.elementFromPoint(left + width / 2, top + height / 2)?.closest(".pick") !== null
      );
    });
  expect(covered).toBe(true);
  await picking(page).getByRole("button", { name: "Close" }).click();
  expect(await arrangement(page)).toEqual(before);
});

test("a card in the trash is not there to pick", async ({ page, baseURL }) => {
  const board = boardOf(9);
  board.items[1]!.deletedAt = Date.now();
  board.items[8]!.deletedAt = Date.now();
  await openOwn(page, baseURL, board);
  await toThePicking(page);
  await expect(picking(page).locator("[data-card]")).toHaveCount(7);
  await expect(card(page, 1)).toHaveCount(0);
  await picking(page).getByRole("button", { name: "Select all", exact: true }).click();
  await expect(start(page)).toHaveText("Play 7 cards");
});

test("Cards left alone are named as theirs", async ({ page, baseURL }) => {
  await openOwn(page, baseURL);
  await toThePicking(page);
  await picking(page).getByRole("button", { name: "Select all 3" }).click();
  await start(page).click();
  await expect(page.locator(".play-cards")).toHaveText(/^3 cards from Cards left/);
});

test("picks on somebody else's list, the bars in reach as it scrolls", async ({
  page,
  baseURL,
}) => {
  await only(page, baseURL);
  const items = Array.from({ length: 60 }, (_, i) => ({
    title: `Card ${i}`,
    imageUrl: null,
    tierIndex: i < 20 ? 0 : i < 40 ? 1 : null,
  }));
  await page.route(`**/lists/${LIST_ID}`, (route) =>
    route.fulfill({ json: { ...list, itemCount: 60, items } }),
  );
  await page.goto(`/l/${LIST_ID}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(list.title);
  await toThePicking(page);
  await letter(page, /^S · Masterpiece · 20 cards$/).click();
  await card(page, 45).click();
  await expect(start(page)).toHaveText("Play 21 cards");
  // The bar and the foot stay as the tiers scroll between them.
  await card(page, 39).scrollIntoViewIfNeeded();
  await expect(picking(page).getByRole("button", { name: "Close" })).toBeInViewport({ ratio: 1 });
  await expect(start(page)).toBeInViewport({ ratio: 1 });
  await start(page).click();
  await expect(page.locator(".play-cards")).toHaveText(/^21 chosen cards/);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  // Still the author's: nothing was begun by picking.
  await expect(page.getByRole("tablist")).toHaveCount(0);
});

for (const [count, budget] of [
  [265, 400],
  [2000, 1500],
] as const) {
  test(`stays quick on ${count} cards`, async ({ page, baseURL }) => {
    await openOwn(
      page,
      baseURL,
      boardOf(count, (i) => (i < count * 0.6 ? labels[i % 3]! : "Pool")),
    );
    await toThePicking(page);
    await expect(picking(page).locator("[data-card]")).toHaveCount(count);
    /** From the press to the frame that shows it. */
    const pressed = (selector: string) =>
      page.evaluate(async (one) => {
        const from = performance.now();
        document.querySelector<HTMLElement>(one)!.click();
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
        return performance.now() - from;
      }, selector);
    const one = await pressed('.pick [data-card="c0"]');
    const all = await pressed(".pick__all");
    test.info().annotations.push({ type: "ms", description: `card ${one}, all ${all}` });
    expect(one).toBeLessThan(budget);
    await expect(start(page)).toHaveText(`Play ${count.toLocaleString("en")} cards`);
    await start(page).click();
    await expect(page.locator(".play-cards")).toHaveText(
      new RegExp(`^All ${count.toLocaleString("en")} cards`),
    );
  });
}

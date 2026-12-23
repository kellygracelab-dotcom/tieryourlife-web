import { expect, test, type Page } from "@playwright/test";
import { list, LIST_ID, mockBackend } from "./fixtures";
import { signIn, type Account } from "./signedIn";

/*
 * "Place into" in the Play window: the letters choose the tiers a game fills
 * (Designer's brief of 22.12, Proxy #272), and what the site sends of it.
 */

const UID = "into-row";
const TITLE = "Films to place";
const CARDS = ["Alien", "Brazil", "Cabaret", "Dune", "Eraserhead", "Fargo", "Gravity", "Heat"];
const FIVE = ["S", "A", "B", "C", "D"];
const POOL = "t-pool";

/** A board in the account: the first two cards stand in S and C, the rest in Cards left. */
const boards = (labels: readonly string[] = FIVE) =>
  new Map([
    [
      UID,
      {
        uid: UID,
        revision: 3,
        title: TITLE,
        deleted: false,
        body: {
          title: TITLE,
          displayMode: "WRAP",
          category: null,
          coverImageUrl: null,
          coverImageUrls: [],
          authorName: null,
          publishedId: null,
          deletedAt: null,
          play: null,
          tiers: [...labels, "Unranked"].map((label, position) => ({
            uid: position === labels.length ? POOL : `t-${position}`,
            position,
            label,
            caption: null,
            colorLight: "#b03a32",
            colorDark: "#f1948c",
            isPool: position === labels.length,
          })),
          items: CARDS.map((title, i) => ({
            uid: `c${i}`,
            pictureId: null,
            tierUid: i === 0 ? "t-0" : i === 1 ? "t-3" : POOL,
            position: i,
            title,
            imageUrl: null,
            source: "USER",
            deletedAt: null,
          })),
        },
      },
    ],
  ]);

const keptPlay = (account: Account) =>
  account.boards.get(UID)?.body.play as Record<string, unknown> | null;

async function openBoard(page: Page) {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/b");
  await page
    .getByRole("link", { name: new RegExp(TITLE) })
    .first()
    .click();
  await expect(page.getByRole("heading", { name: TITLE })).toBeVisible();
}

const play = (page: Page) => page.locator(".play-button");
const sheet = (page: Page) => page.locator(".play-sheet");
const letter = (page: Page, label: string) =>
  sheet(page).getByRole("button", { name: `Tier ${label}`, exact: true });
const rest = (page: Page) => sheet(page).getByRole("switch");
const start = (page: Page) => page.locator(".play-start");
const chosen = async (page: Page) => {
  await expect(sheet(page).locator(".play-into__letter").first()).toBeVisible();
  return sheet(page).locator('.play-into__letter[aria-pressed="true"]').allTextContents();
};
const heading = (page: Page) => page.getByRole("heading", { name: /^(Duel|Last duel)/ });

/** One duel answered; whether another is asked. */
async function answer(page: Page): Promise<boolean> {
  const picks = page.locator(".duel").getByRole("button", { name: /^Pick / });
  await expect(picks).toHaveCount(2);
  const asked = async () => (await heading(page).allTextContents()).join();
  const before = await asked();
  await picks.first().click();
  await expect.poll(asked).not.toBe(before);
  return (await asked()) !== "";
}

async function toTheEnd(page: Page) {
  const ready = page.getByRole("dialog", { name: "Your ranking is ready" });
  await expect(heading(page)).toBeVisible();
  for (let i = 0; i < 60 && (await answer(page)); i++);
  await expect(ready).toBeVisible();
  const said = await ready.locator(".tier-preview__note").allTextContents();
  await ready.getByRole("button", { name: "See my list" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  return said.join(" ");
}

const namesIn = (page: Page, of: string) =>
  page.locator(of).evaluateAll((all) => all.map((one) => one.getAttribute("aria-label")));
const rows = async (page: Page, tiers: number) => [
  ...(await Promise.all(
    Array.from({ length: tiers }, (_, i) => namesIn(page, `.board > .tier >> nth=${i} >> .tile`)),
  )),
  (await namesIn(page, ".pool__items .tile")).sort(),
];

test("S to B with the rest left: sent with the game, played into them, and one Undo puts all back", async ({
  page,
}) => {
  const account = await signIn(page, { boards: boards() });
  await openBoard(page);
  const before = await rows(page, 5);
  await play(page).click();
  expect(await chosen(page)).toEqual(FIVE);
  await expect(rest(page)).toHaveCount(0);
  await expect(sheet(page)).toContainText("Fills every tier · 20 duels, never more");

  await letter(page, "B").click();
  expect(await chosen(page)).toEqual(["S", "A", "B"]);
  await expect(sheet(page)).toContainText("S to B · 3 tiers. Tap a letter to move the edge.");
  await expect(sheet(page)).toContainText("Fills S, A and B · 20 duels");
  await expect(sheet(page)).toContainText("Play will rearrange 8 cards into S, A and B.");
  await expect(rest(page)).toBeChecked();
  await start(page).click();
  for (let i = 0; i < 6; i++) await answer(page);
  await expect.poll(() => keptPlay(account)?.history, { timeout: 15_000 }).toHaveLength(6);
  expect(keptPlay(account)).toMatchObject({
    kind: "smart",
    count: 8,
    tiers: 4,
    into: ["t-0", "t-1", "t-2"],
    leaveRest: true,
  });

  // The window that opens again shows the game's own letters, and Start over keeps them.
  await page.getByRole("button", { name: "Quit" }).click();
  // What Cards left would hold: the same number here and on the saved game.
  const notes = await page
    .getByRole("dialog", { name: "Paused" })
    .locator(".tier-preview__note")
    .allTextContents();
  const left = /(\d+) cards? stays? in Cards left/.exec(notes.join(" "))?.[1];
  await page.getByRole("button", { name: "Continue later" }).click();
  await play(page).click();
  await expect(sheet(page).locator(".play-saved__counts")).toHaveText(
    left === undefined ? /^So far: (?!.*Cards left)/ : new RegExp(`· Cards left ${left}$`),
  );
  expect(await chosen(page)).toEqual(["S", "A", "B"]);
  await expect(rest(page)).toBeChecked();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  const said = await toTheEnd(page);
  const after = await rows(page, 5);
  expect(after.slice(3, 5)).toEqual([[], []]);
  expect(after[5]!.length).toBeGreaterThan(0);
  expect(said).toMatch(new RegExp(`${after[5]!.length} cards? stays? in Cards left`));
  expect(after.flat().sort()).toEqual(CARDS);

  await page.getByRole("button", { name: "Undo", exact: true }).first().click();
  await expect.poll(() => rows(page, 5)).toEqual(before);
});

test("Paused, the saved game and the end say the number Cards left then has", async ({ page }) => {
  await signIn(page, { boards: boards() });
  await openBoard(page);
  await play(page).click();
  await letter(page, "B").click();
  await start(page).click();
  // Part way, with cards not met yet: on the app they were missed in the count (QA, 23.12).
  for (let i = 0; i < 2; i++) await answer(page);
  const number = (words: string) => Number(/(\d+) cards? stays? in Cards left/.exec(words)?.[1]);
  const notes = (name: string) =>
    page.getByRole("dialog", { name }).locator(".tier-preview__note").allTextContents();
  await page.getByRole("button", { name: "Quit" }).click();
  const paused = number((await notes("Paused")).join(" "));
  await page.getByRole("button", { name: "Continue later" }).click();
  await play(page).click();
  await expect(sheet(page).locator(".play-saved__counts")).toHaveText(
    new RegExp(`· Cards left ${paused}$`),
  );
  await page.getByRole("button", { name: "Put on my list now" }).click();
  await expect(page.getByRole("dialog", { name: "Your ranking is ready" })).toBeVisible();
  expect(number((await notes("Your ranking is ready")).join(" "))).toBe(paused);
  await page.getByRole("button", { name: "See my list" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const pool = (await rows(page, 5))[5]!;
  expect(pool).toHaveLength(paused);
  // Of eight cards two duels met four at most, and one of those not met stands in a tier.
  expect(paused).toBeGreaterThanOrEqual(3);
});

test("six cards picked on the list go into S to B: the letters and the switch wait for them", async ({
  page,
}) => {
  const account = await signIn(page, { boards: boards() });
  await openBoard(page);
  const before = await rows(page, 5);
  await play(page).click();
  await letter(page, "B").click();
  await expect(rest(page)).toBeChecked();

  await page.getByRole("button", { name: /Choose cards/ }).click();
  await page.getByRole("button", { name: "Pick on the list" }).click();
  const picking = page.getByRole("dialog", { name: "Pick cards to play" });
  for (const name of CARDS.slice(0, 6))
    await picking.getByRole("button", { name, exact: true }).click();
  await picking.locator(".pick__play").click();

  await expect(page.locator(".play-cards")).toHaveText(/^6 chosen cards/);
  expect(await chosen(page)).toEqual(["S", "A", "B"]);
  await expect(rest(page)).toBeChecked();
  await expect(sheet(page)).toContainText("Play will rearrange 6 cards into S, A and B.");
  await start(page).click();
  await answer(page);
  await expect.poll(() => keptPlay(account)?.history, { timeout: 15_000 }).toHaveLength(1);
  expect(keptPlay(account)).toMatchObject({
    count: 6,
    tiers: 4,
    into: ["t-0", "t-1", "t-2"],
    leaveRest: true,
  });
  await toTheEnd(page);
  const after = await rows(page, 5);
  // The two not picked wait where they were, with those that did not make B.
  expect(after.slice(3, 5)).toEqual([[], []]);
  expect(after[5]).toEqual(expect.arrayContaining(CARDS.slice(6)));
  expect(after.flat().sort()).toEqual(CARDS);
  await page.getByRole("button", { name: "Undo", exact: true }).first().click();
  await expect.poll(() => rows(page, 5)).toEqual(before);
});

test("one tier leaves the rest by itself, and takes every card when asked to", async ({ page }) => {
  const account = await signIn(page, { boards: boards() });
  await openBoard(page);
  await play(page).click();
  // An edge pressed is that tier alone.
  await letter(page, "S").click();
  expect(await chosen(page)).toEqual(["S"]);
  await expect(sheet(page)).toContainText("Only S. Tap a letter to move the edge.");
  await expect(rest(page)).toBeChecked();
  await expect(sheet(page)).toContainText("Play will rearrange 8 cards into S.");
  await rest(page).uncheck();
  await start(page).click();
  await answer(page);
  await expect.poll(() => keptPlay(account)?.history, { timeout: 15_000 }).toHaveLength(1);
  const sent = keptPlay(account)!;
  expect(sent.into).toEqual(["t-0"]);
  expect(sent.tiers).toBe(8);
  expect(sent).not.toHaveProperty("leaveRest");
  expect(sent).not.toHaveProperty("keepTier");
  while (await answer(page));
  await page.getByRole("button", { name: "See my list" }).click();
  const after = await rows(page, 5);
  expect([...after[0]!].sort()).toEqual(CARDS);
  expect(after.slice(1).flat()).toEqual([]);
});

test("with every tier chosen the game goes up as it did before the letters", async ({ page }) => {
  const account = await signIn(page, { boards: boards() });
  await openBoard(page);
  await play(page).click();
  // Away and back: the same as never touched.
  await letter(page, "B").click();
  await letter(page, "D").click();
  expect(await chosen(page)).toEqual(FIVE);
  await start(page).click();
  await answer(page);
  await expect.poll(() => keptPlay(account)?.history, { timeout: 15_000 }).toHaveLength(1);
  expect(Object.keys(keptPlay(account)!).sort()).toEqual(
    ["count", "history", "ids", "kind", "refine", "round", "seed", "startedAt", "tiers"].sort(),
  );
  expect(keptPlay(account)!.tiers).toBe(5);
});

test("the letters and the switch work from the keyboard, the focus where it was", async ({
  page,
}) => {
  await signIn(page, { boards: boards() });
  await openBoard(page);
  await play(page).click();
  const row = sheet(page).getByRole("group", { name: "Place into" });
  await expect(row).toHaveAccessibleDescription(/^S to D · 5 tiers/);
  // The window puts the focus on its first control once more a moment after
  // it opens in a development build (StrictMode runs its effects twice).
  await page.waitForTimeout(200);
  await letter(page, "C").focus();
  await page.keyboard.press("Enter");
  await expect(letter(page, "C")).toBeFocused();
  expect(await chosen(page)).toEqual(["S", "A", "B", "C"]);
  await expect(letter(page, "D")).toHaveAttribute("aria-pressed", "false");
  await expect(row).toHaveAccessibleDescription(/^S to C · 4 tiers/);
  await page.keyboard.press("Space");
  expect(await chosen(page)).toEqual(["C"]);
  await expect(letter(page, "C")).toBeFocused();
  await expect(rest(page)).toBeChecked();
  await rest(page).focus();
  await page.keyboard.press("Space");
  await expect(rest(page)).not.toBeChecked();
  await expect(rest(page)).toHaveAccessibleName("Cards that don’t make C stay in Cards left");
});

test("on somebody else's list the letters are its tiers, and only this version changes", async ({
  page,
}) => {
  await mockBackend(page);
  const items = CARDS.map((title, i) => ({ title, imageUrl: null, tierIndex: i % 3 }));
  const tiers = ["S", "A", "B"].map((label) => ({ ...list.tiers[0]!, label, caption: null }));
  await page.route(`**/lists/${LIST_ID}`, (route) =>
    route.fulfill({ json: { ...list, tiers, items, itemCount: items.length } }),
  );
  await page.route(`**/lists/${LIST_ID}/rankings*`, (route) =>
    route.fulfill({ json: { rankings: [], total: 0 } }),
  );
  await page.route("**/lists/stats", (route) => route.fulfill({ status: 204 }));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`/l/${LIST_ID}`);
  await expect(page.locator(".ranking .tile")).toHaveCount(CARDS.length);
  const before = await rows(page, 3);
  await play(page).click();
  expect(await chosen(page)).toEqual(["S", "A", "B"]);
  await letter(page, "A").click();
  await expect(rest(page)).toBeChecked();
  await expect(sheet(page)).toContainText("Only your version changes.");
  await start(page).click();
  await answer(page);
  // Such a game lives as long as the visit does, its letters with it.
  await page.getByRole("button", { name: "Quit" }).click();
  await page.getByRole("button", { name: "Continue later" }).click();
  await play(page).click();
  expect(await chosen(page)).toEqual(["S", "A"]);
  await expect(rest(page)).toBeChecked();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await toTheEnd(page);
  const after = await rows(page, 3);
  expect(after[2]).toEqual([]);
  expect(after[3]!.length).toBeGreaterThan(0);
  expect(after.flat().sort()).toEqual(CARDS);
  await page.getByRole("button", { name: "Undo", exact: true }).first().click();
  await expect.poll(() => rows(page, 3)).toEqual(before);
});

test("twelve tiers and a long name stay one row, scrolled inside the window", async ({ page }) => {
  const labels = ["Masterpieces of all time", ..."ABCDEFGHIJ", "Never again, not even once"];
  await signIn(page, { boards: boards(labels) });
  await page.setViewportSize({ width: 320, height: 640 });
  await openBoard(page);
  await play(page).click();
  const row = sheet(page).locator(".play-into__row");
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 640 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    const box = (await row.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    expect(box.height).toBeLessThan(80);
    // The window itself never moves sideways.
    expect(
      await sheet(page)
        .locator(".play-sheet__scroll")
        .evaluate((el) => el.scrollWidth - el.clientWidth),
    ).toBeLessThanOrEqual(0);
  }
  await letter(page, labels.at(-1)!).click();
  expect(await chosen(page)).toEqual([labels.at(-1)]);
  await expect(letter(page, labels.at(-1)!)).toBeInViewport({ ratio: 0.9 });
  // Opened again after a game into it, the letter is in sight along the row.
  await start(page).click();
  await answer(page);
  await page.getByRole("button", { name: "Quit" }).click();
  await page.getByRole("button", { name: "Continue later" }).click();
  await play(page).click();
  await expect(letter(page, labels.at(-1)!)).toBeInViewport({ ratio: 0.9 });
});

test.describe("in Arabic", () => {
  test.use({ locale: "ar" });

  test("the row runs from the right, S first", async ({ page }) => {
    await signIn(page, { boards: boards() });
    await openBoard(page);
    await play(page).click();
    const letters = sheet(page).locator(".play-into__letter");
    await letters.nth(2).click();
    expect(await chosen(page)).toEqual(["S", "A", "B"]);
    const spots = await letters.evaluateAll((all) =>
      all.map((one) => one.getBoundingClientRect().x),
    );
    expect(spots).toEqual([...spots].sort((a, b) => b - a));
    const [label, row] = await Promise.all(
      [".play-into__label", ".play-into__row"].map((part) =>
        sheet(page).locator(part).boundingBox(),
      ),
    );
    // The words come first from the right: beside the letters in the wide window, above them otherwise.
    if (page.viewportSize()!.width >= 600)
      expect(label!.x).toBeGreaterThanOrEqual(row!.x + row!.width);
    else expect(Math.abs(label!.x + label!.width - (row!.x + row!.width))).toBeLessThanOrEqual(5);
  });
});

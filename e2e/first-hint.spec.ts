import { expect, test, type Page } from "@playwright/test";
import { list, LIST_ID, mockBackend, nameNewList, openPoolSearch, saveVisit } from "./fixtures";

/*
 * The card the "Start here" tip rings is the board's pick while the tip is up
 * (UX review 23.12, 15): the tier pressed takes it, by its letter or by its
 * key. Closed, the tip leaves nothing picked and a letter opens its tier.
 */

// A browser that has never been here: the tips the other smokes keep away.
test.use({ storageState: { cookies: [], origins: [] } });

const NAMES = [
  "Ex Machina",
  "The Witch",
  "Climax",
  "Room",
  "Moonlight",
  "Lamb",
  "Pearl",
  "Maxxxine",
];

/** Every answer from here: the site's sections and its counters are not what this checks. */
async function mocked(page: Page) {
  await mockBackend(page);
  await page.route("**/lists/lists/sections*", (route) =>
    route.fulfill({ json: { sections: [] } }),
  );
  await page.route("**/lists/lists/stats", (route) => route.fulfill({ status: 204 }));
}

/** Somebody's list with nothing placed: a newcomer's board from the start. */
async function openUnranked(page: Page) {
  await mocked(page);
  await page.route(`**/lists/${LIST_ID}`, (route) =>
    route.fulfill({
      json: {
        ...list,
        itemCount: NAMES.length,
        items: NAMES.map((title) => ({ title, imageUrl: null, tierIndex: null })),
      },
    }),
  );
  await page.goto(`/l/${LIST_ID}`);
  await expect(page.locator(".tip")).toContainText("Start here:", { timeout: 15_000 });
}

const card = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const inTier = (page: Page, tier: string, name: string) =>
  page.getByRole("list", { name: tier, exact: true }).getByRole("button", { name, exact: true });
/** The middle of a tier's letter, pressed as a person does: whatever stands there takes it. */
async function pressLetter(page: Page, tier: number, touch: boolean) {
  const box = (await page
    .locator(".board > .tier")
    .nth(tier)
    .locator(".tier__band")
    .boundingBox())!;
  const at = [box.x + box.width / 2, box.y + box.height / 2] as const;
  if (touch) await page.touchscreen.tap(...at);
  else await page.mouse.click(...at);
}

test("the ringed card is picked: a press on a tier's letter places it there, and the next tip comes", async ({
  page,
  hasTouch,
}) => {
  await openUnranked(page);
  const first = card(page, "Ex Machina");
  await expect(first).toHaveClass(/tip-ring/);
  await expect(first).toHaveAttribute("aria-pressed", "true");
  await expect(first).not.toHaveClass(/tile--selected/);
  // Picked by the tip alone: no step to undo, no version of one's own, no focus taken, no scroll.
  await expect(page.getByRole("tab", { name: "Yours · Unsaved" })).toHaveCount(0);
  await expect(page.locator(".ranking__seed-hint")).toHaveCount(0);
  expect(
    await page.evaluate(() => [window.scrollY, document.activeElement?.closest(".tile")]),
  ).toEqual([0, null]);

  await pressLetter(page, 0, hasTouch);
  await expect(inTier(page, "S", "Ex Machina")).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator(".tip-ring[data-tip='place']")).toHaveCount(0);
  await expect(card(page, "The Witch")).toHaveAttribute("aria-pressed", "true");
  // Then the tips go on as they do: Play's comes after the first card.
  await expect(page.locator(".tip")).toHaveAttribute("data-tip-for", "play");

  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(inTier(page, "S", "Ex Machina")).toHaveCount(0);
  await expect(card(page, "Ex Machina")).toHaveAttribute("aria-pressed", "true");
});

test("a press on the row beside the letter places it too", async ({ page, hasTouch }) => {
  await openUnranked(page);
  const row = page.getByRole("list", { name: "A", exact: true });
  if (hasTouch) await row.tap();
  else await row.click();
  await expect(inTier(page, "A", "Ex Machina")).toBeVisible();
});

test("a tier's number key places it, and does not while a name is typed", async ({
  page,
  hasTouch,
}) => {
  test.skip(hasTouch, "the keys are a computer's");
  await openUnranked(page);
  await expect(page.locator(".tip")).toContainText("press 1–2");
  await expect(card(page, "Ex Machina")).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("2");
  await expect(inTier(page, "A", "Ex Machina")).toBeVisible();

  await page.evaluate(() => localStorage.clear());
  await openUnranked(page);
  // Reached without a press, which would close the tip.
  const field = page.getByRole("textbox", { name: "Add a card" });
  await field.focus();
  await page.keyboard.press("2");
  await expect(field).toHaveValue("2");
  await expect(inTier(page, "A", "Ex Machina")).toHaveCount(0);
  // The tip gives way to the answers, and the card goes with it.
  await expect(page.locator(".tip")).toHaveCount(0);
  await expect(card(page, "Ex Machina")).toHaveAttribute("aria-pressed", "false");
});

for (const away of ["Got it", "No more tips"]) {
  test(`${away} lets the card go: a letter opens its tier, as ever`, async ({ page, hasTouch }) => {
    await openUnranked(page);
    await page.locator(".tip").getByRole("button", { name: away }).click();
    await expect(page.locator(".tip")).toHaveCount(0);
    await expect(card(page, "Ex Machina")).toHaveAttribute("aria-pressed", "false");
    if (!hasTouch) {
      await page.keyboard.press("1");
      await expect(inTier(page, "S", "Ex Machina")).toHaveCount(0);
    }
    await pressLetter(page, 0, hasTouch);
    await expect(page.getByRole("dialog", { name: "Edit tier" })).toBeVisible();
    await expect(inTier(page, "S", "Ex Machina")).toHaveCount(0);
  });
}

test("another card pressed takes the pick, and the tier takes that one", async ({
  page,
  hasTouch,
}) => {
  await openUnranked(page);
  const other = card(page, "The Witch");
  if (hasTouch) await other.tap();
  else await other.click();
  await expect(page.locator(".tip")).toHaveCount(0);
  await expect(other).toHaveAttribute("aria-pressed", "true");
  await expect(card(page, "Ex Machina")).toHaveAttribute("aria-pressed", "false");
  await page.getByRole("button", { name: "Place The Witch in S · Masterpiece" }).click();
  await expect(inTier(page, "S", "The Witch")).toBeVisible();
  await expect(inTier(page, "S", "Ex Machina")).toHaveCount(0);
});

test("the ringed card can be dragged, and Play opens over the board with nothing placed", async ({
  page,
  hasTouch,
}) => {
  test.skip(hasTouch, "a mouse's drag");
  await openUnranked(page);
  const from = (await card(page, "Ex Machina").boundingBox())!;
  const to = (await page.getByRole("list", { name: "A", exact: true }).boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + 60, to.y + to.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect(inTier(page, "A", "Ex Machina")).toBeVisible();
  // A drag picks nothing, as ever.
  await expect(page.locator(".pool .tile[aria-pressed='true']")).toHaveCount(0);

  // The card placed waits for the next visit (item 13): the list is as nobody touched it again.
  await page.evaluate(() => localStorage.clear());
  await openUnranked(page);
  await page.locator(".play-button").click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("1");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator(".tier .tile")).toHaveCount(0);
  await expect(card(page, "Ex Machina")).toHaveAttribute("aria-pressed", "false");
});

test("on one's own list the letter takes the ringed card and the next ones, then is the tier's", async ({
  page,
  hasTouch,
}) => {
  await mocked(page);
  await page.goto("/b/new");
  // The address becomes the new list's own; a reload in the middle of that is refused by WebKit.
  await page.waitForURL(/\/b\/(?!new)[^/]+/);
  await page.evaluate(() => localStorage.setItem("tyl.tips", '{"off":true,"seen":[]}'));
  await page.reload();
  await nameNewList(page, "Cheeses");
  await openPoolSearch(page);
  for (const name of ["Comté", "Gouda", "Brie"]) {
    const field = page.getByRole("textbox", { name: "Add a card" });
    await field.fill(name);
    await field.press("Enter");
    await expect(field).toHaveValue("");
  }
  const done = page.locator(".add-sheet__done:visible");
  if (await done.count()) await done.click();
  await page.evaluate(() => localStorage.removeItem("tyl.tips"));
  await page.reload();
  await expect(page.locator(".tip")).toContainText("Start here:", { timeout: 15_000 });
  const ringed = page.locator(".tip-ring");
  await expect(ringed).toHaveAttribute("aria-pressed", "true");
  const name = (await ringed.getAttribute("aria-label"))!;
  await expect(page.getByRole("button", { name: "Undo", exact: true })).toBeDisabled();

  await pressLetter(page, 0, hasTouch);
  await expect(inTier(page, "S", name)).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  // The next card is picked, and the letter takes each until none is left to take.
  await pressLetter(page, 0, hasTouch);
  await pressLetter(page, 0, hasTouch);
  await expect(page.locator(".pool .tile")).toHaveCount(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await pressLetter(page, 0, hasTouch);
  await expect(page.getByRole("dialog", { name: "Edit tier" })).toBeVisible();
});

test("a newcomer who saves at once reads the notice first and the next tip after it", async ({
  page,
  hasTouch,
}) => {
  await openUnranked(page);
  await pressLetter(page, 0, hasTouch);
  await expect(inTier(page, "S", "Ex Machina")).toBeVisible();
  // Within the second the next tip takes to come.
  await saveVisit(page);
  const notice = page.locator(".snackbar");
  const tip = page.locator(".tip");
  await expect(notice).toBeVisible();
  // Both are looked at in one go for as long as the notice stands.
  const together = await page.evaluate(async () => {
    let both = false;
    while (document.querySelector(".snackbar") !== null) {
      both ||= document.querySelector(".tip") !== null;
      await new Promise((done) => setTimeout(done, 50));
    }
    return both;
  });
  expect(together).toBe(false);
  await expect(tip).toContainText("Play");
  await expect(notice).toHaveCount(0);
});

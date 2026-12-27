import { expect, test, type Page } from "@playwright/test";
import { GUEST_TOKEN, LIST_ID, list, mockBackend, saveVisit } from "./fixtures";
import { ME, signIn, writeSignedUser } from "./signedIn";

/*
 * Item 13 of the review of 23.12.2026: one's own version of somebody else's
 * list, and a game begun over it (QA's Б1), wait on the device until they are
 * saved, instead of ending with the visit.
 */

const LINE = "Picked up where you left off";

/** Six films nobody has placed: enough for a game over what is left. */
const films = {
  ...list,
  itemCount: 6,
  items: ["Ex Machina", "The Witch", "Climax", "Hereditary", "Midsommar", "Moonlight"].map(
    (title) => ({ title, imageUrl: null, tierIndex: null }),
  ),
};
const answerWith = (page: Page, json: typeof list) =>
  page.route(`**/lists/${LIST_ID}`, (route) => route.fulfill({ json }));

const line = (page: Page) => page.getByText(LINE);
const unsaved = (page: Page) => page.getByRole("tab", { name: "Yours · Unsaved" });
const theirs = (page: Page) => page.getByRole("region", { name: "Their ranking" });
const row = (page: Page, tier: string) => page.getByRole("list", { name: tier, exact: true });
/** The board's own Undo, not a notice's. */
const undo = (page: Page) =>
  page
    .locator(".ranking__bar, .list-head")
    .getByRole("button", { name: "Undo", exact: true })
    .filter({ visible: true })
    .first();

async function open(page: Page) {
  await page.goto(`/l/${LIST_ID}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(list.title);
}

/** Places a card with the keyboard's digit, as a tap and a press of the tier would. */
async function place(page: Page, card: string, digit: string) {
  await page.getByRole("button", { name: card, exact: true }).click();
  await page.keyboard.press(digit);
}

const keptKeys = (page: Page) =>
  page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith("tyl:unsaved")));

/** Plays Smart for one answer, and closes it for later. */
async function playOnce(page: Page) {
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await page.getByRole("button", { name: /^Start/ }).click();
  await page
    .getByRole("button", { name: /^Pick / })
    .first()
    .click();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Continue later" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
}

/** Opens Play's window, says whether a game waits there, and closes it. */
async function gameWaits(page: Page) {
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Play" })).toBeVisible();
  const waits = await page.getByRole("button", { name: "Continue", exact: true }).count();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  return waits === 1;
}

test("a guest's version is there on the way back; Start over and Undo take it away and bring it", async ({
  page,
}) => {
  await mockBackend(page);
  await open(page);
  // Opened and left as it was: nothing is kept.
  await expect(theirs(page)).toBeVisible();
  expect(await keptKeys(page)).toEqual([]);

  await place(page, "Climax", "1");
  await expect(unsaved(page)).toBeVisible();
  await expect(line(page)).toHaveCount(0);

  // Away by a link and Back.
  await page.goto("/about");
  // Back only once the page is up: WebKit told to go back while it starts comes back to it.
  await expect(page.getByRole("heading", { level: 1, name: "About" })).toBeVisible();
  await page.goBack();
  await expect(line(page)).toBeVisible();
  await expect(unsaved(page)).toHaveAttribute("aria-selected", "true");
  await expect(row(page, "S")).toContainText("Climax");
  await expect(undo(page)).toBeDisabled();
  // And no list of one's own was made of it.
  await page.goto("/b");
  await expect(page.getByRole("heading", { level: 1, name: "Your lists" })).toBeVisible();
  await expect(page.locator(".board-card")).toHaveCount(0);
  // It is In progress alone (QA, 27.12.2026).
  await expect(page.getByText(list.title)).toHaveCount(1);
  await expect(
    page.getByRole("region", { name: "In progress" }).getByText(list.title),
  ).toBeVisible();

  await open(page);
  await page.getByRole("button", { name: "Start over", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(theirs(page)).toBeVisible();
  await expect(line(page)).toHaveCount(0);
  await expect(unsaved(page)).toHaveCount(0);
  expect(await keptKeys(page)).toEqual([]);

  await undo(page).click();
  await expect(line(page)).toBeVisible();
  await expect(row(page, "S")).toContainText("Climax");
  await page.reload();
  await expect(line(page)).toBeVisible();

  // The first change takes the line away, and the version stays kept.
  await place(page, "The Witch", "1");
  await expect(line(page)).toHaveCount(0);
  await page.reload();
  await expect(row(page, "S")).toContainText("The Witch");
});

test("a game begun over somebody else's list goes on after leaving it (Б1)", async ({ page }) => {
  await mockBackend(page);
  await answerWith(page, films);
  await open(page);
  await playOnce(page);
  await page.goto("/b");
  await expect(page.getByRole("heading", { level: 1, name: "Your lists" })).toBeVisible();
  await open(page);
  // Nothing arranged by hand: the ordinary page, and the game in Play.
  await expect(page.getByText("0 of 6 placed")).toBeVisible();
  await expect(unsaved(page)).toHaveCount(0);
  await expect(line(page)).toHaveCount(0);
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(page.getByRole("heading", { name: /Duel 2/ })).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Continue later" }).click();

  // Neither Start over nor Save touches it.
  await place(page, "Climax", "1");
  await page.reload();
  await page.getByRole("button", { name: "Start over", exact: true }).click();
  expect(await gameWaits(page)).toBe(true);
  await undo(page).click();
  await saveVisit(page);
  await page.reload();
  expect(await gameWaits(page)).toBe(true);
});

test("the author's later changes come into the version kept", async ({ page }) => {
  await mockBackend(page);
  await answerWith(page, films);
  await open(page);
  await place(page, "Climax", "1");
  await place(page, "Ex Machina", "1");
  await place(page, "The Witch", "2");
  await playOnce(page);
  // Ex Machina and Moonlight are gone from the list, and Lamb is new, first in it.
  const items = [
    { title: "Lamb", imageUrl: null, tierIndex: 0 },
    ...films.items.slice(1, 5).map((film) => ({ ...film, tierIndex: 0 })),
  ];
  await answerWith(page, { ...films, updatedAt: list.updatedAt + 1, itemCount: 5, items });
  await open(page);
  await expect(line(page)).toBeVisible();
  await expect(row(page, "S")).toContainText("Climax");
  await expect(row(page, "S")).not.toContainText("Ex Machina");
  await expect(row(page, "A")).toContainText("The Witch");
  const left = page.locator(".pool__items .tile");
  await expect(left).toHaveCount(3);
  await expect(left.last()).toContainText("Lamb");
  // The game's cards changed with the list: it does not go on, and Play says why.
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect(page.getByText("The list changed, so this game can’t go on")).toBeVisible();
  await expect(page.getByRole("button", { name: "Continue", exact: true })).toHaveCount(0);
});

test("Save takes the version kept into Your lists", async ({ page }) => {
  await mockBackend(page);
  await open(page);
  await place(page, "Climax", "1");
  await page.reload();
  await expect(line(page)).toBeVisible();
  await saveVisit(page);
  await expect(line(page)).toHaveCount(0);
  expect(await keptKeys(page)).toEqual([]);
  await page.reload();
  await expect(page.getByRole("tab", { name: "Yours", exact: true })).toBeVisible();
  await expect(line(page)).toHaveCount(0);
});

async function signOut(page: Page) {
  // The account's fixture answers every token as the account; the guest it leaves has their own.
  await page.route("**/accounts:lookup*", (route) =>
    (route.request().postData() ?? "").includes(GUEST_TOKEN)
      ? route.fulfill({
          json: {
            kind: "identitytoolkit#GetAccountInfoResponse",
            users: [{ localId: "guest", createdAt: "0", lastLoginAt: "0", providerUserInfo: [] }],
          },
        })
      : route.fallback(),
  );
  await page.goto("/settings");
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect.poll(() => page.evaluate(() => localStorage.getItem("tyl:owner"))).not.toBe(ME.uid);
  await expect(page.getByRole("button", { name: "Sign out", exact: true })).toHaveCount(0);
}

test("a sign-in over the open list keeps the board, and it is the account's from then on", async ({
  page,
}) => {
  await mockBackend(page);
  await open(page);
  await place(page, "Climax", "1");
  // The list opens again as the guest's, and the sign-in arrives over it.
  await signIn(page);
  await expect.poll(() => keptKeys(page)).toEqual([`tyl:unsaved@${ME.uid}:${LIST_ID}`]);
  await expect(unsaved(page)).toBeVisible();
  await expect(row(page, "S")).toContainText("Climax");
  await signOut(page);
  await open(page);
  await expect(theirs(page)).toBeVisible();
  await expect(line(page)).toHaveCount(0);
  expect(await keptKeys(page)).toEqual([`tyl:unsaved@${ME.uid}:${LIST_ID}`]);
});

test("a guest's version and an account's are kept apart", async ({ page }) => {
  // Out of the account and into it again, each over pages of their own.
  test.slow();
  await signIn(page);
  await open(page);
  await place(page, "The Witch", "1");
  await expect(unsaved(page)).toBeVisible();
  await signOut(page);

  await open(page);
  await expect(theirs(page)).toBeVisible();
  await place(page, "Climax", "1");
  await expect(unsaved(page)).toBeVisible();
  expect((await keptKeys(page)).sort()).toEqual([
    `tyl:unsaved:${LIST_ID}`,
    `tyl:unsaved@${ME.uid}:${LIST_ID}`,
  ]);

  // Signed in elsewhere on the site: the account's own version is back, the guest's stays theirs.
  await page.goto("/settings");
  // The page may be writing down its guest at this moment, over the one signed in: again, then.
  await expect(async () => {
    await writeSignedUser(page, ME);
    await page.reload();
    await expect(page.getByRole("button", { name: "Sign out", exact: true })).toBeVisible();
  }).toPass();
  await open(page);
  await expect(line(page)).toBeVisible();
  await expect(row(page, "S")).toContainText("The Witch");
  await expect(row(page, "S")).not.toContainText("Climax");
  expect(await keptKeys(page)).toHaveLength(2);
});

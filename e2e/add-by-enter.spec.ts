import { expect, test, type Page } from "@playwright/test";
import { list, LIST_ID, mockBackend, nameNewList, openPoolSearch } from "./fixtures";

/*
 * Enter in the add box takes the find it marks, picture and all, and the name
 * alone has a row of its own (UX review 23.12, 4). Every search is answered here.
 */

const COLOURS = ["#a4513a", "#3a5ba4", "#4d8a57", "#8a4d86", "#b08a2e", "#3a8f94"];

const hit = (id: string, title: string, more: Record<string, unknown> = {}) => ({
  id,
  title,
  imageUrl: `https://img.test/${encodeURIComponent(id)}.svg`,
  thumbUrl: null,
  source: id.split(":")[0],
  kind: "game",
  confidence: "medium",
  ...more,
});

const HADES = [
  hit("wikidata:Q41410", "Hades", { kind: "thing", subtitle: "god of the underworld" }),
  hit("igdb:113112", "Hades", { subtitle: "2020", popularity: 912 }),
  hit("wikidata:Q2", "Hades", { kind: "thing", subtitle: "genus of insects" }),
  hit("tmdb:3", "Hades", { kind: "movie", subtitle: "1995" }),
  hit("igdb:4", "Hades II", { subtitle: "2025", popularity: 300 }),
  hit("igdb:5", "Hades' Star", { subtitle: "2017", confidence: "low" }),
];

/** What each name finds; any other name finds one game of that very name after `slow` ms. */
async function searches(page: Page, slow = 0) {
  await mockBackend(page);
  await page.route("https://img.test/**", (route) => {
    const at = [...new URL(route.request().url()).pathname].reduce(
      (sum, one) => sum + one.charCodeAt(0),
      0,
    );
    return route.fulfill({
      contentType: "image/svg+xml",
      body: `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="400"><rect width="300" height="400" fill="${COLOURS[at % COLOURS.length]}"/><circle cx="150" cy="170" r="80" fill="#fff" fill-opacity=".35"/></svg>`,
    });
  });
  await page.route("**/lists/pictures?*", async (route) => {
    const q = new URL(route.request().url()).searchParams.get("q") ?? "";
    if (slow > 0) await new Promise((done) => setTimeout(done, slow));
    const items =
      q.toLowerCase() === "hades"
        ? HADES
        : q.startsWith("My ")
          ? []
          : [hit(`igdb:${q}`, q, { subtitle: "2019" })];
    // Given up by the page meanwhile: nobody is there to be answered.
    await route
      .fulfill({ json: { items, hasMore: false, notices: [], rest: false } })
      .catch(() => undefined);
  });
}

/** A list of one's own with a card on it already, its add box open. */
async function ownList(page: Page) {
  await page.goto("/b");
  await page.getByRole("link", { name: "New list" }).first().click();
  await nameNewList(page, "Games");
  return openPoolSearch(page);
}

const line = (page: Page) => page.locator(".cards__enter-line");
const cards = (page: Page) => page.locator(".pool__items");

test("Enter adds the marked find with its picture; the name alone is a row of its own", async ({
  page,
}) => {
  await searches(page);
  const field = await ownList(page);
  await field.fill("hades");
  await expect(line(page)).toHaveText("Enter adds Hades · Game · 2020");
  await expect(line(page)).toBeInViewport({ ratio: 1 });
  const row = page.getByRole("button", { name: "Add “hades” as text" });
  // A part of a pixel may lie past the edge in WebKit.
  await expect(row).toBeInViewport({ ratio: 0.98 });
  await expect(page.locator(".cards__pick--marked")).toHaveCount(1);
  await expect(page.locator(".cards__pick").nth(1)).toHaveClass(/cards__pick--marked/);
  await field.press("Enter");
  await expect(field).toHaveValue("");
  await expect(field).toBeFocused();
  await expect(cards(page).locator('img[src*="igdb%3A113112"]')).toHaveCount(1);

  // By the keyboard to the name's row: Up from the first find.
  await field.fill("hades");
  await expect(line(page)).toHaveText(/^Enter adds Hades/);
  await field.press("ArrowUp");
  await expect(line(page)).toHaveText("Enter adds “hades” as text");
  await field.press("Enter");
  await expect(cards(page).getByRole("button", { name: "hades", exact: true })).toHaveCount(1);

  // Nothing found: said before the press.
  await field.fill("My cat");
  await expect(line(page)).toHaveText("Enter adds “My cat” as text");
  await row.waitFor({ state: "hidden" });
  await page.getByRole("button", { name: "Add “My cat” as text" }).click();
  await expect(cards(page).getByRole("button", { name: "My cat", exact: true })).toHaveCount(1);
});

test("ten names typed faster than the search answers are ten cards, each with its own picture", async ({
  page,
}) => {
  await searches(page, 700);
  const field = await ownList(page);
  const names = Array.from({ length: 10 }, (_, n) => (n === 4 ? "My own game" : `Game ${n}`));
  for (const name of names) {
    await field.fill(name);
    await field.press("Enter");
    await expect(field).toHaveValue("");
  }
  for (const name of names) {
    const card = cards(page).getByRole("button", { name, exact: true });
    await expect(card).toHaveCount(1);
    if (name.startsWith("Game"))
      await expect(card.locator(`img[src*="${encodeURIComponent(`igdb:${name}`)}"]`)).toHaveCount(
        1,
      );
    else await expect(card.locator("img")).toHaveCount(0);
  }
  await expect(page.locator(".cards__entered")).toHaveCount(0);
});

test("somebody else's list takes finds by Enter the same way, its section's first", async ({
  page,
}) => {
  await searches(page);
  const asked: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.pathname.endsWith("/lists/pictures")) asked.push(url.searchParams.get("section") ?? "");
  });
  await page.goto(`/l/${LIST_ID}`);
  const field = await openPoolSearch(page);
  await field.fill("hades");
  // The list is of films: the backend is told so, and what it puts first is taken.
  await expect(line(page)).toHaveText("Enter adds Hades · god of the underworld");
  expect(new Set(asked)).toEqual(new Set([list.category]));
  await field.press("Enter");
  await expect(cards(page).locator('img[src*="wikidata%3AQ41410"]')).toHaveCount(1);
});

test.describe("a newcomer", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("no tip lies over what Enter does, nor over the phone's Add cards", async ({
    page,
    hasTouch,
  }) => {
    await searches(page);
    const field = await ownList(page);
    await page.waitForTimeout(1300);
    if (hasTouch) await expect(page.locator(".tip")).toHaveCount(0);
    await field.fill("hades");
    await expect(line(page)).toBeVisible();
    await page.waitForTimeout(1300);
    await expect(page.locator(".tip")).toHaveCount(0);
    await field.press("Enter");
    // A card in the tray now, where the first tip points; the next name is being typed.
    await field.fill("hades");
    await expect(line(page)).toBeVisible();
    await page.waitForTimeout(1300);
    await expect(page.locator(".tip")).toHaveCount(0);
    if (!hasTouch) return;
    // The window closed, the tip has its cards and tiers.
    await field.press("Escape");
    await page.locator(".add-sheet__done").click();
    await expect(page.locator(".tip")).toBeVisible();
  });
});

/** The window of a phone's Add cards closed at once, or the wide tray's tools drawn afresh. */
async function putAway(page: Page, touch: boolean) {
  if (touch) {
    await page.locator(".add-sheet__done").tap();
    await expect(page.locator(".add-sheet")).toBeHidden({ timeout: 300 });
  } else await page.getByRole("button", { name: "Cards beside the tiers" }).click();
}

const picturedOnce = async (page: Page, name: string) => {
  const card = cards(page).getByRole("button", { name, exact: true });
  await expect(card).toHaveCount(1);
  await expect(card.locator(`img[src*="${encodeURIComponent(`igdb:${name}`)}"]`)).toHaveCount(1);
};

test("a name still being looked for gets its picture after the box is put away", async ({
  page,
  hasTouch,
}) => {
  await searches(page, 900);
  const field = await ownList(page);
  for (const name of ["Game 1", "Game 2"]) {
    await field.fill(name);
    await field.press("Enter");
  }
  await putAway(page, hasTouch);
  await picturedOnce(page, "Game 1");
  await picturedOnce(page, "Game 2");
  await expect(cards(page).getByRole("button")).toHaveCount(2);
});

test("on somebody else's list too, one step of Undo each, with the window opened again meanwhile", async ({
  page,
  hasTouch,
}) => {
  await searches(page, 1200);
  await page.goto(`/l/${LIST_ID}`);
  const field = await openPoolSearch(page);
  const names = ["Game 1", "Game 2"];
  const before = await cards(page).getByRole("button").count();
  for (const name of names) {
    await field.fill(name);
    await field.press("Enter");
  }
  await putAway(page, hasTouch);
  if (hasTouch) await openPoolSearch(page);
  // Still on their way: the box says so wherever it is drawn now.
  await expect(page.locator(".cards__entered .cards__pill")).toHaveText(names);
  for (const name of names) await picturedOnce(page, name);
  if (hasTouch) {
    await expect(page.locator(".add-sheet__done")).toHaveText("Done · 2 added");
    await page.locator(".add-sheet__done").tap();
  }
  await expect(cards(page).getByRole("button")).toHaveCount(before + 2);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(cards(page).getByRole("button", { name: "Game 2", exact: true })).toHaveCount(0);
  await picturedOnce(page, "Game 1");
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(cards(page).getByRole("button")).toHaveCount(before);
});

test("a phone turned on its side, or the tiers changed, keeps the names on their way", async ({
  page,
  hasTouch,
}) => {
  await searches(page, 900);
  const field = await ownList(page);
  await field.fill("Game 1");
  await field.press("Enter");
  if (hasTouch) {
    // Wide now: the box moves from the window into the tray.
    await page.setViewportSize({ width: 900, height: 420 });
  } else {
    await page.getByRole("button", { name: "Add tier" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Add tier" }).click();
  }
  await picturedOnce(page, "Game 1");
});

test("leaving the board's page puts the names on their way down as text, once", async ({
  page,
  hasTouch,
}) => {
  await searches(page, 1500);
  const field = await ownList(page);
  await field.fill("Game 1");
  await field.press("Enter");
  if (hasTouch) await page.locator(".add-sheet__done").tap();
  await page.locator(".list-head__back").click();
  await page.getByRole("link", { name: /Games/ }).first().click();
  const card = cards(page).getByRole("button", { name: "Game 1", exact: true });
  await expect(card).toHaveCount(1);
  await page.waitForTimeout(1600);
  await expect(card).toHaveCount(1);
  await expect(card.locator("img")).toHaveCount(0);
});

test("a look at the author's own arrangement does not cost the names their pictures", async ({
  page,
  hasTouch,
}) => {
  await searches(page, 700);
  await page.goto(`/l/${LIST_ID}`);
  const field = await openPoolSearch(page);
  await field.fill("Game 1");
  await field.press("Enter");
  await picturedOnce(page, "Game 1");
  await field.fill("Game 2");
  await field.press("Enter");
  if (hasTouch) await page.locator(".add-sheet__done").tap();
  const tabs = page.locator(".version-tabs").getByRole("tab");
  await tabs.first().click();
  await expect(page.locator("#card-input")).toHaveCount(0);
  await page.waitForTimeout(1000);
  await tabs.last().click();
  await picturedOnce(page, "Game 2");
});

import { expect, test, type Page } from "@playwright/test";
import { LIST_ID, list, mockBackend } from "./fixtures";
import { shot } from "./signedIn";

/*
 * Danylo, 26.12.2026: a list saved while the site spoke one language stayed in
 * it for good. A copy is read in the reader's language wherever a name is
 * still the list's, and what was saved is not written over.
 */
const theirs = {
  ...list,
  names: { uk: "Усі фільми A24" },
  translations: {
    uk: {
      "Ex Machina": "Із машини",
      "The Witch": "Відьма",
      Climax: "Екстаз",
      Masterpiece: "Шедевр",
      Great: "Чудово",
    },
  },
};
const tier = (uid: string, at: number, caption: string) => ({
  uid,
  label: list.tiers[at]!.label,
  caption,
  isPool: false,
  position: at,
  colorLight: list.tiers[at]!.colorLight,
  colorDark: list.tiers[at]!.colorDark,
});
/** Saved in Ukrainian; one card since given a name of the person's own. */
const copy = {
  uid: "copy1",
  title: "Усі фільми A24",
  editedAt: 2_000_000,
  takenFrom: LIST_ID,
  origin: { listId: LIST_ID, version: list.updatedAt },
  tiers: [
    tier("t0", 0, "Шедевр"),
    tier("t1", 1, "Чудово"),
    { uid: "pool", label: "Pool", isPool: true, position: 9 },
  ],
  items: [
    { uid: "c1", title: "Відьма", sourceIndex: 1, tierUid: "t0", position: 0 },
    { uid: "c2", title: "Мій улюблений", sourceIndex: 0, tierUid: "t1", position: 0 },
    { uid: "c3", title: "Екстаз", sourceIndex: 2, tierUid: "pool", position: 0 },
  ].map((item) => ({ imageUrl: null, deletedAt: null, ...item })),
};

async function setUp(page: Page, locale: string, reachable = true) {
  await mockBackend(page);
  await page.route(`**/lists/${LIST_ID}`, (route) =>
    reachable
      ? route.fulfill({ json: theirs })
      : route.fulfill({ status: 404, json: { code: "NOT_FOUND" } }),
  );
  await page.addInitScript(
    ({ copy, locale }) => {
      localStorage.setItem("tyl:locale", locale);
      if (localStorage.getItem(`tyl:board:${copy.uid}`) === null)
        localStorage.setItem(`tyl:board:${copy.uid}`, JSON.stringify(copy));
      // What the picture to share is drawn with.
      const drawn = ((window as unknown as { drawn: string[] }).drawn = []) as string[];
      const fill = CanvasRenderingContext2D.prototype.fillText;
      CanvasRenderingContext2D.prototype.fillText = function (...given) {
        drawn.push(given[0]);
        return fill.apply(this, given);
      };
    },
    { copy, locale },
  );
}
const saved = (page: Page) =>
  page.evaluate(() => {
    const board = JSON.parse(localStorage.getItem("tyl:board:copy1")!) as {
      title: string;
      items: { title: string; tierUid: string }[];
    };
    return { title: board.title, cards: board.items.map((item) => item.title) };
  });
const asItWas = { title: copy.title, cards: copy.items.map((item) => item.title) };
const heading = (page: Page, name: string) => page.getByRole("heading", { level: 1, name });
const card = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).first();

test("a copy saved in Ukrainian is read in English, everywhere the same", async ({ page }) => {
  await setUp(page, "en");
  await page.goto("/b/copy1");
  await expect(heading(page, "Every A24 film, ranked")).toBeVisible();
  await expect(card(page, "The Witch")).toBeVisible();
  await expect(card(page, "Climax")).toBeVisible();
  await expect(card(page, "Мій улюблений")).toBeVisible();
  await expect(page.locator(".board-page")).toContainText("Masterpiece");
  await expect(page.locator(".board-page")).not.toContainText(/Відьма|Екстаз|Шедевр|Усі фільми/);
  await shot(page, "copy-language-en");

  // Moved, the card keeps what was saved; the field to rename holds what is on screen.
  await card(page, "Climax").click();
  await page.keyboard.press("1");
  await expect(page.locator(".tier").first()).toContainText("Climax");
  await page.getByRole("button", { name: "Edit list name" }).click();
  await expect(page.getByRole("textbox", { name: "Title", exact: true })).toHaveValue(
    "Every A24 film, ranked",
  );
  await page.keyboard.press("Enter");
  await expect(heading(page, "Every A24 film, ranked")).toBeVisible();
  expect(await saved(page)).toEqual(asItWas);

  // The picture to share says the same words.
  await page.locator("[data-share]:visible").first().click();
  await expect(page.locator(".share-window__full:not([aria-disabled])")).toBeVisible();
  const words = await page.evaluate(() =>
    (window as unknown as { drawn: string[] }).drawn.join(" "),
  );
  expect(words).toContain("The Witch");
  expect(words).not.toMatch(/Відьма|Екстаз|Усі фільми/);
  await page.keyboard.press("Escape");

  await page.goto("/b");
  await expect(page.getByRole("link", { name: /^Open Every A24 film/ })).toBeVisible();
  await shot(page, "copy-language-shelf");
});

test("a list that is gone leaves the copy in the words it was last read in, or as saved", async ({
  page,
}) => {
  await setUp(page, "en", false);
  await page.goto("/b/copy1");
  await expect(heading(page, "Усі фільми A24")).toBeVisible();
  await expect(card(page, "Відьма")).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);

  await page.unroute(`**/lists/${LIST_ID}`);
  await page.route(`**/lists/${LIST_ID}`, (route) => route.fulfill({ json: theirs }));
  await page.reload();
  await expect(heading(page, "Every A24 film, ranked")).toBeVisible();
  await page.route(`**/lists/${LIST_ID}`, (route) => route.abort());
  await page.reload();
  await expect(heading(page, "Every A24 film, ranked")).toBeVisible();
  expect(await saved(page)).toEqual(asItWas);
});

test("the same copy is Ukrainian again for a reader of Ukrainian", async ({ page }) => {
  await setUp(page, "uk");
  await page.goto("/b/copy1");
  await expect(heading(page, "Усі фільми A24")).toBeVisible();
  await expect(card(page, "Відьма")).toBeVisible();
  await expect(page.locator(".board-page")).toContainText("Шедевр");
});

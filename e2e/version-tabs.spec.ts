import { expect, test, type Page } from "@playwright/test";
import { LIST_ID, list, mockBackend } from "./fixtures";

/*
 * Somebody else's list, as the app has it (Coordinator 22.12, Codex 4): the
 * author's ranking with Save a copy and, in Undo's place, Start from scratch;
 * once there is a version of one's own, the tabs "Author’s ranking | Yours ·
 * Unsaved", and the save button in the app's four words.
 */

/** Every request answered here: the fixtures' own, and nothing else leaves the machine. */
async function openList(
  page: Page,
  baseURL: string | undefined,
  more: () => Promise<void> = async () => {},
) {
  const origin = new URL(baseURL ?? "http://127.0.0.1").origin;
  // Registered first, so the fixtures' own answers, registered after, come before it.
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin === origin && !/^\/(api|lists)\//.test(url.pathname)) return route.fallback();
    return route.abort();
  });
  await mockBackend(page);
  await more();
  await page.goto(`/l/${LIST_ID}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(list.title);
}

const saveButton = (page: Page) => page.locator(".list-head__save");
/** Save's words, without the unseen label beside them that keeps the room. */
const saveWords = (page: Page) =>
  page.locator(".list-head__save .save-label__words:not(.save-label__room)");
/**
 * One filled button in the head, as in the app: Play, but Save while one's unsaved version is
 * open, and Play outlined then (Designer 22.12).
 */
async function filled(page: Page, button: "Play" | "Save") {
  const play = page.locator(".list-head__tools > .btn.play-button");
  const clear = "rgba(0, 0, 0, 0)";
  if (button === "Play") {
    await expect(play).not.toHaveCSS("background-color", clear);
    await expect(saveButton(page)).not.toHaveClass(/list-head__save--primary/);
  } else {
    await expect(saveButton(page)).toHaveClass(/list-head__save--primary/);
    await expect(saveButton(page)).not.toHaveCSS("background-color", clear);
    await expect(play).toHaveCSS("background-color", clear);
    await expect(play).toHaveCSS("box-shadow", /inset/);
  }
}
const tabs = (page: Page) => page.getByRole("tablist", { name: "Whose arrangement to show" });
const tab = (page: Page, name: string) => tabs(page).getByRole("tab", { name, exact: true });

test("the author's ranking, then one's own: the tabs and the app's four save labels", async ({
  page,
  baseURL,
  browserName,
}) => {
  await openList(page, baseURL);
  // The author's ranking: no tabs yet, Save a copy, and Start from scratch where Undo has nothing to undo.
  await expect(page.getByRole("region", { name: "Their ranking" })).toBeVisible();
  await expect(
    page.getByText("Author’s ranking · Move a card to start your version."),
  ).toBeVisible();
  await expect(tabs(page)).toHaveCount(0);
  await expect(saveWords(page)).toHaveText("Save a copy");
  const standIn = page.locator(".ranking__stand-in");
  await expect(standIn).toHaveText("Start from scratch");
  await expect(page.getByRole("button", { name: "Undo", exact: true })).toHaveCount(0);
  await filled(page, "Play");

  // A guest's copy stays in this browser, and the button says so, as the app does.
  await expect(saveButton(page).locator(".save-label__where")).toHaveText("On this device");
  const shareBefore = await page.locator(".list-head__share").boundingBox();
  const startRow = await page.locator(".version-tabs--start").boundingBox();

  // Start from scratch: one's own version, every card in the deck, unsaved.
  await standIn.click();
  await expect(tab(page, "Yours · Unsaved")).toHaveAttribute("aria-selected", "true");
  await expect(tab(page, "Author’s ranking")).toHaveAttribute("aria-selected", "false");
  await expect(saveWords(page)).toHaveText("Save my version");
  await expect(page.getByText("0 of 3 placed")).toBeVisible();
  // Filled now, and Share beside it did not move: the button kept the room of both labels.
  await filled(page, "Save");
  expect(await page.locator(".list-head__share").boundingBox()).toEqual(shareBefore);
  // The tabs took the start line's row, as tall: the head did not grow at the first move.
  expect((await page.locator(".version-tabs").boundingBox())?.height).toBe(startRow?.height);
  // Undo is back in its place, the press's focus still on it (Safari focuses no button it presses).
  await expect(page.locator(".ranking__stand-in")).toHaveCount(0);
  const undo = page.locator(".ranking__bar").getByRole("button", { name: "Undo", exact: true });
  await expect(undo).toBeEnabled();
  if (browserName !== "webkit") await expect(undo).toBeFocused();

  // The author's, read-only, from its tab; one's own version waits, unsaved.
  await tab(page, "Author’s ranking").click();
  await expect(tab(page, "Author’s ranking")).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("region", { name: "Their ranking" })).toContainText("Ex Machina");
  await expect(page.getByRole("region", { name: "Your ranking" })).toHaveCount(0);
  await expect(page.locator(".list-strip")).toHaveCount(0);
  await filled(page, "Play");
  await tab(page, "Yours · Unsaved").click();
  await expect(page.getByRole("region", { name: "Your ranking" })).toBeVisible();
  await filled(page, "Save");
  await expect(page.getByText("0 of 3 placed")).toBeVisible();

  // Saved: the copy opens from the same button, and the tab drops Unsaved.
  await saveButton(page).click();
  await expect(page.locator(".snackbar")).toContainText("Saved to your lists.");
  await expect(saveWords(page)).toHaveText("Open saved copy");
  await expect(tab(page, "Yours")).toHaveAttribute("aria-selected", "true");
  await filled(page, "Play");

  // A change over the copy: Update saved copy.
  await page.getByRole("button", { name: "Ex Machina", exact: true }).click();
  await page.keyboard.press("1");
  await expect(page.getByText("1 of 3 placed")).toBeVisible();
  await expect(saveWords(page)).toHaveText("Update saved copy");
  await expect(tab(page, "Yours · Unsaved")).toHaveAttribute("aria-selected", "true");
  await filled(page, "Save");
  await saveButton(page).click();
  await expect(saveWords(page)).toHaveText("Open saved copy");
  await saveButton(page).click();
  await expect(page).toHaveURL(/\/b\//);
});

test("the version tabs answer the keyboard and keep to their row at every width", async ({
  page,
  baseURL,
}) => {
  await openList(page, baseURL);
  await page.locator(".ranking__stand-in").click();
  const yours = tab(page, "Yours · Unsaved");
  const authors = tab(page, "Author’s ranking");
  await expect(yours).toHaveAttribute("tabindex", "0");
  await expect(authors).toHaveAttribute("tabindex", "-1");
  await yours.focus();
  await page.keyboard.press("ArrowLeft");
  await expect(authors).toBeFocused();
  await expect(authors).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("region", { name: "Their ranking" })).toBeVisible();
  await page.keyboard.press("End");
  await expect(yours).toBeFocused();
  await expect(page.getByRole("region", { name: "Your ranking" })).toBeVisible();

  // Two halves of one row, inside the window, the open tab's line under its label.
  const row = await tabs(page).boundingBox();
  const [left, right] = await Promise.all([authors.boundingBox(), yours.boundingBox()]);
  if (row === null || left === null || right === null) throw new Error("tabs not laid out");
  expect(Math.abs(left.y - right.y)).toBeLessThanOrEqual(1);
  expect(Math.abs(left.width - right.width)).toBeLessThanOrEqual(1);
  expect(left.height).toBeGreaterThanOrEqual(44);
  expect(row.x).toBeGreaterThanOrEqual(0);
  expect(row.x + row.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  const line = await yours
    .locator(".version-tabs__label")
    .evaluate((label) => getComputedStyle(label).borderBottomWidth);
  expect(line).toBe("3px");
  // No sideways scroll on a phone.
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

/** The list with a hundred and forty cards more in its first tier: the board scrolls far. */
async function openLongList(page: Page, baseURL: string | undefined) {
  const more = Array.from({ length: 140 }, (_, n) => ({
    ...list.items[0]!,
    title: `Film ${n + 1}`,
    imageUrl: null,
    tierIndex: 0,
  }));
  const long = { ...list, itemCount: 143, items: [...list.items, ...more] };
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openList(page, baseURL, async () => {
    await page.route(`**/lists/${LIST_ID}`, (route) => route.fulfill({ json: long }));
  });
  await expect(page.getByRole("button", { name: "Film 140", exact: true })).toBeAttached();
}

for (const width of [390, 1280]) {
  test(`the row of the tabs and the count's sticky row never cover each other in a long scroll at ${width}`, async ({
    page,
    baseURL,
    hasTouch,
  }) => {
    test.skip(hasTouch && width === 1280, "a phone's width");
    await page.setViewportSize({ width, height: 800 });
    await openLongList(page, baseURL);

    for (const begun of [false, true]) {
      if (begun) {
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.getByRole("button", { name: "Climax", exact: true }).click();
        await page.keyboard.press("2");
        await expect(tab(page, "Yours · Unsaved")).toBeVisible();
      }
      const foot = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight);
      expect(foot).toBeGreaterThan(500);
      // Down through the head by small steps and on by long ones, then up a little: the site's bar is back.
      const stops = [0, 60, 120, 180, 240, 300, 400, 800, foot * 0.6, foot * 0.6 - 150];
      for (const stop of stops) {
        await page.evaluate((y) => window.scrollTo(0, y), stop);
        await page.waitForTimeout(80);
        const at = `${begun ? "tabs" : "start line"}, scrolled to ${Math.round(stop)}`;
        const row = (await page.locator(".version-tabs").boundingBox())!;
        // On a wide window the row lends its parts to the head: its count and buttons are measured.
        const bar = await page.locator(".ranking__bar").evaluate((element) => {
          const boxes = Array.from(element.children, (part) => part.getBoundingClientRect());
          const x = Math.min(...boxes.map((box) => box.left));
          const y = Math.min(...boxes.map((box) => box.top));
          return {
            x,
            y,
            width: Math.max(...boxes.map((box) => box.right)) - x,
            height: Math.max(...boxes.map((box) => box.bottom)) - y,
          };
        });
        const apart =
          row.y + row.height <= bar.y + 1 ||
          bar.y + bar.height <= row.y + 1 ||
          row.x + row.width <= bar.x + 1 ||
          bar.x + bar.width <= row.x + 1;
        expect(apart, at).toBe(true);
        // The count's row stays in the window, one line high, nothing in it past the edge.
        expect(bar.y, at).toBeGreaterThanOrEqual(-1);
        expect(bar.height, at).toBeLessThanOrEqual(60);
        expect(bar.x, at).toBeGreaterThanOrEqual(0);
        expect(bar.x + bar.width, at).toBeLessThanOrEqual(width);
      }
      // A wide window keeps the head, the tabs in it: they are pressed deep in the board too.
      if (width === 1280 && begun) {
        await tab(page, "Author’s ranking").click();
        await expect(tab(page, "Author’s ranking")).toHaveAttribute("aria-selected", "true");
        await tab(page, "Yours · Unsaved").click();
        await expect(tab(page, "Yours · Unsaved")).toHaveAttribute("aria-selected", "true");
      }
    }
  });
}

test("beside Start from scratch in a narrow and low window + Add is an icon with a hint and the name Add cards", async ({
  page,
  baseURL,
  hasTouch,
}) => {
  test.skip(hasTouch, "a phone's tray at the window's foot has its own Add");
  // Too low for the tray to be docked: it is down the page, its own Add with it.
  await page.setViewportSize({ width: 390, height: 400 });
  await openLongList(page, baseURL);
  const bar = page.locator(".ranking__bar");
  const icon = bar.getByRole("button", { name: "Add cards", exact: true });
  await expect(icon).toBeVisible();
  await expect(icon).toHaveAttribute("title", "Add cards");
  expect((await icon.boundingBox())!.width).toBe(36);
  await icon.click();
  const sheet = page.getByRole("dialog", { name: "Add cards" });
  await expect(sheet).toBeVisible();
  await sheet.getByRole("button", { name: /^Done/ }).click();

  // With a version of one's own Undo is back, and + Add says its word itself.
  await page.getByRole("button", { name: "Climax", exact: true }).click();
  await page.keyboard.press("2");
  await expect(bar.getByRole("button", { name: "Undo", exact: true })).toBeVisible();
  // The card pressed is at the board's foot, the pool's own Add beside it: back up, away from both.
  await page.evaluate(() => window.scrollTo(0, 0));
  const add = bar.getByRole("button", { name: "Add", exact: true });
  await expect(add).toBeVisible();
  await expect(add).not.toHaveAttribute("title");
});

const SCRATCH: Record<string, string> = { "en-US": "Start from scratch", ar: "البدء من الصفر" };

for (const locale of ["en-US", "ar"]) {
  test.describe(`one line under the tabs: ${locale}`, () => {
    test.use({ locale });
    test("the header's, with the open tab's over it", async ({ page, baseURL, hasTouch }) => {
      test.skip(hasTouch, "a wide window");
      await page.setViewportSize({ width: 1066, height: 760 });
      await openList(page, baseURL);
      const head = page.locator(".list-head");
      const before = (await head.boundingBox())!;
      // In ⋮ at this width: the head's row has no Start from scratch of its own (27.12.2026).
      await expect(page.locator(".ranking__stand-in")).toBeHidden();
      await page.locator(".list-head details > summary").click();
      await page.locator(".menu__list button", { hasText: SCRATCH[locale] }).click();
      const open = page.locator('.version-tabs [aria-selected="true"] > .version-tabs__label');
      for (const turn of [0, 1]) {
        await page
          .locator(".version-tabs [role=tab]")
          .nth(1 - turn)
          .click();
        const box = (await head.boundingBox())!;
        expect(box).toEqual(before);
        await expect(head).toHaveCSS("border-bottom-width", "1px");
        await expect(page.locator(".version-tabs__list")).toHaveCSS("border-bottom-width", "0px");
        const label = (await open.boundingBox())!;
        expect(label.y + label.height).toBeCloseTo(box.y + box.height, 0);
      }
    });
  });
}

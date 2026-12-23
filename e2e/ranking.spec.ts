import { saveVisit } from "./fixtures";
import { expect, test, type Page } from "@playwright/test";
import { LIST_ID, list, mockBackend } from "./fixtures";
import { startFromScratch } from "./listVersion";
import { PIXEL } from "./signedIn";

const openList = async (page: Page) => {
  const backend = await mockBackend(page);
  await page.goto(`/l/${LIST_ID}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Every A24 film, ranked");
  // The list opens on the author's ranking; the menu's Start from scratch puts every card in the deck.
  await startFromScratch(page);
  // The cards move for 200 ms; a drag measured mid-flight starts in the wrong place.
  await page.waitForFunction(() => document.getAnimations().length === 0);
  return backend;
};

const tier = (page: Page, label: string) => page.getByRole("list", { name: label });
const card = (page: Page, title: string) => page.getByRole("button", { name: title });

test.describe("ranking a list", () => {
  test.skip(({ hasTouch }) => hasTouch, "the mouse path");

  test("drag a card into a tier with the mouse, and save the list as one's own", async ({
    page,
  }) => {
    const backend = await openList(page);
    // Nothing to finish: one's own version is kept as it goes, and saved with one button.
    await expect(page.getByRole("button", { name: "Finish" })).toHaveCount(0);

    const from = await card(page, "Ex Machina").boundingBox();
    const to = await tier(page, "S").boundingBox();
    if (from === null || to === null) throw new Error("board not laid out");
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 12 });
    await page.mouse.up();

    await expect(tier(page, "S").getByRole("button", { name: "Ex Machina" })).toBeVisible();
    await expect(page.getByText("1 of 3 placed")).toBeVisible();

    await card(page, "The Witch").click();
    await page.keyboard.press("2");
    await expect(tier(page, "A").getByRole("button", { name: "The Witch" })).toBeVisible();
    await expect(page.getByText("2 of 3 placed")).toBeVisible();

    await page.getByRole("button", { name: "Save my version" }).first().click();
    await expect(page.getByText("Saved to your lists.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Open saved copy" }).first()).toBeVisible();
    // Saved as a board of one's own: no shared ranking is made by it.
    expect(backend.rankRequests).toHaveLength(0);
    // Saving the list to one's own is a take, as in the app.
    await expect.poll(() => backend.takes).toBe(1);
  });

  test("a card moved only along the pool is saved over the copy, which opens with that order (audit WB17: W12)", async ({
    page,
  }) => {
    await openList(page);
    const pool = page.locator(".pool__items [data-item]");
    const names = () =>
      pool.evaluateAll((tiles) => tiles.map((tile) => tile.getAttribute("aria-label")));
    await card(page, "Ex Machina").click();
    await page.keyboard.press("1");
    await expect(tier(page, "S").getByRole("button", { name: "Ex Machina" })).toBeVisible();
    await expect(pool).toHaveCount(2);
    const [first, second] = (await names()) as [string, string];

    // A guest's first Save says the copy is in this browser.
    await page.getByRole("button", { name: "Save my version" }).first().click();
    await expect(page.locator(".snackbar")).toContainText(
      "Saved to your lists. Only this browser has it: sign in to keep it on every device.",
    );
    await expect(page.getByRole("button", { name: "Open saved copy" }).first()).toBeVisible();

    // The second card carried in front of the first, nothing else: the copy does not hold that yet.
    await page.waitForFunction(() => document.getAnimations().length === 0);
    const from = await pool.nth(1).boundingBox();
    const before = await pool.nth(0).boundingBox();
    if (from === null || before === null) throw new Error("board not laid out");
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(before.x + 4, before.y + before.height / 2, { steps: 12 });
    await page.mouse.up();
    await expect.poll(names).toEqual([second, first]);
    await page.getByRole("button", { name: "Update saved copy" }).first().click();
    const saved = page.getByRole("button", { name: "Open saved copy" }).first();
    await expect(saved).toBeVisible();

    // The copy opened: Ex Machina in S, and the pool in the order saved.
    await saved.click();
    await expect(page).toHaveURL(/\/b\//);
    await expect(tier(page, "S").getByRole("button", { name: "Ex Machina" })).toBeVisible();
    await expect.poll(names).toEqual([second, first]);
  });
});

test.describe("starting from the author's ranking", () => {
  test.skip(({ hasTouch }) => hasTouch, "the mouse path");

  test("a card dragged on Author starts Mine from the author's ranking, and Undo goes back", async ({
    page,
  }) => {
    await mockBackend(page);
    await page.goto(`/l/${LIST_ID}`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Every A24 film, ranked");
    const theirs = page.getByRole("region", { name: "Their ranking" });
    const from = await theirs.getByRole("button", { name: "Ex Machina" }).boundingBox();
    const to = await theirs.getByRole("list", { name: "A" }).boundingBox();
    if (from === null || to === null) throw new Error("board not laid out");
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 12 });
    // While it is carried, a line under the board says what letting go does,
    // and the rows stay where they were.
    await expect(page.getByText("Drop it to start your version.")).toBeVisible();
    expect((await theirs.getByRole("list", { name: "A" }).boundingBox())?.y).toBe(to.y);
    await page.mouse.up();
    // The version is one's own now, and its tab says so.
    await expect(page.getByRole("tab", { name: "Yours · Unsaved" })).toHaveAttribute(
      "aria-selected",
      "true",
    );

    // Mine now: the author's arrangement with that one card moved, and Climax still to place.
    const yours = page.getByRole("region", { name: "Your ranking" });
    await expect(yours.getByRole("list", { name: "A" }).getByRole("button")).toHaveText([
      "The Witch",
      "Ex Machina",
    ]);
    await expect(page.getByText("2 of 3 placed")).toBeVisible();
    await expect(page.locator(".ghost")).toHaveCount(0);
    await page.getByRole("button", { name: "Undo", exact: true }).click();
    await expect(theirs.getByRole("list", { name: "S" })).toContainText("Ex Machina");
  });

  test("a card taken out of a tier to Author's pool starts Mine with it there", async ({
    page,
  }) => {
    await mockBackend(page);
    await page.goto(`/l/${LIST_ID}`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Every A24 film, ranked");
    const theirs = page.getByRole("region", { name: "Their ranking" });
    // What the author left unranked is the board's pool, as on Mine.
    const pool = theirs.locator(".pool");
    await expect(pool.getByRole("heading")).toHaveText("1 card left");
    await expect(pool.getByRole("button", { name: "Climax" })).toBeVisible();
    const from = await theirs.getByRole("button", { name: "Ex Machina" }).boundingBox();
    const to = await pool.boundingBox();
    if (from === null || to === null) throw new Error("board not laid out");
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 12 });
    await expect(pool).toHaveClass(/pool--target/);
    await page.mouse.up();
    await expect(page.getByRole("tablist")).toBeVisible();
    // Mine: The Witch where the author put it, Ex Machina back with Climax.
    const yours = page.getByRole("region", { name: "Your ranking" });
    await expect(yours.getByRole("list", { name: "S" }).getByRole("button")).toHaveCount(0);
    await expect(yours.getByRole("list", { name: "A" })).toContainText("The Witch");
    await expect(page.getByText("1 of 3 placed")).toBeVisible();
  });
});

// The empty editable pool keeps its search available; a card returned to it starts Mine.
test("an empty editable Community pool can add cards and receive a card to start Mine", async ({
  page,
  hasTouch,
}) => {
  await mockBackend(page);
  const placed = { ...list, items: list.items.map((item) => ({ ...item, tierIndex: 1 })) };
  await page.route(`**/lists/${LIST_ID}`, (route) => route.fulfill({ json: placed }));
  await page.goto(`/l/${LIST_ID}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Every A24 film, ranked");
  const theirs = page.getByRole("region", { name: "Their ranking" });
  await expect(theirs.getByRole("list", { name: "A" }).getByRole("button")).toHaveCount(3);
  const start = page.getByText("Move a card to start your version.");
  await expect(start).toBeVisible();
  // Under the title, above the board.
  const said = (await start.boundingBox())!;
  const title = (await page.getByRole("heading", { level: 1 }).boundingBox())!;
  const board = (await theirs.locator(".board").boundingBox())!;
  expect(said.y).toBeGreaterThan(title.y);
  expect(said.y + said.height).toBeLessThanOrEqual(board.y);
  const pool = theirs.locator(".pool");
  if (hasTouch) {
    await expect(pool.getByRole("button", { name: "Add", exact: true })).toBeVisible();
    return;
  }
  await expect(pool.getByRole("textbox", { name: "Add a card" })).toBeVisible();

  // The board as wide as the page's head: nothing stands beside it.
  const head = (await page.locator(".list-head").boundingBox())!;
  const padding = await page.locator(".list-head").evaluate((el) => {
    const style = getComputedStyle(el);
    return parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
  });
  expect(Math.abs(board.width - (head.width - padding))).toBeLessThanOrEqual(1);
  // A card lifted brings the pool, empty, at the window's foot; the rows stay put.
  const from = (await theirs.getByRole("button", { name: "Ex Machina" }).boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + 120, from.y + 160, { steps: 8 });
  await expect(pool.getByRole("status")).toHaveText(/Back to Cards left/);
  expect((await theirs.locator(".board").boundingBox())!.width).toBe(board.width);
  const to = (await pool.boundingBox())!;
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 12 });
  await expect(pool).toHaveClass(/pool--target/);
  await expect(pool.getByRole("status")).toHaveText(/Release here/);
  await page.mouse.up();
  await expect(page.getByRole("tab", { name: "Yours · Unsaved" })).toBeVisible();
  await expect(page.getByText("2 of 3 placed")).toBeVisible();
});

// On every screen: a version begun here opens as one's own; the author's is
// looked at read-only, and the menu puts it in place of one's own at once.
test("a begun version opens as one's own, the author's only to look at, and Back to the author's ranking asks nothing", async ({
  page,
}) => {
  await mockBackend(page);
  // Mine begun on this device: Climax in S.
  const draft = JSON.stringify({
    listId: LIST_ID,
    updatedAt: list.updatedAt,
    itemCount: list.items.length,
    rows: list.tiers.map((_, at) => (at === 0 ? [2] : [])),
  });
  await page.addInitScript(
    ({ key, value }) => {
      if (localStorage.getItem(key) === null) localStorage.setItem(key, value);
    },
    { key: `tyl:draft:${LIST_ID}`, value: draft },
  );
  await page.goto(`/l/${LIST_ID}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Every A24 film, ranked");
  const yours = page.getByRole("region", { name: "Your ranking" });
  await expect(yours.getByRole("list", { name: "S" })).toContainText("Climax");

  // A look at the author's from its tab, read-only, and back from Yours (Coordinator 22.12, Codex 4).
  const tabs = page.getByRole("tablist", { name: "Whose arrangement to show" });
  const authors = tabs.getByRole("tab", { name: "Author’s ranking" });
  await authors.click();
  await expect(authors).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("region", { name: "Their ranking" })).toContainText("Ex Machina");
  await expect(yours).toHaveCount(0);
  await tabs.getByRole("tab", { name: "Yours", exact: true }).click();
  await expect(yours.getByRole("list", { name: "S" })).toContainText("Climax");

  await page.getByLabel("More about this list").click();
  await page.getByRole("button", { name: "Back to danylo’s ranking" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(yours.getByRole("list", { name: "S" })).toContainText("Ex Machina");
  const said = page.locator(".snackbar");
  await expect(said).toContainText("Replaced your version with danylo’s ranking");
  await said.getByRole("button", { name: "Undo" }).click();
  await expect(yours.getByRole("list", { name: "S" }).getByRole("button")).toHaveText(["Climax"]);
});

// On every screen: the mouse on a desktop and in Safari, a held finger on the
// phones. The pointer is driven on the real layout, so the place a card lands
// is read from where the tiles actually are.
test.describe("moving a card along its tier", () => {
  // Exact: a name match is a substring, and "S" is in "Cards" too.
  const row = (page: Page) => page.getByRole("list", { name: "S", exact: true });
  // A card placed by a tap flies to its row; it is measured where it lands.
  const settled = (page: Page) => page.waitForFunction(() => document.getAnimations().length === 0);
  const drag = async (page: Page, hasTouch: boolean, title: string, x: number, y: number) => {
    const from = await row(page).getByRole("button", { name: title }).boundingBox();
    if (from === null) throw new Error("the card is not laid out");
    const start = { x: from.x + from.width / 2, y: from.y + from.height / 2 };
    if (!hasTouch) {
      await page.mouse.move(start.x, start.y);
      await page.mouse.down();
      await page.mouse.move(x, y, { steps: 12 });
      await page.mouse.up();
      return;
    }
    // Playwright's touchscreen only taps; the board listens to pointer events,
    // which a held finger sends, so those are sent as the finger would.
    await page.evaluate(
      async ({ origin, to, name }) => {
        const tile = [...document.querySelectorAll<HTMLElement>(".tier__items [data-item]")].find(
          (element) => element.getAttribute("aria-label") === name,
        );
        if (tile === undefined) throw new Error("no tile");
        const send = (target: EventTarget, type: string, at: { x: number; y: number }) =>
          target.dispatchEvent(
            new PointerEvent(type, {
              bubbles: true,
              cancelable: true,
              clientX: at.x,
              clientY: at.y,
              pointerId: 7,
              pointerType: "touch",
              isPrimary: true,
              button: 0,
            }),
          );
        send(tile, "pointerdown", origin);
        // Held long enough to be a drag, not a scroll.
        await new Promise((resolve) => setTimeout(resolve, 250));
        for (let step = 1; step <= 12; step++) {
          send(window, "pointermove", {
            x: origin.x + ((to.x - origin.x) * step) / 12,
            y: origin.y + ((to.y - origin.y) * step) / 12,
          });
          await new Promise((resolve) => requestAnimationFrame(resolve));
        }
        send(window, "pointerup", to);
      },
      { origin: start, to: { x, y }, name: title },
    );
  };

  const order = (page: Page) =>
    row(page)
      .getByRole("button")
      .evaluateAll((tiles) => tiles.map((tile) => tile.getAttribute("aria-label")));

  test("moves a card between tiers on a long board and keeps the move after reload", async ({
    page,
    hasTouch,
  }) => {
    await mockBackend(page);
    const items = Array.from({ length: 60 }, (_, i) => ({
      title: `Film ${i + 1}`,
      imageUrl: null,
      tierIndex: i === 0 ? 0 : 1,
    }));
    await page.route(`**/lists/${LIST_ID}`, (route) =>
      route.fulfill({ json: { ...list, itemCount: items.length, items } }),
    );
    await page.goto(`/l/${LIST_ID}`);
    const source = row(page).getByRole("button", { name: "Film 1", exact: true });
    await source.scrollIntoViewIfNeeded();
    const dest = page.getByRole("list", { name: "A", exact: true });
    const first = await dest.getByRole("button", { name: "Film 2", exact: true }).boundingBox();
    if (first === null) throw new Error("Missing destination");
    await drag(page, hasTouch, "Film 1", first.x + 3, first.y + first.height / 2);
    const moved = dest.getByRole("button", { name: "Film 1", exact: true });
    await expect(moved).toBeVisible();
    await expect(dest.locator("[data-item]")).toHaveCount(60);
    await saveVisit(page);
    await page.reload();
    await expect(moved).toBeVisible();
    await expect(row(page).locator("[data-item]")).toHaveCount(0);
  });

  test("drag a card past its neighbours, and back to the start", async ({ page, hasTouch }) => {
    const backend = await openList(page);
    await card(page, "Ex Machina").click();
    for (const title of ["Ex Machina", "The Witch", "Climax"]) {
      await page.getByRole("button", { name: `Place ${title} in S · Masterpiece` }).click();
    }
    await expect.poll(() => order(page)).toEqual(["Ex Machina", "The Witch", "Climax"]);
    await settled(page);

    // To the far side of the last card: it goes last.
    const last = await row(page).getByRole("button", { name: "Climax" }).boundingBox();
    if (last === null) throw new Error("the row is not laid out");
    await drag(page, hasTouch, "Ex Machina", last.x + last.width - 3, last.y + last.height / 2);
    await expect.poll(() => order(page)).toEqual(["The Witch", "Climax", "Ex Machina"]);

    // To the near side of the first card: it goes first.
    const first = await row(page).getByRole("button", { name: "The Witch" }).boundingBox();
    if (first === null) throw new Error("the row is not laid out");
    await drag(page, hasTouch, "Ex Machina", first.x + 3, first.y + first.height / 2);
    await expect.poll(() => order(page)).toEqual(["Ex Machina", "The Witch", "Climax"]);
    await expect(page.getByText("3 of 3 placed")).toBeVisible();
    expect(backend.rankRequests).toHaveLength(0);
  });
});

test.describe("ranking a list on a phone", () => {
  test.skip(({ hasTouch }) => !hasTouch, "the touch path");

  test("tap a card, tap a tier, and save the list as one's own", async ({ page }) => {
    const backend = await openList(page);

    await card(page, "Climax").tap();
    await tier(page, "A").tap();
    await expect(tier(page, "A").getByRole("button", { name: "Climax" })).toBeVisible();
    await expect(page.getByText("1 of 3 placed")).toBeVisible();
    // The board picks the next card by itself; a tap on it, as the hint says,
    // keeps it picked rather than putting it down (the live walk of 07.11).
    const next = page.getByRole("button", { name: "Ex Machina", exact: true });
    await expect(next).toHaveAttribute("aria-pressed", "true");
    await next.tap();
    await expect(next).toHaveAttribute("aria-pressed", "true");
    await tier(page, "S").tap();
    await expect(tier(page, "S").getByRole("button", { name: "Ex Machina" })).toBeVisible();
    await expect(page.getByText("2 of 3 placed")).toBeVisible();

    // On a phone the save is a button under the title (artboard 13).
    await page.locator(".list-head__save").tap();
    await expect(page.getByText("Saved to your lists.")).toBeVisible();
    expect(backend.rankRequests).toHaveLength(0);
  });

  // The pool used to start two screens down: a visitor saw empty tiers and
  // nothing to rank, and every card cost a scroll down and a scroll back.
  test("the cards and the tiers share the first screen, and the rest is one tap a card", async ({
    page,
  }) => {
    await openList(page);
    const screenHeight = page.viewportSize()?.height ?? 0;
    for (const target of [card(page, "Ex Machina"), tier(page, "A")]) {
      const box = await target.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.y).toBeGreaterThanOrEqual(0);
      expect(box!.y + box!.height).toBeLessThanOrEqual(screenHeight);
    }
    expect(await page.evaluate(() => window.scrollY)).toBe(0);

    await card(page, "Ex Machina").tap();
    await expect(page.getByText("Tap a tier", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Place Ex Machina in S · Masterpiece" }).tap();
    // S holds a card and A is empty: one height, a card's and 2 × 11, the
    // card as wide as fills the row (Designer, 28.11): 77 at 412 pixels.
    const rows = page.locator(".board > .tier");
    const cardHeight = await page
      .locator(".board")
      .evaluate((board) => parseFloat(getComputedStyle(board).getPropertyValue("--tile-h")));
    const rowHeight = Math.round(cardHeight + 22);
    await expect
      .poll(async () => {
        const heights = [];
        for (const row of await rows.all())
          heights.push(Math.round((await row.boundingBox())!.height));
        return heights;
      })
      .toEqual([rowHeight, rowHeight]);
    await page.getByRole("button", { name: "Place The Witch in A · Great" }).tap();
    await page.getByRole("button", { name: "Place Climax in A · Great" }).tap();
    await expect(page.locator(".tray-line").getByText("All placed")).toBeVisible();
    await expect(page.getByText("3 of 3 placed")).toBeVisible();

    // The board's own Undo: Start from scratch's snackbar may still offer one of its own.
    await page.locator(".ranking").getByRole("button", { name: "Undo" }).tap();
    // Picked again, so the rows offer "Place Climax in …" too: the card itself is the exact name.
    await expect(page.getByRole("button", { name: "Climax", exact: true })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    // On a phone the tray's head names it; the bar has the one count (audit C2).
    await expect(page.getByRole("heading", { level: 2 })).toHaveText(/^Cards left · \d+$/);
    await expect(page.getByText("2 of 3 placed")).toBeVisible();
  });

  test("the app bar says which list this is once the heading has scrolled away", async ({
    page,
  }) => {
    await mockBackend(page);
    // Two tiers and three cards do not fill a tall phone's screen; twelve tiers scroll.
    const tiers = ["S", "A", "B", "C", "D", "E", "F", "G", "H", "I", "J", "K"].map((label) => ({
      label,
      caption: null,
      colorLight: "#b03a32",
      colorDark: "#f1948c",
    }));
    await page.route("**/lists/tall1", (route) =>
      route.fulfill({ json: { ...list, id: "tall1", tiers } }),
    );
    await page.goto("/l/tall1");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Every A24 film, ranked");
    await expect(page.locator(".top__title")).toHaveCount(0);
    await page.evaluate(() => window.scrollTo(0, 300));
    await expect(page.locator(".top__title")).toHaveText("Every A24 film, ranked");
    await expect(page.locator(".top__title")).toBeVisible();
    await expect(page.locator(".brand__name")).toBeHidden();
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(page.locator(".top__title")).toHaveCount(0);
    await expect(page.locator(".brand__name")).toBeVisible();
  });

  // Twelve cards do not fit a phone's tray, so it scrolls, but only when the
  // person scrolls it: picking a card leaves the tray where it is (Danylo,
  // 14.11.2026), in either direction.
  for (const direction of ["ltr", "rtl"] as const) {
    test(`picking a card in a long tray leaves the tray where it is, ${direction}`, async ({
      page,
    }) => {
      await mockBackend(page);
      const items = Array.from({ length: 12 }, (_, i) => ({
        title: `Film ${i + 1}`,
        imageUrl: null,
        tierIndex: null,
      }));
      await page.route("**/lists/longlist1", (route) =>
        route.fulfill({ json: { ...list, id: "longlist1", itemCount: items.length, items } }),
      );
      await page.goto("/l/longlist1");
      await expect(page.getByRole("heading", { level: 2 })).toHaveText(/^Cards left · \d+$/);
      await page.evaluate((dir) => {
        document.documentElement.dir = dir;
      }, direction);

      // Twelve cards, five to a page: three dots, the first one lit.
      await expect(page.locator(".pool__dot")).toHaveCount(3);
      await expect(page.locator(".pool__dot").first()).toHaveClass(/pool__dot--on/);

      const scrolled = () =>
        page.evaluate(() => ({
          tray: Math.round(document.querySelector(".pool__items")!.scrollLeft),
          page: Math.round(window.scrollY),
        }));
      const before = await scrolled();
      // A card wholly in sight, so that nothing scrolls it there to tap it.
      await page.getByRole("button", { name: "Film 2", exact: true }).tap();
      await expect(page.locator(".tile--selected")).toHaveCount(1);
      // Longer than the double tap's wait, after which the tray used to move.
      await page.waitForTimeout(800);
      expect(await scrolled()).toEqual(before);
      await expect(page.locator(".pool__dot").first()).toHaveClass(/pool__dot--on/);
      await expect(page.locator(".pool__dot--on")).toHaveCount(1);
    });
  }
});

test("opens card credits with two taps and closes them back to the board", async ({
  page,
  hasTouch,
}) => {
  await mockBackend(page);
  const url = "https://creativecommons.org/licenses/by/4.0/";
  const credit = "Commons contributor ".repeat(16) + url;
  await page.route("**/lists/abc", (r) =>
    r.fulfill({
      json: {
        ...list,
        items: list.items.map((item, i) =>
          i === 0 ? { ...item, imageUrl: "https://img.test/ex.png", credit } : item,
        ),
      },
    }),
  );
  await page.route("https://img.test/**", (r) =>
    r.fulfill({ contentType: "image/png", body: PIXEL }),
  );
  await page.goto("/l/abc");
  const poster = page.getByRole("button", { name: "Ex Machina", exact: true });
  if (hasTouch) {
    await poster.tap();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.waitForTimeout(350);
    const box = (await poster.boundingBox())!;
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  } else {
    await poster.focus();
    await page.keyboard.press("Shift+F10");
  }
  await page
    .getByRole(hasTouch ? "button" : "menuitem", { name: "About the picture", exact: true })
    .click();
  const details = page.getByRole("dialog", { name: "Ex Machina" });
  await expect(details.getByRole("link", { name: url })).toHaveAttribute("href", url);
  await details.getByRole("button", { name: "Close" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("menu")).toHaveCount(0);
});

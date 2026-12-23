import { saveVisit } from "./fixtures";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { list, mockBackend } from "./fixtures";

const uid = "qa-full-board-play";
const key = "tyl:board:" + uid;
const title = "Local game fixture";
const board = {
  uid,
  title,
  tiers: ["S", "A", "Pool"].map((label, i) => ({
    uid: label,
    label,
    isPool: i === 2,
    position: i,
  })),
  items: Array.from({ length: 91 }, (_, i) => ({
    uid: "c" + i,
    title: "Card " + i,
    imageUrl: "/favicon.svg",
    tierUid: i < 3 ? "S" : i === 3 ? "A" : "Pool",
    position: i,
    deletedAt: null,
  })),
};

async function openBoard(page: Page, fixture = board) {
  await mockBackend(page);
  await page.route("**/lists/sections", (r) => r.fulfill({ json: { sections: [] } }));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addInitScript(
    ({ key, board }) => {
      if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(board));
    },
    { key, board: fixture },
  );
  await page.goto("/b");
  await page
    .getByRole("link", { name: new RegExp(title) })
    .first()
    .click();
  await expect(page.getByRole("heading", { name: title })).toBeVisible();
}
/** The same with four cards in S and one in A. */
const five = {
  ...board,
  items: board.items.map((item, i) => ({ ...item, tierUid: i < 4 ? "S" : i === 4 ? "A" : "Pool" })),
};
const play = (page: Page) => page.getByRole("button", { name: "Play", exact: true });
const persisted = (page: Page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k)!), key);

// From 50 cards Quick sort stands in Bracket's place.
for (const { mode, cards } of [
  { mode: "Smart", cards: 91 },
  { mode: "Losers stay", cards: 91 },
  { mode: "King of the hill", cards: 91 },
  { mode: "Bracket", cards: 49 },
]) {
  test(`${mode} keeps all ${cards} cards and the same next duel after reloading`, async ({
    page,
  }) => {
    await openBoard(page, { ...board, items: board.items.slice(0, cards) });
    await play(page).click();
    await expect(page.locator(".play-cards")).toContainText(`All ${cards} cards`);
    const named = page.locator(".play-tile__name").getByText(mode, { exact: true });
    await page.locator("label.play-tile").filter({ has: named }).click();
    await page.getByRole("button", { name: /^Start/ }).click();
    const picks = page.getByRole("button", { name: /^Pick / });
    await picks.first().click();
    await expect.poll(async () => (await persisted(page)).play?.history?.length).toBe(1);
    await expect(page.getByRole("heading", { name: /Duel 2/ })).toBeVisible();
    const next = await picks.evaluateAll((els) => els.map((el) => el.getAttribute("aria-label")));
    const saved = (await persisted(page)).play;
    expect(saved.ids).toHaveLength(cards);
    expect(new Set(saved.ids).size).toBe(cards);
    // Smart carries the tiers it sorts into, the board's two ranked ones; the others none.
    expect(saved.tiers).toBe(mode === "Smart" ? 2 : undefined);
    await page.reload();
    await play(page).click();
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.getByRole("heading", { name: /Duel 2/ })).toBeVisible();
    expect(
      await picks.evaluateAll((els) => els.map((el) => el.getAttribute("aria-label"))),
    ).toEqual(next);
    expect((await persisted(page)).play.history).toEqual(saved.history);
  });
}

/** Three cards picked by hand on the board, played to the end, on the board. */
async function playPicked(page: Page, cards: number[], chip: string) {
  await openBoard(page, five);
  await play(page).click();
  await page.getByRole("button", { name: /Choose cards/ }).click();
  await page.getByRole("button", { name: "Pick on the list" }).click();
  const picking = page.getByRole("dialog", { name: "Pick cards to play" });
  for (const n of cards)
    await picking.getByRole("button", { name: `Card ${n}`, exact: true }).click();
  await picking.getByRole("button", { name: "Play 3 cards" }).click();
  await expect(page.locator(".play-cards")).toContainText(chip);
  await page.locator("label.play-tile").filter({ hasText: "Bracket" }).click();
  await page.getByRole("button", { name: /^Start/ }).click();
  const picks = page.getByRole("button", { name: /^Pick / });
  await picks.first().click();
  await expect(page.getByRole("heading", { name: "Final" })).toBeVisible();
  await picks.first().click();
  // The game ends on the board, its result already there and said in a window over it (artboard 35).
  const ready = page.getByRole("dialog", { name: "Your ranking is ready" });
  await expect(ready).toBeVisible();
  await expect(page.getByRole("heading", { name: "Your result" })).toHaveCount(0);
  await ready.getByRole("button", { name: "See my list" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
}

const labels = (tiles: Locator) =>
  tiles.evaluateAll((els) => els.map((el) => el.getAttribute("aria-label")));

test("applies a game over cards of two tiers with the other cards left in their places", async ({
  page,
}) => {
  await playPicked(page, [1, 2, 4], "3 chosen cards");
  await expect.poll(async () => (await persisted(page)).play).toBeNull();
  await page.reload();
  await expect(page.locator(".ranking .tile")).toHaveCount(91);
  const ranked = await labels(page.locator(".tier .tile"));
  expect([...ranked].sort()).toEqual([0, 1, 2, 3, 4].map((n) => `Card ${n}`));
  // The pool was outside the game: it keeps every card it had.
  expect(await labels(page.locator(".pool__items .tile"))).toEqual(
    board.items.slice(5).map((i) => i.title),
  );
});

test("orders one tier only: its unplayed card behind, the other tier and the pool untouched", async ({
  page,
}) => {
  await playPicked(page, [1, 2, 3], "3 cards from S");
  await expect.poll(async () => (await persisted(page)).play).toBeNull();
  await page.reload();
  await expect(page.locator(".ranking .tile")).toHaveCount(91);
  const [s, a] = [page.locator(".tier").nth(0), page.locator(".tier").nth(1)];
  const names = await labels(s.locator(".tile"));
  expect(new Set(names.slice(0, 3))).toEqual(new Set(["Card 1", "Card 2", "Card 3"]));
  expect(names[3]).toBe("Card 0");
  expect(await labels(a.locator(".tile"))).toEqual(["Card 4"]);
  expect(await labels(page.locator(".pool__items .tile"))).toEqual(
    board.items.slice(5).map((i) => i.title),
  );
});

test("reset requires confirmation and restores pool then tier order after reload", async ({
  page,
}) => {
  await openBoard(page);
  const more = page.locator(".list-head details.menu summary:not(.view-button)");
  const reset = page.getByRole("button", { name: "Put all cards back in Cards left", exact: true });
  await more.click();
  await reset.click();
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(page.locator(".tier .tile")).toHaveCount(4);
  await more.click();
  await reset.click();
  await page.goBack();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator(".tier .tile")).toHaveCount(4);
  await more.click();
  await reset.click();
  await page.getByRole("button", { name: "Put them back", exact: true }).click();
  const expected = [...board.items.slice(4), ...board.items.slice(0, 4)].map((i) => i.title);
  for (let i = 0; i < 2; i++) {
    await expect(page.locator(".pool__items .tile")).toHaveCount(91);
    expect(
      await page
        .locator(".pool__items .tile")
        .evaluateAll((els) => els.map((el) => el.getAttribute("aria-label"))),
    ).toEqual(expected);
    if (i === 0) await page.reload();
  }
  await more.click();
  await expect(reset).toBeDisabled();
});

test("one row fits first, last and selected posters above a classic scrollbar", async ({
  playwright,
  baseURL,
  hasTouch,
  browserName,
}, info) => {
  test.skip(hasTouch || browserName !== "chromium", "desktop browser with classic scrollbars");
  const browser = await playwright.chromium.launch({
    ignoreDefaultArgs: ["--hide-scrollbars"],
    args: ["--disable-features=OverlayScrollbar,FluentOverlayScrollbar"],
  });
  const page = await browser.newPage({ baseURL });
  try {
    await openBoard(page);
    for (const width of [960, 1600]) {
      await page.setViewportSize({ width, height: 950 });
      await page.addStyleTag({
        content: ".pool__items::-webkit-scrollbar { display:block; height:15px }",
      });
      const strip = page.locator(".pool--single .pool__items");
      const cards = strip.locator(".tile");
      for (const card of [cards.first(), cards.last()]) {
        await card.scrollIntoViewIfNeeded();
        await card.click();
        const geometry = await card.evaluate((el) => {
          const parent = el.closest(".pool__items")!;
          const style = getComputedStyle(el);
          const ring = Math.max(
            0,
            parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset),
          );
          const clip = parent.getBoundingClientRect();
          const tile = el.getBoundingClientRect();
          return {
            scrollbar: clip.height - parent.clientHeight,
            overflow: parent.scrollWidth - parent.clientWidth,
            top: tile.top - ring - clip.top,
            bottom: clip.top + parent.clientHeight - tile.bottom - ring,
          };
        });
        await info.attach("geometry-" + width, {
          body: JSON.stringify(geometry),
          contentType: "application/json",
        });
        expect(geometry.scrollbar).toBeGreaterThanOrEqual(15);
        expect(geometry.overflow).toBeGreaterThan(0);
        expect(geometry.top).toBeGreaterThanOrEqual(0);
        expect(geometry.bottom).toBeGreaterThanOrEqual(0);
      }
      const grip = page.getByRole("separator", { name: /rows/i });
      await grip.focus();
      await grip.press("ArrowUp");
      await expect(grip).toHaveAttribute("aria-valuenow", "2");
      await grip.press("ArrowDown");
      await expect(grip).toHaveAttribute("aria-valuenow", "1");
    }
  } finally {
    await browser.close();
  }
});

test("a guest can reset Mine and reopen it without altering the author's ranking", async ({
  page,
}) => {
  await mockBackend(page);
  await page.addInitScript((list) => {
    const key = "tyl:draft:" + list.id;
    if (!sessionStorage.getItem("seeded-legacy-ranking")) {
      sessionStorage.setItem("seeded-legacy-ranking", "1");
      localStorage.setItem(
        key,
        JSON.stringify({
          listId: list.id,
          itemCount: list.items.length,
          updatedAt: list.updatedAt,
          rows: [[1], [0]],
        }),
      );
    }
  }, list);
  await page.goto("/l/" + list.id);
  // A version begun here opens as one's own; Start from scratch asks nothing.
  const mine = page.getByRole("tablist");
  await expect(mine).toBeVisible();
  await page.getByLabel("More about this list").click();
  await page.locator(".menu__list").getByRole("button", { name: "Start from scratch" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await saveVisit(page);
  await page.reload();
  await expect(mine).toBeVisible();
  const pool = page.locator(".pool__items .tile");
  await expect(pool).toHaveCount(3);
  expect(await pool.evaluateAll((els) => els.map((el) => el.getAttribute("aria-label")))).toEqual([
    "Climax",
    "The Witch",
    "Ex Machina",
  ]);
  await page.getByRole("tab", { name: "Author’s ranking" }).click();
  await expect(page.locator(".tier .tile").first()).toHaveAttribute("aria-label", "Ex Machina");
});

// The picker names the area as the app does: the board, Ranked, or the tier.
const areaTitle: Record<string, string> = {
  "whole board": title,
  "two tiers": "Placed",
  "one occupied tier": "S",
};

for (const scope of ["whole board", "two tiers", "one occupied tier"]) {
  test("resumes the same 16 after reloading a saved sample from " + scope, async ({ page }) => {
    const items = board.items.map((item, i) => ({
      ...item,
      tierUid: scope === "one occupied tier" ? "S" : i < 25 ? "S" : i < 50 ? "A" : "Pool",
    }));
    await openBoard(page, { ...board, items });
    await play(page).click();
    await page.getByRole("button", { name: /Choose cards/ }).click();
    if (scope === "two tiers") await page.getByRole("checkbox", { name: /Cards left/ }).uncheck();
    if (scope === "one occupied tier") {
      // Everything on a board of one tier; ticking the tier alone only orders it.
      const only = page.getByRole("checkbox", { name: /^Tier S/ });
      await only.uncheck();
      await only.check();
      await expect(page.getByRole("checkbox", { name: /^Everything/ })).not.toBeChecked();
    }
    await page.getByRole("button", { name: "16", exact: true }).click();
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.locator(".play-cards")).toContainText(
      scope === "whole board" ? "16 chosen cards" : "16 cards from " + areaTitle[scope],
    );
    await page.locator("label.play-tile").filter({ hasText: "Bracket" }).click();
    await page.getByRole("button", { name: /^Start/ }).click();
    const pick = page.getByRole("button", { name: /^Pick / }).first();
    await pick.click();
    await expect.poll(async () => (await persisted(page)).play?.history.length).toBe(1);
    const original = (await persisted(page)).play;
    expect(original.ids).toHaveLength(16);
    if (scope === "one occupied tier") {
      expect(original.keepTier).toBe(true);
      expect(original.scope).toEqual(["S"]);
    }
    await page.reload();
    await play(page).click();
    await page.getByRole("button", { name: "Continue" }).click();
    for (let i = 1; i < 15; i++) {
      const heading = i === 14 ? "Final" : "Duel " + (i + 1) + " of 15";
      await expect(page.getByRole("heading", { name: heading })).toBeVisible();
      await pick.click();
    }
    // The last duel ends the game on the board, the 16 placed by it; Escape closes the window that says so.
    await expect(page.getByRole("dialog", { name: "Your ranking is ready" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect.poll(async () => (await persisted(page)).play).toBeNull();
    const placed = await labels(page.locator(".tier .tile"));
    const titles = new Map(board.items.map((item) => [item.uid, item.title]));
    for (const id of original.ids as string[]) expect(placed).toContain(titles.get(id));
  });
}

// QA 22.12, Д3: the words follow the rule. A list needs three cards for Play at
// all; the count comes from the same rule the button follows.
test("a list of two cards says Play needs three", async ({ page }) => {
  await openBoard(page, { ...board, items: board.items.slice(0, 2) });
  const button = play(page);
  await expect(button).toHaveAttribute("aria-disabled", "true");
  await expect(button).toHaveAttribute("title", "Play needs at least 3 cards.");
  await expect(button).toHaveAccessibleDescription("Play needs at least 3 cards.");
});

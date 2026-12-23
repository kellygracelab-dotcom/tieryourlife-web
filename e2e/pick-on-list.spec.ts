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

test("beside a saved game the picked cards start a new one, and only they are counted", async ({
  page,
  baseURL,
}) => {
  await openOwn(page, baseURL);
  await play(page).click();
  await page.locator("label.play-tile").filter({ hasText: "Bracket" }).click();
  await page.getByRole("button", { name: /^Start/ }).click();
  await page
    .getByRole("button", { name: /^Pick / })
    .first()
    .click();
  await expect(page.getByRole("heading", { name: /Duel 2/ })).toBeVisible();
  // Back is Continue later: the game is kept, the page stays.
  await page.goBack();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await toThePicking(page);
  await letter(page, /^Tier S/).click();
  await card(page, 4).click();
  await start(page).click();
  const begin = page.locator(".play-start");
  await expect(begin).toHaveText(/^Start new · Bracket · /);
  await expect(page.locator(".play-cards")).toHaveText(/^5 chosen cards/);
  await expect(page.getByText("Play will rearrange all 5 cards.")).toBeVisible();

  await page.locator(".play-cards").click();
  await page.getByRole("button", { name: "Pick on the list" }).click();
  await card(page, 7).click();
  await start(page).click();
  await expect(page.locator(".play-cards")).toHaveText(/^6 chosen cards/);
  await expect(page.getByText("Play will rearrange your 5 placed cards.")).toBeVisible();
  await expect(begin).toHaveText(/^Start new · Bracket · /);
  // The window's own Back and focus after the picking.
  await page.goBack();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(play(page)).toBeFocused();
  expect(new URL(page.url()).pathname).toBe(`/b/${UID}`);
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

/** An overflow the ring, the tick or the focus loses to an edge that clips it, in pixels; 0 when whole. */
const cutBy = (page: Page, id: string, reach: number) =>
  page.locator(`.pick [data-card="${id}"]`).evaluate((tile, out) => {
    const own = tile.getBoundingClientRect();
    const boxes = [
      {
        left: own.left - out,
        right: own.right + out,
        top: own.top - out,
        bottom: own.bottom + out,
      },
    ];
    const tick = tile.parentElement!.querySelector(".pick__tick");
    if (tick !== null) boxes.push(tick.getBoundingClientRect());
    let cut = 0;
    for (let up = tile.parentElement; up !== null; up = up.parentElement) {
      const { overflowX, overflowY } = getComputedStyle(up);
      if (overflowX === "visible" && overflowY === "visible") continue;
      const clip = up.getBoundingClientRect();
      for (const box of boxes)
        cut = Math.max(
          cut,
          clip.left - box.left,
          box.right - clip.right,
          clip.top - box.top,
          box.bottom - clip.bottom,
        );
    }
    return Math.round(cut * 10) / 10;
  }, reach);

const NAMES = ["Midsommar", "Ex Machina"];
/** 40 pictured cards: S and A have full lines and more on every width, the rest are left. */
const pictured = {
  ...list,
  itemCount: 60,
  tiers: [
    { label: "S", caption: "Masterpieces", colorLight: "#b03a32", colorDark: "#f1948c" },
    { label: "A", caption: null, colorLight: "#c06a25", colorDark: "#e9a867" },
  ],
  items: Array.from({ length: 60 }, (_, i) => ({
    title: NAMES[i] ?? `Card ${i}`,
    imageUrl: `https://pics.test/${i}.svg`,
    tierIndex: i < 20 ? 0 : i < 36 ? 1 : null,
  })),
};

for (const [width, height] of [
  [390, 844],
  [700, 900],
  [1280, 900],
] as const)
  for (const hl of ["en", "ar"]) {
    test(`the ring, the tick and the focus are whole at every edge, ${width} ${hl}`, async ({
      page,
      baseURL,
      hasTouch,
    }) => {
      test.skip(hasTouch, "measured at three widths in one browser");
      await page.setViewportSize({ width, height });
      await only(page, baseURL);
      await page.route("https://pics.test/**", (route) =>
        route.fulfill({
          contentType: "image/svg+xml",
          body: '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="60"><rect width="40" height="60" fill="#7a4b3a"/></svg>',
        }),
      );
      await page.route(`**/lists/${LIST_ID}`, (route) => route.fulfill({ json: pictured }));
      await page.goto(`/l/${LIST_ID}?hl=${hl}`);
      await page.locator(".play-button").first().click();
      await page.locator(".play-cards").click();
      await page.locator(".play-pick-on-list").click();
      await page.locator(".pick__all").click();
      const cards = page.locator(".pick [data-card]");
      await expect(page.locator(".pick__card--on")).toHaveCount(60);

      // Two pixels outside the card and one in, at most; the names clear of it.
      const ring = await page
        .locator(".pick__card--on")
        .first()
        .evaluate((el) => {
          const style = getComputedStyle(el, "::before");
          return { out: -parseFloat(style.left), line: parseFloat(style.borderLeftWidth) };
        });
      expect(ring).toEqual({ out: 2, line: 3 });
      for (const n of [0, 1]) {
        const clear = await cards.nth(n).evaluate((tile) => {
          const words = document.createRange();
          words.selectNodeContents(tile.querySelector(".tile__caption")!);
          const own = tile.getBoundingClientRect();
          return Math.min(
            ...[...words.getClientRects()].flatMap((line) => [
              line.left - own.left,
              own.right - line.right,
            ]),
          );
        });
        expect(clear).toBeGreaterThanOrEqual(0.9);
      }
      // A tier's caption clear of its ring.
      const letterClear = await page
        .locator(".pick__letter")
        .first()
        .evaluate((el) => {
          const words = document.createRange();
          words.selectNodeContents(el.querySelector(".tier__caption")!);
          const own = el.getBoundingClientRect();
          const style = getComputedStyle(el, "::before");
          const gap = parseFloat(/(\d+)px inset|inset.* (\d+)px/.exec(style.boxShadow)![1] ?? "0");
          const at = words.getBoundingClientRect();
          return (
            Math.min(at.left - own.left, own.right - at.right) -
            parseFloat(style.borderLeftWidth) -
            gap
          );
        });
      expect(letterClear).toBeGreaterThan(0);

      // By the keyboard through every card, both ways: each comes into sight whole.
      const ids = await cards.evaluateAll((els) =>
        els.map((el) => (el as HTMLElement).dataset.card!),
      );
      await page.keyboard.press("Tab");
      await cards.first().focus();
      const onward = hl === "ar" ? "ArrowLeft" : "ArrowRight";
      const backward = hl === "ar" ? "ArrowRight" : "ArrowLeft";
      const cuts: Record<string, number> = {};
      const look = async (id: string) => {
        await expect(page.locator(`.pick [data-card="${id}"]`)).toBeFocused();
        const cut = await cutBy(page, id, 5);
        if (cut > 0) cuts[id] = cut;
      };
      for (const id of ids) {
        await look(id);
        if (id !== ids.at(-1)) await page.keyboard.press(onward);
      }
      const style = await page.locator(".pick [data-card]:focus").evaluate((el) => ({
        width: getComputedStyle(el).outlineWidth,
        focus: getComputedStyle(el).outlineColor,
        ring: getComputedStyle(el.parentElement!, "::before").borderLeftColor,
      }));
      expect(style.width).toBe("2px");
      expect(style.focus).not.toBe(style.ring);
      for (const id of [...ids].reverse()) {
        await look(id);
        if (id !== ids[0]) await page.keyboard.press(backward);
      }
      expect(cuts).toEqual({});

      // The strip of Cards left at the very start and the very end of its scroll.
      const strip = page.locator(".pick__pool .pool__items");
      for (const end of [0, 1]) {
        await strip.evaluate((el, last) => {
          const way = getComputedStyle(el).direction === "rtl" ? -1 : 1;
          el.scrollTo(last * way * el.scrollWidth, last * el.scrollHeight);
        }, end);
        expect(await cutBy(page, end === 0 ? ids[36]! : ids.at(-1)!, 5)).toBe(0);
      }
    });
  }

// German has the longest hint: from 1200 it stands in the bar and must not push it out of shape.
for (const width of [1200, 1280])
  test(`the longest hint fits the bar at ${width}`, async ({ page, baseURL, hasTouch }) => {
    test.skip(hasTouch, "a computer's bar");
    await page.setViewportSize({ width, height: 900 });
    await only(page, baseURL);
    await page.goto(`/l/${LIST_ID}?hl=de`);
    await page.locator(".play-button").first().click();
    await page.locator(".play-cards").click();
    await page.locator(".play-pick-on-list").click();
    await page.locator(".pick__all").click();
    const bar = page.locator(".pick__bar");
    await expect(bar.locator(".pick__hint")).toContainText("Umschalt-Klick");
    const shape = await bar.evaluate((el) => ({
      height: el.getBoundingClientRect().height,
      spill: el.scrollWidth - el.clientWidth,
      hint: el.querySelector(".pick__hint")!.getBoundingClientRect().height,
      title: el.querySelector(".pick__title")!.getBoundingClientRect().height,
    }));
    expect(shape.spill).toBe(0);
    expect(shape.title).toBeLessThan(30);
    // Two lines at most, in the bar's own height.
    expect(shape.hint).toBeLessThanOrEqual(36);
    expect(shape.height).toBeLessThanOrEqual(61);
  });

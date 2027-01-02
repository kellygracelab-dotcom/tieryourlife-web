import { expect, test, type Page } from "@playwright/test";
import { mockBackend } from "./fixtures";
import { PIXEL, shot } from "./signedIn";

/*
 * The search beside the board and an open card (Danylo and Designer,
 * 02.01.2027, DESIGN A): the card stood over the whole column, and the search,
 * the count and the switch of the pool's place went with it.
 */

// A person's own scroll bars take their room here too.
test.use({ launchOptions: { ignoreDefaultArgs: ["--hide-scrollbars"] } });

const TEXT = "Only in winter, and with nobody talking.";
const LONG = Array.from({ length: 14 }, (_, at) => `${at + 1}. ${TEXT} ${TEXT}`).join("\n\n");
const AT = 1_790_000_000_000;
const COLOURS = ["#b03a32", "#d9822b", "#3d8b5a", "#3a64b0", "#6b4fa0"];

/** Twelve films, the last `left` of them not placed yet; the second has words of its own. */
const boardOf = (left: number, total = 12) => ({
  uid: "films",
  title: "Films for winter",
  displayMode: "WRAP",
  createdAt: AT,
  editedAt: AT,
  tiers: [..."SABCD", "Pool"].map((label, at) => ({
    uid: label,
    label,
    isPool: label === "Pool",
    position: at,
    colorLight: COLOURS[at] ?? "#888888",
    colorDark: COLOURS[at] ?? "#888888",
  })),
  items: Array.from({ length: total }, (_, at) => ({
    uid: `c${at}`,
    title: `Film ${at}`,
    imageUrl: `https://image.tmdb.org/t/p/w500/poster-${at * 30}.svg`,
    tierUid: at >= total - left ? "Pool" : "SABCD"[at % 5],
    position: at,
    deletedAt: null,
  })),
});

const poster = (hue: number) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="780" height="1170"><rect width="100%" height="100%" fill="hsl(${hue} 70% 45%)"/></svg>`;

interface Opened {
  left?: number;
  total?: number;
  dock?: "under" | "beside";
  locale?: string;
  theme?: string;
  words?: string;
}

async function openBoard(
  page: Page,
  {
    left = 0,
    total = 12,
    dock = "beside",
    locale = "en",
    theme = "dark",
    words = TEXT,
  }: Opened = {},
) {
  await mockBackend(page);
  await page.route("**/lists/sections", (r) => r.fulfill({ json: { sections: [] } }));
  await page.route(/poster-\d+\.svg/, (route) =>
    route.fulfill({
      contentType: "image/svg+xml",
      headers: { "access-control-allow-origin": "*" },
      body: poster(Number(/poster-(\d+)/.exec(route.request().url())![1])),
    }),
  );
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addInitScript(
    ({ board, said, kept, tongue, look }) => {
      localStorage.setItem("tyl:locale", tongue);
      localStorage.setItem("tyl:theme", look);
      if (localStorage.getItem("tyl:board:films") !== null) return;
      const band = { dock: kept, rows: 1 };
      localStorage.setItem("tyl:pool-dock", JSON.stringify({ wide: band, narrow: band }));
      localStorage.setItem("tyl:board:films", JSON.stringify(board));
      localStorage.setItem(
        "tyl:note:films",
        JSON.stringify({ c1: { text: said, createdAt: 1, updatedAt: 1 } }),
      );
    },
    { board: boardOf(left, total), said: words, kept: dock, tongue: locale, look: theme },
  );
  await page.goto("/b/films");
  await expect(page.locator(".tier [data-item]")).toHaveCount(total - left);
  await page.evaluate(() => document.fonts.ready);
}

/** A card by its name: the board numbers its cards by the rows. */
const tile = (page: Page, at: number) =>
  page.locator(`.tile[data-item]`).filter({ hasText: new RegExp(`^Film ${at}$`) });
const panel = (page: Page) => page.locator(".card-panel");
const thoughts = (page: Page) => page.getByRole("textbox", { name: /^Your thoughts on / });
const search = (page: Page) => page.locator("#card-input");
const beside = (page: Page) => page.getByRole("button", { name: "Cards beside the tiers" });
const under = (page: Page) => page.getByRole("button", { name: "Cards under the tiers" });
const boxOf = async (page: Page, query: string) => (await page.locator(query).boundingBox())!;

async function openCard(page: Page, at: number) {
  await tile(page, at).dblclick();
  await expect(panel(page)).toBeVisible();
}

/** The quick catalogues' answers at once, the whole search's held back until `come` is called. */
async function catalogues(page: Page) {
  let come: () => void = () => undefined;
  const held = new Promise<void>((resolve) => (come = resolve));
  await page.route("https://img.test/**", (route) =>
    route.fulfill({ contentType: "image/png", body: PIXEL }),
  );
  await page.route("**/lists/pictures?*", async (route) => {
    const asked = new URL(route.request().url()).searchParams;
    const quick = asked.get("part") === "quick";
    if (!quick) await held;
    const hits = (source: string, count: number) =>
      Array.from({ length: count }, (_, at) => ({
        id: `${source}:${at}`,
        title: `${asked.get("q")} ${source} ${at}`,
        subtitle: "2019",
        imageUrl: `https://img.test/${source}${at}.png`,
        thumbUrl: null,
        source,
        kind: source === "igdb" ? "game" : "movie",
      }));
    return route.fulfill({
      json: {
        items: [...hits("tmdb", 4), ...(quick ? [] : hits("igdb", 20))],
        hasMore: !quick,
        notices: [],
        ...(quick ? { rest: true } : {}),
      },
    });
  });
  return () => come();
}

test.beforeEach(({ hasTouch }) => {
  test.skip(hasTouch, "a computer's window");
});

for (const left of [0, 4]) {
  test(`a card opened over the dock keeps the search as the cards go beside the board, and back: ${left} left`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openBoard(page, { left, dock: "under" });
    await openCard(page, 1);
    const board = await boxOf(page, ".board");
    await thoughts(page).click();
    await page.keyboard.press("Control+End");
    await page.keyboard.type(" And aga");
    await search(page).fill("salt");

    const all = async () => {
      await expect(page.locator(".pool__title")).toHaveText(
        left === 0 ? "Cards left · 0" : /^4 cards left/,
      );
      await expect(search(page)).toBeInViewport();
      await expect(search(page)).toHaveValue("salt");
      await expect(beside(page)).toBeInViewport();
      await expect(under(page)).toBeInViewport();
      await expect(panel(page)).toBeInViewport({ ratio: 1 });
      await expect(thoughts(page)).toHaveValue(`${TEXT} And aga`);
      const now = await boxOf(page, ".board");
      expect([now.x, now.width]).toEqual([board.x, board.width]);
    };
    await beside(page).click();
    await expect(page.locator(".ranking--under")).toHaveCount(0);
    await all();
    // Under the search and its line, in the same column.
    const pool = await boxOf(page, ".pool");
    const card = await boxOf(page, ".card-panel");
    expect(card.y).toBeCloseTo(pool.y + pool.height, 0);
    expect([card.x, card.width]).toEqual([pool.x, pool.width]);
    await shot(page, `side-search-beside-${left}`);
    await under(page).click();
    await expect(page.locator(".ranking--under")).toHaveCount(1);
    await all();
    await shot(page, `side-search-under-${left}`);
    // What the keys do is still said, and nothing offers to open what is open.
    await expect(page.getByRole("button", { name: "Open", exact: true })).toHaveCount(0);
    await expect(page.locator(".picked-ways__keys").last()).toBeVisible();
  });
}

test("a search stands in the open card's place, and the card comes back as it was left", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1366, height: 650 });
  await openBoard(page, { words: LONG });
  const come = await catalogues(page);
  await openCard(page, 1);
  await thoughts(page).click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type(" half a wo");
  const scroller = page.locator(".card-panel__scroll");
  await scroller.evaluate((box) => (box.scrollTop = 333));
  const column = await boxOf(page, ".ranking__side");

  const field = await boxOf(page, "#card-input");
  await search(page).click();
  await page.keyboard.type("salt");
  await expect(page.locator(".cards__pick")).toHaveCount(4);
  await expect(panel(page)).toBeHidden();
  expect(await boxOf(page, "#card-input")).toMatchObject({ x: field.x, y: field.y });
  // The rest of the answers moves none of those already there (#480).
  const places = () =>
    page.locator(".cards__pick").evaluateAll((all) =>
      all.slice(0, 4).map((one) => {
        const { x, y, width, height } = one.getBoundingClientRect();
        return [x, y, width, height].map(Math.round);
      }),
    );
  const before = await places();
  come();
  await expect(page.locator(".cards__pick")).toHaveCount(24);
  expect(await places()).toEqual(before);
  await shot(page, "side-search-answers");
  // The column stays as it is, and the answers go under the search in it.
  expect(await boxOf(page, ".ranking__side")).toEqual(column);
  const answers = page.locator(".cards__found");
  await answers.hover();
  await page.mouse.wheel(0, 5000);
  await expect(page.getByRole("button", { name: "Show more" })).toBeInViewport();
  await expect(search(page)).toBeInViewport();

  // Another card pressed: it is shown, and the words wait in the field.
  await tile(page, 2).click();
  await expect(panel(page).getByRole("heading")).toHaveText("Film 2");
  await expect(answers).toHaveCount(0);
  await expect(search(page)).toHaveValue("salt");
  await search(page).click();
  await expect(answers).toBeVisible();
  await expect(panel(page)).toBeHidden();
  await tile(page, 1).click();
  await expect(panel(page)).toBeVisible();
  await expect(thoughts(page)).toHaveValue(`${LONG} half a wo`);

  // The words gone, by the keyboard alone, the card is where it was read.
  await scroller.evaluate((box) => (box.scrollTop = 222));
  await search(page).click();
  await expect(panel(page)).toBeHidden();
  await page.keyboard.press("Escape");
  await expect(search(page)).toHaveValue("");
  await expect(panel(page)).toBeVisible();
  expect(await scroller.evaluate((box) => box.scrollTop)).toBe(222);
  await expect(thoughts(page)).toHaveValue(`${LONG} half a wo`);
  const whole = await thoughts(page).evaluate((box) => box.scrollHeight - box.clientHeight);
  expect(whole).toBeLessThanOrEqual(0);
});

test("a card opened from the keyboard is shown over the answers, and a find added leaves it open", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openBoard(page, { left: 1 });
  const come = await catalogues(page);
  come();
  await openCard(page, 1);
  await search(page).click();
  await page.keyboard.type("salt");
  await expect(page.locator(".cards__pick")).toHaveCount(24);
  await tile(page, 3).focus();
  await page.keyboard.press("Enter");
  await expect(panel(page).getByRole("heading")).toHaveText("Film 3");
  await expect(page.locator(".cards__found")).toHaveCount(0);
  await search(page).click();
  await page.locator(".cards__pick").first().click();
  await search(page).fill("");
  await expect(panel(page).getByRole("heading")).toHaveText("Film 3");
  await expect(page.locator(".pool__title")).toHaveText(/^2 cards left/);
});

test("the count over an open card leads back to the cards left, and takes a card of a row", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openBoard(page, { left: 4 });
  await expect(page.locator(".pool__back")).toHaveCount(0);
  await openCard(page, 1);
  await expect(page.locator(".pool__items")).toBeHidden();
  const back = page.getByRole("button", { name: "4 cards left" });
  await expect(back).toBeVisible();
  // + Add in the head is for a search out of sight.
  await expect(page.locator(".ranking__add")).toHaveCount(0);

  const drop = async (at: number, query: string) => {
    const from = (await tile(page, at).boundingBox())!;
    const to = await boxOf(page, query);
    await page.mouse.move(from.x + 30, from.y + 40);
    await page.mouse.down();
    await page.mouse.move(from.x + 50, from.y + 60, { steps: 4 });
    await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 8 });
    if (query !== ".card-panel") await expect(page.locator(".pool")).toHaveClass(/pool--target/);
    await shot(page, `side-search-drop-${at}`);
    await page.mouse.up();
  };
  await drop(2, ".pool__tools");
  await expect(page.locator(".pool__title")).toHaveText(/^5 cards left/);
  await drop(3, ".pool__lead");
  const more = page.getByRole("button", { name: "6 cards left" });
  await expect(more).toBeVisible();
  // The card itself is no place to drop one.
  await drop(4, ".card-panel");
  await expect(more).toBeVisible();

  await more.click();
  await expect(panel(page)).toHaveCount(0);
  const items = page.locator(".pool__items [data-item]");
  await expect(items).toHaveCount(6);
  await expect(items.nth(4)).toHaveText("Film 2");
  await expect(items.nth(5)).toHaveText("Film 3");
});

test("with every card placed a card let go over the search is the first one left", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openBoard(page);
  await openCard(page, 1);
  await expect(page.locator(".pool__title")).toHaveText("Cards left · 0");
  await expect(page.locator(".pool__back")).toHaveCount(0);
  const from = (await tile(page, 2).boundingBox())!;
  const to = await boxOf(page, ".pool__tools");
  await page.mouse.move(from.x + 30, from.y + 40);
  await page.mouse.down();
  await page.mouse.move(to.x + 100, to.y + 10, { steps: 10 });
  await page.mouse.up();
  await expect(page.getByRole("button", { name: "1 card left" })).toBeVisible();
  await expect(panel(page)).toBeVisible();
});

test("the keys stay the board's, and a card closed by a button has the focus", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openBoard(page, { left: 4 });
  const row = (at: number) => page.locator(".tier").nth(at);
  await openCard(page, 1);
  await page.keyboard.press("ArrowRight");
  await expect(row(1).locator("[data-item]").nth(1)).toHaveText("Film 1");
  await page.keyboard.press("1");
  const last = row(0).locator("[data-item]").last();
  await expect(last).toHaveText("Film 1");
  await expect(panel(page).getByRole("heading")).toHaveText("Film 1");
  // Out of the words first, then the card.
  await thoughts(page).click();
  await page.keyboard.type("5");
  await expect(last).toHaveText("Film 1");
  await page.keyboard.press("Escape");
  await expect(panel(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(panel(page)).toHaveCount(0);
  await expect(page.locator(".pool__items")).toBeVisible();

  for (const way of ["Close", "4 cards left"]) {
    // A third press within 300 ms would be the double one's again.
    await page.waitForTimeout(400);
    await openCard(page, 1);
    await page.getByRole("button", { name: way, exact: true }).focus();
    await page.keyboard.press("Enter");
    await expect(panel(page)).toHaveCount(0);
    await expect(tile(page, 1)).toBeFocused();
  }
});

test("One by one over an open card shows the cards left one at a time", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openBoard(page, { left: 4 });
  await openCard(page, 1);
  await page.getByRole("button", { name: "One by one" }).click();
  await expect(panel(page)).toHaveCount(0);
  await expect(page.locator(".one")).toBeVisible();
});

for (const [width, height] of [
  [1200, 800],
  [1366, 650],
  [1440, 900],
  [1920, 1080],
] as const) {
  test(`the column ends where the page's content does, and a card opened in it moves no board: ${width}x${height}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await openBoard(page, { left: 4, words: LONG });
    const edges = async () => {
      const board = await boxOf(page, ".board");
      const pool = await boxOf(page, ".pool");
      // The list's own head, its last button's 40 px round edge: as the board, in the page's column.
      const head = await page.evaluate(() =>
        Math.max(
          ...[...document.querySelectorAll(".list-head button")].map(
            (one) => one.getBoundingClientRect().right,
          ),
        ),
      );
      return { board, pool, head };
    };
    const shut = await edges();
    expect(shut.pool.x + shut.pool.width).toBeCloseTo(shut.head, 0);
    expect(shut.pool.x - shut.board.x - shut.board.width).toBeCloseTo(24, 0);
    await openCard(page, 1);
    const open = await edges();
    expect(open.board).toEqual(shut.board);
    expect([open.pool.x, open.pool.y, open.pool.width]).toEqual([
      shut.pool.x,
      shut.pool.y,
      shut.pool.width,
    ]);
    const card = await boxOf(page, ".card-panel");
    expect([card.x, card.width]).toEqual([shut.pool.x, shut.pool.width]);
    expect(height - card.y - card.height).toBeCloseTo(24, 0);
    // Only the card scrolls.
    await page.locator(".card-panel__scroll").hover();
    await page.mouse.wheel(0, 300);
    await expect
      .poll(() => page.locator(".card-panel__scroll").evaluate((box) => box.scrollTop))
      .toBeGreaterThan(100);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    const poster = await boxOf(page, ".card-panel .card-poster");
    expect([poster.width, poster.height].map(Math.round)).toEqual(
      height < 760 ? [80, 120] : [120, 180],
    );
    await shot(page, `side-search-open-${width}`);
    // At the page's foot the search is still whole under the head.
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const head = await boxOf(page, ".list-head");
    expect((await boxOf(page, ".pool")).y).toBeGreaterThanOrEqual(head.y + head.height);
    await shot(page, `side-search-foot-${width}`);
    if (width >= 1600) return;
    await under(page).click();
    await expect(page.locator(".ranking--under")).toHaveCount(1);
    expect((await boxOf(page, ".board")).width).toBe(shut.board.width);
  });
}

for (const locale of ["en", "ru", "uk", "de", "es", "fr", "ja", "pl", "pt-BR", "tr", "ar"]) {
  test(`the count, the search and Open stand 12 apart, and nothing moves as a card is picked: ${locale}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const theme = locale === "ar" || locale === "de" ? "light" : "dark";
    await openBoard(page, { left: 127, total: 139, locale, theme });
    const places = () =>
      page.evaluate(() => {
        const box = (query: string) => document.querySelector(query)!.getBoundingClientRect();
        const rtl = document.documentElement.dir === "rtl";
        const [pool, lead, tools] = [box(".pool"), box(".pool__lead"), box(".pool__tools")];
        const [say, items, dock] = [box(".pool__say"), box(".pool__items"), box(".dock")];
        const [title, one] = [box(".pool__title"), box(".one-toggle")];
        return {
          lead: lead.height,
          search: [tools.top - lead.bottom, tools.height],
          open: [say.top - tools.bottom, say.height],
          cards: items.top - say.bottom,
          end: rtl ? dock.left - pool.left : pool.right - dock.right,
          between: rtl ? one.left - dock.right : dock.left - one.right,
          free: (rtl ? title.left - one.right : one.left - title.right) >= 30,
          words: box(".one-toggle__label").width > 2,
        };
      });
    const wanted = {
      lead: 32,
      search: [12, 36],
      open: [12, 36],
      cards: 12,
      end: 16,
      between: 8,
      free: true,
      words: true,
    };
    expect(await places()).toEqual(wanted);
    const hint = page.locator(".pool__hint-words");
    const cut = () => hint.evaluate((line) => line.scrollHeight - line.clientHeight);
    expect(await cut()).toBeLessThanOrEqual(0);
    await shot(page, `side-search-${locale}-none`);
    await tile(page, 1).click();
    await expect(page.locator(".pool__say--picked")).toBeVisible();
    expect(await places()).toEqual(wanted);
    await shot(page, `side-search-${locale}-picked`);
    await page.keyboard.press("Escape");
    expect(await places()).toEqual(wanted);

    // The card open: the same head, with the way back beside the count.
    await page.waitForTimeout(400);
    await openCard(page, 1);
    const open = await places();
    expect({ ...open, open: null, cards: null }).toEqual({ ...wanted, open: null, cards: null });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
      await page.evaluate(() => document.documentElement.clientWidth),
    );
    await shot(page, `side-search-${locale}-open`);
  });
}

test("with every card placed the row under the search is there too, with what to do in it", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openBoard(page);
  const heights = async () => [
    (await boxOf(page, ".pool")).height,
    (await boxOf(page, ".dock")).x,
    (await boxOf(page, ".pool__say")).height,
  ];
  const before = await heights();
  await expect(page.locator(".pool__hint-words")).toHaveText(
    "Pick a card, then tap a tier or press 1–5",
  );
  await shot(page, "side-search-none-left");
  await tile(page, 1).click();
  await expect(page.getByRole("button", { name: "Open", exact: true })).toBeVisible();
  expect(await heights()).toEqual(before);
  await page.keyboard.press("Escape");
  expect(await heights()).toEqual(before);
});

test("a list of names is pasted over an open card, all of its window in sight on a low screen", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1366, height: 650 });
  await openBoard(page, { left: 4, theme: "light", words: LONG });
  await openCard(page, 1);
  await page.getByRole("button", { name: "Paste a list of names" }).click();
  const box = page.locator(".cards__paste--open");
  await expect(box).toBeInViewport({ ratio: 1 });
  const middle = (await box.boundingBox())!;
  const over = await page.evaluate(
    ([x, y]) => document.elementFromPoint(x!, y!)?.closest(".cards__paste--open") !== null,
    [middle.x + middle.width / 2, middle.y + middle.height - 8],
  );
  expect(over).toBe(true);
  await shot(page, "side-search-paste");
});

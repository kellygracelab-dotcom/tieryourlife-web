import { expect, test, type Page } from "@playwright/test";
import { mockBackend } from "./fixtures";
import { PIXEL, shot } from "./signedIn";

/*
 * The slow catalogues answer a moment after the quick ones, and what a person
 * already sees stays where it is then (Coordinator and Designer, 02.01.2027):
 * the lines that came over the answers pushed them down, and under the board
 * "Looking in more places…" went from below them and let them fall.
 */

// The bars of the scrolling rows take room here, as they do in a person's window.
test.use({ launchOptions: { ignoreDefaultArgs: ["--hide-scrollbars"] } });

interface Hit {
  source: string;
  title?: string;
  credit?: string;
}
interface Answer {
  hits?: readonly Hit[];
  hasMore?: boolean;
  notices?: readonly string[];
  searchedAs?: { text: string; how: string };
  /** Refused with this status instead. */
  status?: number;
}

const many = (source: string, count: number): Hit[] =>
  Array.from({ length: count }, () => ({ source }));
const LONG = "Hades and the very long name of a game that no phone has room for in one line of it";

/** What the quick catalogues say, and what the whole search adds to it or says instead. */
const CASES: Record<string, { first?: Answer; whole: Answer }> = {
  "nothing new": { whole: {} },
  "games, and IGDB's line with them": { whole: { hits: many("igdb", 3) } },
  "the first name of a source": {
    first: { hits: many("other", 4) },
    whole: { hits: many("tmdb", 3) },
  },
  "games after a source with no name": {
    first: { hits: many("other", 4) },
    whole: { hits: many("igdb", 3) },
  },
  "Show more": { whole: { hasMore: true } },
  "a search that could not finish": { whole: { status: 500 } },
  "the searches used up": { whole: { status: 429 } },
  "a notice": { whole: { notices: ["webOff"] } },
  "a notice gone": { first: { hits: many("tmdb", 4), notices: ["webOff"] }, whole: {} },
  "other words searched": { whole: { searchedAs: { text: "Hades", how: "spelling" } } },
  "more answers than the row has room for": { whole: { hits: many("anilist", 24) } },
  "a photographer's name": {
    whole: { hits: [{ source: "wikidata", credit: "Somebody with a long name ".repeat(4) }] },
  },
  "the answer Enter adds, with a long name": {
    // A page of the web is never marked by itself: the mark comes with the rest.
    first: { hits: [{ source: "web", title: "Something else" }] },
    whole: { hits: [{ source: "anilist", title: LONG }] },
  },
  "a long name among the first": {
    first: { hits: [{ source: "tmdb" }, { source: "tmdb", title: LONG }] },
    whole: {},
  },
  "all of it": {
    whole: {
      hits: [
        ...["igdb", "steam", "wikidata", "openlibrary", "inaturalist", "web"].map((source) => ({
          source,
          credit: "Rosino",
        })),
        ...many("anilist", 20),
      ],
      hasMore: true,
      notices: ["webDailyLimit"],
    },
  },
};

const hitsOf = (hits: readonly Hit[], part: string) =>
  hits.map(({ source, title, credit }, at) => ({
    id: `${source}:${part}${at}`,
    title: title ?? `Hades ${part} ${at}`,
    subtitle: "2020",
    imageUrl: `https://img.test/${part}${at}.png`,
    thumbUrl: null,
    source,
    kind: source === "igdb" ? "game" : "movie",
    ...(credit === undefined
      ? {}
      : { credit, attribution: { source, author: credit, license: "CC BY-SA 4.0" } }),
  }));

/** The catalogues' answers, the whole search's kept back until `come` is called. */
async function catalogues(page: Page) {
  let now = CASES["nothing new"]!;
  let come: () => void = () => undefined;
  let held = Promise.resolve();
  await page.route("https://img.test/**", (route) =>
    route.fulfill({ contentType: "image/png", body: PIXEL }),
  );
  await page.route("**/lists/pictures?*", async (route) => {
    const asked = new URL(route.request().url()).searchParams;
    const quick = asked.get("part") === "quick";
    if (asked.get("q") !== "Hades") {
      return route.fulfill({ json: { items: [], hasMore: false, notices: [] } });
    }
    const first = now.first ?? { hits: many("tmdb", 4) };
    const whole = now.whole;
    const said = quick ? first : whole;
    if (!quick) await held;
    if (said.status !== undefined) {
      const limit = { code: "SEARCH_LIMIT", retryAt: Date.now() + 25 * 60_000 };
      return route.fulfill({
        status: said.status,
        json: { error: "no", ...(said.status === 429 ? limit : {}) },
      });
    }
    return route.fulfill({
      json: {
        items: [
          ...hitsOf(first.hits ?? [], "first"),
          ...(quick ? [] : hitsOf(whole.hits ?? [], "later")),
        ],
        hasMore: !quick && said.hasMore === true,
        notices: said.notices ?? [],
        ...(said.searchedAs === undefined ? {} : { searchedAs: said.searchedAs }),
        ...(quick ? { rest: true } : {}),
      },
    });
  });
  return {
    next(name: string) {
      now = CASES[name]!;
      held = new Promise((resolve) => (come = resolve));
    },
    come: () => come(),
  };
}

/** Where the answers stand, and the places to look over them, by name. */
const places = (page: Page) =>
  page.locator(".cards__pick").evaluateAll((all) =>
    all.map((one) => {
      const { x, y } = one.getBoundingClientRect();
      return { id: one.querySelector(".cards__pick-title")!.textContent, x, y };
    }),
  );

const openBoard = async (page: Page, dock: "under" | "beside", locale = "en") => {
  await page.addInitScript(
    ([mode, tongue]) => {
      localStorage.setItem("tyl:locale", tongue!);
      localStorage.setItem(
        "tyl:pool-dock",
        JSON.stringify({ narrow: { dock: mode }, wide: { dock: mode } }),
      );
      localStorage.setItem(
        "tyl:board:mine",
        JSON.stringify({
          uid: "mine",
          title: "My games",
          category: "games",
          editedAt: 2_000_000,
          publishedId: null,
          tiers: [
            ...["S", "A"].map((label, position) => ({
              ...{ uid: `t${position}`, label, caption: null, isPool: false, position },
              ...{ colorLight: "#b03a32", colorDark: "#f1948c" },
            })),
            { uid: "pool", label: "Pool", isPool: true, position: 9 },
          ],
          items: [],
        }),
      );
    },
    [dock, locale] as const,
  );
};

/** One search: the quick answers, then the rest, and nothing of the first ones moved. */
async function stays(
  page: Page,
  name: string,
  search: Awaited<ReturnType<typeof catalogues>>,
  picture?: string,
) {
  search.next(name);
  await page.goto("/b/mine");
  await expect(page.locator(".list-head")).toBeVisible();
  if (page.viewportSize()!.width < 840) await page.locator(".first-cards__field").first().tap();
  await page.locator("#card-input").fill("Hades");
  await expect(page.locator(".cards__pick").first()).toBeVisible();
  const block = page.locator(".cards__sources");
  // Never an empty place, and always as high.
  await expect(block).toHaveText(/\S/);
  expect((await block.boundingBox())!.height, name).toBe(32);
  const before = await places(page);
  if (picture !== undefined) await shot(page, `${picture}-1`);
  const answered = page.waitForResponse(
    (one) => one.url().includes("/lists/pictures?") && !one.url().includes("part=quick"),
  );
  search.come();
  await answered;
  const { whole } = CASES[name]!;
  const count = before.length + (whole.hits?.length ?? 0);
  await expect(page.locator(".cards__pick")).toHaveCount(count);
  if (whole.status !== undefined) {
    await expect(page.locator(".cards__found")).toContainText(
      whole.status === 429 ? /Too many picture searches/ : /Couldn’t finish the search/,
    );
  } else {
    await expect(page.locator(".cards__found")).not.toContainText("Looking in more places…");
  }
  // Two frames: the lines are laid out and the row's bar is drawn.
  await page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
  );
  if (picture !== undefined) await shot(page, `${picture}-2`);
  expect((await places(page)).slice(0, before.length), name).toEqual(before);
  expect((await block.boundingBox())!.height, name).toBe(32);

  const games = whole.hits?.some(({ source }) => source === "igdb") === true;
  const igdb = block.getByRole("link", { name: "Games metadata is powered by IGDB.com" });
  await expect(igdb).toHaveCount(games ? 1 : 0);
  if (games) {
    await expect(igdb).toBeInViewport({ ratio: 1 });
    // Whole, not cut, and nothing of the block over its edge.
    expect(await igdb.evaluate((one) => one.scrollWidth <= one.clientWidth + 1)).toBe(true);
    const [own, its] = [(await block.boundingBox())!, (await igdb.boundingBox())!];
    expect(its.x).toBeGreaterThanOrEqual(own.x - 0.5);
    expect(its.x + its.width).toBeLessThanOrEqual(own.x + own.width + 0.5);
  }
}

const COMPUTER = [
  { width: 1440, height: 900, dock: "under" },
  { width: 1000, height: 800, dock: "under" },
  // A laptop's low window: the panel is as high as it may be.
  { width: 1366, height: 650, dock: "under" },
  { width: 1440, height: 900, dock: "beside" },
] as const;
const PHONE = [
  { width: 390, height: 844, dock: "under" },
  { width: 320, height: 640, dock: "under" },
] as const;

for (const { width, height, dock } of [...COMPUTER, ...PHONE]) {
  const where = width < 840 ? "on a phone" : `with the cards ${dock} the board`;
  test(`the answers of a search stay where they are when more come, ${where}, ${width} wide`, async ({
    page,
    hasTouch,
  }) => {
    test.skip(hasTouch !== width < 840, "the other kind of window");
    test.slow();
    await mockBackend(page);
    const search = await catalogues(page);
    await page.setViewportSize({ width, height });
    await openBoard(page, dock);
    for (const name of Object.keys(CASES)) {
      const at = Object.keys(CASES).indexOf(name);
      await test.step(name, () =>
        stays(page, name, search, `still-${width}-${dock}-${at}-${test.info().project.name}`),
      );
    }
  });
}

for (const locale of ["de", "ar"]) {
  test(`the answers of a search stay where they are in ${locale}`, async ({ page, hasTouch }) => {
    await mockBackend(page);
    const search = await catalogues(page);
    await page.setViewportSize(
      hasTouch ? { width: 320, height: 640 } : { width: 1000, height: 800 },
    );
    await openBoard(page, "under", locale);
    await stays(page, "all of it", search, `still-${locale}-${test.info().project.name}`);
  });
}

/** Fourteen answers to a page, one page more, and then the searches used up. */
async function pagesOf(page: Page) {
  await page.route("https://img.test/**", (route) =>
    route.fulfill({ contentType: "image/png", body: PIXEL }),
  );
  await page.route("**/lists/pictures?*", (route) => {
    const at = Number(new URL(route.request().url()).searchParams.get("page") ?? "1");
    if (at === 3) {
      const retryAt = Date.now() + 25 * 60_000;
      return route.fulfill({
        status: 429,
        json: { error: "no", code: "SEARCH_LIMIT", retryAt },
      });
    }
    return route.fulfill({
      json: { items: hitsOf(many("tmdb", 14), `page${at}-`), hasMore: true, notices: [] },
    });
  });
}

for (const dock of ["under", "beside"] as const) {
  test(`Show more pressed from the keyboard leaves the focus on the answers, the cards ${dock} the board`, async ({
    page,
    hasTouch,
  }) => {
    test.skip(hasTouch, "a keyboard's");
    await mockBackend(page);
    await pagesOf(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await openBoard(page, dock);
    await page.goto("/b/mine");
    await page.locator("#card-input").fill("Hades");
    const tiles = page.locator(".cards__pick");
    const more = page.getByRole("button", { name: "Show more" });
    await expect(tiles).toHaveCount(14);
    await more.focus();
    await more.press("Enter");
    await expect(tiles).toHaveCount(28);
    await expect(tiles.nth(14)).toBeFocused();
    await expect(tiles.nth(14)).toBeInViewport();
    // No more came, only when they may: the last answer has it.
    await more.focus();
    await more.press("Enter");
    await expect(page.getByText(/^Too many picture searches\. More pictures at /)).toBeVisible();
    await expect(tiles.nth(27)).toBeFocused();
  });
}

test("a wheel turns the row of answers under the board sideways, and is given back at its end", async ({
  page,
  hasTouch,
}) => {
  test.skip(hasTouch, "a mouse's");
  await mockBackend(page);
  await pagesOf(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await openBoard(page, "under");
  await page.goto("/b/mine");
  await page.locator("#card-input").fill("Hades");
  await expect(page.locator(".cards__pick")).toHaveCount(14);
  await page.locator(".cards__pick").nth(3).hover();
  const along = () => page.locator(".cards__picks").evaluate((row) => row.scrollLeft);
  await page.mouse.wheel(0, 200);
  await expect.poll(along).toBeGreaterThan(100);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  await page.mouse.wheel(0, 5000);
  const end = await page
    .locator(".cards__picks")
    .evaluate((row) => row.scrollWidth - row.clientWidth);
  await expect.poll(along).toBeCloseTo(end, 0);
});

test("the arrow keys go to a card with a long name, and no answer moves", async ({
  page,
  hasTouch,
}) => {
  await mockBackend(page);
  const search = await catalogues(page);
  const sizes = hasTouch ? PHONE : COMPUTER;
  for (const { width, height, dock } of sizes) {
    search.next("a long name among the first");
    await page.setViewportSize({ width, height });
    await openBoard(page, dock);
    await page.goto("/b/mine");
    if (hasTouch) await page.locator(".first-cards__field").first().tap();
    await page.locator("#card-input").fill("Hades");
    await expect(page.locator(".cards__pick")).toHaveCount(2);
    search.come();
    await expect(page.locator(".cards__found")).not.toContainText("Looking in more places…");
    const before = await places(page);
    await page.locator("#card-input").press("ArrowDown");
    const line = page.locator(".cards__enter-line");
    await expect(line).toContainText(LONG);
    await expect(line).toHaveAttribute("title", LONG);
    expect(await places(page), `${width} ${dock}`).toEqual(before);
  }
});

test("Show more stands at the end of the row under the board, and the row stays where it was scrolled", async ({
  page,
  hasTouch,
}) => {
  test.skip(hasTouch, "the row under the board");
  await mockBackend(page);
  await pagesOf(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await openBoard(page, "under");
  await page.goto("/b/mine");
  await page.locator("#card-input").fill("Hades");
  const tiles = page.locator(".cards__pick");
  const next = page.locator(".cards__next");
  const more = page.getByRole("button", { name: "Show more" });
  await expect(tiles).toHaveCount(14);
  await more.scrollIntoViewIfNeeded();
  const box = async (one: typeof next) => (await one.boundingBox())!;
  const [own, last] = [await box(next), await box(tiles.last().locator(".cards__pick-picture"))];
  expect(own.y).toBeCloseTo(last.y, 0);
  expect(own.height).toBeCloseTo(last.height, 0);
  expect(own.x).toBeGreaterThan(last.x + last.width);
  await shot(page, "still-more-1");
  const was = await box(tiles.last());
  await more.click();
  await expect(tiles).toHaveCount(28);
  expect(await box(tiles.nth(13))).toEqual(was);
  expect((await box(next)).x).toBeGreaterThan((await box(tiles.last())).x);

  // The searches used up: the tile says when more may come, and nothing else changes.
  await more.click();
  await expect(next.getByText(/^Too many picture searches\. More pictures at /)).toBeVisible();
  await expect(more).toBeDisabled();
  await next.scrollIntoViewIfNeeded();
  const said = await next.evaluate((one) => one.scrollHeight <= one.clientHeight);
  expect(said).toBe(true);
  expect((await box(next)).height).toBeCloseTo(own.height, 0);
  await shot(page, "still-more-2");
});

test("another picture for a pasted name: the answers stay where they are when games come", async ({
  page,
  hasTouch,
}) => {
  await mockBackend(page);
  const search = await catalogues(page);
  search.next("games, and IGDB's line with them");
  await page.goto("/new?title=Games&category=games");
  const press = (name: string) => {
    const button = page.getByRole("button", { name });
    return hasTouch ? button.tap() : button.click();
  };
  await press("Paste a list of names");
  await page.getByRole("textbox", { name: "Paste a list" }).fill("Celeste\nTunic");
  await press("Find pictures for 2 names");
  await press("Find one for Celeste");
  await page.getByRole("textbox", { name: "Search a picture for Celeste" }).fill("Hades");
  const row = page.locator(".paste-row__search");
  await expect(row.locator(".cards__pick")).toHaveCount(4);
  const block = row.locator(".cards__sources");
  await expect(block).toHaveText("From TMDB");
  const before = await places(page);
  search.come();
  await expect(row.locator(".cards__pick")).toHaveCount(7);
  await expect(block).toContainText("Games metadata is powered by IGDB.com");
  expect((await places(page)).slice(0, 4)).toEqual(before);
  expect((await block.boundingBox())!.height).toBe(32);
});

test("a finger has 42 to press IGDB's line over the answers", async ({ page, hasTouch }) => {
  test.skip(!hasTouch, "a finger's");
  await mockBackend(page);
  const search = await catalogues(page);
  await openBoard(page, "under");
  await stays(page, "games, and IGDB's line with them", search);
  const block = (await page.locator(".cards__sources").boundingBox())!;
  const link = page.locator(".cards__sources .igdb-credit a");
  const middle = (await link.boundingBox())!;
  const hit = (y: number) =>
    link.evaluate((one, at) => document.elementFromPoint(at.x, at.y) === one, {
      x: middle.x + middle.width / 2,
      y,
    });
  expect(await hit(block.y - 3)).toBe(true);
  expect(await hit(block.y + block.height + 5)).toBe(true);
  // The places over it and the answers under it keep their own.
  expect(await hit(block.y - 5)).toBe(false);
  expect(await hit(block.y + block.height + 7)).toBe(false);
});

import { expect, test, type Page } from "@playwright/test";
import { listFirstPaint, pageFirstPaint, withFirstPaint } from "../functions/src/firstPaint";
import { listEndPaint } from "../functions/src/listEndPaint";
import { igdbCreditPaint } from "../functions/src/igdbCredit";
import { renderPage } from "../functions/src/og";
import { headPaint } from "../functions/src/sectionPaint";
import { LIST_ID, list as fixtureList, mockBackend } from "./fixtures";
import { shot } from "./signedIn";

/*
 * IGDB's agreement (Coordinator, 01.01.2027): "Games metadata is powered by
 * IGDB.com", with its link, on every page that shows games from it, and on no
 * other. Under a board's last row at the rows' edge, in the middle under lists
 * (Designer, 01.01.2027). It stands in the page the function sends and does
 * not move after, nor does anything move for it.
 */

const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);
const AS_WRITTEN = { title: (title: string) => title, word: (text: string) => text };
const CODE = "abcdefgh";
const IGDB = { source: "igdb", id: "igdb:1", link: "https://www.igdb.com/games/hades" };
const TMDB = { source: "tmdb", id: "tmdb:movie:1" };

const listOf = (attribution: object, cards = 30) => ({
  ...fixtureList,
  title: "Roguelikes worth a hundred hours",
  category: "games",
  anonymous: false,
  basedOn: null,
  itemCount: cards,
  items: Array.from({ length: cards }, (_, at) => ({
    title: `Game ${at}`,
    imageUrl: `https://tieryourlife.com/img/original/published/abc/picture${at}`,
    tierIndex: at % 3 === 2 ? null : at % 3,
    attribution,
  })),
});
type List = ReturnType<typeof listOf>;

const rankingOf = (list: List, igdb: boolean) => ({
  code: CODE,
  listId: LIST_ID,
  listAvailable: true,
  snapshot: { ...list, items: list.items.map(({ attribution: _from, ...item }) => item) },
  rows: [[0, 1], [2]],
  ...(igdb ? { igdb } : {}),
  createdAt: 0,
});

const meta = (title: string, path: string) => ({
  title,
  description: "",
  image: null,
  url: `https://tieryourlife.com${path}`,
});

/** The backend's answers, and the pages as the function sends them. */
async function serve(page: Page, list: List, igdb: boolean) {
  await mockBackend(page);
  await page.route("**/img/**", (route) =>
    route.fulfill({ contentType: "image/png", body: PIXEL }),
  );
  await page.route(`**/lists/${LIST_ID}*`, (route) => route.fulfill({ json: list }));
  const ranking = rankingOf(list, igdb);
  await page.route(`**/api/rank/${CODE}`, (route) => route.fulfill({ json: ranking }));
  const send = (path: string, html: (shell: string) => string) =>
    page.route(`**${path}`, async (route) => {
      if (route.request().resourceType() !== "document") return route.fallback();
      const shell = await (await route.fetch()).text();
      await route.fulfill({ contentType: "text/html; charset=utf-8", body: html(shell) });
    });
  await send(`/l/${LIST_ID}`, (shell) =>
    renderPage(
      withFirstPaint(shell, listFirstPaint(list, AS_WRITTEN, false, "")),
      meta(list.title, `/l/${LIST_ID}`),
      { kind: "list", list },
    ),
  );
  await send(`/r/${CODE}`, (shell) =>
    renderPage(
      igdb
        ? withFirstPaint(
            shell,
            pageFirstPaint(
              "ranking",
              `<article class="list-page board-frame">${igdbCreditPaint(igdb)}</article>`,
            ),
          )
        : shell,
      meta(list.title, `/r/${CODE}`),
      { kind: "ranking", ranking },
    ),
  );
}

const boardOf = (attribution: object) => ({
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
  items: Array.from({ length: 24 }, (_, at) => ({
    uid: `c${at}`,
    title: `Game ${at}`,
    tierUid: ["t0", "t1", "pool"][at % 3],
    position: at,
    imageUrl: `https://tieryourlife.com/img/original/published/abc/picture${at}`,
    attribution,
    deletedAt: null,
  })),
});
const keepBoard = (page: Page, board: ReturnType<typeof boardOf>) =>
  page.addInitScript((board) => {
    localStorage.setItem("tyl.tips", '{"off":true,"seen":[]}');
    if (localStorage.getItem("tyl:board:mine") === null)
      localStorage.setItem("tyl:board:mine", JSON.stringify(board));
  }, board);

const asPhone = (page: Page) => page.viewportSize()!.width < 600;
const boxOf = async (page: Page, selector: string) =>
  (await page.locator(selector).last().boundingBox())!;
/** Right under the last row (or Add tier, which is where the next one comes), at the rows' edge. */
async function underTheRows(page: Page) {
  const end = (await page.locator(".board__add-tier").count()) > 0 ? ".board__add-tier" : ".tier";
  const above = await boxOf(page, `.board > ${end}`);
  const row = await boxOf(page, ".board > .tier");
  const own = await boxOf(page, ".igdb-credit a");
  expect(own.y - above.y - above.height).toBeCloseTo(asPhone(page) ? 0 : 8, 0);
  expect(own.x).toBeCloseTo(row.x, 0);
}
const line = (page: Page) => page.locator(".igdb-credit");
const appIsHere = (page: Page) => expect(page.locator("[data-first-paint]")).toHaveCount(0);

/** The line read at the page's end: its words, its link, and nothing lying over it. */
async function readable(page: Page, atEnd = true) {
  await expect(line(page)).toHaveCount(1);
  await expect(line(page)).toHaveText("Games metadata is powered by IGDB.com");
  const link = line(page).getByRole("link");
  const height = (await link.boundingBox())!.height;
  expect(height).toBe(asPhone(page) ? 48 : 32);
  await expect(link).toHaveAttribute("href", "https://www.igdb.com");
  if (atEnd) await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  else await link.evaluate((element) => element.scrollIntoView({ block: "center" }));
  await expect
    .poll(() =>
      link.evaluate((element) => {
        const box = element.getBoundingClientRect();
        const at = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
        return at === element;
      }),
    )
    .toBe(true);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
  ).toBeLessThanOrEqual(0);
}

test.describe("without scripts", () => {
  test.use({ javaScriptEnabled: false });

  test("the line is in the page of a list and of a ranking with IGDB's games, and in no other", async ({
    page,
  }) => {
    await serve(page, listOf(IGDB), true);
    for (const path of [`/l/${LIST_ID}`, `/r/${CODE}`]) {
      await page.goto(path);
      await expect(line(page), path).toHaveText("Games metadata is powered by IGDB.com");
    }
    await page.unrouteAll();
    await serve(page, listOf(TMDB), false);
    for (const path of [`/l/${LIST_ID}`, `/r/${CODE}`]) {
      await page.goto(path);
      await expect(line(page), path).toHaveCount(0);
    }
  });

  test("a section's page has it below the first screen, where its lists will be over it", async ({
    page,
  }) => {
    await page.route("**/s/games", async (route) => {
      const shell = await (await route.fetch()).text();
      const head = headPaint(SECTION("games"), null, "Games", [], true);
      await route.fulfill({
        contentType: "text/html; charset=utf-8",
        body: withFirstPaint(shell, head),
      });
    });
    await page.goto("/s/games");
    await expect(line(page)).toHaveText("Games metadata is powered by IGDB.com");
    const top = (await line(page).boundingBox())!.y;
    expect(top).toBeGreaterThanOrEqual(page.viewportSize()!.height);
  });
});

for (const [name, path] of [
  ["list", `/l/${LIST_ID}`],
  ["ranking", `/r/${CODE}`],
  ["board", "/b/mine"],
] as const) {
  test(`the ${name}'s page names IGDB under its rows, clear of the tray`, async ({ page }) => {
    await serve(page, listOf(IGDB), true);
    await keepBoard(page, boardOf(IGDB));
    await page.goto(path);
    await appIsHere(page);
    // A ranking has the cards left over and its buttons under the line.
    await readable(page, name !== "ranking");
    await underTheRows(page);
    await shot(page, `igdb-${name}-${test.info().project.name}`);
  });

  test(`the ${name}'s page without IGDB's games does not`, async ({ page }) => {
    await serve(page, listOf(TMDB), false);
    await keepBoard(page, boardOf(TMDB));
    await page.goto(path);
    await appIsHere(page);
    await expect(page.locator(".board").first()).toBeVisible();
    await expect(line(page)).toHaveCount(0);
  });
}

test("the line of a list stands where the page had it when the app comes", async ({ page }) => {
  await page.addInitScript(() => {
    const tops: number[] = [];
    Object.assign(window, { tops });
    const look = () => {
      const top = document.querySelector(".igdb-credit")?.getBoundingClientRect().top;
      if (top !== undefined && Math.abs((tops.at(-1) ?? -99) - top) > 2) tops.push(top);
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
  await serve(page, listOf(IGDB, 6), true);
  await page.goto(`/l/${LIST_ID}`);
  await appIsHere(page);
  await expect(line(page)).toBeVisible();
  await page.waitForTimeout(700);
  expect(await page.evaluate(() => (window as unknown as { tops: number[] }).tops)).toHaveLength(1);
});

const SECTION = (id: string) => ({
  ...{ id, name: id === "games" ? "Games" : "Films", names: {}, status: "approved" },
  ...{ icon: "category", hue: 30, listCount: 8, followerCount: 0, newThisWeek: 0, collage: [] },
  ...{ following: false, tint: { light: "#3D6B58", dark: "#345649" } },
});
const summaries = (category: string) =>
  Array.from({ length: 8 }, (_, at) => ({
    ...{ id: `l${at}`, title: `List ${at}`, authorUid: "u1", authorName: "Ann" },
    ...{ authorPhotoUrl: null, anonymous: false, category, itemCount: 12, coverImageUrl: null },
    ...{ previewImages: [], tierColors: ["#b03a32"], updatedAt: 0, takeCount: 0 },
  }));

async function serveSections(page: Page, category: string) {
  await mockBackend(page);
  await page.route(/\/lists\/lists(\?|$)|\/lists\?/, (route) =>
    route.fulfill({ json: { lists: summaries(category), nextCursor: null } }),
  );
  await page.route(/\/sections(\?|$)/, (route) =>
    route.fulfill({ json: { sections: [SECTION("games"), SECTION("film_tv")] } }),
  );
  const topics = ["games", "film_tv"].map((section) => ({
    ...{ id: `t-${section}`, name: "Mario", section, status: "approved", listCount: 8 },
    ...{ followerCount: 1, following: false, mergedInto: null },
  }));
  await page.route(/\/topics(\?|$)/, (route) => {
    const asked = new URL(route.request().url()).searchParams.get("section");
    return route.fulfill({
      json: { topics: topics.filter(({ section }) => asked === null || section === asked) },
    });
  });
}

for (const path of ["/s/games", "/s/games/t/t-games"]) {
  test(`${path} names IGDB once, under its lists`, async ({ page }) => {
    await serveSections(page, "games");
    await page.goto(path);
    await expect(page.locator(".feed .list-card__title").first()).toBeVisible();
    await readable(page);
    const feed = (await page.locator(".feed").last().boundingBox())!;
    expect((await line(page).boundingBox())!.y).toBeGreaterThanOrEqual(feed.y + feed.height);
    await shot(
      page,
      `igdb-${path.includes("/t/") ? "topic" : "section"}-${test.info().project.name}`,
    );
  });
}

test("a section and a topic without games name nobody; a topic filed elsewhere with games does", async ({
  page,
}) => {
  await serveSections(page, "film_tv");
  for (const path of ["/s/film_tv", "/s/film_tv/t/t-film_tv"]) {
    await page.goto(path);
    await expect(page.locator(".feed .list-card__title").first()).toBeVisible();
    await expect(line(page), path).toHaveCount(0);
  }
  await serveSections(page, "games");
  await page.goto("/s/film_tv/t/t-film_tv");
  await expect(line(page)).toHaveCount(1);
});

test("the search for cards names IGDB under its games, and only under them", async ({
  page,
  hasTouch,
}) => {
  await mockBackend(page);
  await keepBoard(page, { ...boardOf(TMDB), items: [] });
  let source = "igdb";
  await page.route("https://img.test/**", (route) =>
    route.fulfill({ contentType: "image/png", body: PIXEL }),
  );
  await page.route("**/lists/pictures?*", (route) =>
    route.fulfill({
      json: {
        items: Array.from({ length: 6 }, (_, at) => ({
          ...{ id: `${source}:${at}`, title: `Hades ${at}`, source, thumbUrl: null },
          ...{ imageUrl: `https://img.test/${at}.png`, kind: source === "igdb" ? "game" : "movie" },
        })),
        hasMore: false,
        notices: [],
      },
    }),
  );
  await page.goto("/b/mine");
  await expect(page.locator(".list-head")).toBeVisible();
  const field = page.getByRole("textbox", { name: "Add a card" });
  if (hasTouch) await page.getByRole("button", { name: "Search or type a name" }).tap();
  await field.fill("Hades");
  await expect(page.getByRole("button", { name: /Hades 5/ })).toBeAttached();
  await expect(line(page)).toHaveCount(1);
  // IGDB has this line alone: there is no "From IGDB.com" besides.
  await expect(page.locator(".cards__source")).toHaveCount(0);
  await expect(line(page)).toBeInViewport();
  const answers = await boxOf(page, ".cards__picks");
  expect((await line(page).boundingBox())!.y).toBeLessThan(answers.y);
  await shot(page, `igdb-search-${test.info().project.name}`);
  source = "tmdb";
  await field.fill("Hades film");
  await expect(page.locator(".cards__source")).toContainText("TMDB");
  await expect(line(page)).toHaveCount(0);
});

/** The fixture as a house list, with the lists like it under its board. */
const houseEnd = {
  locale: "en",
  text: null,
  lists: Array.from({ length: 8 }, (_, at) => ({ ...summaries("games")[at]!, names: {} })),
};
async function serveHouse(page: Page, attribution: object, placed: boolean) {
  const list = {
    ...listOf(attribution, 12),
    authorUid: "tyl-editorial",
    authorName: "TierYourLife",
  };
  if (placed) list.items = list.items.map((item, at) => ({ ...item, tierIndex: at % 2 }));
  await mockBackend(page);
  await page.route("**/img/**", (route) =>
    route.fulfill({ contentType: "image/png", body: PIXEL }),
  );
  await page.route(`**/lists/${LIST_ID}*`, (route) => route.fulfill({ json: list }));
  await page.route(`**/l/${LIST_ID}`, async (route) => {
    if (route.request().resourceType() !== "document") return route.fallback();
    const shell = await (await route.fetch()).text();
    const paint = listFirstPaint(list, AS_WRITTEN, true, "", listEndPaint(houseEnd));
    await route.fulfill({
      contentType: "text/html; charset=utf-8",
      body: renderPage(withFirstPaint(shell, paint), meta(list.title, `/l/${LIST_ID}`), {
        kind: "list",
        list,
        end: houseEnd,
      }),
    });
  });
}

for (const placed of [true, false]) {
  test(`a house list's Similar lists stay by the line, and where they were when there is room, its cards ${placed ? "all placed" : "left over"}`, async ({
    page,
    hasTouch,
  }) => {
    test.slow();
    const sizes = hasTouch
      ? [page.viewportSize()!]
      : [620, 800, 1000, 1280, 1440, 1920].map((width) => ({ width, height: 900 }));
    const top = (selector: string) =>
      page
        .locator(selector)
        .first()
        .evaluate((element) => element.getBoundingClientRect().top + window.scrollY);
    for (const size of sizes) {
      await page.setViewportSize(size);
      const seen: number[] = [];
      for (const attribution of [TMDB, IGDB]) {
        await page.unrouteAll();
        await serveHouse(page, attribution, placed);
        await page.goto(`/l/${LIST_ID}`);
        await appIsHere(page);
        await expect(page.locator(".list-end__heading")).toBeAttached();
        await page.waitForTimeout(300);
        seen.push(await top(".list-end__heading"));
      }
      await underTheRows(page);
      const room =
        (await boxOf(page, ".list-end__heading")).y - (await boxOf(page, ".igdb-credit a")).y;
      const at = `${size.width}: ${seen.join(" > ")}, ${room} from the line`;
      const beside = (await page.locator(".ranking:not(.ranking--under)").count()) > 0;
      const moved = size.width < 600 ? 28 : size.width >= 840 && beside ? 0 : 12;
      expect(seen[1]! - seen[0]!, at).toBeCloseTo(moved, 0);
      expect(room, at).toBeGreaterThanOrEqual((size.width < 600 ? 48 : 32) + 12);
      if (size.width === 1440 || hasTouch)
        await shot(page, `igdb-house-${placed}-${test.info().project.name}`);
    }
  });
}

test("an author's page names IGDB once at its end when a list on it is of games, and not otherwise", async ({
  page,
}) => {
  const all = [...summaries("film_tv").slice(0, 7), { ...summaries("games")[7]!, title: "Games" }];
  await serveSections(page, "film_tv");
  await page.goto("/u/u1");
  await expect(page.locator(".feed .list-card__title").first()).toBeVisible();
  await expect(line(page)).toHaveCount(0);
  await page.route(/\/lists\/lists(\?|$)|\/lists\?/, (route) =>
    route.fulfill({ json: { lists: all, nextCursor: null } }),
  );
  await page.reload();
  await expect(page.locator(".feed .list-card__title").last()).toBeVisible();
  await readable(page);
  const feed = await boxOf(page, ".feed");
  const under = (await line(page).boundingBox())!.y - feed.y - feed.height;
  expect(under).toBeCloseTo(asPhone(page) ? 8 : 16, 0);
  await shot(page, `igdb-author-${test.info().project.name}`);
});

for (const [name, path] of [
  ["community", "/"],
  ["lists-search", "/search?q=mario"],
] as const) {
  test(`${path} names IGDB once at its end, whatever its lists are of`, async ({ page }) => {
    await serveSections(page, "film_tv");
    await page.goto(path);
    await expect(page.locator(".feed .list-card__title").first()).toBeVisible();
    await readable(page);
    const feed = await boxOf(page, ".feed");
    expect((await line(page).boundingBox())!.y).toBeGreaterThanOrEqual(feed.y + feed.height);
    await shot(page, `igdb-${name}-${test.info().project.name}`);
  });
}

test("Your lists names IGDB when one of them has a game from it, and not otherwise", async ({
  page,
}) => {
  await mockBackend(page);
  await page.route("**/img/**", (route) =>
    route.fulfill({ contentType: "image/png", body: PIXEL }),
  );
  await keepBoard(page, boardOf(IGDB));
  await page.goto("/b");
  await readable(page);
  await shot(page, `igdb-your-lists-${test.info().project.name}`);
  await page.evaluate(
    (board) => localStorage.setItem("tyl:board:mine", JSON.stringify(board)),
    boardOf(TMDB),
  );
  await page.reload();
  await expect(page.locator("[data-board=mine]")).toBeVisible();
  await expect(line(page)).toHaveCount(0);
});

test("the last game taken away, the line goes with it", async ({ page }) => {
  const board = boardOf(TMDB);
  Object.assign(board.items[2]!, { attribution: IGDB });
  await mockBackend(page);
  await keepBoard(page, board);
  await page.goto("/b/mine");
  // It lies in the tray: a card left over counts as well.
  await expect(line(page)).toHaveCount(1);
  await page.evaluate((board) => {
    board.items.splice(2, 1);
    localStorage.setItem("tyl:board:mine", JSON.stringify(board));
  }, board);
  await page.reload();
  await expect(page.locator(".board > .tier").first()).toBeVisible();
  await expect(line(page)).toHaveCount(0);
});

test("About says it in the same words, in every language", async ({ page }) => {
  await mockBackend(page);
  await page.goto("/about?hl=ar");
  await expect(page.getByText("Games metadata is powered by IGDB.com")).toBeVisible();
  await shot(page, `igdb-about-${test.info().project.name}`);
});

test("in Arabic it is read as English, at the rows' right edge", async ({ page }) => {
  await serve(page, listOf(IGDB), true);
  await page.goto(`/l/${LIST_ID}?hl=ar`);
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await appIsHere(page);
  await expect(line(page)).toHaveText("Games metadata is powered by IGDB.com");
  const row = await boxOf(page, ".board > .tier");
  const own = await boxOf(page, ".igdb-credit a");
  expect(own.x + own.width).toBeCloseTo(row.x + row.width, 0);
});

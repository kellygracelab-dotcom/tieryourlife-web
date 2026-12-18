import { deflateSync } from "node:zlib";
import { expect, test, type Page, type Route } from "@playwright/test";
import { signIn } from "./signedIn";

/*
 * Community in the admin (Designer's BRIEF v2, 17.12.2026; CONTRACT, The
 * Community tab, Proxy #264): Top of feed with its live preview, Pictures,
 * List stats and a list's page, the one list menu in Lists, and Awaiting
 * approval's second Approve with its hint. Every request is answered here;
 * anything not named is refused. With TYL_COMMUNITY_SHOTS set to a folder,
 * each screen is kept there for the Designer's mockups (1440 wide, phone 390).
 */

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.now();
const SHOTS = process.env.TYL_COMMUNITY_SHOTS;

const PICTURE = `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1000" viewBox="0 0 16 10">
<defs><linearGradient id="g" x1="0" x2="1" y1="0" y2="1"><stop offset="0" stop-color="#e9a23b"/><stop offset="1" stop-color="#7a3e9d"/></linearGradient></defs>
<rect width="16" height="10" fill="url(#g)"/><circle cx="11" cy="4" r="2.2" fill="#fff3"/></svg>`;

const summary = (id: string, title: string, more: Record<string, unknown> = {}) => ({
  id,
  title,
  authorUid: `u-${id}`,
  authorName: more.authorName ?? "Mia K.",
  authorPhotoUrl: null,
  category: "food",
  itemCount: 14,
  coverImageUrl: `https://pictures.test/${id}.svg`,
  previewImages: [],
  tierColors: ["#ff7f7f", "#ffbf7f", "#ffdf7f", "#bfff7f"],
  updatedAt: NOW - 2 * DAY,
  takeCount: 3,
  topicId: null,
  topicName: null,
  ...more,
});

const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });

/** Whatever a spec does not answer: the API, the pictures and the first screen's copy. */
async function refuseTheRest(page: Page) {
  await page.addInitScript(() => localStorage.setItem("tyl:usageOff", "1"));
  await page.route(
    (url) => /\/(lists|boards)(\/|$)/.test(url.pathname) || /^\/(api|img)\//.test(url.pathname),
    (route) => {
      const request = route.request();
      const code = ["script", "stylesheet", "document", "font"].includes(request.resourceType());
      if (code && !/^\/(api|img)\//.test(new URL(request.url()).pathname)) return route.fallback();
      return json(route, { error: "not in this spec", code: "NOT_FOUND" }, 404);
    },
  );
  await page.route("https://pictures.test/**", (route) =>
    route.fulfill({ contentType: "image/svg+xml", body: PICTURE }),
  );
}

const SECTIONS = [
  ["food", "Food"],
  ["film_tv", "Film & TV"],
  ["games", "Games"],
  ["music", "Music"],
  ["books", "Books"],
  ["animals", "Animals"],
].map(([id, name], rank) => ({
  id,
  name,
  rank,
  builtIn: true,
  status: "approved",
  listCount: 10,
  followerCount: 0,
  newThisWeek: 0,
  following: false,
  collage: [],
  pictureUrl: `https://pictures.test/section-${id}.svg`,
  tint: { light: "#f4e7d7", dark: "#3b2d1f" },
}));

async function staff(page: Page, role: "owner" | "moderator") {
  await page.route("**/lists/reports**", (route) => json(route, { reports: [] }));
  await page.route("**/lists/sections", (route) =>
    json(route, { sections: SECTIONS, role, version: 1 }),
  );
  await page.route("**/lists/admin/counts", (route) =>
    json(route, {
      reports: 0,
      proposals: 0,
      awaitingApproval: 0,
      updatesAwaiting: 0,
      subjectReports: 0,
      total: 0,
      role,
    }),
  );
  await page.route("**/lists/admin/approvals", (route) => json(route, { lists: [] }));
}

/** The screen's width as the Designer drew it: 1440 on a computer, 390 on a phone. */
async function drawnWidth(page: Page, isMobile: boolean) {
  await page.setViewportSize(isMobile ? { width: 390, height: 844 } : { width: 1440, height: 900 });
}

/** A screen for the Designer; a window that covers the screen is kept as the screen shows it. */
async function shot(page: Page, name: string, isMobile: boolean, fullPage = true) {
  if (SHOTS === undefined) return;
  // Pictures come and fade in; the screen is kept once they are still.
  await page.waitForTimeout(600);
  await page.screenshot({
    path: `${SHOTS}/${name}-${isMobile ? "phone" : "desktop"}.png`,
    fullPage,
  });
}

type Box = { x: number; y: number; width: number; height: number };
const overlaps = (a: Box, b: Box) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

const sushi = summary("sushi", "Sushi in Kyiv", { authorName: "Ostap" });
const pizza = summary("pizza", "Best pizza in Lviv", { updatedAt: NOW - 3 * DAY });
const tacos = summary("tacos", "Street tacos", { updatedAt: NOW - 1 * DAY, authorName: "Ira" });
const ramen = summary("ramen", "Ramen spots", { authorName: "Taras" });
const POPULAR = [
  ramen,
  summary("cakes", "Cakes of Kyiv"),
  summary("coffee", "Coffee places"),
  summary("bread", "Bread"),
  summary("wine", "Wine bars"),
  summary("soup", "Soups"),
  summary("borsch", "Borsch"),
];

function row(id: string, title: string, more: Record<string, unknown> = {}) {
  return {
    id,
    title,
    withdrawn: false,
    list: summary(id, title),
    house: false,
    offNew: false,
    offHome: false,
    staffPick: false,
    houseShelf: null,
    popularScore: 40,
    popularPlace: 9,
    publishedAt: NOW - 10 * DAY,
    ...more,
  };
}

/** Top of feed's reads, and the marks as the server keeps them. */
async function topOfFeed(page: Page) {
  const marks = new Map<string, Record<string, boolean>>();
  const sent: { id: string; body: unknown }[] = [];
  let featured = [{ id: "sushi", untilMs: NOW + 7 * DAY }];
  const byId = new Map([sushi, pizza, tacos, ...POPULAR].map((list) => [list.id, list] as const));
  await page.route("**/lists/admin/feed-top", async (route) => {
    if (route.request().method() === "PUT") {
      featured = (route.request().postDataJSON() as { lists: typeof featured }).lists;
    }
    return json(route, {
      max: 3,
      updatedAtMs: 1,
      lists: featured.map((one) => ({
        ...one,
        active: true,
        shown: true,
        list: byId.get(one.id) ?? null,
      })),
    });
  });
  // The feed and New: GET /lists, with ?fresh=1 for New.
  await page.route(
    (url) => url.pathname.endsWith("/lists"),
    (route) => {
      const url = new URL(route.request().url());
      const off = (id: string, key: string) => marks.get(id)?.[key] === true;
      if (url.searchParams.get("fresh") === "1") {
        return json(route, {
          lists: [tacos, pizza].filter((one) => !off(one.id, "offNew") && !off(one.id, "offHome")),
        });
      }
      return json(route, {
        lists: [{ ...sushi, featured: true }, ...POPULAR].filter((one) => !off(one.id, "offHome")),
        nextCursor: null,
      });
    },
  );
  await page.route("**/lists/admin/kept-out", (route) =>
    json(route, {
      lists: [
        row("old", "Old burgers", { offNew: true }),
        row("shots", "Shots night", { offHome: true }),
        ...[...marks].map(([id, one]) => row(id, byId.get(id)?.title ?? id, one)),
      ],
    }),
  );
  await page.route("**/lists/admin/marks/*", (route) => {
    const id = decodeURIComponent(new URL(route.request().url()).pathname.split("/").pop()!);
    const body = route.request().postDataJSON() as Record<string, boolean>;
    sent.push({ id, body });
    const next = { ...marks.get(id), ...body };
    if (next.offHome) next.staffPick = false;
    marks.set(id, next);
    return json(route, row(id, byId.get(id)?.title ?? id, next));
  });
  return { sent, featured: () => featured };
}

test.describe("Community: Top of feed", () => {
  test("the owner keeps a list off the home page and the preview follows at once, with Undo", async ({
    page,
    isMobile,
  }) => {
    await refuseTheRest(page);
    await signIn(page);
    await staff(page, "owner");
    const top = await topOfFeed(page);
    await drawnWidth(page, isMobile);

    await page.goto("/admin/community");
    await expect(page.getByRole("heading", { level: 2, name: "Community" })).toBeAttached();
    await expect(page.getByRole("tab", { name: "Top of feed" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    const featured = page.getByRole("region", { name: /Featured/ });
    await expect(featured.getByRole("link", { name: "Sushi in Kyiv" })).toBeVisible();
    await expect(featured.getByText("Free place")).toHaveCount(2);
    const fresh = page.getByRole("region", { name: /^New/ });
    await expect(fresh.getByText(/Ira · 1 day ago/)).toBeVisible();
    await expect(page.getByRole("button", { name: /Put Old burgers back/ })).toBeVisible();
    // A phone's floating button is drawn where the screen puts it, so the first screen as it shows.
    await shot(page, "1-top-of-feed", isMobile, !isMobile);

    if (isMobile) {
      // At the end of the page the floating button rests below Popular, clear of the last row's menu.
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      const peekButton = page.getByRole("button", { name: "As people see it" });
      const lastMenu = page
        .getByRole("region", { name: /Popular starts with/ })
        .getByLabel("What to do with Soups");
      await expect(peekButton).toBeInViewport();
      await expect(lastMenu).toBeInViewport();
      const [peekBox, menuBox] = [await peekButton.boundingBox(), await lastMenu.boundingBox()];
      expect(overlaps(peekBox!, menuBox!)).toBe(false);
      expect(peekBox!.y - (menuBox!.y + menuBox!.height)).toBeGreaterThanOrEqual(40);
      await shot(page, "1c-top-of-feed-end", isMobile, false);
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.getByRole("button", { name: "As people see it" }).click();
      const peek = page.getByRole("dialog", { name: "As people see it" });
      await expect(peek.getByTestId("feed-preview")).toContainText("Ramen spots");
      await shot(page, "1b-preview", isMobile);
      await peek.getByRole("button", { name: "Close the preview" }).click();
    } else {
      await expect(page.getByTestId("feed-preview")).toContainText("Ramen spots");
    }

    const popular = page.getByRole("region", { name: /Popular starts with/ });
    await popular.getByLabel("What to do with Ramen spots").click();
    await shot(page, "7-list-menu", isMobile);
    await page.getByRole("button", { name: "Keep off the home page" }).click();
    await expect(page.locator(".snackbar")).toContainText("“Ramen spots” is off the home page");
    expect(top.sent).toEqual([{ id: "ramen", body: { offHome: true } }]);
    await expect(popular.getByRole("link", { name: "Ramen spots" })).toHaveCount(0);
    if (!isMobile) await expect(page.getByTestId("feed-preview")).not.toContainText("Ramen spots");
    await expect(page.getByRole("button", { name: /Put Ramen spots back/ })).toBeVisible();

    await page.locator(".snackbar").getByRole("button", { name: "Undo" }).click();
    await expect(popular.getByRole("link", { name: "Ramen spots" })).toBeVisible();
    expect(top.sent.at(-1)).toEqual({ id: "ramen", body: { offHome: false } });
  });

  test("the owner pins a list to the top from its menu, and Featured shows it", async ({
    page,
    isMobile,
  }) => {
    await refuseTheRest(page);
    await signIn(page);
    await staff(page, "owner");
    const top = await topOfFeed(page);
    await drawnWidth(page, isMobile);
    await page.goto("/admin/community");
    const popular = page.getByRole("region", { name: /Popular starts with/ });
    await popular.getByLabel("What to do with Ramen spots").click();
    await page.getByRole("button", { name: "Pin to top" }).click();
    const featured = page.getByRole("region", { name: /Featured/ });
    await expect(featured.getByRole("link", { name: "Ramen spots" })).toBeVisible();
    await expect(featured.getByText("Free place")).toHaveCount(1);
    expect(top.featured().map((one) => one.id)).toEqual(["sushi", "ramen"]);
    const week = (top.featured()[1]!.untilMs ?? 0) - Date.now();
    expect(week).toBeGreaterThan(6.9 * DAY);
  });

  test("after a reload a marked list's menu takes the mark off, Popular is the score's order, and a House list has no Staff pick", async ({
    page,
    isMobile,
  }) => {
    await refuseTheRest(page);
    await signIn(page);
    await staff(page, "owner");
    const top = await topOfFeed(page);
    // Ramen was made a Staff pick before the page was opened; Pizza styles is the house's,
    // anonymous with no author, as the Proxy gives a house list (QA 17.12, D2 and D3).
    const house = { ...summary("styles", "Pizza styles"), authorUid: undefined, anonymous: true };
    const sorts: (string | null)[] = [];
    await page.route(
      (url) => url.pathname.endsWith("/lists"),
      (route) => {
        const url = new URL(route.request().url());
        if (url.searchParams.get("fresh") === "1") return route.fallback();
        sorts.push(url.searchParams.get("sort"));
        return json(route, {
          lists: [{ ...ramen, staffPick: true }, house, ...POPULAR.slice(1)],
          nextCursor: null,
        });
      },
    );
    await drawnWidth(page, isMobile);
    await page.goto("/admin/community");
    await page.reload();

    const popular = page.getByRole("region", { name: /Popular starts with/ });
    await popular.getByLabel("What to do with Ramen spots").click();
    await page.getByRole("button", { name: "Remove Staff pick" }).click();
    await expect(page.locator(".snackbar")).toContainText(
      "“Ramen spots” is no longer a Staff pick",
    );
    expect(top.sent).toEqual([{ id: "ramen", body: { staffPick: false } }]);
    await page.locator(".snackbar").getByRole("button", { name: "Undo" }).click();
    await expect.poll(() => top.sent.at(-1)).toEqual({ id: "ramen", body: { staffPick: true } });

    // Popular is asked as the home page asks it, by the daily score (QA 17.12, D1).
    expect(sorts.length).toBeGreaterThan(0);
    expect(new Set(sorts)).toEqual(new Set(["popular"]));

    await popular.getByLabel("What to do with Pizza styles").click();
    await expect(page.getByRole("button", { name: "Keep off the home page" })).toBeVisible();
    await expect(page.getByRole("button", { name: /Staff pick/ })).toHaveCount(0);
  });

  test("a moderator sees Community but not Featured, and is never refused for asking", async ({
    page,
  }) => {
    await refuseTheRest(page);
    await signIn(page);
    await staff(page, "moderator");
    let asked = 0;
    await topOfFeed(page);
    await page.route("**/lists/admin/feed-top", (route) => {
      asked += 1;
      return json(route, { error: "Not yours", code: "NOT_YOURS" }, 403);
    });
    // An old Feed top address leads to Community.
    await page.goto("/admin/feed-top");
    await expect(page).toHaveURL(/\/admin\/community$/, { timeout: 15_000 });
    await expect(page.getByText("Only the owner chooses Featured.")).toBeVisible();
    const popular = page.getByRole("region", { name: /Popular starts with/ });
    await popular.getByLabel("What to do with Ramen spots").click();
    await expect(page.getByRole("button", { name: "Make it a Staff pick" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Pin to top" })).toHaveCount(0);
    expect(asked).toBe(0);
  });
});

/** List stats' reads: what was asked of the table, and one list's 90 days. */
async function listStats(page: Page) {
  const asked: URLSearchParams[] = [];
  const figures = (opened: number, took: number, more: Record<string, unknown> = {}) => ({
    opened,
    took,
    rankings: Math.round(took / 3),
    share: opened < 20 ? null : took / opened,
    fromNew: Math.round(opened / 5),
    fromFeatured: 0,
    previous: { opened: Math.round(opened * 0.8), took, rankings: 0, share: null, place: 8 },
    placeChange: 2,
    inNew: false,
    featured: false,
    ...more,
  });
  const rows = [
    {
      ...row("pizza", "Best pizza in Lviv", { popularScore: 84, popularPlace: 2 }),
      ...figures(412, 96, { inNew: true, placeChange: 4 }),
    },
    {
      ...row("sushi", "Sushi in Kyiv", { staffPick: true, popularScore: 71, popularPlace: 4 }),
      ...figures(318, 70, { featured: true, placeChange: -1 }),
    },
    {
      ...row("home", "Home cooking", {
        house: true,
        houseShelf: 2,
        list: summary("home", "Home cooking", { authorName: "TierYourLife" }),
      }),
      ...figures(210, 31, { placeChange: "new" }),
    },
    {
      // Kept off the home page: the Proxy gives no place while it is (Proxy #271).
      ...row("tacos", "Street tacos", { offHome: true, popularScore: 12, popularPlace: null }),
      ...figures(14, 0, { previous: null, placeChange: 0 }),
    },
  ];
  await page.route("**/lists/admin/list-stats?**", (route) => {
    const query = new URL(route.request().url()).searchParams;
    asked.push(query);
    const by = query.get("sort") ?? "opened";
    const sorted = [...rows].sort((a, b) =>
      by === "title"
        ? a.title.localeCompare(b.title)
        : ((b as Record<string, unknown>)[by] as number) -
          ((a as Record<string, unknown>)[by] as number),
    );
    if (query.get("order") === "asc") sorted.reverse();
    const lists = sorted.filter((one) =>
      query.get("who") === "house" ? one.house : query.get("who") === "people" ? !one.house : true,
    );
    return json(route, {
      period: { from: "2026-11-18", to: "2026-12-17", todayIsPartial: true },
      previous: { from: "2026-10-19", to: "2026-11-17" },
      summary: {
        publishedByPeople: 38,
        passedIntoNew: 29,
        authors: 24,
        openedPeople: 2140,
        openedHouse: 860,
        listsTaken: 61,
        lists: 112,
        openedFromNew: 310,
        openedFromFeatured: 190,
      },
      previousSummary: {
        publishedByPeople: 31,
        passedIntoNew: 25,
        authors: 26,
        openedPeople: 1800,
        openedHouse: 900,
        listsTaken: 55,
        lists: 104,
        openedFromNew: 240,
        openedFromFeatured: 150,
      },
      total: lists.length,
      lists,
      nextOffset: null,
      score: { version: 1 },
      countedFrom: "2026-09-01",
    });
  });
  await page.route("**/lists/admin/list-stats/pizza?**", (route) =>
    json(route, {
      ...rows[0],
      period: { from: "2026-11-18", to: "2026-12-17" },
      previousPeriod: { from: "2026-10-19", to: "2026-11-17" },
      days: Array.from({ length: 90 }, (_, at) => {
        const opened = Math.round(6 + 10 * Math.abs(Math.sin(at / 6)) + (at > 70 ? 14 : 0));
        return {
          day: new Date(NOW - (89 - at) * DAY).toISOString().slice(0, 10),
          opened,
          took: Math.round(opened / 4),
          rankings: 1,
          fromNew: at > 70 ? 4 : 0,
          fromFeatured: 0,
          inNew: at > 70 && at < 85,
          featured: at > 80,
          place: 3,
        };
      }),
    }),
  );
  await page.route("**/lists/admin/marks/*", (route) =>
    json(
      route,
      row("pizza", "Best pizza in Lviv", route.request().postDataJSON() as Record<string, unknown>),
    ),
  );
  return asked;
}

test.describe("Community: List stats", () => {
  test("after a reload a list kept off the home page is shown on it again from its menu", async ({
    page,
    isMobile,
  }) => {
    // A phone's rows carry no menu: it is on the list's page; Top of feed covers the phone.
    test.skip(isMobile, "the table's menu is the computer's");
    await refuseTheRest(page);
    await signIn(page);
    await staff(page, "owner");
    await listStats(page);
    const sent: unknown[] = [];
    await page.route("**/lists/admin/marks/*", (route) => {
      const body = route.request().postDataJSON() as Record<string, unknown>;
      sent.push(body);
      return json(
        route,
        row("tacos", "Street tacos", {
          offHome: true,
          popularPlace: null,
          ...body,
          ...(body.offHome === false ? { popularPlace: 31 } : {}),
        }),
      );
    });
    await page.goto("/admin/community?tab=stats");
    await page.reload();
    await page.getByLabel("What to do with Street tacos").locator("visible=true").first().click();
    await page.getByRole("button", { name: "Show on the home page" }).click();
    await expect(page.locator(".snackbar")).toContainText(
      "“Street tacos” is on the home page again",
    );
    expect(sent).toEqual([{ offHome: false }]);
    // Its place in Popular comes back with the answer, not after the night (QA 17.12, B1).
    await expect(page.getByRole("row", { name: /Street tacos/ })).toContainText("#31");
  });

  test("sorts, filters, changes the period and opens a list's page", async ({ page, isMobile }) => {
    await refuseTheRest(page);
    await signIn(page);
    await staff(page, "owner");
    const asked = await listStats(page);
    await drawnWidth(page, isMobile);
    await page.goto("/admin/community");
    await page.getByRole("tab", { name: "List stats" }).click();
    await expect(page.getByText("Published by people")).toBeVisible();
    expect(asked[0]?.get("period")).toBe("30");
    expect(asked[0]?.get("sort")).toBe("opened");
    expect(asked[0]?.get("order")).toBe("desc");
    // Whole percents everywhere (Designer 17.12).
    await expect(page.getByText("71% · 29%")).toBeVisible();
    await expect(page.getByText(/\d\.\d+%/)).toHaveCount(0);

    if (isMobile) {
      // Pick dates has its word beside the icon, on the row of the other periods.
      const dates = page.getByRole("button", { name: "Pick dates" });
      await expect(dates).toContainText("Dates");
      // Whole across the screen; Safari places it on fractions of a pixel, so
      // the edges are compared rather than asking for a viewport ratio of 1.
      const [datesBox, weekBox] = [
        await dates.boundingBox(),
        await page.getByRole("button", { name: "7 days" }).boundingBox(),
      ];
      const screenWidth = page.viewportSize()!.width;
      expect(datesBox!.x).toBeGreaterThanOrEqual(0);
      expect(datesBox!.x + datesBox!.width).toBeLessThanOrEqual(screenWidth + 0.5);
      expect(Math.abs(datesBox!.y - weekBox!.y)).toBeLessThan(2);
      const rows = page.locator(".community-rows__row");
      await expect(rows.first()).toContainText("Best pizza in Lviv");
      await shot(page, "3-list-stats", isMobile);
      await page.getByLabel("Sort: Opened").click();
      await page.getByRole("button", { name: "Took it" }).click();
      await expect.poll(() => asked.at(-1)?.get("sort")).toBe("took");
    } else {
      const table = page.getByRole("table", { name: "List stats" });
      const rows = table.locator("tbody tr");
      await expect(rows).toHaveCount(4);
      await expect(rows.first()).toContainText("Best pizza in Lviv");
      // Fewer than 20 openings: no share, a dash; a grey 0 for none.
      await expect(rows.nth(3)).toContainText("—");
      await expect(rows.nth(2)).toContainText("House · shelf 2");
      await expect(rows.first()).toContainText("23%");
      // Five equal tiles across the whole width, each number on one line.
      const tiles = page.locator(".community-summary .stats-tile");
      await expect(tiles).toHaveCount(5);
      const boxes = await tiles.evaluateAll((all) =>
        all.map((tile) => {
          const value = tile.querySelector(".stats-tile__value")!;
          const line = parseFloat(getComputedStyle(value).lineHeight);
          return {
            ...tile.getBoundingClientRect().toJSON(),
            lines: Math.round(value.getBoundingClientRect().height / line),
            fits: value.scrollWidth <= value.clientWidth,
          };
        }),
      );
      const strip = (await page.locator(".community-summary").boundingBox())!;
      for (const box of boxes) {
        expect(Math.abs(box.width - boxes[0]!.width)).toBeLessThan(1);
        expect(box.lines).toBe(1);
        expect(box.fits).toBe(true);
      }
      expect(Math.abs(boxes.at(-1)!.right - (strip.x + strip.width))).toBeLessThan(1);
      // The numbers stand in the middle of the row, not on the title's line.
      const middle = await rows.first().evaluate((row) => {
        const box = row.getBoundingClientRect();
        const count = row.querySelector("td.stats-table__num .community-num")!;
        const text = count.getBoundingClientRect();
        return { row: box.top + box.height / 2, count: text.top + text.height / 2 };
      });
      expect(Math.abs(middle.row - middle.count)).toBeLessThan(2);
      await shot(page, "3-list-stats", isMobile);
      await page.getByRole("button", { name: "Sort by Took it" }).click();
      await expect.poll(() => asked.at(-1)?.get("sort")).toBe("took");
      await page.getByRole("button", { name: "Sort by Took it" }).click();
      await expect.poll(() => asked.at(-1)?.get("order")).toBe("asc");
      await page.getByRole("button", { name: "House", exact: true }).click();
      await expect.poll(() => asked.at(-1)?.get("who")).toBe("house");
      await expect(rows).toHaveCount(1);
      await page.getByRole("button", { name: "All", exact: true }).click();
    }
    await page.getByRole("button", { name: "7 days" }).click();
    await expect.poll(() => asked.at(-1)?.get("period")).toBe("7");
    await expect(page.getByText("vs the 7 days before")).toHaveCount(isMobile ? 0 : 1);

    await page.getByRole("button", { name: "Best pizza in Lviv" }).first().click();
    await expect(page).toHaveURL(/tab=stats&list=pizza/);
    await expect(page.getByRole("heading", { level: 2, name: "Best pizza in Lviv" })).toBeVisible();
    await expect(page.getByText("Opened · 7 days")).toBeVisible();
    await expect(page.getByText("23%")).toBeVisible();
    await expect(page.getByRole("img", { name: /Best pizza in Lviv: .* opened/ })).toBeVisible();
    await shot(page, "4-list-page", isMobile);
    await page.getByRole("button", { name: "List stats" }).click();
    await expect(page).toHaveURL(/tab=stats$/);
  });
});

/** A PNG of one colour, any size: a real picture for the file chooser. */
function png(width: number, height: number): Buffer {
  const table = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (bytes: Buffer) => {
    let c = 0xffffffff;
    for (const byte of bytes) c = table[(c ^ byte) & 0xff]! ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
    const sum = Buffer.alloc(4);
    sum.writeUInt32BE(crc(body));
    return Buffer.concat([length, body, sum]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(height, 4);
  head.set([8, 2, 0, 0, 0], 8);
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(width * 3, 0x9a)]);
  const raw = Buffer.concat(Array.from({ length: height }, () => row));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", head),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

test.describe("Community: Pictures", () => {
  test("shows how each picture looks and opens the picture window", async ({ page, isMobile }) => {
    await refuseTheRest(page);
    await signIn(page);
    await staff(page, "owner");
    await drawnWidth(page, isMobile);
    await page.route("**/lists/topics?**", (route) =>
      json(route, {
        topics: [
          ["pizza", "Pizza", true],
          ["sushi", "Sushi", true],
          ["soups", "Soups", false],
          ["street", "Street food", true],
          ["desserts", "Desserts", false],
          ["coffee", "Coffee", true],
        ].map(([id, name, picture]) => ({
          id,
          name,
          section: "food",
          status: "approved",
          listCount: 3,
          followerCount: 0,
          following: false,
          mergedInto: null,
          ...(picture ? { pictureUrl: `https://pictures.test/topic-${id}.svg` } : {}),
        })),
        nextCursor: null,
      }),
    );
    let checked: string[] = [];
    await page.route("**/lists/admin/picture-checks", (route) => {
      checked = (route.request().postDataJSON() as { urls: string[] }).urls;
      return json(route, {
        checks: checked.map((url) => ({
          url,
          check: /games|street/.test(url)
            ? { width: 960, height: 600, luminance: 0.12, dim: true, narrow: true, ok: false }
            : { width: 1600, height: 1000, luminance: 0.5, dim: false, narrow: false, ok: true },
        })),
      });
    });
    await page.goto("/admin/community?tab=pictures");
    await expect(page.getByRole("button", { name: "Change Food" })).toBeVisible();
    await expect(page.getByText("dim, check").first()).toBeVisible();
    await expect(page.getByText("Soups · no picture")).toBeVisible();
    await shot(page, "2a-pictures", isMobile);

    await page.getByRole("button", { name: "Change Food" }).click();
    const dialog = page.getByRole("dialog", { name: "Food · picture" });
    await expect(dialog.getByText("Section page · wide screen")).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Save" })).toBeDisabled();
    await dialog.getByRole("slider", { name: "What stays in view" }).focus();
    await page.keyboard.press("ArrowRight");
    await expect(dialog.getByRole("button", { name: "Save" })).toBeEnabled();

    // One place framed solid, the Community tile on a phone first; a preview pressed takes the frame.
    const solid = dialog.locator(".community-picture__cut:not(.community-picture__cut--other)");
    await expect(solid).toHaveCount(1);
    await expect(solid).toHaveAttribute("data-place", "Community tile · phone");
    await expect(dialog.locator(".community-picture__cut--other")).toHaveCount(3);
    await dialog.getByRole("button", { name: /Section page · phone/ }).click();
    await expect(solid).toHaveCount(1);
    await expect(solid).toHaveAttribute("data-place", "Section page · phone");

    if (isMobile) {
      // The whole screen; Cancel and Save stay at the bottom, the previews scroll above them.
      const box = (await dialog.boundingBox())!;
      expect(box).toEqual({ x: 0, y: 0, width: 390, height: 844 });
      const actions = dialog.locator(".community-picture__actions");
      const save = dialog.getByRole("button", { name: "Save" });
      const cancel = dialog.getByRole("button", { name: "Cancel" });
      await expect(save).toBeInViewport();
      await expect(cancel).toBeInViewport();
      const last = dialog.locator(".community-picture__place").last();
      await last.scrollIntoViewIfNeeded();
      const [lastBox, actionsBox] = [await last.boundingBox(), await actions.boundingBox()];
      expect(lastBox!.y + lastBox!.height).toBeLessThanOrEqual(actionsBox!.y + 0.5);
      expect(actionsBox!.y + actionsBox!.height).toBeLessThanOrEqual(844.5);
      await dialog.locator(".community-picture__body").evaluate((body) => body.scrollTo(0, 0));
    }
    await shot(page, "2b-picture-window", isMobile, !isMobile);
  });

  // Proxy #268 (17.12.2026): any shape at least 960 × 600 goes up whole, looked at by its focus.
  test("uploads a 4:3 picture whole and refuses one under 960 × 600", async ({
    page,
    isMobile,
  }) => {
    await refuseTheRest(page);
    await signIn(page);
    await staff(page, "owner");
    await drawnWidth(page, isMobile);
    await page.route("**/lists/topics?**", (route) =>
      json(route, { topics: [], nextCursor: null }),
    );
    await page.route("**/lists/admin/picture-checks", (route) => json(route, { checks: [] }));
    await page.route("**/lists/pictures/uploads*", (route) =>
      json(route, { uploads: { left: 50, limit: 50 } }),
    );
    const uploads: number[] = [];
    await page.route("**/firebasestorage.googleapis.com/**", (route) => {
      if (route.request().method() === "POST")
        uploads.push(route.request().postDataBuffer()?.length ?? 0);
      return route.fallback();
    });
    const patched: Record<string, unknown>[] = [];
    await page.route("**/lists/sections/food", (route) => {
      patched.push(route.request().postDataJSON() as Record<string, unknown>);
      return json(route, { ...SECTIONS[0], pictureUrl: "https://pictures.test/section-new.svg" });
    });
    await page.goto("/admin/community?tab=pictures");
    await page.getByRole("button", { name: "Change Food" }).click();
    const dialog = page.getByRole("dialog", { name: "Food · picture" });

    // 900 × 700: wide enough for nothing, said by its size.
    let chooser = page.waitForEvent("filechooser");
    await dialog.getByRole("button", { name: "Upload" }).click();
    await (
      await chooser
    ).setFiles({ name: "small.png", mimeType: "image/png", buffer: png(900, 700) });
    await expect(dialog.getByRole("alert")).toHaveText(
      "This picture is 900 × 700 px. Use one at least 960 × 600 px.",
    );
    await expect(dialog.getByRole("button", { name: "Save" })).toBeDisabled();

    // 1600 × 1200, 4:3: taken whole, not cut to 16:10.
    chooser = page.waitForEvent("filechooser");
    await dialog.getByRole("button", { name: "Upload" }).click();
    await (
      await chooser
    ).setFiles({ name: "wide.png", mimeType: "image/png", buffer: png(1600, 1200) });
    await expect(dialog.getByRole("alert")).toHaveCount(0);
    const image = dialog.locator(".community-picture__image");
    await expect
      .poll(() => image.evaluate((img: HTMLImageElement) => [img.naturalWidth, img.naturalHeight]))
      .toEqual([1600, 1200]);
    // Every place is cut from it: the phone tile's frame is the full width, 10/16 of it high.
    const frameBox = (await dialog.locator(".community-picture__frame").boundingBox())!;
    const solid = (await dialog
      .locator(".community-picture__cut:not(.community-picture__cut--other)")
      .boundingBox())!;
    expect(Math.abs(solid.width - frameBox.width)).toBeLessThan(2);
    // 1600 / 1.6 = 1000 of its 1200 px.
    expect(Math.abs(solid.height / frameBox.height - 1000 / 1200)).toBeLessThan(0.02);
    await dialog.getByRole("slider", { name: "What stays in view" }).focus();
    await page.keyboard.press("ArrowUp");
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(page.locator(".snackbar")).toContainText("Picture saved");
    expect(uploads.length).toBeGreaterThan(0);
    expect(patched).toHaveLength(1);
    expect(patched[0]).toMatchObject({ pictureId: expect.any(String) });
    expect(patched[0]!.pictureFocus).toMatchObject({ x: 0.5, zoom: 1 });
    expect((patched[0]!.pictureFocus as { y: number }).y).toBeLessThan(0.5);
  });
  // Coordinator 18.12 (Android #564): a new picture starts in the middle and keeps it; a kept
  // one without a focus has its point where its frame and previews are, high on a tall one.
  test("a tall picture: the kept one's point sits with its frame, a new one starts and saves in the middle", async ({
    page,
    isMobile,
  }) => {
    await refuseTheRest(page);
    await signIn(page);
    await staff(page, "owner");
    await drawnWidth(page, isMobile);
    await page.route("https://pictures.test/section-food.svg", (route) =>
      route.fulfill({ contentType: "image/png", body: png(1000, 1600) }),
    );
    await page.route("**/lists/topics?**", (route) =>
      json(route, { topics: [], nextCursor: null }),
    );
    await page.route("**/lists/admin/picture-checks", (route) => json(route, { checks: [] }));
    await page.route("**/lists/pictures/uploads*", (route) =>
      json(route, { uploads: { left: 50, limit: 50 } }),
    );
    const patched: Record<string, unknown>[] = [];
    await page.route("**/lists/sections/food", (route) => {
      patched.push(route.request().postDataJSON() as Record<string, unknown>);
      return json(route, { ...SECTIONS[0], pictureUrl: "https://pictures.test/section-new.svg" });
    });
    await page.goto("/admin/community?tab=pictures");
    await page.getByRole("button", { name: "Change Food" }).click();
    const dialog = page.getByRole("dialog", { name: "Food · picture" });
    const slider = dialog.getByRole("slider", { name: "What stays in view" });
    // The kept picture has no focus: a tall one is looked at high, and the point says so.
    await expect(slider).toHaveAttribute("aria-valuetext", "50%, 35%");

    const chooser = page.waitForEvent("filechooser");
    await dialog.getByRole("button", { name: "Upload" }).click();
    await (
      await chooser
    ).setFiles({ name: "tall.png", mimeType: "image/png", buffer: png(1000, 1600) });
    await expect(slider).toHaveAttribute("aria-valuetext", "50%, 50%");
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(page.locator(".snackbar")).toContainText("Picture saved");
    expect(patched).toHaveLength(1);
    expect(patched[0]!.pictureFocus).toEqual({ x: 0.5, y: 0.5, zoom: 1 });
  });
});

test.describe("the list menu in Lists", () => {
  test("takes a list out of New from its row, and has no Staff pick for a House list", async ({
    page,
  }) => {
    await refuseTheRest(page);
    await signIn(page);
    await staff(page, "owner");
    await page.route("**/lists/topics?**", (route) =>
      json(route, { topics: [], nextCursor: null }),
    );
    await page.route("**/lists/admin/lists?**", (route) =>
      json(route, {
        lists: [
          {
            ...summary("pizza", "Best pizza in Lviv"),
            publishedBy: { uid: "u-pizza", name: "Mia K." },
          },
          {
            ...summary("home", "Home cooking"),
            publishedBy: { uid: "u-home", name: "TierYourLife" },
            marks: { offNew: false, offHome: false, staffPick: false, houseShelf: 1, house: true },
          },
        ],
        nextCursor: null,
      }),
    );
    const sent: unknown[] = [];
    await page.route("**/lists/admin/marks/*", (route) => {
      sent.push(route.request().postDataJSON());
      return json(route, row("pizza", "Best pizza in Lviv", { offNew: true }));
    });
    await page.goto("/admin/lists");
    await page.getByRole("button", { name: /^Food/ }).click();
    // The rows of No topic: "Lists in other topics" comes a moment later with the same stubbed
    // lists, and a row picked by .last() could move to it between the press and the menu.
    const noTopic = page.getByRole("region", { name: /^No topic/ });
    const pizzaRow = noTopic.locator("li", { hasText: "Best pizza in Lviv" }).first();
    await pizzaRow.getByLabel("More for Best pizza in Lviv").click();
    await pizzaRow.getByRole("button", { name: "Remove from New" }).click();
    await expect(page.locator(".snackbar")).toContainText("“Best pizza in Lviv” is out of New");
    expect(sent).toEqual([{ offNew: true }]);
    const homeRow = noTopic.locator("li", { hasText: "Home cooking" }).first();
    await homeRow.getByLabel("More for Home cooking").click();
    await expect(homeRow.getByRole("button", { name: "Keep off the home page" })).toBeVisible();
    await expect(homeRow.getByRole("button", { name: /Staff pick/ })).toHaveCount(0);
  });
});

test("Awaiting approval approves a list off the home page and shows the Alcohol? hint", async ({
  page,
  isMobile,
}) => {
  await refuseTheRest(page);
  await signIn(page);
  await staff(page, "moderator");
  await drawnWidth(page, isMobile);
  const approved: unknown[] = [];
  await page.route("**/lists/admin/approvals", (route) =>
    json(route, {
      lists: [
        {
          ...summary("shots", "Best shots in Kyiv bars", { authorName: "Mia K." }),
          publishedAt: NOW - 2 * 60 * 60 * 1000,
          underReview: false,
          publishedBy: { uid: "u-shots", name: "Mia K." },
          hint: { topic: "alcohol", word: "vodka" },
        },
        {
          ...summary("cats", "Cats of Lviv"),
          publishedAt: NOW - 60 * 60 * 1000,
          underReview: false,
          publishedBy: { uid: "u-cats", name: "Mia K." },
          hint: null,
        },
      ],
    }),
  );
  await page.route("**/lists/*/approve", (route) => {
    approved.push(route.request().postDataJSON());
    return route.fulfill({ status: 204 });
  });
  await page.goto("/admin/approvals");
  const cards = page.getByRole("list", { name: "Awaiting approval" }).getByRole("listitem");
  await expect(cards.first().getByText("Alcohol?")).toBeVisible();
  await expect(cards.nth(1).getByText("Alcohol?")).toHaveCount(0);
  await shot(page, "5-awaiting-approval", isMobile);
  await cards.first().getByRole("button", { name: "Approve, not for the home page" }).click();
  await expect(page.locator(".snackbar")).toContainText("off the home page");
  expect(approved).toEqual([{ offHome: true }]);
  await expect(cards).toHaveCount(1);
});

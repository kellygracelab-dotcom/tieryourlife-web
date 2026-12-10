import { expect, test, type Page } from "@playwright/test";
import { listFirstPaint, PRELOADED_CARDS, withFirstPaint } from "../functions/src/firstPaint";
import { renderPage } from "../functions/src/og";
import { list as fixtureList, mockBackend } from "./fixtures";

/*
 * Audit WB28: a cold open asks for the pictures on the screen and about one
 * screen ahead, not every picture the browser's own lazy loading would reach
 * (a phone on a slow line asked for 127 of a list's 178 while 42 were on the
 * screen). Every picture's bytes are paid for, from the CDN as well. Scrolled
 * fast to the end, the tiles there still fill at once.
 */

const LIST_ID = "wb28BigList";
const name = (i: number) => `Card ${String(i).padStart(3, "0")}`;
const pictureOf = (i: number) =>
  `https://tieryourlife.com/img/original/published/${LIST_ID}/p${String(i).padStart(4, "0")}`;
const big = {
  ...fixtureList,
  id: LIST_ID,
  title: "Every anime I have finished, ranked",
  anonymous: false,
  basedOn: null,
  itemCount: 178,
  tiers: ["S", "A", "B", "C", "D", "F"].map((label, at) => ({
    label,
    caption: "",
    colorLight: ["#b03a32", "#c06a25", "#a48a1f", "#4f8a3a", "#3a6f9a", "#6c4a9a"][at]!,
    colorDark: "#888888",
  })),
  // The author placed 120 of 178, the rest wait in the tray.
  items: Array.from({ length: 178 }, (_, i) => ({
    title: name(i),
    imageUrl: pictureOf(i),
    tierIndex: i < 120 ? Math.floor(i / 20) : null,
  })),
};
const AS_WRITTEN = { title: (title: string) => title, word: (text: string) => text };
// A picture a tile's size, a few bytes: every picture, whatever copy is asked.
// Not 1 × 1: under a srcset of 200w drawn 54 px wide its width would read 0.
const PICTURE =
  '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="300"><rect width="200" height="300" fill="#8a8a8a"/></svg>';

/** Which picture an /img/ address asks for, whatever its width. */
const pictureKey = (url: string) => new URL(url).pathname.replace(/^\/img\/[^/]+\//, "");

/** Every request stubbed: 404 for what nothing else answers, the pictures counted. */
async function stub(page: Page): Promise<Set<string>> {
  const asked = new Set<string>();
  // Registered first, so asked last (Playwright tries the newest first).
  await page.route(
    (url) =>
      /^\/(lists|boards|api|img|og|3|adoptGuestCredits)(\/|$|\?)/.test(url.pathname) &&
      !url.pathname.startsWith("/src/"),
    (route) => route.fulfill({ status: 404, json: { code: "NOT_HERE" } }),
  );
  await mockBackend(page);
  await page.route(`**/lists/${LIST_ID}`, (route) => route.fulfill({ json: big }));
  await page.route("**/img/**", (route) => {
    asked.add(pictureKey(route.request().url()));
    return route.fulfill({ contentType: "image/svg+xml", body: PICTURE });
  });
  return asked;
}

/** The list's page as the Web function sends it: the shell with its first paint and the list. */
async function serveBigList(page: Page): Promise<Set<string>> {
  const asked = await stub(page);
  await page.route(`**/l/${LIST_ID}`, async (route) => {
    if (route.request().resourceType() !== "document") return route.fallback();
    const shell = await (await route.fetch()).text();
    const body = renderPage(
      withFirstPaint(shell, listFirstPaint(big, AS_WRITTEN, false, "")),
      {
        title: big.title,
        description: "",
        image: null,
        url: `https://tieryourlife.com/l/${LIST_ID}`,
      },
      { kind: "list", list: big },
    );
    return route.fulfill({ contentType: "text/html; charset=utf-8", body });
  });
  return asked;
}

/** Until no new picture has been asked for a while: what a cold open asks before the first scroll. */
async function settled(page: Page, asked: Set<string>): Promise<void> {
  let last = -1;
  await expect
    .poll(
      async () => {
        await page.waitForTimeout(700);
        const now = asked.size;
        const still = now === last;
        last = now;
        return still;
      },
      { timeout: 20_000, intervals: [0] },
    )
    .toBe(true);
}

/** Where each card's tile stands, by its name, and the screen's height. */
async function tiles(page: Page) {
  return page.evaluate(() => ({
    height: window.innerHeight,
    tiles: [...document.querySelectorAll<HTMLElement>("main .tile")].map((tile) => {
      const box = tile.getBoundingClientRect();
      return {
        name: tile.querySelector(".tile__caption")?.textContent ?? "",
        top: box.top,
        bottom: box.bottom,
        // Seen, not only placed there: a tray's cards past its edge are clipped by it.
        onScreen: (() => {
          if (box.width === 0 || box.bottom <= 0 || box.top >= window.innerHeight) return false;
          const x = Math.min(window.innerWidth - 1, Math.max(0, box.left + box.width / 2));
          const y = Math.min(window.innerHeight - 1, Math.max(0, box.top + box.height / 2));
          const there = document.elementFromPoint(x, y);
          return there !== null && tile.contains(there);
        })(),
      };
    }),
  }));
}

/** Tiles really on the screen (not clipped by a tray) whose picture has not come. */
const blankOnScreen = (page: Page) =>
  page.evaluate(
    () =>
      [...document.querySelectorAll<HTMLImageElement>("main .tile img")].filter((img) => {
        const box = img.getBoundingClientRect();
        if (box.width === 0 || box.bottom <= 0 || box.top >= window.innerHeight) return false;
        const x = Math.min(window.innerWidth - 1, Math.max(0, box.left + box.width / 2));
        const y = Math.min(window.innerHeight - 1, Math.max(0, box.top + box.height / 2));
        const there = document.elementFromPoint(x, y);
        if (there === null || !img.closest(".tile")!.contains(there)) return false;
        return !(img.complete && img.naturalWidth > 0 && img.getAttribute("src"));
      }).length,
  );

/** Down to the end in about 0.4 s, the window and every scrolling tray or row in it. */
async function scrollFast(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const root = document.scrollingElement!;
    const scrolls = (element: Element, axis: "X" | "Y") =>
      /(auto|scroll)/.test(getComputedStyle(element)[`overflow${axis}`]) &&
      (axis === "Y"
        ? element.scrollHeight > element.clientHeight + 1
        : element.scrollWidth > element.clientWidth + 1);
    const inside = [...document.querySelectorAll("main *")];
    const down = [root, ...inside.filter((element) => scrolls(element, "Y"))];
    const across = inside.filter((element) => scrolls(element, "X"));
    for (let step = 1; step <= 8; step++) {
      for (const scroller of down) scroller.scrollTop = (scroller.scrollHeight * step) / 8;
      for (const scroller of across) scroller.scrollLeft = (scroller.scrollWidth * step) / 8;
      await new Promise((done) => setTimeout(done, 50));
    }
  });
}

test.beforeEach(async ({ page, browserName }) => {
  await page.goto("/robots.txt");
  // Where a browser cannot watch inside a scrolling tray, the app leaves the
  // rest to the browser's own lazy loading, as before (pictureTurn.ts).
  const ahead = await page.evaluate(() => "scrollMargin" in IntersectionObserver.prototype);
  test.skip(!ahead, `${browserName} has no IntersectionObserver scrollMargin`);
});

test("a big list's cold open asks for the screen's pictures and a screen ahead, no more", async ({
  page,
}) => {
  const asked = await serveBigList(page);
  await page.goto(`/l/${LIST_ID}`);
  await expect(page.locator("[data-first-paint]")).toHaveCount(0);
  await expect(page.locator("main .tile")).toHaveCount(178);
  await settled(page, asked);
  const { height, tiles: all } = await tiles(page);
  const onScreen = all.filter((tile) => tile.onScreen);
  expect(onScreen.length).toBeGreaterThan(10);
  // Every card on the screen asked for.
  for (const tile of onScreen)
    expect(asked, tile.name).toContain(pictureKey(pictureOf(Number(tile.name.slice(5)))));
  // None more than a screen below it (and a row's slack for the first paint's rows).
  const far = all.filter((tile) => tile.top > 2 * height + 150);
  // A phone's list is several screens long; a computer's board shows most of it at once.
  if (test.info().project.name === "phone") expect(far.length).toBeGreaterThan(20);
  const farAsked = far.filter((tile) =>
    asked.has(pictureKey(pictureOf(Number(tile.name.slice(5))))),
  );
  expect(farAsked.map((tile) => tile.name)).toEqual([]);
  console.log(`${test.info().project.name}: ${asked.size} asked, ${onScreen.length} on the screen`);
});

test("scrolled fast to the end of a big list, the tiles there fill within a second", async ({
  page,
}) => {
  const asked = await serveBigList(page);
  await page.goto(`/l/${LIST_ID}`);
  await expect(page.locator("main .tile")).toHaveCount(178);
  await settled(page, asked);
  await scrollFast(page);
  await expect.poll(() => blankOnScreen(page), { timeout: 1_000 }).toBe(0);
  // And the cards at the very end were asked for, not only those passed on the way.
  expect(asked).toContain(pictureKey(pictureOf(177)));
});

test("the page's preloaded first cards are all on its first screen", async ({ page }) => {
  await serveBigList(page);
  await page.goto(`/l/${LIST_ID}`);
  await expect(page.locator("main .tile")).toHaveCount(178);
  // The first paint drawn beside the app under the same styles (the dev
  // server's come with its scripts): its eager pictures are the preloads.
  const eager = await page.evaluate(
    (markup) => {
      window.scrollTo(0, 0);
      const root = document.getElementById("root")!;
      root.style.display = "none";
      const probe = document.createElement("div");
      probe.innerHTML = markup;
      root.before(probe);
      return [...probe.querySelectorAll("img")]
        .filter((img) => img.closest(".tile") !== null && img.getAttribute("loading") !== "lazy")
        .map((img) => img.getBoundingClientRect().top < window.innerHeight);
    },
    listFirstPaint(big, AS_WRITTEN, false, ""),
  );
  expect(eager).toHaveLength(PRELOADED_CARDS);
  expect(eager.every(Boolean)).toBe(true);
});

const summary = (n: number) => ({
  id: `feed${String(n).padStart(3, "0")}`,
  title: `List ${n}`,
  authorUid: "u1",
  authorName: "danylo",
  authorPhotoUrl: null,
  category: "anime",
  itemCount: 12,
  coverImageUrl: null,
  previewImages: [0, 1, 2, 3].map((i) => pictureOf(1000 + n * 4 + i)),
  tierColors: ["#b03a32", "#c06a25"],
  updatedAt: 1_700_000_000_000 - n,
  takeCount: 3,
});

test("the home page's cold open asks for the cards on the screen and a screen ahead", async ({
  page,
}) => {
  const asked = await stub(page);
  await page.route("**/lists?**", (route) =>
    new URL(route.request().url()).searchParams.get("fresh") === "1"
      ? route.fulfill({ json: { lists: [] } })
      : route.fulfill({
          json: { lists: Array.from({ length: 24 }, (_, n) => summary(n)), nextCursor: null },
        }),
  );
  await page.goto("/");
  const cards = page.getByRole("list", { name: "Popular" }).locator(":scope > li");
  await expect(cards.first()).toBeVisible();
  await settled(page, asked);
  const placed = await cards.evaluateAll((items) =>
    items.map((item) => ({
      id: item.getAttribute("data-list") ?? "",
      top: item.getBoundingClientRect().top,
    })),
  );
  const height = await page.evaluate(() => window.innerHeight);
  const far = placed.filter((card) => card.top > 2 * height + 100);
  expect(far.length).toBeGreaterThan(0);
  for (const card of far) {
    const n = Number(card.id.slice(4));
    const its = [0, 1, 2, 3].map((i) => pictureKey(pictureOf(1000 + n * 4 + i)));
    expect(
      its.filter((key) => asked.has(key)),
      card.id,
    ).toEqual([]);
  }
  // The first card's pictures, the page's largest as it opens, go first.
  const lead = page.locator("main .list-card").first().locator("img").first();
  await expect(lead).toHaveAttribute("fetchpriority", "high");
  await expect(page.locator('main img[fetchpriority="high"]')).toHaveCount(
    await page.locator("main .list-card").first().locator("img").count(),
  );
});

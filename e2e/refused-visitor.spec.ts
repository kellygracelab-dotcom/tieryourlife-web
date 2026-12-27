import { expect, test, type Page } from "@playwright/test";
import { HOME_SECTIONS } from "../config/home-words";
import { withPreload } from "../functions/src/sectionPaint";
import { list, LIST_ID, mockBackend } from "./fixtures";
import { shot } from "./signedIn";

/*
 * A visitor App Check turns away (27.12.2026): the proxy answers none of
 * their reads, while the site's server draws the same lists for everybody.
 * Every press opened "Couldn't check this browser", and Back lost the page
 * that had been there.
 */

const SECTION = { id: "games", name: "Games", icon: "sports_esports", listCount: 1 };
const SUMMARY = {
  id: LIST_ID,
  title: list.title,
  authorUid: "h",
  authorName: "danylo",
  authorPhotoUrl: null,
  category: "games",
  itemCount: list.items.length,
  coverImageUrl: null,
  previewImages: [],
  tierColors: ["#b03a32", "#c26a22"],
  updatedAt: 0,
  takeCount: 0,
};

/** The site's server as it is, and a proxy that reads nothing for this browser. */
async function refused(page: Page) {
  await mockBackend(page);
  const refuse = { status: 401, json: { error: "unverified", code: "APP_UNVERIFIED" } };
  await page.route(
    (url) => /^\/(lists|boards|api\/rank|api\/me)(\/|$)/.test(url.pathname),
    (route) => route.fulfill(refuse),
  );
  await page.route("**/api/home", (route) =>
    route.fulfill({
      json: {
        sections: [SECTION],
        fresh: [],
        popular: { lists: [SUMMARY], nextCursor: null },
        at: Date.now(),
      },
    }),
  );
  const documents: string[] = [];
  let withData = true;
  await page.route("**/*", async (route) => {
    if (route.request().resourceType() !== "document") return route.fallback();
    const { pathname } = new URL(route.request().url());
    documents.push(pathname);
    const said =
      pathname === `/l/${LIST_ID}`
        ? { kind: "list", list }
        : pathname === "/s/games"
          ? {
              kind: "section",
              section: SECTION,
              topics: [],
              topic: null,
              lists: [SUMMARY],
              nextCursor: null,
            }
          : null;
    const response = await route.fetch();
    if (said === null || !withData) return route.fulfill({ response });
    return route.fulfill({ response, body: withPreload(await response.text(), said) });
  });
  return { documents, without: () => void (withData = false) };
}

const card = (page: Page) => page.locator(`main a[href="/l/${LIST_ID}"]:visible`).first();
const board = (page: Page) => page.getByRole("button", { name: "The Witch", exact: true }).first();
const trouble = (page: Page) => page.locator(".not-found, .feed__trouble-help");
/** Still there a moment later, with not one more page asked for. */
const settled = async (page: Page, documents: string[], expected: string[]) => {
  await page.waitForTimeout(700);
  expect(documents).toEqual(expected);
  await expect(trouble(page)).toHaveCount(0);
};

test("opens lists and sections from the front page, and Back brings each page back", async ({
  page,
}) => {
  const { documents } = await refused(page);
  await page.goto("/");
  await expect(card(page)).toBeVisible();
  await card(page).click();
  await expect(board(page)).toBeVisible();
  const seen = ["/", `/l/${LIST_ID}`];
  await settled(page, documents, seen);

  // Arranged, then Back: the front page has its lists, and the arrangement is kept.
  await board(page).click();
  await page.keyboard.press("1");
  await expect(page.getByRole("tab", { name: /Unsaved/ })).toBeVisible();
  await page.goBack();
  await expect(card(page)).toBeVisible();
  await settled(page, documents, [...seen, "/"]);
  await page.goForward();
  await expect(board(page)).toBeVisible();
  await expect(page.getByRole("tab", { name: /Unsaved/ })).toBeVisible();
  await settled(page, documents, [...seen, "/", `/l/${LIST_ID}`]);
  await page.goBack();
  await expect(card(page)).toBeVisible();
  documents.length = 0;

  await page.locator('main a[href="/s/games"]:visible').first().click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Games");
  await expect(card(page)).toBeVisible();
  await settled(page, documents, ["/s/games"]);
  await card(page).click();
  await expect(board(page)).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Games");
  await expect(card(page)).toBeVisible();
  await settled(page, documents, ["/s/games", `/l/${LIST_ID}`, "/s/games"]);
  await shot(page, `refused-${test.info().project.name}`);
});

/*
 * The Coordinator's walk of 28.12: refused 0.1 s after the app came and
 * /api/home 3.5 s late, the trouble and the site's own nine sections stood
 * between the page as it came and its lists.
 */
test.describe("the front page while its first screen is on its way", () => {
  /** What stood on the page, each change once: the sections, and the trouble. */
  const watch = (page: Page) =>
    page.addInitScript(() => {
      const seen: string[] = ((window as unknown as { seen: string[] }).seen = []);
      const look = () => {
        const links = [...document.querySelectorAll("a.section-tile")];
        const ids = links.map((one) => one.getAttribute("href")!.replace(/^\/s\/|\?.*$/g, ""));
        const now = `${ids.join(" ")}${document.querySelector(".feed__trouble") ? " TROUBLE" : ""}`;
        if (now !== "" && seen.at(-1) !== now) seen.push(now);
        requestAnimationFrame(look);
      };
      requestAnimationFrame(look);
    });
  const seen = (page: Page) => page.evaluate(() => (window as unknown as { seen: string[] }).seen);
  const PAINTED = HOME_SECTIONS.map(({ id }) => id).join(" ");

  test("nothing is said and no section changes place until it comes", async ({ page }) => {
    await refused(page);
    await watch(page);
    let answer = () => {};
    const held = new Promise<void>((resolve) => (answer = resolve));
    await page.route("**/api/home", async (route) => {
      await held;
      await route.fulfill({
        json: {
          sections: HOME_SECTIONS.map(({ id, names }, rank) => ({
            ...SECTION,
            id,
            name: names.uk,
            rank,
          })),
          fresh: [],
          popular: { lists: [SUMMARY], nextCursor: null },
          at: Date.now(),
        },
      });
    });
    const refusedOnce = page.waitForResponse((one) => /\/lists\?/.test(one.url()));
    await page.goto("/uk");
    await refusedOnce;
    await page.waitForTimeout(1000);
    await expect(page.locator(".home .feed--loading")).toBeVisible();
    await expect(page.locator(".feed__trouble")).toHaveCount(0);
    answer();
    await expect(card(page)).toBeVisible();
    expect(await seen(page)).toEqual([PAINTED]);
  });

  test("when it fails too the trouble is said, and the page's own sections stay", async ({
    page,
  }) => {
    await refused(page);
    await watch(page);
    await page.route("**/api/home", (route) => route.fulfill({ status: 500, json: {} }));
    await page.goto("/uk");
    await expect(page.locator(".feed__trouble")).toBeVisible();
    await page.waitForTimeout(300);
    expect(await seen(page)).toEqual([PAINTED, `${PAINTED} TROUBLE`]);
  });
});

test.describe("a link's language", () => {
  test.use({ locale: "en-US" });

  test("stays the tab's on a page loaded from the server, and on the next", async ({ page }) => {
    const { documents } = await refused(page);
    await page.goto("/?hl=uk");
    const html = page.locator("html");
    await expect(html).toHaveAttribute("lang", "uk");
    await expect(card(page)).toBeVisible();
    for (const [at, address] of [
      [1, `/l/${LIST_ID}`],
      [2, "/s/games"],
    ] as const) {
      if (at === 2) {
        await page.goBack();
        await expect(card(page)).toBeVisible();
        documents.length = 2;
      }
      await page.locator(`main a[href="${address}"]:visible`).first().click();
      await expect.poll(() => documents.at(-1)).toBe(address);
      await expect(html).toHaveAttribute("lang", "uk");
      await expect(trouble(page)).toHaveCount(0);
      // The language is said once and leaves the address: it is not the link one copies.
      await expect
        .poll(() => page.evaluate(() => location.pathname + location.search))
        .toBe(address);
    }
  });
});

test("a page the server has nothing for says so, loaded once and not in circles", async ({
  page,
}) => {
  const { documents, without } = await refused(page);
  await page.goto("/");
  await expect(card(page)).toBeVisible();
  without();
  await card(page).click();
  await expect(page.locator(".not-found__title")).toBeVisible();
  await page.waitForTimeout(1_000);
  expect(documents).toEqual(["/", `/l/${LIST_ID}`]);
  // Its button loads the page whole.
  await page.getByRole("button", { name: "Open the page again" }).click();
  await expect.poll(() => documents.length).toBe(3);
  await expect(page.locator(".not-found__title")).toBeVisible();
  await page.waitForTimeout(500);
  expect(documents).toHaveLength(3);
});

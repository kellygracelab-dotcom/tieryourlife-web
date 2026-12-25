import { expect, test, type Page } from "@playwright/test";
import { CODE, list, LIST_ID, mockBackend } from "./fixtures";
import { shot, signIn } from "./signedIn";

/*
 * The way to the Android app, open to everyone on Google Play: quiet in the
 * bar beside New list from 600 px, a strip over the bar on an Android phone and
 * the foot below 600 px, then About, Settings and the account's menu, in every
 * language and at a phone's, a tablet's and a computer's width. An iPhone and
 * an iPad are offered no app: there is none for them.
 */

const LOCALES = ["en", "ru", "uk", "de", "es", "fr", "ja", "pl", "pt-BR", "tr", "ar"];
const PLAY = "https://play.google.com/store/apps/details?id=com.artiuillab.tieryourlife";
const href = (slot: string) => `${PLAY}&referrer=utm_source%3Dweb%26utm_medium%3D${slot}`;

const summary = {
  id: list.id,
  title: list.title,
  authorUid: list.authorUid,
  authorName: list.authorName,
  authorPhotoUrl: null,
  category: list.category,
  itemCount: list.itemCount,
  coverImageUrl: null,
  previewImages: [],
  tierColors: list.tierColors,
  updatedAt: list.updatedAt,
  takeCount: list.takeCount,
};

const ways = (page: Page) => page.locator('a[href*="play.google.com"]');

/** The link and what holds it stay inside the window, its words whole and unbroken by an edge. */
async function fits(page: Page, slot: string) {
  const way = page.locator(`a[href="${href(slot)}"]`);
  await expect(way).toBeVisible();
  await expect(way).toHaveAttribute("target", "_blank");
  const at = await way.evaluate(async (link) => {
    // In the site's own font, not the one before it.
    await document.fonts.ready;
    // A list's bar measures itself as the window changes and folds One by one's
    // words a frame later: until then the page is wider than the window.
    for (let frame = 0; frame < 2; frame++) await new Promise(requestAnimationFrame);
    const holder =
      link.closest(".app-strip, .menu__list, .top, .about__card, .settings__card, .foot") ?? link;
    const inside = (outer: DOMRect, inner: DOMRect) =>
      inner.left >= outer.left - 0.5 &&
      inner.right <= outer.right + 0.5 &&
      inner.top >= outer.top - 0.5 &&
      inner.bottom <= outer.bottom + 0.5;
    const box = link.getBoundingClientRect();
    const words = [...link.querySelectorAll("*")].map((one) => one.getBoundingClientRect());
    return {
      inWindow: box.left >= 0 && box.right <= document.documentElement.clientWidth,
      inHolder: inside(holder.getBoundingClientRect(), box),
      whole: words.every((one) => inside(box, one)),
      sideways: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  });
  expect(at, slot).toEqual({ inWindow: true, inHolder: true, whole: true, sideways: 0 });
}

/** The bar's parts side by side, none over another or cut, and its field, where drawn, wide enough to read. */
async function barHolds(page: Page, width: number) {
  const bar = await page.locator(".top").evaluate((top) => {
    const parts = [
      ...top.querySelectorAll<HTMLElement>(
        ".brand, .site-tabs__tab, .top__search, .top__actions > *",
      ),
    ].filter((one) => one.getClientRects().length > 0);
    const boxes = parts
      .map((one) => one.getBoundingClientRect())
      .sort((one, other) => one.left - other.left);
    return {
      over: boxes.some((box, n) => n > 0 && box.left < boxes[n - 1]!.right - 0.5),
      cut: parts
        .filter((one) => one.matches(".site-tabs__tab, .top__app, .btn"))
        .some((one) => one.scrollWidth > one.clientWidth + 1),
      name: [...top.querySelectorAll<HTMLElement>(".brand__name")].some(
        // One pixel wide, it is hidden for the eye and not cut.
        (one) => one.clientWidth > 1 && one.scrollWidth > one.clientWidth + 1,
      ),
      field: top.querySelector(".top__search")?.getBoundingClientRect().width ?? null,
    };
  });
  expect(bar.over, `${width}: parts over each other`).toBe(false);
  expect(bar.cut, `${width}: words cut`).toBe(false);
  expect(bar.name, `${width}: the site's name cut`).toBe(false);
  if (bar.field !== null) {
    if (width < 960) expect(bar.field).toBe(0);
    else expect(bar.field, `${width}: the search field`).toBeGreaterThan(130);
  }
}

/** The strip's own shape: 48 px, its name in two lines at most, and the bar right under it. */
async function stripHolds(page: Page, locale: string) {
  await fits(page, "strip");
  const strip = await page.locator(".app-strip").evaluate((aside) => {
    const box = (selector: string) => aside.querySelector(selector)!.getBoundingClientRect();
    const [text, get, close] = [
      box(".app-strip__text"),
      box(".app-strip__get"),
      box(".app-strip__close"),
    ];
    const name = aside.querySelector<HTMLElement>(".app-strip__text")!;
    return {
      top: aside.getBoundingClientRect().top,
      height: aside.getBoundingClientRect().height,
      lines: Math.round(text.height / 16),
      cut: name.scrollWidth > name.clientWidth,
      apart: text.right <= get.left || text.left >= get.right,
      close: [close.width, close.height >= 47],
      bar: document.querySelector(".top")!.getBoundingClientRect().top,
    };
  });
  expect(strip.lines, locale).toBeLessThanOrEqual(2);
  expect({ ...strip, lines: 0 }, locale).toEqual({
    top: 0,
    height: 48,
    lines: 0,
    cut: false,
    apart: true,
    close: [48, true],
    bar: 48,
  });
}

for (const locale of LOCALES) {
  test(`every page leads to the app on Google Play, in ${locale}`, async ({
    page,
    hasTouch,
  }, info) => {
    test.slow();
    await mockBackend(page);
    await page.route("**/lists?**", (route) =>
      route.fulfill({ json: { lists: [summary], nextCursor: null } }),
    );
    await page.addInitScript((to) => localStorage.setItem("tyl:locale", to), locale);
    const apple = info.project.name === "iphone";
    for (const [path, slot] of [
      ["/", null],
      [`/l/${LIST_ID}`, null],
      ["/about", "about"],
      ["/settings", "settings"],
    ] as const) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
      const name = path === "/" ? "home" : path.startsWith("/l/") ? "list" : path.slice(1);
      if (apple) {
        await expect(ways(page)).toHaveCount(0);
        await shot(page, `${info.project.name}-${locale}-${name}`);
        continue;
      }
      for (const width of hasTouch ? [320, 360, 412] : [600, 768, 959, 960, 1199, 1200, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        if (slot !== null) await fits(page, slot);
        if (hasTouch) {
          // A list's page on a narrow window has no foot.
          if (name !== "list") await fits(page, "footer");
          await expect(page.locator(".top__app")).toHaveCount(0);
          if (slot === null) await stripHolds(page, locale);
          else await expect(page.locator(".app-strip")).toHaveCount(0);
        } else {
          await expect(page.locator(".app-strip")).toHaveCount(0);
          await expect(page.locator(".foot__app")).toHaveCount(0);
          await fits(page, "header");
          await barHolds(page, width);
        }
        await shot(page, `${info.project.name}-${locale}-${width}-${name}`);
      }
    }
  });
}

// The bar's link and the foot's change places at one width (Danylo, 25.12.2026).
test("a page has the app in its bar from 600 px and in its foot below, never in both", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "desktop", "one window drawn wider and narrower");
  await mockBackend(page);
  await page.route(`**/api/rank/${CODE}`, (route) =>
    route.fulfill({
      json: {
        code: CODE,
        listId: LIST_ID,
        listAvailable: true,
        createdAt: 0,
        rows: [[1], [0]],
        snapshot: {
          title: list.title,
          authorName: list.authorName,
          authorPhotoUrl: null,
          category: list.category,
          tiers: list.tiers,
          items: list.items,
        },
      },
    }),
  );
  for (const path of ["/", `/l/${LIST_ID}`, `/r/${CODE}`, "/s", "/b/new", "/about", "/nowhere"]) {
    await page.setViewportSize({ width: 600, height: 900 });
    await page.goto(path);
    await expect(page.locator(".foot a").first()).toBeAttached();
    // The ranking itself, not a page that says it could not open.
    if (path.startsWith("/r/")) await expect(page.locator(".ranking--read .board")).toBeVisible();
    for (const width of [600, 599, 1440, 599, 600]) {
      await page.setViewportSize({ width, height: 900 });
      const [here, away] = width < 600 ? [".foot__app", ".top__app"] : [".top__app", ".foot__app"];
      await expect(page.locator(here), `${path} at ${width}`).toHaveCount(1);
      await expect(page.locator(away), `${path} at ${width}`).toHaveCount(0);
      if (width >= 600) await fits(page, "header");
    }
    await shot(page, `${info.project.name}-foot-600-${path.split("/")[1] || "home"}`);
  }
});

test("the strip scrolls away under a bar that sticks, and closed it stays away", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "phone", "an Android phone's");
  await mockBackend(page);
  await page.route("**/lists?**", (route) =>
    route.fulfill({
      json: {
        lists: Array.from({ length: 16 }, (_, n) => ({ ...summary, id: `l${n}` })),
        nextCursor: null,
      },
    }),
  );
  await page.goto("/");
  const strip = page.getByRole("complementary", { name: "TierYourLife for Android" });
  const bar = page.locator(".top");
  const topOf = async () => Math.round((await bar.boundingBox())!.y);
  await expect(page.locator(".home .feed > li")).toHaveCount(16);
  expect(await topOf()).toBe(48);
  await page.evaluate(() => window.scrollTo(0, 100));
  await expect(strip).not.toBeInViewport();
  await expect.poll(topOf).toBe(0);
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(strip).toBeInViewport();

  await strip.getByRole("button", { name: "Hide" }).click();
  await expect(strip).toHaveCount(0);
  expect(await topOf()).toBe(0);
  // The keyboard goes on from the bar, not from the page's top.
  expect(await bar.evaluate((top) => top.contains(document.activeElement))).toBe(true);
  for (const path of ["/", `/l/${LIST_ID}`]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
    await expect(strip).toHaveCount(0);
    // Nor is its room kept for a page's first paint.
    await expect(page.locator("html")).not.toHaveAttribute("data-app-strip");
  }
});

test("the account's menu leads to the app, and not on an iPhone", async ({ page }, info) => {
  await signIn(page);
  await page.goto("/settings");
  await page.getByLabel("Your account", { exact: true }).click();
  const rows = page.locator(".menu__list");
  await expect(rows.getByRole("link", { name: "Your lists" })).toBeVisible();
  const app = rows.getByRole("link", { name: "Get the Android app" });
  if (info.project.name === "iphone") {
    await expect(app).toHaveCount(0);
    return;
  }
  await expect(app).toHaveAttribute("href", href("menu"));
  await fits(page, "menu");
  await shot(page, `${info.project.name}-menu`);
});

// A face in place of Settings and Sign in. With the way to the app beside it the
// site's name was cut to "TierY…" in seven languages at 600 px (Designer, 24.12).
for (const locale of LOCALES) {
  test(`the bar of one signed in holds its parts, in ${locale}`, async ({ page }, info) => {
    test.skip(
      info.project.name !== "desktop",
      "A bar narrower than 600 px has no link to the app.",
    );
    await signIn(page);
    await page.addInitScript((to) => localStorage.setItem("tyl:locale", to), locale);
    await page.goto("/settings");
    await expect(page.locator(".top__app")).toBeVisible();
    for (const width of [600, 719, 720, 839, 959, 960, 1200]) {
      await page.setViewportSize({ width, height: 900 });
      await fits(page, "header");
      await barHolds(page, width);
      await shot(page, `${info.project.name}-face-${locale}-${width}`);
    }
  });
}

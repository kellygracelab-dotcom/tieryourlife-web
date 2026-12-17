import { expect, test, type Page, type Route } from "@playwright/test";
import { list, mockBackend } from "./fixtures";

/*
 * Staff pick (CONTRACT, The Community tab; Designer's BRIEF v2, section 7,
 * 17.12.2026): one mark on a card, Featured over Staff pick over New, the
 * same chip under the list's title beside its author, and a list opened from
 * New or Featured says so on its first read (GET /lists/{id}?from=). Every
 * request is answered here; anything not named is refused.
 */

const summary = (id: string, title: string, more: Record<string, unknown> = {}) => ({
  id,
  title,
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
  ...more,
});

const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });

const fresh = [summary("new1", "Fresh one"), summary("newpick", "Fresh pick", { staffPick: true })];
const popular = {
  lists: [
    summary("top1", "Pinned pick", { featured: true, staffPick: true }),
    summary("pick1", "Picked by staff", { staffPick: true }),
    ...Array.from({ length: 4 }, (_, n) => summary(`pop${n}`, `Popular ${n}`)),
  ],
  nextCursor: null,
};

/** Community's first screen and its live answers, and each list's page; what a list read asked. */
async function community(page: Page): Promise<string[]> {
  // No usage beacon: a page going away sends it past every route (Settings' own switch, tyl:usageOff).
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
  await mockBackend(page);
  await page.route("**/api/home", (route) =>
    json(route, { sections: [], fresh, popular, at: Date.now() }),
  );
  await page.route("**/lists/sections", (route) => json(route, { sections: [] }));
  await page.route("**/lists?**", (route) => {
    const url = new URL(route.request().url());
    return json(route, url.searchParams.get("fresh") === "1" ? { lists: fresh } : popular);
  });
  const reads: string[] = [];
  const titles: Record<string, Record<string, unknown>> = Object.fromEntries(
    [...fresh, ...popular.lists].map((one) => [one.id, one] as const),
  );
  await page.route(
    (url) => /^\/lists\/(new1|newpick|top1|pick1|pop\d)$/.test(url.pathname),
    (route) => {
      const url = new URL(route.request().url());
      const id = url.pathname.split("/").pop()!;
      reads.push(`${id}${url.search}`);
      // A list's own read never says Featured: only the feed does.
      const { featured: _featured, ...one } = titles[id]!;
      return json(route, { ...list, ...one });
    },
  );
  return reads;
}

const feedOf = (page: Page) => page.getByRole("list", { name: "Popular" });

/**
 * The reads of one list: where it was opened from on the first, nothing on
 * any after it (the dev server's StrictMode reads twice; a build, once).
 */
const readsOf = (reads: readonly string[], id: string) =>
  reads.filter((read) => read === id || read.startsWith(`${id}?`));

test("a card wears one mark, Staff pick in green, and the list's page wears it under its title", async ({
  page,
}) => {
  const reads = await community(page);
  await page.goto("/");
  const cards = feedOf(page).locator(":scope > li");
  await expect(cards.first()).toContainText("Pinned pick");
  // Featured over Staff pick, Staff pick over New, New on its own.
  await expect(cards.first().locator(".list-chip")).toHaveText(["starFeatured"]);
  await expect(cards.nth(1).locator(".list-chip")).toHaveText(["New"]);
  await expect(cards.nth(2).locator(".list-chip")).toHaveText(["Staff pick"]);
  await expect(cards.nth(3).locator(".list-chip")).toHaveText(["Staff pick"]);
  await expect(cards.nth(4).locator(".list-chip")).toHaveCount(0);
  const pick = cards.nth(3).locator(".list-card__pick");
  await expect(
    cards.nth(3).getByRole("link", { name: "Staff pick Picked by staff" }),
  ).toBeVisible();
  // The green tonal chip, on the picture's top corner, the size of Featured's.
  expect(await pick.evaluate((node) => getComputedStyle(node).backgroundColor)).toBe(
    "rgb(127, 214, 160)",
  );
  expect(await pick.evaluate((node) => getComputedStyle(node).color)).toBe("rgb(0, 57, 28)");
  const chipBox = (await pick.boundingBox())!;
  const tile = (await cards.nth(3).locator(".list-card__main").boundingBox())!;
  const featuredBox = (await cards.first().locator(".list-card__featured").boundingBox())!;
  expect(Math.round(chipBox.height)).toBe(Math.round(featuredBox.height));
  expect(chipBox.y - tile.y).toBeCloseTo(8, 0);

  await cards
    .nth(3)
    .getByRole("link", { name: /Picked by staff/ })
    .click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Picked by staff");
  const head = page.locator(".list-head");
  await expect(head.locator(".list-chip")).toHaveText(["Staff pick"]);
  await expect(head.locator(".list-chip")).toBeVisible();
  // Under the title, on the author's line.
  const line = head.locator(".list-head__lines", { has: page.locator(".list-chip") });
  await expect(line.locator(".byline")).toContainText(list.authorName);
  const title = (await page.getByRole("heading", { level: 1 }).boundingBox())!;
  const under = (await head.locator(".list-chip").boundingBox())!;
  expect(under.y).toBeGreaterThan(title.y + title.height - 1);
  // Opened from Popular: nothing said of where from (twice in the dev server's StrictMode).
  expect(reads.length).toBeGreaterThan(0);
  expect(reads.every((read) => read === "pick1")).toBe(true);
});

test("a list opened from New or Featured says so on its first read, and wears that card's mark", async ({
  page,
}) => {
  const reads = await community(page);
  await page.goto("/");
  const feed = feedOf(page);
  await feed.getByRole("link", { name: "New Fresh one" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Fresh one");
  await expect(page.locator(".list-head .list-chip")).toHaveText(["New"]);
  expect(readsOf(reads, "new1")[0]).toBe("new1?from=new");
  expect(readsOf(reads, "new1").slice(1)).toEqual(
    readsOf(reads, "new1")
      .slice(1)
      .map(() => "new1"),
  );

  await page.goBack();
  await feed.getByRole("link", { name: "Featured Pinned pick" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Pinned pick");
  await expect(page.locator(".list-head .list-chip")).toHaveText(["starFeatured"]);
  expect(readsOf(reads, "top1")[0]).toBe("top1?from=featured");
  expect(readsOf(reads, "top1").slice(1)).toEqual(
    readsOf(reads, "top1")
      .slice(1)
      .map(() => "top1"),
  );

  // A Staff pick standing in New was opened from New.
  await page.goBack();
  await feed.getByRole("link", { name: "Staff pick Fresh pick" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Fresh pick");
  await expect(page.locator(".list-head .list-chip")).toHaveText(["Staff pick"]);
  expect(readsOf(reads, "newpick")[0]).toBe("newpick?from=new");
});

test("the longest word, French Coup de cœur, fits the narrowest phone's card", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await page.addInitScript(() => localStorage.setItem("tyl:locale", "fr"));
  await community(page);
  await page.goto("/");
  // Popular, in French "Populaires".
  const pick = page.locator(".list-card__pick").first();
  await expect(pick).toHaveText("Coup de cœur");
  const fits = await pick.evaluate((node) => node.scrollWidth <= node.clientWidth);
  expect(fits).toBe(true);
  const chipBox = (await pick.boundingBox())!;
  const tile = (await pick.locator("xpath=..").boundingBox())!;
  expect(chipBox.x + chipBox.width).toBeLessThanOrEqual(tile.x + tile.width - 8);
});

test("Staff pick turns to the dark green container in the dark, as Featured and New turn", async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await community(page);
  await page.goto("/");
  const pick = feedOf(page).locator(".list-card__pick").first();
  await expect(pick).toHaveText("Staff pick");
  expect(await pick.evaluate((node) => getComputedStyle(node).backgroundColor)).toBe(
    "rgb(0, 82, 48)",
  );
  expect(await pick.evaluate((node) => getComputedStyle(node).color)).toBe("rgb(156, 245, 189)");
  expect(
    await feedOf(page)
      .locator(".list-card__new")
      .first()
      .evaluate((node) => getComputedStyle(node).backgroundColor),
  ).toBe("rgb(51, 62, 143)");
});

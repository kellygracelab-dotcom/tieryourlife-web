import { expect, test, type Page, type Route } from "@playwright/test";
import { list, LIST_ID, mockBackend } from "./fixtures";
import { signIn } from "./signedIn";

/*
 * The owner's top of the feed (Danylo, 11.12.2026; CONTRACT, Feed top): up to
 * three lists first in Community, each card marked Featured; the owner pins
 * one from a list's ⋮ and finds them in Admin → Community, which no moderator
 * changes. Every request is answered here; anything not named is refused.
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

/** Whatever a spec does not answer: the API, the pictures and the first screen's copy. */
async function refuseTheRest(page: Page) {
  // No usage beacon: a page going away sends it past every route (Settings' own switch, tyl:usageOff).
  await page.addInitScript(() => localStorage.setItem("tyl:usageOff", "1"));
  await page.route(
    (url) => /\/(lists|boards)(\/|$)/.test(url.pathname) || /^\/(api|img)\//.test(url.pathname),
    (route) => {
      // The site's own modules live under src/…/boards/ too: those load; any ask of the API is refused,
      // a beacon of usage statistics as the page goes too.
      const request = route.request();
      const code = ["script", "stylesheet", "document", "font"].includes(request.resourceType());
      if (code && !/^\/(api|img)\//.test(new URL(request.url()).pathname)) return route.fallback();
      return json(route, { error: "not in this spec", code: "NOT_FOUND" }, 404);
    },
  );
}

async function staff(page: Page, role: "owner" | "moderator") {
  await page.route("**/lists/reports**", (route) => json(route, { reports: [] }));
  await page.route("**/lists/sections", (route) => json(route, { sections: [], role, version: 1 }));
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

test("Community gives the owner's top first, each card marked Featured", async ({ page }) => {
  await refuseTheRest(page);
  await mockBackend(page);
  await page.route("**/lists?**", (route) => {
    const url = new URL(route.request().url());
    if (url.searchParams.get("fresh") === "1") {
      return json(route, { lists: [summary("new1", "Fresh one")] });
    }
    return json(route, {
      lists: [
        summary("top1", "Pinned first", { featured: true }),
        summary("top2", "Pinned second", { featured: true }),
        ...Array.from({ length: 6 }, (_, n) => summary(`pop${n}`, `Popular ${n}`)),
      ],
      nextCursor: null,
    });
  });
  await page.route("**/lists/sections", (route) => json(route, { sections: [] }));

  await page.goto("/");
  const feed = page.getByRole("list", { name: "Popular" });
  const cards = feed.locator(":scope > li");
  await expect(cards.first()).toContainText("Pinned first");
  // The owner's choice stands above people's newest lists, as the server put it first.
  await expect(cards.nth(1)).toContainText("Pinned second");
  await expect(cards.nth(2)).toContainText("Fresh one");
  await expect(feed.locator(".list-card__featured")).toHaveCount(2);
  await expect(cards.first().getByRole("link", { name: "Featured Pinned first" })).toBeVisible();
  await expect(cards.nth(2).locator(".list-card__new")).toHaveText("New");
  await expect(cards.nth(3).locator(".list-card__featured")).toHaveCount(0);
  // The chip sits on the picture and is drawn in the secondary container.
  const chip = cards.first().locator(".list-card__featured");
  const colour = await chip.evaluate((node) => getComputedStyle(node).backgroundColor);
  expect(colour).toBe("rgb(223, 225, 249)");
});

test("the owner pins a list from its ⋮ and finds it in Community's Featured, to remove", async ({
  page,
}) => {
  await refuseTheRest(page);
  await signIn(page);
  await staff(page, "owner");
  let chosen: { id: string; untilMs: number | null }[] = [{ id: "other", untilMs: null }];
  const saves: unknown[] = [];
  const titles: Record<string, string> = { other: "Another list", [LIST_ID]: list.title };
  const answer = () => ({
    max: 3,
    lists: chosen.map((one) => ({
      ...one,
      active: true,
      shown: true,
      list: summary(one.id, titles[one.id] ?? one.id),
    })),
    updatedAtMs: Date.now(),
  });
  await page.route("**/lists/admin/feed-top", async (route) => {
    if (route.request().method() === "PUT") {
      const body = route.request().postDataJSON() as { lists: typeof chosen };
      saves.push(body);
      chosen = body.lists;
    }
    return json(route, answer());
  });

  await page.goto(`/l/${LIST_ID}`);
  await page.getByLabel("More about this list").first().click();
  await page.getByRole("button", { name: "Pin to feed top" }).click();
  await expect(page.getByText(/^Pinned to the feed top until /)).toBeVisible();
  expect(saves).toHaveLength(1);
  const sent = (saves[0] as { lists: typeof chosen }).lists;
  expect(sent.map((one) => one.id)).toEqual(["other", LIST_ID]);
  // A week, the brief's default.
  const week = (sent[1]!.untilMs ?? 0) - Date.now();
  expect(week).toBeGreaterThan(6.9 * 24 * 60 * 60 * 1000);
  expect(week).toBeLessThanOrEqual(7 * 24 * 60 * 60 * 1000);

  // Featured is chosen in Admin → Community now (Designer's BRIEF v2, 17.12.2026).
  await page.route(
    (url) => url.pathname.endsWith("/lists"),
    (route) => json(route, { lists: [], nextCursor: null }),
  );
  await page.route("**/lists/admin/kept-out", (route) => json(route, { lists: [] }));
  await page.getByRole("button", { name: "Open Community" }).click();
  await expect(page).toHaveURL(/\/admin\/community$/, { timeout: 15_000 });
  await expect(page.getByRole("heading", { level: 2, name: "Community" })).toBeAttached();
  const featured = page.getByRole("region", { name: /Featured/ });
  await expect(featured.getByRole("link", { name: "Another list" })).toBeVisible();
  await expect(featured.getByRole("link", { name: list.title })).toBeVisible();
  await expect(featured.getByText("2 of 3")).toBeVisible();

  await featured.getByLabel("What to do with Another list").click();
  await page.getByRole("button", { name: "Remove", exact: true }).click();
  await expect(featured.getByRole("link", { name: "Another list" })).toHaveCount(0);
  expect(chosen.map((one) => one.id)).toEqual([LIST_ID]);
});

test("a moderator has no Featured, in Admin or in a list's ⋮", async ({ page }) => {
  await refuseTheRest(page);
  await signIn(page);
  await staff(page, "moderator");
  let asked = 0;
  await page.route("**/lists/admin/feed-top", (route) => {
    asked += 1;
    return json(route, { error: "Not yours", code: "NOT_YOURS", detail: "owner_only" }, 403);
  });

  await page.goto("/admin/feed-top");
  await expect(page).toHaveURL(/\/admin\/community$/, { timeout: 15_000 });
  await expect(page.getByRole("link", { name: "Feed top" })).toHaveCount(0);
  await expect(page.getByText("Only the owner chooses Featured.")).toBeVisible();

  await page.goto(`/l/${LIST_ID}`);
  await page.getByLabel("More about this list").first().click();
  await expect(page.getByRole("button", { name: "Hide this list" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Pin to feed top" })).toHaveCount(0);
  expect(asked).toBe(0);
});

import { expect, test, type Page, type Route } from "@playwright/test";
import { mockBackend } from "./fixtures";
import { signIn } from "./signedIn";

/*
 * Pushes to Android phones from the owner's admin, and "Notify me when it's
 * made" on an empty search with the home page's banner (CONTRACT, Feed top,
 * the admin's counter and pushes; the Designer's brief of 11.12, evening).
 * Every request is answered here: nothing is sent, nothing leaves the machine.
 */

const SHOTS = process.env.TYL_PUSH_SHOTS;

const isApi = (route: Route) => ["fetch", "xhr", "ping"].includes(route.request().resourceType());

/** Anything of the backend's a test does not answer itself: 404, never the network. */
async function nothingElse(page: Page) {
  await page.route(
    (url) => /\/(lists|boards|api|img)(\/|$)/.test(url.pathname),
    (route) =>
      isApi(route)
        ? route.fulfill({ status: 404, json: { error: "not in this test", code: "NOT_FOUND" } })
        : route.fallback(),
  );
}

const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });

/** With TYL_PUSH_SHOTS set, the screen in the light and the dark scheme, for the designer. */
async function shot(
  page: Page,
  name: string,
  testInfo: { project: { name: string } },
  fullPage = true,
) {
  if (SHOTS === undefined) return;
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.waitForTimeout(150);
    await page.screenshot({
      path: `${SHOTS}/${name}-${testInfo.project.name}-${scheme}.png`,
      fullPage,
    });
  }
  await page.emulateMedia({ colorScheme: "light" });
}

const LIMITS = { titleMax: 40, bodyMax: 120, maxDevices: 4000 };

/** The owner in the admin, with the push routes answered and every sending recorded. */
async function ownerWithPushes(page: Page, sendStatus = 200) {
  await nothingElse(page);
  await signIn(page);
  const sends: Record<string, unknown>[] = [];
  await page.route(
    (url) => url.pathname.endsWith("/lists/sections"),
    (route) => json(route, { sections: [], role: "owner", version: 1 }),
  );
  await page.route(
    (url) => url.pathname.includes("/lists/admin/push"),
    (route) => {
      const url = new URL(route.request().url());
      const method = route.request().method();
      if (url.pathname.endsWith("/push/preview")) {
        const to = url.searchParams.get("to");
        return json(route, {
          to,
          lang: url.searchParams.get("lang"),
          devices: to === "everyone" ? 1200 : 2,
          nextAllowedAtMs: Date.now(),
          limits: LIMITS,
          ...(to === "everyone"
            ? { previewId: "11111111-2222-3333-4444-555555555555", expiresAtMs: Date.now() + 6e5 }
            : {}),
        });
      }
      if (url.pathname.endsWith("/push/history")) {
        return json(route, {
          sends: [
            {
              id: "h1",
              atMs: Date.UTC(2026, 11, 10, 9, 30),
              type: "news",
              to: "everyone",
              title: "New this week",
              devices: 900,
              sent: 880,
            },
          ],
        });
      }
      if (url.pathname.endsWith("/push/people")) {
        return json(route, { people: [{ uid: "ann", name: "Ann", photoUrl: null, phones: 1 }] });
      }
      if (url.pathname.endsWith("/admin/push") && method === "POST") {
        sends.push(route.request().postDataJSON() as Record<string, unknown>);
        if (sendStatus !== 200) {
          return json(route, { error: "not yet", code: "PUSH_NOT_ALLOWED" }, sendStatus);
        }
        return json(route, {
          id: "p1",
          type: "news",
          to: "everyone",
          devices: 1200,
          sent: 1198,
          failed: 2,
          removed: 0,
        });
      }
      return json(route, { error: "no", code: "NOT_FOUND" }, 404);
    },
  );
  return sends;
}

test("the owner writes a push, sends it to themselves first, then to everyone on Android", async ({
  page,
}, testInfo) => {
  const sends = await ownerWithPushes(page);
  await page.goto("/admin/notifications");
  await expect(page.getByRole("heading", { level: 2, name: "Notifications" })).toBeVisible();
  await expect(page.getByText("Goes to about 2 phones")).toBeVisible();
  await expect(page.getByText("New this week")).toBeVisible();

  await page.getByRole("radio", { name: "Everyone on Android" }).click();
  await expect(page.getByText("Goes to about 1,200 phones")).toBeVisible();
  await page.getByRole("textbox", { name: "Title" }).fill("New lists this week");
  await page
    .getByRole("textbox", { name: "Text" })
    .fill("Ten new lists to rank: films, food and games.");
  await expect(page.getByRole("figure", { name: "Preview" })).toContainText("New lists this week");
  await shot(page, "panel", testInfo);

  await page.getByRole("button", { name: "Send to me first" }).click();
  await expect.poll(() => sends.length).toBe(1);
  expect(sends[0]).toEqual({
    to: "me",
    title: "New lists this week",
    body: "Ten new lists to rank: films, food and games.",
    opens: "home",
  });

  await page.getByRole("button", { name: "Send…" }).click();
  const dialog = page.getByRole("dialog", { name: "Send to 1,200 phones?" });
  await expect(dialog).toContainText("It can’t be taken back.");
  await shot(page, "confirm", testInfo, false);
  await dialog.getByRole("button", { name: "Send", exact: true }).click();
  await expect.poll(() => sends.length).toBe(2);
  expect(sends[1]).toMatchObject({
    to: "everyone",
    previewId: "11111111-2222-3333-4444-555555555555",
    confirm: true,
  });
  await expect(page.getByText("Sent to 1,198 phones")).toBeVisible();

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});

test("a push the project may not send yet is said plainly", async ({ page }) => {
  const sends = await ownerWithPushes(page, 503);
  await page.goto("/admin/notifications");
  await expect(page.getByText("Goes to about 2 phones")).toBeVisible();
  await page.getByRole("textbox", { name: "Title" }).fill("Test");
  await page.getByRole("textbox", { name: "Text" }).fill("Only for me");
  await page.getByRole("button", { name: "Send…" }).click();
  await expect(page.getByRole("alert")).toHaveText(
    "Sending isn’t switched on yet. Nothing was sent.",
  );
  expect(sends).toHaveLength(1);
  await expect(page.getByRole("textbox", { name: "Title" })).toHaveValue("Test");
});

/** An empty search: no list, no topic, no section by that name. */
async function emptySearch(page: Page) {
  await page.route("**/lists/topics?**", (route) => json(route, { topics: [], nextCursor: null }));
  await page.route(
    (url) => url.pathname.endsWith("/lists/search-misses"),
    (route) => route.fulfill({ status: 204 }),
  );
}

test("a signed-in reader asks to be told when an empty search is made, and cancels", async ({
  page,
}, testInfo) => {
  await nothingElse(page);
  await signIn(page);
  await emptySearch(page);
  const asked: string[] = [];
  await page.route(
    (url) => url.pathname.endsWith("/lists/search/notify"),
    (route) => {
      const method = route.request().method();
      asked.push(`${method} ${route.request().postData() ?? ""}`);
      if (method === "GET") return json(route, { waiting: [], ready: [] });
      if (method === "POST") return json(route, { q: "gta cars", expiresAtMs: Date.now() + 6e9 });
      return route.fulfill({ status: 204 });
    },
  );
  await page.goto("/search?q=GTA%20cars");
  await expect(page.getByText("No lists match “GTA cars”")).toBeVisible();
  const notify = page.getByRole("button", { name: "Notify me when it’s made" });
  await expect(notify).toBeVisible();
  await shot(page, "empty-search", testInfo);
  await notify.click();
  await expect(page.getByText("We’ll let you know")).toBeVisible();
  expect(asked).toContain('POST {"q":"GTA cars","lang":"en"}');
  await shot(page, "empty-search-waiting", testInfo);
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(notify).toBeVisible();
  expect(asked).toContain('DELETE {"q":"GTA cars"}');
});

test("a guest is offered the sign-in instead, and nothing is asked for them", async ({ page }) => {
  await nothingElse(page);
  await mockBackend(page);
  await emptySearch(page);
  await page.route("**/lists?**", (route) => json(route, { lists: [], nextCursor: null }));
  const asked: string[] = [];
  await page.route(
    (url) => url.pathname.includes("/lists/search/notify"),
    (route) => {
      asked.push(route.request().method());
      return json(route, { error: "Sign in to be notified", code: "SIGN_IN_FIRST" }, 403);
    },
  );
  await page.goto("/search?q=GTA%20cars");
  await expect(page.getByText("No lists match “GTA cars”")).toBeVisible();
  await expect(page.getByRole("button", { name: "Sign in to be notified" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Notify me when it’s made" })).toHaveCount(0);
  expect(asked).toEqual([]);
});

test("the home page says once that a search waited for was made", async ({ page }, testInfo) => {
  await nothingElse(page);
  await signIn(page);
  await page.route(
    (url) => url.pathname.endsWith("/lists/sections"),
    (route) => json(route, { sections: [] }),
  );
  let seen = 0;
  await page.route(
    (url) => url.pathname.includes("/lists/search/notify"),
    (route) => {
      const url = new URL(route.request().url());
      if (route.request().method() === "POST" && url.pathname.endsWith("/seen")) {
        seen += 1;
        return route.fulfill({ status: 204 });
      }
      return json(route, {
        waiting: [],
        ready:
          seen === 0
            ? [
                {
                  id: "a".repeat(64),
                  q: "gta cars",
                  listId: "L1",
                  listTitle: "GTA cars, every one",
                  notifiedAtMs: Date.now(),
                },
              ]
            : [],
      });
    },
  );
  await page.goto("/");
  const banner = page.locator(".made");
  await expect(banner).toContainText("We made GTA cars, every one, which you looked for");
  await expect(banner.getByRole("link", { name: "Open" })).toHaveAttribute("href", "/l/L1");
  await expect.poll(() => seen).toBe(1);
  await shot(page, "banner", testInfo);

  // The next visit asks again, and the backend has nothing more to show.
  const askedAgain = page.waitForResponse(
    (response) =>
      response.url().includes("/lists/search/notify") && response.request().method() === "GET",
  );
  await page.reload();
  await askedAgain;
  await expect(page.locator(".home__popular")).toBeVisible();
  await expect(banner).toHaveCount(0);
  expect(seen).toBe(1);
});

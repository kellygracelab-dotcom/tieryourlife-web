import { expect, test, type Page } from "@playwright/test";
import { listFirstPaint, withFirstPaint } from "../functions/src/firstPaint";
import { renderPage } from "../functions/src/og";
import { LIST_ID, list as fixtureList, mockBackend } from "./fixtures";

/*
 * A list's page as the Web function sends it (audit WB27): its title and
 * first cards drawn in #root before the scripts come, the app drawing the
 * same page over it. The dev server sends the bare shell, so the page is
 * made here from it with the function's own code.
 */

const PICTURE = "https://tieryourlife.com/img/original/published/abc/picture1";
const list = {
  ...fixtureList,
  anonymous: false,
  basedOn: null,
  items: [{ ...fixtureList.items[0]!, imageUrl: PICTURE }, ...fixtureList.items.slice(1)],
};
const AS_WRITTEN = { title: (title: string) => title, word: (text: string) => text };
// A 1 × 1 PNG: the card's picture, whatever copy is asked.
const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

/** The backend's every answer stubbed: the page with its first paint, the card's picture, 404 for the rest. */
async function serveListPage(page: Page): Promise<string[]> {
  const pictures: string[] = [];
  // Registered first, so asked last (Playwright tries the newest first): what nothing else answers is 404.
  await page.route(
    (url) =>
      /^\/(lists|boards|api|img|og|3|adoptGuestCredits)(\/|$)/.test(url.pathname) &&
      !url.pathname.startsWith("/src/"),
    (route) => route.fulfill({ status: 404, json: { code: "NOT_HERE" } }),
  );
  await mockBackend(page);
  await page.route("**/img/**", (route) => {
    pictures.push(new URL(route.request().url()).pathname);
    return route.fulfill({ contentType: "image/png", body: PIXEL });
  });
  await page.route(`**/l/${LIST_ID}`, async (route) => {
    if (route.request().resourceType() !== "document") return route.fallback();
    const shell = await (await route.fetch()).text();
    const body = renderPage(
      withFirstPaint(shell, listFirstPaint(list, AS_WRITTEN, false, "")),
      {
        title: list.title,
        description: "",
        image: null,
        url: `https://tieryourlife.com/l/${LIST_ID}`,
      },
      { kind: "list", list },
    );
    return route.fulfill({ contentType: "text/html; charset=utf-8", body });
  });
  return pictures;
}

test.describe("without scripts", () => {
  test.use({ javaScriptEnabled: false });

  test("a reader reads the list's title and its first cards", async ({ page }) => {
    await serveListPage(page);
    await page.goto(`/l/${LIST_ID}`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(list.title);
    await expect(page.locator("h1")).toHaveCount(1);
    for (const name of ["Ex Machina", "The Witch"])
      await expect(page.getByText(name)).toBeVisible();
    // The card left over is in the page too, in the tray the app keeps it in.
    await expect(page.getByText("Climax")).toBeAttached();
    await expect(page.getByRole("link", { name: "TierYourLife" })).toHaveAttribute("href", "/");
    // The lines the app fills are there only as room, unseen and unread.
    await expect(page.getByText("Save author’s list")).toBeHidden();
  });
});

/** Where the title and the first row stand inside [scope]. */
async function places(page: Page, scope: string) {
  return {
    heading: (await page.locator(`${scope} h1`).boundingBox())!,
    tier: (await page.locator(`${scope} .tier`).first().boundingBox())!,
  };
}

test("the app takes the first paint's place: one heading, each card once, a picture asked once", async ({
  page,
}) => {
  const pictures = await serveListPage(page);
  await page.addInitScript(() => {
    const headings: number[] = [];
    (window as unknown as { headings: number[] }).headings = headings;
    new MutationObserver(() => headings.push(document.querySelectorAll("h1").length)).observe(
      document,
      { childList: true, subtree: true },
    );
  });
  await page.goto(`/l/${LIST_ID}`);

  await expect(page.locator("[data-first-paint]")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Ex Machina" })).toBeVisible();
  await expect(page.locator("h1")).toHaveCount(1);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(list.title);
  // Every card once: the first paint's are gone, the app's are the list's.
  await expect(page.locator(".tile")).toHaveCount(list.items.length);
  for (const name of ["Ex Machina", "The Witch", "Climax"]) {
    await expect(page.getByRole("button", { name, exact: true })).toHaveCount(1);
  }
  const headings = await page.evaluate(
    () => (window as unknown as { headings: number[] }).headings,
  );
  // Never two headings, and never none once the first came.
  expect(Math.max(...headings)).toBe(1);
  expect(headings.slice(headings.indexOf(1))).not.toContain(0);
  // The card's picture was asked by one copy, by the first paint and the app alike.
  expect(new Set(pictures).size).toBe(1);
});

/*
 * The dev server's stylesheets come with its scripts, so the first paint is
 * drawn here beside the app once both are in, under the same styles: where
 * the function's page shows it before the app (audit WB27), the title and the
 * first row must not move when the app takes over.
 */
test("the first paint draws the title and the first row where the app draws them", async ({
  page,
}) => {
  await serveListPage(page);
  await page.goto(`/l/${LIST_ID}`);
  await expect(page.getByRole("button", { name: "Ex Machina" })).toBeVisible();
  const app = await places(page, "#root");

  await page.evaluate(
    (markup) => {
      const root = document.getElementById("root")!;
      root.style.display = "none";
      const probe = document.createElement("div");
      probe.id = "probe";
      probe.innerHTML = markup;
      root.before(probe);
    },
    listFirstPaint(list, AS_WRITTEN, false, ""),
  );
  const first = await places(page, "#probe");

  expect(Math.abs(first.heading.y - app.heading.y)).toBeLessThanOrEqual(1);
  expect(Math.abs(first.heading.x - app.heading.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(first.heading.height - app.heading.height)).toBeLessThanOrEqual(1);
  expect(Math.abs(first.tier.y - app.tier.y)).toBeLessThanOrEqual(2);
  expect(Math.abs(first.tier.x - app.tier.x)).toBeLessThanOrEqual(1);
});

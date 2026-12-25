import { expect, test, type Page } from "@playwright/test";
import { withFirstPaint } from "../functions/src/firstPaint";
import { forSearchEngines, sectionWords } from "../functions/src/searchEngines";
import { headPaint, withPreload } from "../functions/src/sectionPaint";
import { list as fixtureList, mockBackend } from "./fixtures";

/*
 * A section's page as the Web function sends it (audit WB30,
 * functions/src/searchPages.ts): its name and links before the scripts, its
 * lists with the page. A search engine's browser is refused every live answer
 * by App Check, and what the page came with is then all it can show.
 */

const TITLE = "Classic board games";
const SECTION = {
  id: "boardgames",
  name: "Board games",
  names: {},
  status: "approved",
  tint: { light: "#3D6B58", dark: "#345649" },
};
const SUMMARY = {
  ...{ id: "house00001", title: TITLE, authorUid: "", authorName: "", authorPhotoUrl: null },
  ...{ anonymous: true, category: SECTION.id, itemCount: 5, takeCount: 1, coverImageUrl: null },
  ...{ previewImages: [], tierColors: fixtureList.tiers.map((tier) => tier.colorLight ?? "#888") },
  ...{ updatedAt: 1, topicId: null, topicName: null },
};

async function serveSection(page: Page, live: boolean) {
  await mockBackend(page);
  if (!live) {
    await page.route(
      (url) => /^\/(lists|boards|api)(\/|$)/.test(url.pathname),
      (route) => route.fulfill({ status: 401, json: { code: "APP_CHECK" } }),
    );
  }
  await page.route(`**/s/${SECTION.id}`, async (route) => {
    if (route.request().resourceType() !== "document") return route.fallback();
    const shell = await (await route.fetch()).text();
    const paint = headPaint(SECTION, null, SECTION.name, [{ path: "/l/house00001", name: TITLE }]);
    const body = forSearchEngines(
      withPreload(withFirstPaint(shell, paint), {
        ...{ kind: "section", section: SECTION, topics: [], topic: null },
        ...{ lists: [SUMMARY], nextCursor: null },
      }),
      {
        path: `/s/${SECTION.id}`,
        words: sectionWords("en", SECTION.id, SECTION.name),
        language: { locale: "en", named: false },
        locales: ["en"],
        data: [],
      },
      true,
    );
    return route.fulfill({ contentType: "text/html; charset=utf-8", body });
  });
  await page.goto(`/s/${SECTION.id}`);
}

test.describe("without scripts", () => {
  test.use({ javaScriptEnabled: false });

  test("the section's name and its lists are in the page", async ({ page }) => {
    await serveSection(page, false);
    await expect(page).toHaveTitle("Board games tier lists to rank · TierYourLife");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Board games");
    await expect(page.getByRole("link", { name: TITLE })).toHaveAttribute("href", "/l/house00001");
    await expect(page.locator('meta[name="robots"]')).toHaveCount(0);
  });
});

test("the section stands with its lists though every live answer is refused", async ({ page }) => {
  await serveSection(page, false);
  await expect(page.locator("[data-first-paint]")).toHaveCount(0);
  await expect(page.locator("h1")).toHaveCount(1);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/Board games/);
  const card = page.getByRole("link", { name: new RegExp(TITLE) });
  await expect(card).toHaveCount(1);
  await expect(card).toBeVisible();
  // The refusals have come by now, and none of them took the page's place.
  await page.waitForLoadState("networkidle");
  await expect(card).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(page).toHaveTitle("Board games tier lists to rank · TierYourLife");
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    "href",
    "https://tieryourlife.com/s/boardgames",
  );
  await page.screenshot({ path: test.info().outputPath("section.png") });
});

test("a page left for another says that one's title and no address of the first", async ({
  page,
}) => {
  await serveSection(page, true);
  await expect(page.locator("[data-first-paint]")).toHaveCount(0);
  await page.locator(".section-head__back").click();
  await expect(page).toHaveTitle("Tier List Maker with Ready-Made Lists · TierYourLife");
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    "href",
    "https://tieryourlife.com/",
  );
});

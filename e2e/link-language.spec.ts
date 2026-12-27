import { HOME_WORDS } from "../functions/src/homeWords";
import { expect, test, type Page } from "@playwright/test";
import { list, LIST_ID, mockBackend } from "./fixtures";

/*
 * Audit WB29: a link that names its language (?hl=) opens the page in it,
 * whatever the browser's own, as its preview and its server's words already
 * are; and the words the server wrote for one page do not stay behind on the
 * next one the app opens.
 */

// A house list with its own Ukrainian title, as the proxy keeps it.
const house = {
  ...list,
  authorUid: "tyl-editorial",
  authorName: "TierYourLife",
  title: "Eurovision winners since 2000",
  names: { uk: "Переможці Євробачення з 2000 року", ar: "الفائزون بيوروفيجن منذ عام 2000" },
  translations: { uk: { "Ex Machina": "З машини" } },
};

/** Nothing leaves the machine: anything the stubs below do not answer is refused. */
async function stubbed(page: Page, answer: object = house) {
  // The backend's addresses on any host; the site's own modules (/src/api/…) are not among them.
  const backend = (url: URL) =>
    !/^\/(src|node_modules|@[a-z]+)\//.test(url.pathname) &&
    /\/(lists|boards|api|img|og)(\/|$)/.test(url.pathname);
  await page.route(backend, (route) =>
    route.fulfill({ status: 404, json: { error: "Not stubbed", code: "NOT_FOUND" } }),
  );
  await mockBackend(page);
  await page.route(`**/lists/${LIST_ID}`, (route) => route.fulfill({ json: answer }));
}

const pageTags = (page: Page) =>
  page.evaluate(() =>
    [...document.head.querySelectorAll('meta[property^="og:"], meta[name^="twitter:"]')].map(
      (tag) =>
        `${tag.getAttribute("property") ?? tag.getAttribute("name")}=${tag.getAttribute("content")}`,
    ),
  );
const description = (page: Page) =>
  page.locator('meta[name="description"]').getAttribute("content");

test.describe("a link in another language than the browser's", () => {
  test.use({ locale: "en-US" });

  test("opens a Ukrainian link in Ukrainian, heading and tab as the preview says", async ({
    page,
  }) => {
    await stubbed(page);
    await page.goto(`/l/${LIST_ID}?hl=uk`);
    await expect(page.locator("html")).toHaveAttribute("lang", "uk");
    await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "Переможці Євробачення з 2000 року",
    );
    await expect(page).toHaveTitle("Переможці Євробачення з 2000 року · TierYourLife");
    // The site's own words in Ukrainian too.
    await expect(page.getByText("Увійти").first()).toBeVisible();
    // The link stays the link, and the language is not taken as the person's choice.
    expect(new URL(page.url()).searchParams.get("hl")).toBe("uk");
    expect(await page.evaluate(() => localStorage.getItem("tyl:locale"))).toBeNull();

    // Without the link's language, the browser's again.
    await page.goto(`/l/${LIST_ID}`);
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "Eurovision winners since 2000",
    );
  });

  test("stays in the link's language on another page through a reload, until one is chosen", async ({
    page,
  }) => {
    await stubbed(page);
    await page.goto(`/l/${LIST_ID}?hl=uk`);
    await expect(page.locator("html")).toHaveAttribute("lang", "uk");
    await page.locator(".top .brand").click();
    await expect(page).toHaveURL(/\/$/);
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("lang", "uk");
    await expect(page.locator(".home__hero")).toContainText("по рівнях");
    // The address stays as it was, and nothing is taken for the person's choice.
    expect(new URL(page.url()).search).toBe("");
    expect(await page.evaluate(() => localStorage.getItem("tyl:locale"))).toBeNull();

    // An address typed anew is no longer the link's.
    await page.goto("/about");
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
  });

  test("keeps a person's title as written in the link's language", async ({ page }) => {
    await stubbed(page, list);
    await page.goto(`/l/${LIST_ID}?hl=uk`);
    await expect(page.locator("html")).toHaveAttribute("lang", "uk");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Every A24 film, ranked");
    await expect(page).toHaveTitle("Every A24 film, ranked · TierYourLife");
  });

  test("opens an Arabic link right to left", async ({ page }) => {
    await stubbed(page);
    await page.goto(`/l/${LIST_ID}?hl=ar`);
    await expect(page.locator("html")).toHaveAttribute("lang", "ar");
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "الفائزون بيوروفيجن منذ عام 2000",
    );
    await expect(page.getByText("تسجيل الدخول").first()).toBeVisible();
  });
});

test("leaves no tag of the list behind on the home page, and gives them back on the list", async ({
  page,
}) => {
  await stubbed(page);
  // The page as the server sends a list opened by its link (functions/src/og.ts).
  await page.route(`**/l/${LIST_ID}`, async (route) => {
    if (route.request().resourceType() !== "document") return route.fallback();
    const response = await route.fetch();
    const html = (await response.text())
      .replace(
        /<meta\s+name="description"[^>]*>/,
        '<meta name="description" content="25 items to rank · Music" />',
      )
      .replace(
        "</head>",
        '<meta property="og:title" content="Eurovision winners since 2000" />' +
          '<meta property="og:description" content="25 items to rank · Music" />' +
          '<meta name="twitter:card" content="summary_large_image" /></head>',
      );
    await route.fulfill({ response, body: html });
  });
  await page.goto(`/l/${LIST_ID}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Eurovision winners since 2000");
  expect(await pageTags(page)).toEqual([
    "og:title=Eurovision winners since 2000",
    "og:description=25 items to rank · Music",
    "twitter:card=summary_large_image",
  ]);

  await page.locator(".top .brand").click();
  await expect(page).toHaveURL(/\/$/);
  await expect.poll(() => pageTags(page)).toEqual([]);
  // The front page's own words (audit WB30), as the address has it: in English.
  expect(await description(page)).toBe(HOME_WORDS.en!.description);
  await expect(page).toHaveTitle(`${HOME_WORDS.en!.title} · TierYourLife`);

  await page.goBack();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Eurovision winners since 2000");
  await expect.poll(() => pageTags(page)).toHaveLength(3);
  expect(await description(page)).toBe("25 items to rank · Music");
});

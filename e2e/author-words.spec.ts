import { expect, test, type Page } from "@playwright/test";
import { listFirstPaint, withFirstPaint } from "../functions/src/firstPaint";
import { renderPage } from "../functions/src/og";
import { pageLanguage, translatorFor, wordsLocale } from "../functions/src/previewWords";
import { list as fixtureList, LIST_ID, mockBackend } from "./fixtures";
import { shot } from "./signedIn";

/*
 * A Persian list opened by a Persian reader said Excellent, Good, Trash: the
 * site does not speak Persian, and gave them the English translation
 * (Coordinator, 31.12.2026). A reader whose first language is the author's
 * reads the author's words, the site's own words staying English; everybody
 * else reads the list as before.
 */

const CODE = "abcdefgh";
const TITLE = "فیلم‌های ایرانی";
const CARDS = ["جدایی نادر از سیمین", "فروشنده", "درباره الی"];
const TIERS = ["عالی", "خوب"];
const english = {
  [TITLE]: "Iranian films",
  [CARDS[0]!]: "A Separation",
  [CARDS[1]!]: "The Salesman",
  [CARDS[2]!]: "About Elly",
  [TIERS[0]!]: "Excellent",
  [TIERS[1]!]: "Good",
};
const russian = {
  ...english,
  [TITLE]: "Иранские фильмы",
  [TIERS[0]!]: "Отлично",
  [TIERS[1]!]: "Хорошо",
};
const list = {
  ...fixtureList,
  anonymous: false,
  basedOn: null,
  title: TITLE,
  tiers: fixtureList.tiers.map((tier, at) => ({ ...tier, label: TIERS[at]!, caption: null })),
  items: fixtureList.items.map((item, at) => ({ ...item, title: CARDS[at]! })),
  translations: { en: english, ru: russian },
  language: "fa",
};
const ranking = {
  code: CODE,
  listId: LIST_ID,
  listAvailable: true,
  snapshot: list,
  rows: [[0], [1]],
  createdAt: 1_700_000_000_000,
};

/**
 * The two pages as the Web function sends them to this reader, the backend's
 * other answers stubbed. The reader's language is told: WebKit sends the
 * header, but does not show it to a route.
 */
async function serve(page: Page, acceptLanguage: string): Promise<void> {
  await mockBackend(page);
  await page.route(`**/lists/${LIST_ID}`, (route) => route.fulfill({ json: list }));
  await page.route(`**/api/rank/${CODE}`, (route) => route.fulfill({ json: ranking }));
  await page.route(
    (url) => url.pathname === `/l/${LIST_ID}`,
    async (route) => {
      if (route.request().resourceType() !== "document") return route.fallback();
      const asked = new URL(route.request().url()).searchParams.get("hl") ?? undefined;
      const language = pageLanguage({ hl: asked, acceptLanguage });
      const words = translatorFor(list.translations, null, wordsLocale(language, list.language));
      const shell = await (await route.fetch()).text();
      const body = renderPage(
        withFirstPaint(shell, listFirstPaint(list, words, false, "")),
        {
          title: words.title(list.title),
          description: "",
          image: null,
          url: `https://tieryourlife.com/l/${LIST_ID}`,
        },
        { kind: "list", list },
      );
      return route.fulfill({ contentType: "text/html; charset=utf-8", body });
    },
  );
  // Every heading the page ever had: a word replaced in sight is in it too.
  await page.addInitScript(() => {
    const seen = new Set<string>();
    (window as unknown as { headings: Set<string> }).headings = seen;
    new MutationObserver(() => {
      for (const one of document.querySelectorAll("h1")) seen.add(one.textContent);
    }).observe(document, { childList: true, subtree: true, characterData: true });
  });
}

const headings = (page: Page) =>
  page.evaluate(() => [...(window as unknown as { headings: Set<string> }).headings]);

async function reads(page: Page, title: string, tier: string, card: string) {
  await expect(page.locator("[data-first-paint]")).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(title);
  await expect(page.locator(".tier__label").first()).toHaveText(tier);
  await expect(page.getByRole("button", { name: card, exact: true }).first()).toBeVisible();
}

async function expectMarked(page: Page) {
  for (const words of ["h1 bdi", ".tier__label", ".tile__name"]) {
    await expect(page.locator(words).first()).toHaveAttribute("lang", "fa");
    await expect(page.locator(words).first()).toHaveAttribute("dir", "rtl");
  }
}

test.describe("a reader whose browser speaks the author's language", () => {
  test.use({ locale: "fa-IR" });

  test("reads the author's words on the list, never the English ones, under the English site", async ({
    page,
  }) => {
    await serve(page, "fa-IR");
    await page.goto(`/l/${LIST_ID}`);
    await reads(page, TITLE, TIERS[0]!, CARDS[0]!);
    expect((await headings(page)).filter((one) => one !== "")).toEqual([TITLE]);
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    // A screen reader is told whose words they are, and which way they go.
    await expectMarked(page);
    await expect(page.getByText(/Excellent|A Separation|Iranian films/)).toHaveCount(0);
    await shot(page, `author-words-${test.info().project.name}`);
  });

  test("reads them on a ranking of it", async ({ page }) => {
    await serve(page, "fa-IR");
    await page.goto(`/r/${CODE}`);
    await reads(page, TITLE, TIERS[0]!, CARDS[0]!);
    await expectMarked(page);
    await expect(page.getByText(/Excellent|A Separation|Iranian films/)).toHaveCount(0);
  });

  test("reads the translation in a link's language, and in the one they chose", async ({
    page,
  }) => {
    await serve(page, "fa-IR");
    await page.goto(`/l/${LIST_ID}?hl=ru`);
    await reads(page, "Иранские фильмы", "Отлично", "A Separation");
    await page.goto(`/l/${LIST_ID}?hl=en`);
    await reads(page, "Iranian films", "Excellent", "A Separation");
    await page.evaluate(() => localStorage.setItem("tyl:locale", "en"));
    await page.goto(`/l/${LIST_ID}`);
    await reads(page, "Iranian films", "Excellent", "A Separation");
  });
});

for (const [locale, title, tier] of [
  ["en-US", "Iranian films", "Excellent"],
  ["ru-RU", "Иранские фильмы", "Отлично"],
  // Not Persian, and not the site's either: English, as before.
  ["it-IT", "Iranian films", "Excellent"],
] as const)
  test.describe(`a reader in ${locale}`, () => {
    test.use({ locale });

    test("reads the translation, as before", async ({ page }) => {
      await serve(page, locale);
      await page.goto(`/l/${LIST_ID}`);
      await reads(page, title, tier, "A Separation");
      await expect(page.locator("[lang=fa]")).toHaveCount(0);
      await page.goto(`/r/${CODE}`);
      await reads(page, title, tier, "A Separation");
    });
  });

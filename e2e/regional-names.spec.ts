import { expect, test, type Page } from "@playwright/test";
import { LIST_ID, list, mockBackend } from "./fixtures";

// Audit WB25 in a real browser: dates keep the region of the browser's
// language (en-GB day first, en-US month first) while the words stay the
// dictionary's, and an author who gave no name is said in the page's
// language, not the backend's English "Anonymous" (BU12), while somebody
// really called Anonymous keeps the name.

/** A reader's ranking as the proxy answers it (CONTRACT, Ranking). */
const ranking = (uid: string, name: string, extra: Record<string, unknown> = {}) => ({
  uid,
  authorName: name,
  authorPhotoUrl: null,
  arrangement: [1, 0, null],
  rows: [[1], [0]],
  tierLabels: [],
  // 15 January 2025, noon UTC: no "today" or "yesterday", a date.
  updatedAtMs: Date.UTC(2025, 0, 15, 12),
  mine: false,
  likedByMe: false,
  ...extra,
});

/** The vite server's backend paths: whatever a test does not answer is a 404, never a real call. */
const BACKEND = /^\/(lists|boards|api|img|adoptGuestCredits|3\/search)(\/|$)/;

async function answer(
  page: Page,
  shown: Record<string, unknown>,
  rankings: ReturnType<typeof ranking>[],
) {
  await page.route(
    (url) => BACKEND.test(url.pathname),
    (route) => route.fulfill({ status: 404, json: { error: "NOT_MOCKED" } }),
  );
  await mockBackend(page);
  await page.route(`**/lists/${LIST_ID}`, (route) => route.fulfill({ json: shown }));
  await page.route(`**/lists/${LIST_ID}/rankings?*`, (route) =>
    route.fulfill({ json: { rankings, nextCursor: null } }),
  );
  await page.route("**/lists/follow/**", (route) =>
    route.fulfill({ json: { following: false, followers: 0 } }),
  );
}

/** The list's menu, then its Rankings line: the sheet of everybody's placings. */
async function openRankings(page: Page, title: RegExp, sheetName: string) {
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(list.title);
  // A press before the page wakes is lost.
  await expect(async () => {
    await page
      .locator(".list-head summary.list-head__more, .list-head details.menu > summary")
      .first()
      .click();
    await page.getByRole("button", { name: title }).click({ timeout: 1_000 });
  }).toPass();
  const sheet = page.getByRole("dialog", { name: sheetName });
  await expect(sheet).toBeVisible();
  return sheet;
}

const sheetRows = (sheet: ReturnType<Page["getByRole"]>) =>
  sheet.locator(".rankings__name-text").allTextContents();

for (const { browser, date } of [
  { browser: "en-GB", date: "15 Jan 2025" },
  { browser: "en-US", date: "Jan 15, 2025" },
]) {
  test.describe(`a browser set to ${browser}`, () => {
    test.use({ locale: browser });

    test(`writes a ranking's date the ${browser} way, in English`, async ({ page }) => {
      await answer(page, { ...list, rankingCount: 1 }, [ranking("u5", "olena")]);
      await page.goto(`/l/${LIST_ID}`);
      await expect(page.locator("html")).toHaveAttribute("lang", "en");
      const sheet = await openRankings(page, /^Rankings · 1$/, "Rankings");
      const olena = sheet.getByRole("button", { name: /^olena/ });
      await expect(olena).toContainText(date);
    });
  });
}

test.describe("a browser set to ru-RU", () => {
  test.use({ locale: "ru-RU" });

  test("says Кто-то for an author and a reader who gave no name, and keeps a real Anonymous", async ({
    page,
  }) => {
    await answer(
      page,
      { ...list, authorName: "Anonymous", authorNameMissing: true, rankingCount: 3 },
      [
        ranking("u3", "Anonymous", { authorNameMissing: true }),
        ranking("u6", "Anonymous"),
        ranking("u5", "olena"),
      ],
    );
    await page.goto(`/l/${LIST_ID}`);
    await expect(page.locator("html")).toHaveAttribute("lang", "ru");
    // The line under the title says the site's own word, not the backend's.
    await expect(page.locator(".list-head .byline").first()).toContainText("Автор");
    await expect(page.locator(".list-head .byline").first()).not.toContainText("Anonymous");
    const sheet = await openRankings(page, /^Рейтинги · 3$/, "Рейтинги");
    await expect(sheet.getByRole("button", { name: /^olena/ })).toBeVisible();
    expect(await sheetRows(sheet)).toEqual(["Кто-то", "Кто-то", "Anonymous", "olena"]);
    // Russian words with Russian dates.
    await expect(sheet.getByRole("button", { name: /^olena/ })).toContainText("2025");
  });
});

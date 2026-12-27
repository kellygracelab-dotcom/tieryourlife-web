import { expect, test, type Page } from "@playwright/test";
import { LIST_ID, mockBackend } from "./fixtures";

/*
 * QA Q13, 27.12.2026: only the line one types in took a press, 25 of the 45
 * the front page's search is high. The first thing a newcomer presses.
 */

async function pressed(page: Page, box: string, input: string) {
  const field = page.locator(input);
  await expect(field).toBeVisible();
  await expect(page.locator("[data-first-paint]")).toHaveCount(0);
  const at = (await page.locator(box).boundingBox())!;
  for (const [where, y] of [
    ["top", at.y + 3],
    ["bottom", at.y + at.height - 3],
  ] as const) {
    await field.evaluate((one: HTMLElement) => one.blur());
    await page.mouse.click(at.x + at.width / 2, y);
    await expect(field, `${box} ${where}`).toBeFocused();
    await page.keyboard.type("a");
    await expect(field).toHaveValue("a");
    await field.fill("");
  }
}

test("a press at the edge of the front page's search puts the cursor in it", async ({ page }) => {
  await mockBackend(page);
  await page.goto("/");
  await pressed(page, ".search-box", ".search-box input");
});

test("a press at the edge of the deck's field puts the cursor in it", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "a phone's field is in its own sheet");
  await mockBackend(page);
  await page.goto("/b/new");
  await pressed(page, ".pool__tools .editor__field", "#card-input");
});

test("a press at the edge of the bar's search puts the cursor in it, and the cross stays a cross", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "a phone's bar has a link to the search");
  await mockBackend(page);
  await page.goto(`/l/${LIST_ID}`);
  const input = page.locator(".top__search input");
  await pressed(page, ".top__search", ".top__search input");
  await input.fill("cats");
  await page.locator(".top__search button").click();
  await expect(input).toHaveValue("");
});

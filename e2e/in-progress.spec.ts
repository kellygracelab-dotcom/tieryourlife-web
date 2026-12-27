import { expect, test, type Page } from "@playwright/test";
import { list, LIST_ID, mockBackend } from "./fixtures";
import { startFromScratch } from "./listVersion";
import { shot } from "./signedIn";

/*
 * A guest's own version of somebody else's list, not saved, was on the list's
 * page alone: Your lists said "No lists yet" (QA's walk of a new person's
 * path, 27.12.2026; the look is the Designer's).
 */
const cards = list.items.map((item) => item.title);
const card = (page: Page, name: string) =>
  page
    .locator(".tile")
    .filter({ visible: true })
    .and(page.getByRole("button", { name, exact: true }));

async function place(page: Page, name: string, tier: number) {
  await card(page, name).press("Enter");
  // The band's button is the reader's, or over it for a finger: pressed by the keyboard it is one way for all.
  await page.locator(".tier").nth(tier).locator(".tier__place").press("Enter");
  await expect(page.locator(".tier").nth(tier).locator(".tile", { hasText: name })).toHaveCount(1);
}

test("a list its page found taken down leaves no row, and one's version of it stays on the device", async ({
  page,
}) => {
  await mockBackend(page);
  await page.goto(`/l/${LIST_ID}`);
  await startFromScratch(page);
  await place(page, cards[0]!, 0);
  await page.goto("/b");
  const block = page.getByRole("region", { name: "In progress" });
  await expect(block).toContainText("1 of");

  await page.route(`**/lists/${LIST_ID}`, (route) =>
    route.fulfill({ status: 404, json: { error: "No such list", code: "NOT_FOUND" } }),
  );
  await block.getByRole("link", { name: /^Continue/ }).click();
  await expect(page).toHaveURL(new RegExp(`/l/${LIST_ID}$`));
  await expect(page.getByRole("heading", { name: "This list isn’t available" })).toBeVisible();
  await page.goto("/b");
  await expect(page.getByText("No lists yet")).toBeVisible();
  await expect(block).toHaveCount(0);
  expect(
    await page.evaluate(() =>
      Object.keys(localStorage).some((key) => key.startsWith("tyl:unsaved")),
    ),
  ).toBe(true);
});

test("a guest finds an unsaved version in Your lists, half placed and all of it", async ({
  page,
}, info) => {
  await mockBackend(page);
  await page.goto("/b");
  await expect(page.getByRole("region", { name: "In progress" })).toHaveCount(0);

  await page.goto(`/l/${LIST_ID}`);
  await startFromScratch(page);
  await page.goto("/b");
  // Nothing placed: nothing to go back to.
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByRole("region", { name: "In progress" })).toHaveCount(0);

  await page.goto(`/l/${LIST_ID}`);
  await place(page, cards[0]!, 0);
  await page.goto("/b");
  const block = page.getByRole("region", { name: "In progress" });
  const narrow = (page.viewportSize()?.width ?? 0) < 720;
  const progress = `1 of ${cards.length} placed`;
  await expect(block.locator(".started__meta")).toHaveText(
    narrow ? progress : `Film & TV · ${progress}`,
  );
  await expect(page.getByText("No lists yet")).toHaveCount(0);
  await shot(page, `progress-half-${info.project.name}`);
  await block.getByRole("link", { name: /^Continue/ }).click();
  await expect(page.getByRole("tab", { selected: true })).toContainText("Yours");

  for (const name of cards.slice(1)) await place(page, name, 1);
  await page.goto("/b");
  await expect(block).toContainText("Yours · Unsaved");
  await expect(block.locator(".started__bar")).toHaveCount(0);
  await shot(page, `progress-all-${info.project.name}`);

  await block.getByRole("button", { name: /^More for/ }).click();
  await page.getByRole("menuitem", { name: "Discard your version" }).click();
  await expect(block).toHaveCount(0);
  await page.locator(".snackbar").getByRole("button", { name: "Undo" }).click();
  await block.getByRole("link", { name: /^Open/ }).click();
  await expect(page.getByRole("tab", { selected: true })).toContainText("Yours");
  await expect(page.locator(".tier").nth(1).locator(".tile")).toHaveCount(cards.length - 1);
});

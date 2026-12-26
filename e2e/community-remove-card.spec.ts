import { expect, test, type Page } from "@playwright/test";
import { list, mockBackend } from "./fixtures";

/*
 * A card taken off one's own version of somebody else's list (Danylo,
 * 26.12.2026): the ways of one's own lists, the menu, a phone's window and
 * the Delete key; Undo, and all of them back from the list's menu later.
 */
const [first, second] = [list.items[0]!.title, list.items[1]!.title];
const card = (page: Page, name: string) =>
  page.locator(".tile").filter({ visible: true }).and(page.getByRole("button", { name }));

async function takeOff(page: Page, name: string, hasTouch: boolean) {
  if (!hasTouch) {
    await card(page, name).click({ button: "right" });
    await page.getByRole("menuitem", { name: "Remove from list" }).click();
    return;
  }
  const sheet = page.getByRole("dialog", { name });
  // By the menu key: two taps in 300 ms are back-closes' and view-picture's to try.
  await card(page, name).press("ContextMenu");
  // The window lets a double tap's second click pass: no person is this quick after the last tap.
  await page.waitForTimeout(600);
  await sheet.getByRole("button", { name: "Remove from list" }).tap();
}

test("a card goes from one's own version, stays gone after a reload, and comes back", async ({
  page,
  hasTouch,
}) => {
  const writes: string[] = [];
  page.on("request", (request) => {
    if (request.method() !== "GET" && /\/lists\/(?!stats)/.test(request.url()))
      writes.push(`${request.method()} ${request.url()}`);
  });
  await mockBackend(page);
  await page.goto(`/l/${list.id}`);
  await takeOff(page, first, hasTouch);
  await expect(card(page, first)).toHaveCount(0);
  const said = page.locator(".snackbar", { hasText: `Removed ${first}` });
  await said.getByRole("button", { name: "Undo" }).click();
  await expect(card(page, first)).toHaveCount(1);

  await takeOff(page, first, hasTouch);
  if (hasTouch) await takeOff(page, second, hasTouch);
  else {
    await card(page, second).click();
    await page.keyboard.press("Delete");
  }
  await expect(card(page, second)).toHaveCount(0);

  await page.reload();
  await expect(page.locator(".tile").first()).toBeVisible();
  await expect(card(page, first)).toHaveCount(0);
  await expect(card(page, second)).toHaveCount(0);
  await page.getByLabel("More about this list").click();
  await page.getByRole("button", { name: "Restore removed cards (2)" }).click();
  await expect(card(page, first)).toHaveCount(1);
  await expect(card(page, second)).toHaveCount(1);
  // The author's list is nobody's to change from here.
  expect(writes).toEqual([]);
});

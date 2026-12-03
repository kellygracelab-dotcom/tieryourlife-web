import { expect, test } from "@playwright/test";
import { list, mockBackend } from "./fixtures";

/*
 * A guest whose browser fails the installation check (an ad blocker, strict
 * privacy settings) is not told the list may be gone: it is there, only this
 * browser could not be checked. The page says so and offers to open the page
 * again, which reads the list once the check passes (audit WB13, BU01, 03.12).
 */
test("a list the browser could not be checked for opens once the page is opened again", async ({
  page,
}) => {
  await mockBackend(page);
  let unverified = true;
  let asked = 0;
  await page.route(`**/lists/${list.id}`, (route) => {
    asked += 1;
    return unverified
      ? route.fulfill({ status: 401, json: { code: "APP_UNVERIFIED" } })
      : route.fulfill({ json: list });
  });

  await page.goto(`/l/${list.id}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Couldn’t check this browser");
  await expect(page.getByText("still there")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Try again" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Go to the front page" })).toBeVisible();
  expect(asked).toBeGreaterThanOrEqual(1);

  unverified = false;
  await page.getByRole("button", { name: "Open the page again" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(list.title);
  await expect(page).toHaveURL(new RegExp(`/l/${list.id}$`));
});

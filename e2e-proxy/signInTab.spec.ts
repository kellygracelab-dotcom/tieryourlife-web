import { expect, test } from "@playwright/test";
import { chooseGoogleAccount, newBoard, person, signInFromHere } from "./emulated";

test("closing the Google tab preserves the guest board and the next sign-in links it in place", async ({
  page,
  context,
}) => {
  await newBoard(page, "Tab return", ["Amber"]);
  const address = page.url();
  const signIn = page.getByRole("button", { name: "Sign in", exact: true });
  const opened = context.waitForEvent("page");
  await signIn.first().click();
  const google = await opened;
  await google.getByText("Add new account").waitFor();
  expect(await google.evaluate(() => window.opener === null)).toBe(true);
  await google.close();
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(signIn.first()).toBeEnabled();
  await signInFromHere(page, person("TabGuest"));
  await expect(page).toHaveURL(address);
  await expect(page.getByRole("button", { name: "Amber", exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button", { name: "Amber", exact: true })).toBeVisible();
});

test("a blocked tab offers a full-page Google redirect back to the same board", async ({
  page,
  context,
}) => {
  await newBoard(page, "Tab blocked", ["Mint"]);
  const address = page.url();
  await page.evaluate(() => {
    window.open = () => null;
  });
  await page.getByRole("button", { name: "Sign in", exact: true }).first().click();
  await page.getByRole("button", { name: "Continue in this tab" }).click();
  await chooseGoogleAccount(page, person("TabBlocked"), address);
  await expect(page).toHaveURL(address);
  await expect(page.getByRole("button", { name: "Sign in", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Mint", exact: true })).toBeVisible();
  expect(context.pages()).toHaveLength(1);
});

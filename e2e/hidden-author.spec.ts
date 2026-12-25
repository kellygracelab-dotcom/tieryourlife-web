import { expect, test } from "@playwright/test";
import { list, mockBackend } from "./fixtures";

test.describe("Russian profile", () => {
  test.use({ locale: "ru-RU" });
  test("CT-003 a hidden author can be restored using Показать снова", async ({ page }) => {
    await mockBackend(page);
    await page.route("**/lists?**", (route) =>
      route.fulfill({ json: { lists: [list], nextCursor: null } }),
    );
    await page.goto(`/u/${list.authorUid}`);
    const menu = page.locator(".profile__head summary");
    await menu.click();
    await page.getByRole("button", { name: "Скрыть всё от danylo" }).click();
    // As a person would: a reload in the very millisecond the menu closes is nobody's.
    await expect(page.getByText("Вы скрыли всё от этого человека.")).toBeVisible();
    await page.reload();
    await menu.click();
    await page.getByRole("button", { name: "Показать снова", exact: true }).click();
    await expect(page.getByRole("link", { name: /Every A24/ })).toBeVisible();
  });
});

test("CT-003 the profile can show the author again after reload, independently of hidden lists", async ({
  page,
}) => {
  await mockBackend(page);
  const second = { ...list, id: "hidden-list", title: "Hidden separately" };
  const other = {
    ...list,
    id: "other-list",
    title: "Another author",
    authorUid: "other",
    authorName: "other",
  };
  await page.route("**/lists?**", (route) =>
    route.fulfill({ json: { lists: [list, second, other], nextCursor: null } }),
  );
  await page.addInitScript((id) => {
    if (localStorage.getItem("tyl:hidden") === null) {
      localStorage.setItem(
        "tyl:hidden",
        JSON.stringify({ authors: [], lists: [{ id, title: "Hidden separately" }] }),
      );
    }
  }, second.id);
  const profile = `/u/${list.authorUid}`;
  await page.goto(profile);
  await page.getByLabel("More options", { exact: true }).click();
  await page.getByRole("button", { name: "Hide everything from danylo" }).click();
  await expect(page.getByText("You hid everything from this person.")).toBeVisible();
  await page.reload();
  await page.getByLabel("More options", { exact: true }).click();
  await expect(page.getByRole("button", { name: "Show again" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Hide everything/ })).toHaveCount(0);
  await page.goto("/settings");
  await expect(page.getByRole("list", { name: "Hidden" })).toContainText("Everything from danylo");
  await page.goto("/");
  const feed = page.getByRole("region", { name: "Popular" });
  await expect(feed.getByRole("link", { name: /Another author/ }).first()).toBeVisible();
  await expect(feed.getByRole("link", { name: /Every A24/ })).toHaveCount(0);
  await page.goto(profile);
  await page.getByLabel("More options", { exact: true }).click();
  await page.getByRole("button", { name: "Show again" }).click();
  await page.getByLabel("More options", { exact: true }).click();
  await expect(page.getByRole("button", { name: "Hide everything from danylo" })).toBeVisible();
  await page.goto("/settings");
  const hidden = page.getByRole("list", { name: "Hidden" });
  await expect(hidden).toContainText("Hidden separately");
  await expect(hidden).not.toContainText("Everything from danylo");
  await page.goto("/");
  await expect(feed.getByRole("link", { name: /Every A24/ }).first()).toBeVisible();
  await expect(feed.getByRole("link", { name: /Hidden separately/ })).toHaveCount(0);
});

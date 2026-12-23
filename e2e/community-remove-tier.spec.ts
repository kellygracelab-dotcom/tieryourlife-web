import { saveVisit } from "./fixtures";
import { expect, test } from "@playwright/test";
import { list, mockBackend, openPoolSearch } from "./fixtures";
import { signIn } from "./signedIn";

test("CT-004 a one-tier source keeps its last tier and creates no copy", async ({ page }) => {
  await mockBackend(page);
  await page.route(`**/lists/${list.id}`, (route) =>
    route.fulfill({
      json: {
        ...list,
        tiers: list.tiers.slice(0, 1),
        items: list.items.map((item) => ({ ...item, tierIndex: 0 })),
      },
    }),
  );
  await page.goto(`/l/${list.id}`);
  await page.getByRole("button", { name: "Edit tier S", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("button", { name: "Remove tier" })).toHaveCount(0);
  await dialog.getByRole("button", { name: "Cancel" }).click();
  expect(
    await page.evaluate(() =>
      Object.keys(localStorage).filter((key) => key.startsWith("tyl:board:")),
    ),
  ).toEqual([]);
});

for (const viewer of ["guest", "account"]) {
  for (const existing of [false, true]) {
    test(`CT-004 ${viewer} removes a filled tier in a ${existing ? "saved" : "new"} copy, with Undo`, async ({
      page,
    }) => {
      // The same scenario visits the source, editor and shelf, including two reloads.
      test.slow();
      if (viewer === "guest") await mockBackend(page);
      else await signIn(page);
      const prefix = viewer === "guest" ? "tyl:board:" : "tyl:board@me:";
      const keys = () =>
        page.evaluate(
          (prefix) => Object.keys(localStorage).filter((key) => key.startsWith(prefix)),
          prefix,
        );
      const source = `/l/${list.id}`;
      await page.goto(source);
      const edit = page.getByRole("button", { name: "Edit tier S", exact: true });
      const dialog = page.getByRole("dialog");
      const remove = dialog.getByRole("button", { name: "Remove tier" });
      if (existing) {
        const field = await openPoolSearch(page);
        await field.fill("Kept extra");
        await field.press("Enter");
        await saveVisit(page);
        await page.goto(source);
      }
      const before = await keys();
      await edit.click();
      await expect(remove).toBeVisible();
      await dialog.getByRole("button", { name: "Cancel" }).click();
      expect(await keys()).toEqual(before);
      await expect(page.locator(".tier").first().locator(".tile")).toHaveText(/Ex Machina/);
      await edit.click();
      await remove.click();
      await expect(page).toHaveURL(source);
      expect(await keys()).toEqual(before);
      const notice = page.locator(".snackbar").filter({ hasText: "Tier S removed" });
      await expect(notice).toContainText("1 card back in Cards left");
      const pool = page.locator(".pool");
      await expect(pool.locator(".tile").filter({ hasText: "Ex Machina" })).toBeVisible();
      await notice.getByRole("button", { name: "Undo" }).click();
      await expect(page.locator(".tier").first().locator(".tile")).toHaveText(/Ex Machina/);
      await edit.press("Enter");
      await remove.click();
      await saveVisit(page);
      await page.reload();
      await expect(page.locator(".tier__label")).toHaveText(["A"]);
      await expect(pool.locator(".tile").filter({ hasText: "Ex Machina" })).toBeVisible();
      await expect(page.locator(".tile")).toHaveCount(list.items.length + Number(existing));
      await page.getByRole("button", { name: "Edit tier A", exact: true }).press("Enter");
      await expect(remove).toHaveCount(0);
      await dialog.getByRole("button", { name: "Cancel" }).click();
      await page.goto("/b");
      await page.getByRole("link", { name: "Open " + list.title }).click();
      await expect(page).toHaveURL(/\/b\/[^/]+$/);
      await expect(page.locator(".tier__label")).toHaveText(["A"]);
      const after = await keys();
      expect(after).toHaveLength(1);
      if (existing) expect(after).toEqual(before);
      await page.goto(source);
      await page.getByRole("tab", { name: "Author’s ranking" }).click();
      await expect(page.locator(".tier__label")).toHaveText(["S", "A"]);
      await expect(page.locator(".tier").first().locator(".tile")).toHaveText(/Ex Machina/);
    });
  }
}

test("CT-004 a refused write never announces a removal or leaves the public list", async ({
  page,
}) => {
  await mockBackend(page);
  await page.addInitScript(() => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key.startsWith("tyl:board:"))
        throw new DOMException("Fixture quota", "QuotaExceededError");
      write.call(this, key, value);
    };
  });
  await page.goto(`/l/${list.id}`);
  await page.getByRole("button", { name: "Edit tier S", exact: true }).click();
  await page.getByRole("button", { name: "Remove tier" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page).toHaveURL(`/l/${list.id}`);
  await expect(page.getByText(/Tier S removed/)).toBeVisible();
  await page.locator(".list-head__save").evaluate((button: HTMLElement) => button.click());
  await expect(page.getByRole("tab", { name: "Yours · Unsaved" })).toBeVisible();
  await expect(page.locator(".tier__label")).toHaveText(["A"]);
  // Not saved, and not lost either: one's own version waits here (23.12.2026).
  await page.reload();
  await expect(page.getByRole("tab", { name: "Yours · Unsaved" })).toBeVisible();
  await expect(page.locator(".tier__label")).toHaveText(["A"]);
  expect(
    await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("tyl:board:"))),
  ).toEqual([]);
});

import { saveVisit } from "./fixtures";
import { expect, test, type Page } from "@playwright/test";
import { list, mockBackend, openPoolSearch } from "./fixtures";
import { ME, signIn } from "./signedIn";
interface SavedCopy {
  takenFrom: string;
  publishedId: string | null;
  authorName: string;
  origin: { listId: string; version: number };
  items: { deletedAt: number | null }[];
}

async function copies(page: Page, prefix: string): Promise<SavedCopy[]> {
  return page.evaluate(
    (prefix) =>
      Object.keys(localStorage)
        .filter((key) => key.startsWith(prefix))
        .map((key) => JSON.parse(localStorage.getItem(key)!)),
    prefix,
  );
}

for (const viewer of ["guest", "account"]) {
  for (const first of ["name", "colour", "card"]) {
    test(`CT-001 ${viewer}: ${first} starts one personal copy and keeps the author's list`, async ({
      page,
    }) => {
      test.slow(); // Multiple full navigations through the source, editor and shelf.
      if (viewer === "guest") await mockBackend(page);
      else await signIn(page);
      const prefix = viewer === "guest" ? "tyl:board:" : `tyl:board@${ME.uid}:`;
      const source = `/l/${list.id}`;
      await page.goto(source);
      const edit = page.getByRole("button", { name: "Edit tier S", exact: true });
      const dialog = page.getByRole("dialog");
      const field = page.getByRole("textbox", { name: "Add a card" });
      await edit.click();
      await dialog.getByRole("textbox", { name: "Label", exact: true }).fill("Discard");
      await dialog.getByRole("button", { name: "Cancel" }).click();
      await edit.click();
      await dialog.getByRole("button", { name: "Save" }).click();
      await openPoolSearch(page);
      await field.fill("Discard this card");
      await field.press("Escape");
      if (await page.locator(".add-sheet:visible").count())
        await page.locator(".add-sheet__done").click();
      expect(await copies(page, prefix)).toHaveLength(0);
      if (first === "card") {
        await openPoolSearch(page);
        await field.fill("My extra");
        await field.press("Enter");
      } else {
        await edit.click();
        if (first === "name")
          await dialog.getByRole("textbox", { name: "Label", exact: true }).fill("Mine");
        else await dialog.getByRole("button", { name: "#6B4E9E" }).click();
        await dialog.getByRole("button", { name: "Save" }).click();
      }
      if (await page.locator(".add-sheet__done:visible").count())
        await page.locator(".add-sheet__done:visible").click();
      await expect(page).toHaveURL(source);
      await expect(page.getByRole("tab", { name: "Yours · Unsaved" })).toBeVisible();
      expect(await copies(page, prefix)).toEqual([]);
      const row = page.locator(".list-page .tier").first();
      if (first === "name") await expect(row.locator(".tier__label")).toHaveText("Mine");
      if (first === "colour")
        await expect
          .poll(() =>
            row.evaluate((e) => (e as HTMLElement).style.getPropertyValue("--band-light")),
          )
          .toBe("#6B4E9E");
      if (first === "card")
        await expect(page.locator(".pool .tile").filter({ hasText: "My extra" })).toBeVisible();
      // Continue in the real editor, then take its saved copy from the shelf.
      await page.getByRole("button", { name: "Edit tier A", exact: true }).press("Enter");
      await dialog.getByRole("textbox", { name: "Label", exact: true }).fill("Second");
      await dialog.getByRole("button", { name: "Save" }).click();
      await saveVisit(page);
      const board = (await copies(page, prefix))[0]!;
      expect(board.takenFrom).toBe(list.id);
      expect(board.publishedId).toBeNull();
      expect(board.authorName).toBe(list.authorName);
      expect(board.origin).toEqual({ listId: list.id, version: list.updatedAt });
      await page.goto("/b");
      await page.getByRole("link", { name: "Open " + list.title }).click();
      await expect(page).toHaveURL(/\/b\/[^/]+$/);

      await expect(page.locator(".tier__label").filter({ hasText: "Second" })).toBeVisible();
      // Re-entering via the public page reuses the same private board.
      await page.goto(source);
      await openPoolSearch(page);
      await field.fill("Another");
      await field.press("Enter");
      await expect(page).toHaveURL(source);
      expect((await copies(page, prefix))[0]).toEqual(board);
      await saveVisit(page);
      const saved = await copies(page, prefix);
      expect(saved).toHaveLength(1);
      expect(saved[0]!.items.filter((item) => item.deletedAt === null)).toHaveLength(
        list.items.length + (first === "card" ? 2 : 1),
      );
      await page.goto(source);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(list.title);
      await page.getByRole("tab", { name: "Author’s ranking" }).click();
      await expect(page.locator(".tier__label").first()).toHaveText("S");
      await expect(page.locator(".tile").filter({ hasText: "Another" })).toHaveCount(0);
      if (viewer === "account") expect(await copies(page, "tyl:board:")).toHaveLength(0);
    });
  }
}

test("CT-001 moving an author's card is still an ordinary ranking, without a saved board", async ({
  page,
}) => {
  await mockBackend(page);
  await page.goto(`/l/${list.id}`);
  await page.locator('.tile[data-item="2"]').click();
  await page.getByRole("button", { name: /Place Climax in S/ }).click();
  await expect(page.locator(".tier").first().locator('.tile[data-item="2"]')).toBeVisible();
  await expect(page).toHaveURL(`/l/${list.id}`);
  expect(await copies(page, "tyl:board:")).toHaveLength(0);
});

import { test, expect } from "@playwright/test";
import { list, mockBackend, openPoolSearch, saveVisit } from "./fixtures";
import { PIXEL } from "./signedIn";

test("new catalogue, pasted and named cards lead a nonempty pool and survive reopening the Community copy", async ({
  page,
  hasTouch,
}) => {
  await mockBackend(page);
  await page.route("https://img.test/**", (r) =>
    r.fulfill({ contentType: "image/png", body: PIXEL }),
  );
  await page.route("**/lists/pictures?*", (r) => {
    const name = new URL(r.request().url()).searchParams.get("q");
    return r.fulfill({
      json: {
        items:
          name === "New photo"
            ? [
                {
                  id: "wikidata:pic",
                  title: "New photo",
                  source: "wikidata",
                  kind: "thing",
                  imageUrl: "https://img.test/photo.png",
                },
              ]
            : [],
        hasMore: false,
      },
    });
  });
  const data = {
    ...list,
    itemCount: 3,
    items: [
      { title: "S card", tierIndex: 0, imageUrl: null },
      { title: "A", tierIndex: null, imageUrl: null },
      { title: "B", tierIndex: null, imageUrl: null },
    ],
  };
  await page.route("**/lists/" + list.id, (r) => r.fulfill({ json: data }));
  await page.goto("/l/" + list.id);
  const field = await openPoolSearch(page);
  await field.fill("New photo");
  await page.getByRole("button", { name: /^New photo/ }).click();
  await expect(page).toHaveURL("/l/" + list.id);
  if (hasTouch) await page.locator(".add-sheet__done").click();
  const pool = page.locator(".pool__items [data-item]");
  const read = () => pool.evaluateAll((els) => els.map((el) => el.getAttribute("aria-label")));
  await expect.poll(read).toEqual(["New photo", "A", "B"]);
  if (hasTouch) await page.locator(".pool__add").click();
  await page.getByRole("button", { name: "Paste a list of names" }).click();
  await page.getByRole("textbox", { name: "Paste a list" }).fill("X\nY");
  await page.getByRole("button", { name: "Find pictures for 2 names" }).click();
  // The check's own Add: on a phone the window's top button says the same, and closes the window.
  await page
    .getByRole("region", { name: "Check the pictures" })
    .getByRole("button", { name: "Add 2 cards" })
    .click();
  await expect.poll(read).toEqual(["X", "Y", "New photo", "A", "B"]);
  await field.fill("Z");
  await field.press("Enter");
  await expect.poll(read).toEqual(["Z", "X", "Y", "New photo", "A", "B"]);
  await saveVisit(page);
  await page.reload();
  await expect.poll(read).toEqual(["Z", "X", "Y", "New photo", "A", "B"]);
  await expect(page.locator('.tier[data-drop="tier:0"] [aria-label="S card"]')).toHaveCount(1);
});

import { expect, test, type Page } from "@playwright/test";
import { list, mockBackend } from "./fixtures";

/*
 * The page under a browser's translator (Danylo, 26.12.2026). A stand-in for
 * Chrome's: every text not marked translate="no" is taken out and <font> with
 * the translation put in its place, and so is every text that comes later.
 */
async function translate(page: Page) {
  await page.evaluate(() => {
    const turn = (text: Text) => {
      const words = text.data;
      const parent = text.parentElement;
      if (words.trim() === "" || words.startsWith("«") || parent === null) return;
      if (parent.closest("[translate=no], script, style, textarea") !== null) return;
      if (parent.localName === "font") {
        text.data = `«${words}»`;
        return;
      }
      const outer = document.createElement("font");
      const inner = document.createElement("font");
      inner.textContent = `«${words}»`;
      outer.append(inner);
      parent.insertBefore(outer, text);
      text.remove();
    };
    const all = (root: Node) => {
      const texts: Text[] = [];
      const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      if (root instanceof Text) texts.push(root);
      while (walk.nextNode()) texts.push(walk.currentNode as Text);
      texts.forEach(turn);
    };
    all(document.body);
    new MutationObserver((records) => {
      for (const { addedNodes, type, target } of records) {
        if (type === "characterData") turn(target as Text);
        for (const node of addedNodes) if (node.isConnected) all(node);
      }
    }).observe(document.body, { childList: true, subtree: true, characterData: true });
  });
}

const films = {
  ...list,
  id: "films",
  itemCount: 6,
  tiers: ["S", "A", "Meh"].map((label) => ({
    label,
    caption: "Great",
    colorLight: "#b03a32",
    colorDark: "#f1948c",
  })),
  items: Array.from({ length: 6 }, (_, i) => ({
    title: `Film ${i + 1}`,
    imageUrl: null,
    tierIndex: i % 3,
  })),
};

test("a translated page keeps its letters and icons, and goes on working", async ({ page }) => {
  const errors: string[] = [];
  // One page's transition cut short by the next is no fault: the test goes fast.
  page.on("pageerror", ({ message }) => {
    if (!/view transition/i.test(message)) errors.push(message);
  });
  await mockBackend(page);
  await page.route("**/lists/films", (route) => route.fulfill({ json: films }));
  await page.goto("/l/films");
  await expect(page.locator(".tier button[data-item]")).toHaveCount(6);
  await translate(page);
  await page.locator(".ranking__stand-in").click();

  // A letter is a mark and stays; a tier named by a word is translated, and so is the rest.
  await expect(page.locator(".tier__label")).toHaveText(["S", "A", "«Meh»"]);
  await expect(page.locator(".list-head__title")).toHaveText(`«${list.title}»`);
  for (const text of await page.locator(".ms").allTextContents()) expect(text).not.toContain("«");
  await expect(page.locator(".brand__name")).toHaveText("TierYourLife");

  // Cards go up and down, and the counts are the new ones, not those of the first translation.
  const pool = page.locator(".pool button[data-item]");
  await expect(pool).toHaveCount(6);
  for (const [n, key] of ["1", "2", "3"].entries()) {
    await pool.first().click();
    await page.keyboard.press(key);
    await expect(pool).toHaveCount(5 - n);
    await expect(page.locator(".ranking__count")).toHaveText(`«${n + 1} of 6 placed»`);
  }
  await page.locator(".ranking__undo").first().click();
  await expect(pool).toHaveCount(4);
  await expect(page.locator(".ranking__count")).toHaveText("«2 of 6 placed»");

  // The tabs, the menu, a window, another page and back.
  await page.getByRole("tab").first().click();
  await page.getByRole("tab").last().click();
  await expect(pool).toHaveCount(4);
  await page.locator(".list-head .menu > summary, .list-head .menu > button").first().click();
  await page.keyboard.press("Escape");
  await page.locator(".brand").click();
  await expect(page).toHaveURL(/\/$/);
  await page.goBack();
  await expect(pool).toHaveCount(4);
  await expect(page.locator(".tier__label").first()).toHaveText("S");
  expect(errors).toEqual([]);
});

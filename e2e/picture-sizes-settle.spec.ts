import { expect, test } from "@playwright/test";
import { list, mockBackend } from "./fixtures";

/*
 * Danylo's Pizza styles, 29.11: a wide picture in a 64 × 90 tile read its
 * shape back from a copy picked by its own `sizes`, which moved it 110px,
 * 111px, 110px... thousands of times a second. The page was too busy to
 * draw the next one: Your lists changed the address and left the list on
 * the screen, Back too, until a reload. Kept only within 2 %, a picture
 * ten wide for one still did it on a phone: its shape is read once now.
 */
test("a list's pictures settle on their sizes, and Your lists leaves the list", async ({
  page,
}) => {
  await mockBackend(page);
  const bucket = "https://firebasestorage.googleapis.com/v0/b/tieryourlife.firebasestorage.app/o/";
  const stored = (path: string) => bucket + encodeURIComponent(path) + "?alt=media";
  // Pictures of many shapes, as people upload them: ten wide for one to one
  // wide for five, and a close band near square where some round back and
  // forth on any tile's height. In the tiers and in the deck, whose tiles
  // differ.
  const heights = [
    20,
    40,
    70,
    100,
    130,
    ...Array.from({ length: 24 }, (_, i) => 150 + i * 2),
    230,
    300,
    400,
    600,
    1000,
  ];
  const items = heights.map((height, i) => ({
    title: `Card ${i + 1}`,
    imageUrl: stored(`published/abc/p${height}`),
    tierIndex: [0, 1, null][i % 3] ?? null,
  }));
  const wide = { ...list, itemCount: items.length, items };
  // Each copy as wide as it says, the shape of its picture.
  await page.route("**/img/**", (route) => {
    const url = route.request().url();
    const height = Number(/\/p(\d+)/.exec(url)?.[1] ?? 150);
    const width = Number(/\/img\/(\d+)\//.exec(url)?.[1] ?? 200);
    const body = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${Math.round((height * width) / 200)}"></svg>`;
    return route.fulfill({ contentType: "image/svg+xml", body });
  });
  await page.route("**/lists/abc", (route) => route.fulfill({ json: wide }));

  await page.goto("/l/abc");
  await expect(page.getByRole("heading", { name: list.title })).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => [...document.images].filter((image) => image.complete).length))
    .toBeGreaterThanOrEqual(3);
  // Settled: a whole second comes with no load at all (it was 6,000 before, and no
  // end to them). The first loads were counted too, and on a slow machine they
  // alone were more than the pictures: each comes once more at its own size.
  const loadsInASecond = () =>
    page.evaluate(async () => {
      let count = 0;
      const count1 = () => count++;
      document.addEventListener("load", count1, true);
      await new Promise((done) => setTimeout(done, 1000));
      document.removeEventListener("load", count1, true);
      return count;
    });
  await expect.poll(loadsInASecond, { timeout: 10_000 }).toBe(0);

  // On a phone a list's page has no tabs: the site's name is the way out there.
  const tab = page.getByRole("link", { name: "Your lists" });
  if (await tab.isVisible()) {
    await tab.click();
    await expect(page).toHaveURL(/\/b$/);
    await expect(page.getByRole("heading", { level: 1, name: "Your lists" })).toBeVisible();
  } else {
    await page.getByRole("banner").getByRole("link", { name: "TierYourLife" }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole("heading", { name: list.title, exact: true })).toHaveCount(0);
  }
  await page.goBack();
  await expect(page.getByRole("heading", { name: list.title })).toBeVisible();
});

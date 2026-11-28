import { expect, test } from "@playwright/test";
import { mockBackend } from "./fixtures";

/*
 * On a phone the cards share a tier row's width: a full line ends at the
 * row's edge, not 56 pixels short of it as on Danylo's 360-pixel phone
 * (Designer, 28.11.2026). Never under 44 pixels, 11 wide for 16 high; a row
 * with one card is as tall as an empty one.
 */
const uid = "qa-row-fill";
const board = {
  uid,
  title: "Row fill",
  tiers: ["S", "A", "B", "Pool"].map((label, i) => ({
    uid: label,
    label,
    isPool: i === 3,
    position: i,
  })),
  items: Array.from({ length: 14 }, (_, i) => ({
    uid: "c" + i,
    title: "Card " + i,
    imageUrl: null,
    tierUid: i < 12 ? "S" : i === 12 ? "A" : "Pool",
    position: i,
    deletedAt: null,
  })),
};

test("a phone's tier rows are filled to their edge", async ({ page }) => {
  test.skip(page.viewportSize()!.width >= 600, "the phone's board only");
  await mockBackend(page);
  await page.route("**/lists/sections", (r) => r.fulfill({ json: { sections: [] } }));
  await page.addInitScript((seeded) => {
    localStorage.setItem("tyl:board:" + seeded.uid, JSON.stringify(seeded));
  }, board);
  await page.goto(`/b/${uid}`);
  const rows = page.locator(".board .tier__items");
  await expect(rows.first().locator("li")).toHaveCount(12);

  const measured = await page.evaluate(() => {
    const [s, a, b] = [...document.querySelectorAll<HTMLElement>(".board .tier__items")];
    const box = (e: Element) => e.getBoundingClientRect();
    const style = getComputedStyle(s!);
    const right = box(s!).right - parseFloat(style.paddingRight);
    const cards = [...s!.children].map(box);
    const top = cards[0]!.top;
    const line = cards.filter((card) => Math.abs(card.top - top) < 1);
    return {
      perLine: line.length,
      gap: right - line[line.length - 1]!.right,
      width: cards[0]!.width,
      height: cards[0]!.height,
      lastLineLeft: cards[Math.floor((cards.length - 1) / line.length) * line.length]!.left,
      firstLeft: cards[0]!.left,
      oneCard: box(a!.closest(".tier")!).height,
      empty: box(b!.closest(".tier")!).height,
    };
  });
  expect(measured.width).toBeGreaterThanOrEqual(44);
  expect(Math.abs(measured.gap)).toBeLessThan(1);
  expect(measured.height / measured.width).toBeCloseTo(16 / 11, 1);
  // The last line, unfinished, starts at the left.
  expect(measured.lastLineLeft).toBe(measured.firstLeft);
  expect(measured.oneCard).toBeCloseTo(measured.empty, 0);
});

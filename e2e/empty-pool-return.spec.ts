import { test, expect, type Page } from "@playwright/test";
import { list, mockBackend } from "./fixtures";

async function longList(page: Page) {
  await mockBackend(page);
  const labels = ["S", "A", "B", "C", "D"];
  const items = Array.from({ length: 229 }, (_, i) => ({
    title: "Card " + i,
    imageUrl: null,
    tierIndex: Math.floor(i / 46),
  }));
  await page.route("**/lists/" + list.id, (r) =>
    r.fulfill({
      json: {
        ...list,
        itemCount: items.length,
        tiers: labels.map((label) => ({ ...list.tiers[0], label })),
        items,
      },
    }),
  );
  await page.goto("/l/" + list.id);
}

test("the first card from S can pause at the empty tray and drop without scrolling past S", async ({
  page,
  hasTouch,
  browserName,
}, info) => {
  test.skip(hasTouch && browserName !== "chromium", "This driver cannot hold a real touch.");
  await longList(page);
  const source = page.locator('.tier[data-drop="tier:0"] [data-item]').nth(5);
  await expect(source).toHaveAccessibleName("Card 5");
  const origin = (await source.boundingBox())!;
  const x = Math.round(origin.x + origin.width / 2),
    y = Math.round(origin.y + origin.height / 2);
  const cdp = hasTouch ? await page.context().newCDPSession(page) : null;
  const move = async (yy: number) =>
    cdp
      ? cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: yy }] })
      : page.mouse.move(x, yy);
  const travel = async (a: number, b: number) => {
    for (let step = 1; step <= 18; step++) {
      await move(Math.round(a + ((b - a) * step) / 18));
      await page.waitForTimeout(12);
    }
  };
  const scroll = () => page.evaluate(() => window.scrollY);
  const begin = async () => {
    if (cdp)
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    else {
      await page.mouse.move(x, y);
      await page.mouse.down();
      await move(y + 9);
    }
    await expect(page.locator(".pool--return")).toBeVisible();
  };
  const tray = page.locator(".pool--return");
  await begin();
  const edge = (await tray.boundingBox())!;
  const lip = Math.round(edge.y - 4),
    inside = Math.round(edge.y + edge.height / 2);
  // The board scrolls a few pixels a frame while the finger crosses the band above
  // the tray, and each move here reaches the page some frames late, more on a busy
  // machine (CI 14.12: 91 and 101 px, 68 on an idle one; 90-135 px under CPU
  // throttling). So the approach is judged per frame the page drew while it lasted:
  // 85 px over the 60 frames it takes on an idle machine, as before.
  const frames = () => page.evaluate(() => (window as { tylFrames?: number }).tylFrames ?? 0);
  await page.evaluate(() => {
    const counted = window as { tylFrames?: number };
    counted.tylFrames = 0;
    const tick = () => {
      counted.tylFrames! += 1;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  // The finger crosses the band at one speed whatever stands above the board: 18 steps
  // over the last 322 px. Counted from the card, a taller head put the card nearer the
  // tray and slowed the finger in the band, and the same board scrolled further.
  const away = lip - 322;
  await travel(y + 9, away);
  const start = await scroll();
  const firstFrame = await frames();
  await travel(away, lip);
  const atLip = await scroll();
  const approach = (await frames()) - firstFrame;
  await page.waitForTimeout(850);
  expect(await scroll()).toBe(atLip);
  expect((atLip - start) / approach).toBeLessThan(85 / 60);
  await expect(tray).toContainText("Back to Cards left");
  await travel(lip, inside);
  await expect(tray).toContainText("Release here");
  expect(Math.abs((await tray.boundingBox())!.y - edge.y)).toBeLessThan(2);
  const insideY = await scroll();
  await page.waitForTimeout(450);
  expect(await scroll()).toBe(insideY);
  await page.screenshot({ path: info.outputPath("over-return-tray.png") });
  if (cdp) await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  else await page.mouse.up();
  await expect(page.locator(".pool__items [data-item]").filter({ hasText: "Card 5" })).toHaveCount(
    1,
  );
  await expect(page.locator('.tier[data-drop="tier:0"] [aria-label="Card 5"]')).toHaveCount(0);
  await expect(page.locator('.tier[data-drop="tier:0"]')).toBeInViewport();
  await expect(page.locator('.tier[data-drop="tier:4"]')).not.toBeInViewport();
  await page.screenshot({ path: info.outputPath("after-return.png") });
  await info.attach("scroll positions", {
    contentType: "application/json",
    body: JSON.stringify({ start, atLip, approach, inside: insideY, end: await scroll() }),
  });
});
test("an ordinary swipe scrolls and a held card can scroll to another tier or cancel", async ({
  page,
  browserName,
  hasTouch,
}) => {
  test.skip(!hasTouch || browserName !== "chromium", "Needs a real touch stream.");
  await longList(page);
  const cdp = await page.context().newCDPSession(page);
  const touch = (
    type: "touchStart" | "touchMove" | "touchEnd" | "touchCancel",
    x?: number,
    y?: number,
  ) =>
    cdp.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: x === undefined ? [] : [{ x, y: y! }],
    });
  const target = page.locator('.tier[data-drop="tier:0"] [data-item]').nth(5);
  const original = (await target.boundingBox())!;
  const x = original.x + original.width / 2,
    y = original.y + original.height / 2;
  await touch("touchStart", x, y);
  for (let i = 1; i <= 8; i++) await touch("touchMove", x, y - i * 10);
  await touch("touchEnd");
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(20);
  await expect(page.locator(".ghost")).toHaveCount(0);
  await page.reload();
  await target.scrollIntoViewIfNeeded();
  const top = (await target.boundingBox())!;
  const y1 = top.y + top.height / 2;
  await touch("touchStart", x, y1);
  const tray = page.locator(".pool--return");
  await expect(tray).toBeVisible();
  const edge = (await tray.boundingBox())!;
  const scroll = () => page.evaluate(() => window.scrollY);
  const start = await scroll();
  await touch("touchMove", x, edge.y - 43);
  await expect.poll(scroll).toBeGreaterThan(start + 110);
  await touch("touchCancel");
  await expect(tray).toHaveCount(0);
  await expect(page.locator('.tier[data-drop="tier:0"] [aria-label="Card 5"]')).toHaveCount(1);
  const after = await scroll();
  await page.waitForTimeout(180);
  expect(await scroll()).toBe(after);
});

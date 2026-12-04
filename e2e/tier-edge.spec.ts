import { expect, test } from "@playwright/test";
import { mockBackend } from "./fixtures";

test("a tier held at either edge reaches rows outside the viewport and stops on release or cancel", async ({
  page,
  hasTouch,
  browserName,
}) => {
  test.skip(hasTouch && browserName !== "chromium", "This browser driver cannot hold a finger.");
  await mockBackend(page);
  await page.addInitScript(() => {
    const uid = "qa-long-tier-drag";
    const tiers = Array.from({ length: 18 }, (_, i) => ({
      uid: "row" + i,
      label: i === 0 ? "S" : "R" + i,
      position: i,
      isPool: false,
    }));
    const items = tiers.map((tier, i) => ({
      uid: "c" + i,
      title: "Film " + i,
      tierUid: tier.uid,
      position: 0,
      deletedAt: null,
    }));
    tiers.push({ uid: "deck", label: "Pool", position: 18, isPool: true });
    localStorage.setItem(
      "tyl:board:" + uid,
      JSON.stringify({ uid, title: "QA films", editedAt: 100, tiers, items }),
    );
  });
  await page.goto("/b/qa-long-tier-drag");
  const labels = page.locator(".board > .tier .tier__label");
  const band = page.locator(".tier__band").filter({ has: page.getByText("S", { exact: true }) });
  await expect(labels).toHaveCount(18);
  await expect(band).toBeVisible();
  const initialTops = await labels.evaluateAll((es) =>
    es.map((e) => e.getBoundingClientRect().top),
  );
  const bounds = () =>
    page.evaluate(() => {
      const dock = document.querySelector(".pool");
      const head = document.querySelector(".list-head");
      return {
        top: Math.max(
          document.querySelector(".top")?.getBoundingClientRect().bottom ?? 0,
          head && getComputedStyle(head).position === "sticky"
            ? head.getBoundingClientRect().bottom
            : 0,
        ),
        bottom:
          dock && getComputedStyle(dock).position === "fixed"
            ? dock.getBoundingClientRect().top
            : innerHeight,
      };
    });
  const cdp = hasTouch ? await page.context().newCDPSession(page) : null;
  const start = async () => {
    await band.scrollIntoViewIfNeeded();
    const point = await band.evaluate((e) => {
      const b = e.getBoundingClientRect();
      return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
    });
    if (cdp)
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
    else {
      await page.mouse.move(point.x, point.y);
      await page.mouse.down();
      await page.mouse.move(point.x, point.y + 10);
    }
    await expect(page.locator(".tier--lifted")).toHaveCount(1);
    return point.x;
  };
  const move = (x: number, y: number) =>
    cdp
      ? cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y }] })
      : page.mouse.move(x, y);
  const release = () =>
    cdp
      ? cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
      : page.mouse.up();
  const scroll = () => page.evaluate(() => window.scrollY);
  const stopped = async () => {
    const y = await scroll();
    await page.waitForTimeout(160);
    expect(await scroll()).toBe(y);
  };

  const x = await start(),
    edges = await bounds(),
    y0 = await scroll();
  await move(x, edges.bottom - 6);
  await expect.poll(scroll).toBeGreaterThan(y0 + 350);
  await move(x, (edges.top + edges.bottom) / 2);
  await stopped();
  await move(x, edges.bottom - 6);
  await release();
  await expect(page.locator(".tier--lifted")).toHaveCount(0);
  await stopped();
  const newOrder = await labels.allTextContents();
  const at = newOrder.indexOf("S");
  expect(initialTops[at]).toBeGreaterThan(edges.bottom);
  const raisedX = await start(),
    upper = await bounds(),
    y1 = await scroll();
  await move(raisedX, upper.top + 5);
  await expect.poll(scroll).toBeLessThan(y1 - 120);
  if (cdp) await cdp.send("Input.dispatchTouchEvent", { type: "touchCancel", touchPoints: [] });
  else {
    await page.keyboard.press("Escape");
    await page.mouse.up();
  }
  await expect(page.locator(".tier--lifted")).toHaveCount(0);
  await stopped();
  expect(await labels.allTextContents()).toEqual(newOrder);
  const finalX = await start(),
    finalEdges = await bounds();
  await move(finalX, finalEdges.top + 4);
  await expect
    .poll(() =>
      page
        .locator(".board > .tier")
        .first()
        .evaluate((row) => (row as HTMLElement).style.transform),
    )
    .toContain("translateY");
  await release();
  await expect(labels.first()).toHaveText("S");
});

import { expect, test } from "@playwright/test";
import { list, mockBackend } from "./fixtures";

for (const complete of [false, true]) {
  test(`First colour edit stays on the board, ${complete ? "full" : "partial"} author arrangement`, async ({
    page,
  }, info) => {
    await mockBackend(page);
    const tiers = Array.from({ length: 12 }, (_, i) => ({ ...list.tiers[0], label: "T" + i }));
    const items = tiers.map((_, i) => ({
      title: "Card " + i,
      tierIndex: i === 11 && !complete ? null : i,
      imageUrl: "https://image.test/solid.png",
    }));
    await page.route("https://image.test/solid.png", (r) =>
      r.fulfill({
        contentType: "image/png",
        body: Buffer.from(
          "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==",
          "base64",
        ),
      }),
    );
    await page.route("**/lists/abc", (r) =>
      r.fulfill({ json: { ...list, tiers, items, itemCount: items.length } }),
    );
    const writes: string[] = [];
    page.on("request", (r) => {
      if (
        !["GET", "HEAD", "OPTIONS"].includes(r.method()) &&
        /\/rankings\/mine|\/boards\b|\/taken\b/.test(r.url())
      )
        writes.push(r.method() + " " + r.url());
    });
    await page.goto("/l/abc");
    const edit = page.getByRole("button", { name: "Edit tier T8", exact: true });
    await edit.scrollIntoViewIfNeeded();
    const row = page.locator('.tier[data-drop="tier:8"]');
    const card = row.locator("img").first();
    await card.evaluate((img: HTMLImageElement) => img.decode());
    await page.evaluate(() => document.fonts.ready);
    const before = await page.evaluate(() => ({
      scrollY,
      boards: Object.keys(localStorage).filter((k) => /^tyl:(board|draft|play)(:|@)/.test(k)),
    }));
    const watch = await row.evaluateHandle((tier) => {
      const board = tier.closest(".ranking");
      const tile = tier.querySelector("img");
      const frames: { scroll: number; ready: boolean }[] = [];
      let raf = 0;
      function sample() {
        frames.push({
          scroll: scrollY,
          ready:
            tier.isConnected &&
            board?.isConnected === true &&
            tile?.isConnected === true &&
            tile.complete &&
            tile.naturalWidth > 0,
        });
        raf = requestAnimationFrame(sample);
      }
      sample();
      return { frames, stop: () => cancelAnimationFrame(raf) };
    });
    await page.screenshot({ path: info.outputPath("before.png") });
    await edit.click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: "#6B4E9E" }).click();
    await dialog.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByRole("tab", { name: "Yours · Unsaved" })).toBeAttached();
    await expect(row).toHaveCSS("--band-light", "#6B4E9E");
    await page.screenshot({ path: info.outputPath("after.png") });
    const frames = await watch.evaluate((w) => {
      w.stop();
      return w.frames;
    });
    await info.attach("rendered-frames", {
      body: JSON.stringify({ before, frames }),
      contentType: "application/json",
    });
    expect(frames.length).toBeGreaterThan(1);
    expect(frames.every((f) => f.ready)).toBe(true);
    expect(await page.evaluate(() => scrollY)).toBe(before.scrollY);
    await expect(page).toHaveURL("/l/abc");
    await expect(
      page.getByRole("complementary", { name: "Show others how you ranked it?" }),
    ).toHaveCount(0);
    expect(
      await page.evaluate(() =>
        Object.keys(localStorage).filter((k) => /^tyl:(board|draft|play)(:|@)/.test(k)),
      ),
    ).toEqual(before.boards);
    await page.keyboard.press("Control+z");
    await expect(page.getByRole("tab", { name: "Yours · Unsaved" })).toHaveCount(0);
    await expect(row).toHaveCSS("--band-light", list.tiers[0]!.colorLight);
    expect(writes).toEqual([]);
  });
}

test("Public, category and date use the same text baseline", async ({ page }, info) => {
  await mockBackend(page);
  await page.addInitScript(() => {
    localStorage.setItem(
      "tyl:board:baseline",
      JSON.stringify({
        uid: "baseline",
        title: "Public baseline",
        category: "film_tv",
        publishedId: "abc",
        publishedEditedAt: 1796601600000,
        editedAt: 1796601600000,
        tiers: [
          { uid: "s", label: "S", position: 0 },
          { uid: "p", label: "Pool", isPool: true, position: 1 },
        ],
        items: [{ uid: "card", tierUid: "s", title: "Card", position: 0, deletedAt: null }],
      }),
    );
  });
  await page.goto("/b/baseline");
  const badge = page.locator(".list-head__public");
  await expect(badge).toBeAttached();
  if (!(await badge.isVisible())) {
    await expect(page.getByRole("heading", { name: "Public baseline" })).toBeVisible();
    await page.locator(".list-head").screenshot({ path: info.outputPath("public-narrow.png") });
    return;
  }
  await page.evaluate(() => document.fonts.ready);
  const lines = await badge.evaluate((badge) => {
    const baseline = (node: Node) => {
      const r = document.createRange();
      r.selectNodeContents(node);
      return r.getBoundingClientRect().bottom;
    };
    const siblings = Array.from(badge.parentElement!.childNodes).filter(
      (n) => n.nodeType === Node.TEXT_NODE && /[A-Za-z]/.test(n.textContent ?? ""),
    );
    const text = Array.from(badge.childNodes).find(
      (n) => n.nodeType === Node.TEXT_NODE && /Public/.test(n.textContent ?? ""),
    )!;
    return {
      category: baseline(siblings[0]!),
      public: baseline(text),
      date: baseline(siblings.at(-1)!),
    };
  });
  await info.attach("baseline", { body: JSON.stringify(lines), contentType: "application/json" });
  expect(lines.public).toBe(lines.category);
  expect(lines.public).toBe(lines.date);
  await badge.locator("..").screenshot({ path: info.outputPath("public-line.png") });
});

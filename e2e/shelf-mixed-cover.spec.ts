import { expect, test, type Page, type Route } from "@playwright/test";
import { gate } from "./fixtures";
import { ME, signIn } from "./signedIn";
import { ownPictureRef } from "../src/lib/privatePictureRef";

const cachedKeys = (page: Page) =>
  page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const r = indexedDB.open("tyl-glued");
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
    try {
      return await new Promise<string[]>((resolve, reject) => {
        const r = db.transaction("pictures").objectStore("pictures").getAllKeys();
        r.onsuccess = () => resolve(r.result.map(String));
        r.onerror = () => reject(r.error);
      });
    } finally {
      db.close();
    }
  });

for (const privateResult of ["slow", "missing"] as const) {
  test(`a mixed shelf cover keeps its grid with ${privateResult} private photos`, async ({
    page,
  }, info) => {
    test.setTimeout(60_000);
    await signIn(page);
    const held = gate();
    let nextVisit: ReturnType<typeof gate> | null = null;
    const uid = "mixed-food";
    const colors = ["#d74c48", "#764ba2", "#f59e33", "#2f9367", "#497bcb", "#e0cb53"];
    const urls = colors.map((_, i) =>
      [0, 1, 5].includes(i) ? ownPictureRef(ME.uid, "food-" + i) : "https://pics.test/food-" + i,
    );
    const pngs = await page.evaluate(
      (palette) =>
        palette.map((color, i) => {
          const canvas = document.createElement("canvas");
          const dimensions = [
            [600, 616],
            [1463, 1827],
            [200, 180],
            [200, 155],
            [200, 210],
            [1254, 1254],
          ] as const;
          [canvas.width, canvas.height] = dimensions[i]!;
          const ctx = canvas.getContext("2d")!;
          ctx.fillStyle = color;
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          return canvas.toDataURL().split(",")[1]!;
        }),
      colors,
    );
    const requests: number[] = [];
    let failPrivate = privateResult === "missing";
    const answer = async (route: Route) => {
      const id = Number(/food-(\d+)/.exec(decodeURIComponent(route.request().url()))![1]);
      requests.push(id);
      if (nextVisit) await nextVisit.promise;
      if ([0, 1, 5].includes(id)) {
        await held.promise;
        if (failPrivate)
          return route.fulfill({
            status: 404,
            contentType: "application/json",
            body: '{"error":{"code":404,"message":"Missing QA object"}}',
          });
      }
      await route.fulfill({
        contentType: "image/png",
        headers: { "Access-Control-Allow-Origin": "*" },
        body: Buffer.from(pngs[id]!, "base64"),
      });
    };
    await page.route("https://pics.test/food-*", answer);
    await page.route("**/firebasestorage.googleapis.com/**/*food-*", answer);
    await page.evaluate(
      ({ uid, urls }) =>
        localStorage.setItem(
          "tyl:board@me:" + uid,
          JSON.stringify({
            uid,
            title: "QA Food",
            tiers: [
              { uid: "s", label: "S", isPool: false, position: 0 },
              { uid: "pool", label: "Pool", isPool: true, position: 1 },
            ],
            items: Array.from({ length: 33 }, (_, i) => ({
              uid: "c" + i,
              title: "Food " + i,
              imageUrl: urls[i] ?? null,
              tierUid: "s",
              position: i,
              deletedAt: null,
            })),
          }),
        ),
      { uid, urls },
    );
    await page.addInitScript(() => {
      const marks: { count: number; filled: boolean; ms: number }[] = [];
      Object.assign(window, { shelfFrames: marks });
      function frame() {
        const tile = document.querySelector('[data-board="mixed-food"] .art');
        if (tile) {
          const box = tile.getBoundingClientRect();
          const cells = [...tile.querySelectorAll<HTMLImageElement>(".art__shown > img")].filter(
            (img) =>
              img.complete && img.naturalWidth > 0 && Number(getComputedStyle(img).opacity) > 0.95,
          );
          const area = cells.reduce((total, img) => {
            const r = img.parentElement!.getBoundingClientRect();
            return total + r.width * r.height;
          }, 0);
          const filled = area > 0.94 * box.width * box.height;
          if (marks.at(-1)?.count !== cells.length || marks.at(-1)?.filled !== filled)
            marks.push({ count: cells.length, filled, ms: Math.round(performance.now()) });
        }
        requestAnimationFrame(frame);
      }
      requestAnimationFrame(frame);
    });
    await page.goto("/b");
    const tile = page.locator(`[data-board="${uid}"] .art`).first();
    const seen = tile.locator(".art__cell.art__shown");
    // The tile waits 8 s for all six (Designer, 15.12), then shows the three
    // come in the six places, the others empty until they come.
    await expect(seen).toHaveCount(3, { timeout: 15_000 });
    await expect(tile).toHaveAttribute("data-slots", "6");
    const sample = () =>
      tile.evaluate((el) => {
        const box = el.getBoundingClientRect();
        const shown = [...el.querySelectorAll(".art__cell.art__shown")].map((cell) =>
          cell.getBoundingClientRect(),
        );
        return {
          count: el.getAttribute("data-count"),
          ratio: shown.reduce((sum, r) => sum + r.width * r.height, 0) / (box.width * box.height),
          waiting: el.classList.contains("art--waiting"),
          ms: Math.round(performance.now()),
        };
      });
    const partial = await sample();
    await info.attach("mixed-pending", { body: await tile.screenshot(), contentType: "image/png" });
    if (privateResult === "slow") {
      // Hold actual SDK reads beyond the shelf's cosmetic waiting budget.
      await expect.poll(() => page.evaluate(() => performance.now())).toBeGreaterThan(3200);
    }
    held.resolve();
    if (privateResult === "missing") {
      await expect.poll(() => requests.filter((id) => [0, 1, 5].includes(id)).length).toBe(3);
      await expect(seen).toHaveCount(3);
      await expect(tile).not.toHaveClass(/art--waiting/);
      await expect(tile).toHaveAttribute("data-count", "6");
      await page.locator(`[data-board="${uid}"] a.board-tile__main`).click();
      await expect(page.getByRole("button", { name: "Edit list name" })).toBeVisible();
      await page.getByRole("main").getByRole("link", { name: "Your lists" }).click();
      await expect(tile).toHaveAttribute("data-count", "6");
      await expect.poll(() => cachedKeys(page)).toEqual([expect.stringMatching(/~partial$/)]);
      // All sources are held again. The stored subset fills the tile while
      // every preferred photo is retried, including the three restored objects.
      nextVisit = gate();
      failPrivate = false;
      await page.reload();
      const snapshot = tile.locator(".art__before img");
      await expect(snapshot).toHaveAttribute("src", /^blob:/);
      await expect
        .poll(() => snapshot.evaluate((img) => (img as HTMLImageElement).naturalWidth))
        .toBeGreaterThan(0);
      await expect(tile).not.toHaveClass(/art--waiting/);
      nextVisit.resolve();
    }
    await expect(seen).toHaveCount(6);
    const full = await sample();
    const paintedColors = await seen.locator("img").evaluateAll((images) =>
      images.map((image) => {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 1;
        const ctx = canvas.getContext("2d")!;
        ctx.drawImage(image as HTMLImageElement, 0, 0, 1, 1);
        return (
          "#" +
          [...ctx.getImageData(0, 0, 1, 1).data]
            .slice(0, 3)
            .map((value) => value.toString(16).padStart(2, "0"))
            .join("")
        );
      }),
    );
    expect(paintedColors).toEqual(colors);
    await info.attach("mixed-complete", {
      body: await tile.screenshot(),
      contentType: "image/png",
    });
    const frames = await page.evaluate(
      () => (window as Window & { shelfFrames?: unknown[] }).shelfFrames,
    );
    // The completed, owner-scoped bitmap survives reload without six source requests.
    await expect
      .poll(() => cachedKeys(page))
      .toEqual([expect.stringMatching(/^me\/mixed-food\/[^/]+\/[a-z0-9]+$/)]);
    const coldRequests = [...requests];
    requests.length = 0;
    await page.reload();
    await expect(tile.locator(".art__shown img")).toHaveAttribute("src", /^blob:/);
    const warm = await page.evaluate(() => Math.round(performance.now()));
    await info.attach("measurement", {
      body: JSON.stringify({ partial, full, frames, coldRequests, warm, warmRequests: requests }),
      contentType: "application/json",
    });
    expect(requests).toEqual([]);
    // Three of six places, the grid as it will stay.
    expect(partial.ratio).toBeGreaterThan(0.4);
    expect(partial.ratio).toBeLessThan(0.6);
    expect(partial.count).toBe("6");
    expect(partial.waiting).toBe(false);
    expect(full.ratio).toBeGreaterThan(0.94);
  });
}

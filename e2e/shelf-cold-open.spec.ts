import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { gate, list, mockBackend } from "./fixtures";

/*
 * Danylo, 15.12: on a first open of Your lists the tiles showed rainbow tier
 * stripes, then their pictures one by one, the mosaic changing its layout with
 * each (1, 2, 3, 2 × 2, 5, 3 × 2). The Designer, 15.12: a tile shimmers in its
 * final layout, shows all its pictures together in one fade, and after 8 s
 * those come, a missing one an empty place it fades into later; a slow line
 * leaves a quiet surface, never stripes, which are only for a board with no
 * pictures or whose pictures all failed. Every request is stubbed; every
 * picture takes over three seconds, and two boards' pictures over eight.
 */

const PICTURE_MS = 3_000;
/** Each next picture of a tile a little later, so they come one by one. */
const STAGGER_MS = 150;
const COLOURS = ["#d74c48", "#764ba2", "#f59e33", "#2f9367", "#497bcb", "#e0cb53"];

/** Board uid → how many pictures its cards have; the order is the shelf's, newest first. */
const MOSAICS: Record<string, number> = {
  m6a: 6,
  m5: 5,
  m4: 4,
  m3: 3,
  m2: 2,
  m6b: 6,
  m5b: 5,
  m6c: 6,
  m4b: 4,
  m1: 1,
};
/** Five of its six pictures in three seconds, the sixth only after eight. */
const LATE = "late-board";
/** None of its four pictures within eight seconds. */
const SLOW = "slow-board";
const COVER = "cover-board";
const COLLAGE = "collage-board";
const BARE = "bare-board";
const GONE = "gone-board";
const COLLAGE_ID = "coldList1";

const pictureUrl = (board: string, at: number) => `https://pics.test/${board}-${at}.png`;

async function colouredPngs(page: Page): Promise<Buffer[]> {
  await page.goto("about:blank");
  const data = await page.evaluate(
    (palette) =>
      palette.map((colour) => {
        const canvas = document.createElement("canvas");
        canvas.width = 300;
        canvas.height = 200;
        const ctx = canvas.getContext("2d")!;
        ctx.fillStyle = colour;
        ctx.fillRect(0, 0, 300, 200);
        return canvas.toDataURL().split(",")[1]!;
      }),
    COLOURS,
  );
  return data.map((base64) => Buffer.from(base64, "base64"));
}

/** A board of this browser's, edited at [editedAt], its cards' pictures [urls]. */
function boardOf(uid: string, urls: readonly (string | null)[], editedAt: number, extra = {}) {
  return {
    ...extra,
    uid,
    title: "Cold " + uid,
    editedAt,
    tiers: [
      { uid: "s", label: "S", isPool: false, position: 0, colorLight: "#b03a32" },
      { uid: "a", label: "A", isPool: false, position: 1, colorLight: "#c06a25" },
      { uid: "b", label: "B", isPool: false, position: 2, colorLight: "#a48a1f" },
      { uid: "pool", label: "Pool", isPool: true, position: 3 },
    ],
    items: urls.map((imageUrl, i) => ({
      uid: "c" + i,
      title: "Card " + i,
      imageUrl,
      // In order down the tiers, so the tile's pictures are the cards' in order.
      tierUid: ["s", "a", "b"][Math.floor((i * 3) / urls.length)],
      position: i,
      deletedAt: null,
    })),
  };
}

function boards() {
  let edited = 2_000_000;
  const all = [[LATE, 6] as const, [SLOW, 4] as const, ...Object.entries(MOSAICS)].map(
    ([uid, count]) =>
      boardOf(
        uid,
        Array.from({ length: count }, (_, at) => pictureUrl(uid, at)),
        edited--,
      ),
  );
  const coverPreviews = Array.from({ length: 4 }, (_, at) => pictureUrl(COVER, at));
  all.splice(
    3,
    0,
    boardOf(COVER, coverPreviews, edited--, { coverImageUrl: pictureUrl(COVER, 9) }),
  );
  const collageCells = Array.from({ length: 4 }, (_, at) => pictureUrl(COLLAGE, at));
  all.splice(
    6,
    0,
    boardOf(COLLAGE, collageCells, edited--, {
      publishedId: COLLAGE_ID,
      publishedEditedAt: edited,
      publishedCollage: {
        key: JSON.stringify(collageCells.map((url) => ({ url, focus: null }))),
        url: `/img/collage/${COLLAGE_ID}.webp?v=1`,
      },
    }),
  );
  all.push(boardOf(BARE, [null, null, null], edited--));
  all.push(
    boardOf(
      GONE,
      Array.from({ length: 3 }, (_, at) => pictureUrl(GONE, at)),
      edited--,
    ),
  );
  return all;
}

interface Seen {
  /** Each layout the mosaic took, as data-slots/data-count. */
  counts: string[];
  shown: number[];
  stripes: boolean;
  fallback: boolean;
}

/** What each tile looked like at every frame and every change of its layout, by board. */
const tracked = (page: Page) =>
  page.evaluate(
    () => (window as unknown as { shelfSeen: Record<string, Seen> & { start?: number } }).shelfSeen,
  ) as Promise<Record<string, Seen>>;

/** Saved for the record when TYL_SHELF_SHOTS names a folder, attached to the report always. */
async function shoot(page: Page, info: TestInfo, name: string, save = true) {
  const body = await page.screenshot({ fullPage: true });
  await info.attach(name, { body, contentType: "image/png" });
  const dir = process.env.TYL_SHELF_SHOTS;
  if (dir && save) {
    mkdirSync(dir, { recursive: true });
    const label = process.env.TYL_SHELF_SHOTS_LABEL ?? "shot";
    writeFileSync(join(dir, `${label}-${info.project.name}-${name}.png`), body);
  }
}

/** A computer's wide window, a small phone's narrow one. */
const viewportFor = (info: TestInfo) =>
  info.project.name === "phone" ? { width: 320, height: 640 } : { width: 1440, height: 900 };

const late = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** Whatever the page asks that nothing else answers; registered first, so asked last. */
async function stubAll(page: Page) {
  await page.route(
    (url) =>
      /^\/(lists|boards|api|img|og|3|adoptGuestCredits)(\/|$|\?)/.test(url.pathname) &&
      !url.pathname.startsWith("/src/"),
    (route) => route.fulfill({ status: 404, json: { code: "NOT_HERE" } }),
  );
  await mockBackend(page);
}

for (const scheme of ["light", "dark"] as const) {
  test(`Your lists on a cold open (${scheme}): one layout, pictures together, empty places after 8 s, never stripes`, async ({
    page,
  }, info) => {
    test.setTimeout(120_000);
    await page.setViewportSize(viewportFor(info));
    await page.emulateMedia({ colorScheme: scheme });
    // Dark: one look at the late moments; light: the whole cold open.
    const saved = (moment: string) =>
      scheme === "light"
        ? moment
        : moment === "8.5s" || moment === "loaded"
          ? `dark-${moment}`
          : null;
    const snap = async (moment: string) => {
      const name = saved(moment);
      await shoot(page, info, name ?? `${scheme}-${moment}`, name !== null);
    };
    const pngs = await colouredPngs(page);
    await stubAll(page);
    // The late board's sixth picture and the slow board's all, held past 8 s.
    const held = gate();
    await page.route("https://pics.test/**", async (route) => {
      const url = route.request().url();
      const [, board, at] = /pics\.test\/(.+)-(\d+)\.png/.exec(url)!;
      if (board === SLOW || (board === LATE && at === "4")) await held.promise;
      else await late(PICTURE_MS + Number(at) * STAGGER_MS);
      if (board === GONE) return route.fulfill({ status: 404, body: "" }).catch(() => undefined);
      return route
        .fulfill({
          contentType: "image/png",
          headers: { "Access-Control-Allow-Origin": "*" },
          body: pngs[Number(at) % pngs.length]!,
        })
        .catch(() => undefined);
    });
    await page.route("**/img/collage/**", async (route) => {
      await late(PICTURE_MS);
      return route.fulfill({ contentType: "image/png", body: pngs[1]! }).catch(() => undefined);
    });
    await page.addInitScript(
      ({ entries }) => {
        for (const board of entries)
          localStorage.setItem("tyl:board:" + board.uid, JSON.stringify(board));
        const seen: Record<string, Seen> = {};
        const start: { at: number | null } = { at: null };
        Object.assign(window, { shelfSeen: seen, shelfStart: start });
        const of = (uid: string) =>
          (seen[uid] ??= { counts: [], shown: [], stripes: false, fallback: false });
        const look = () => {
          for (const tile of document.querySelectorAll<HTMLElement>("li[data-board]")) {
            const uid = tile.dataset.board!;
            start.at ??= performance.now();
            const art = tile.querySelector<HTMLElement>(".board-tile__main > .art");
            if (art === null) continue;
            const entry = of(uid);
            if (art.classList.contains("art--mosaic")) {
              const layout = `${art.getAttribute("data-slots")}/${art.getAttribute("data-count")}`;
              if (entry.counts.at(-1) !== layout) entry.counts.push(layout);
            }
            const shown = art.querySelectorAll(":scope > .art__cell.art__shown").length;
            if (art.classList.contains("art--mosaic") && entry.shown.at(-1) !== shown)
              entry.shown.push(shown);
            if (tile.querySelector(".art--stripes, .art--titled")) entry.stripes = true;
            if (art.querySelector(":scope > .art__fallback .art__shown")) entry.fallback = true;
          }
        };
        // Every change of a tile's layout, painted or not, and every frame.
        new MutationObserver(look).observe(document, {
          subtree: true,
          childList: true,
          attributes: true,
          attributeFilter: ["data-count", "data-slots", "class"],
        });
        const frame = () => {
          look();
          requestAnimationFrame(frame);
        };
        requestAnimationFrame(frame);
      },
      { entries: boards() },
    );
    await page.goto("/b");
    await expect(page.locator("li[data-board]").first()).toBeVisible();
    const since = () =>
      page.evaluate(() => {
        const at = (window as unknown as { shelfStart: { at: number | null } }).shelfStart.at;
        return at === null ? 0 : performance.now() - at;
      });
    const at = async (ms: number) => {
      const now = await since();
      if (now < ms) await page.waitForTimeout(ms - now);
    };
    await at(500);
    await snap("0.5s");
    await at(3_000);
    await snap("3s");
    await at(8_500);
    await snap("8.5s");
    // After 8 s: the late board shows its five in its six places, the sixth empty;
    // the slow one rests on a quiet surface, no shimmer and no stripes.
    const lateTile = page.locator(`li[data-board="${LATE}"] .board-tile__main > .art`);
    const slowTile = page.locator(`li[data-board="${SLOW}"] .board-tile__main > .art`);
    await expect(lateTile.locator(":scope > .art__cell.art__shown")).toHaveCount(5);
    await expect(lateTile.locator(":scope > .art__cell").nth(4)).not.toHaveClass(/art__shown/);
    await expect(lateTile).not.toHaveClass(/art--waiting/);
    await expect(slowTile).toHaveClass(/art--mosaic/);
    await expect(slowTile).not.toHaveClass(/art--waiting/);
    await expect(slowTile.locator(":scope > .art__cell.art__shown")).toHaveCount(0);
    await expect(page.locator(`li[data-board="${SLOW}"] .art--stripes`)).toHaveCount(0);
    const placesBefore = await lateTile.evaluate((tile) =>
      [...tile.querySelectorAll(":scope > .art__cell")].map((cell) => {
        const box = cell.getBoundingClientRect();
        return [box.x, box.y, box.width, box.height].map(Math.round).join(",");
      }),
    );
    held.resolve();
    // The late one comes into its own place, the others where they were.
    await expect(lateTile.locator(":scope > .art__cell.art__shown")).toHaveCount(6);
    await expect(slowTile.locator(":scope > .art__cell.art__shown")).toHaveCount(4);
    expect(
      await lateTile.evaluate((tile) =>
        [...tile.querySelectorAll(":scope > .art__cell")].map((cell) => {
          const box = cell.getBoundingClientRect();
          return [box.x, box.y, box.width, box.height].map(Math.round).join(",");
        }),
      ),
    ).toEqual(placesBefore);

    // Every board with pictures ends whole: its mosaic every cell, its cover, its collage.
    for (const [uid, count] of Object.entries(MOSAICS)) {
      const tile = page.locator(`li[data-board="${uid}"]`);
      await tile.scrollIntoViewIfNeeded();
      await expect(tile.locator(".board-tile__main > .art > .art__cell.art__shown")).toHaveCount(
        count,
        { timeout: 20_000 },
      );
    }
    await expect(
      page.locator(`li[data-board="${COVER}"] .board-tile__main > .art--cover > .art__shown img`),
    ).toHaveAttribute("src", pictureUrl(COVER, 9), { timeout: 20_000 });
    await expect(
      page.locator(
        `li[data-board="${COLLAGE}"] .board-tile__main > .art--collage > .art__shown img`,
      ),
    ).toHaveAttribute("src", /\/img\/collage\/coldList1\.webp/, { timeout: 20_000 });
    // A board with no pictures, and one whose pictures all failed: its tier colours.
    await expect(page.locator(`li[data-board="${BARE}"] .art--stripes`)).toHaveCount(1);
    await expect(page.locator(`li[data-board="${GONE}"] .art--stripes`)).toHaveCount(1, {
      timeout: 20_000,
    });
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(300);
    await snap("loaded");

    const seen = await tracked(page);
    await info.attach("seen", {
      body: JSON.stringify(seen, null, 1),
      contentType: "application/json",
    });
    for (const [uid, count] of [
      ...Object.entries(MOSAICS),
      [LATE, 6] as const,
      [SLOW, 4] as const,
    ]) {
      const tile = seen[uid]!;
      expect.soft(tile.stripes, `${uid}: tier stripes over a board with pictures`).toBe(false);
      // One layout from the first frame to the last: no 1, 2, 3, 2 × 2 on the way.
      expect
        .soft(new Set(tile.counts), `${uid}: its mosaic's layouts`)
        .toEqual(new Set([`${count}/${count}`]));
      // Its pictures show together: none, then all; the late board's five at 8 s,
      // then six. Past 8 s each late one comes into its place as it comes.
      if (uid === SLOW) expect.soft(tile.shown.at(-1), `${uid}: in the end`).toBe(count);
      else
        expect
          .soft(tile.shown, `${uid}: pictures shown one by one`)
          .toEqual(uid === LATE ? [0, 5, 6] : [0, count]);
    }
    for (const uid of [COVER, COLLAGE]) {
      expect
        .soft(seen[uid]!.stripes, `${uid}: tier stripes over a board with pictures`)
        .toBe(false);
    }
    // A cover or a collage a little slower than the tile's wait: its cards are
    // asked for meanwhile, but it comes first and is the first picture shown.
    for (const uid of [COVER, COLLAGE]) {
      expect.soft(seen[uid]!.fallback, `${uid}: its cards shown before it`).toBe(false);
    }
  });
}

// Community's tiles follow the same rules: a published list's cover or
// collage as one picture, a mosaic's pictures together in its final layout.
test("Community on a cold open: covers whole, mosaics in one layout with their pictures together", async ({
  page,
}, info) => {
  test.setTimeout(90_000);
  await page.setViewportSize(viewportFor(info));
  const pngs = await colouredPngs(page);
  await stubAll(page);
  await page.route("https://pics.test/**", async (route) => {
    const at = Number(/-(\d+)\.png/.exec(route.request().url())![1]);
    await late(PICTURE_MS + (at % 6) * STAGGER_MS);
    return route
      .fulfill({ contentType: "image/png", body: pngs[at % pngs.length]! })
      .catch(() => undefined);
  });
  const lists = Array.from({ length: 8 }, (_, n) => ({
    ...list,
    id: `cold${n}`,
    title: `Cold Community list ${n}`,
    coverImageUrl: n % 3 === 0 ? `https://pics.test/c${n}-${n}.png` : null,
    previewImages: Array.from(
      { length: 2 + (n % 5) },
      (__, at) => `https://pics.test/p${n}-${at}.png`,
    ),
  }));
  await page.route("**/lists?**", (route) => route.fulfill({ json: { lists, nextCursor: null } }));
  await page.addInitScript(() => {
    const layouts: Record<string, string[]> = {};
    const shown: Record<string, number[]> = {};
    Object.assign(window, { feedLayouts: layouts, feedShown: shown });
    const look = () => {
      document.querySelectorAll<HTMLElement>(".feed li[data-list]").forEach((card) => {
        const id = card.dataset.list!;
        const art = card.querySelector<HTMLElement>(".art--mosaic");
        if (art === null) return;
        const layout = `${art.dataset.slots}/${art.dataset.count}`;
        if ((layouts[id] ??= []).at(-1) !== layout) layouts[id].push(layout);
        const n = art.querySelectorAll(":scope > .art__cell.art__shown").length;
        if ((shown[id] ??= []).at(-1) !== n) shown[id].push(n);
      });
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
  await page.goto("/");
  const cards = page.locator(".home .feed li[data-list]");
  await expect(cards.first()).toBeVisible();
  await page.waitForTimeout(500);
  await shoot(page, info, "community-0.5s");
  await page.waitForTimeout(2_500);
  await shoot(page, info, "community-3s");
  await expect(page.locator(".home .feed .art__shown").first()).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(2_000);
  await shoot(page, info, "community-loaded");
  const { layouts, shown } = await page.evaluate(() => {
    const w = window as unknown as {
      feedLayouts: Record<string, string[]>;
      feedShown: Record<string, number[]>;
    };
    return { layouts: w.feedLayouts, shown: w.feedShown };
  });
  await info.attach("feed", {
    body: JSON.stringify({ layouts, shown }),
    contentType: "application/json",
  });
  expect(Object.keys(layouts).length).toBeGreaterThan(0);
  for (const [id, steps] of Object.entries(layouts)) {
    expect.soft(steps, `${id}: its mosaic's layouts`).toHaveLength(1);
    expect
      .soft(shown[id]!.filter((n) => n !== 0).length, `${id}: shown one by one`)
      .toBeLessThanOrEqual(1);
  }
  await expect(page.locator(".home .feed .art--stripes")).toHaveCount(0);
});

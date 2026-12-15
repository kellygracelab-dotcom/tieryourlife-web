import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { mockBackend } from "./fixtures";

/*
 * Danylo, 15.12: on a first open of Your lists the tiles showed rainbow tier
 * stripes, then their pictures one by one, the mosaic changing its layout with
 * each (1, 2, 3, 2 × 2, 5, 3 × 2). A tile now shimmers while its pictures come
 * and shows them whole, in their final layout; the stripes are only for a board
 * with no pictures or whose pictures all failed. Every request is stubbed, and
 * every picture takes over three seconds, longer than the tile's wait.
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
  const all = Object.entries(MOSAICS).map(([uid, count]) =>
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

async function shoot(page: Page, info: TestInfo, moment: string) {
  const body = await page.screenshot({ fullPage: true });
  await info.attach(moment, { body, contentType: "image/png" });
  const dir = process.env.TYL_SHELF_SHOTS;
  if (dir) {
    mkdirSync(dir, { recursive: true });
    const label = process.env.TYL_SHELF_SHOTS_LABEL ?? "shot";
    writeFileSync(join(dir, `${label}-${info.project.name}-${moment}.png`), body);
  }
}

test("Your lists on a cold open: tiles shimmer, then show their pictures whole, never stripes", async ({
  page,
}, info) => {
  test.setTimeout(90_000);
  const pngs = await colouredPngs(page);
  // Registered first, so asked last: whatever the page asks that nothing else answers.
  await page.route(
    (url) =>
      /^\/(lists|boards|api|img|og|3|adoptGuestCredits)(\/|$|\?)/.test(url.pathname) &&
      !url.pathname.startsWith("/src/"),
    (route) => route.fulfill({ status: 404, json: { code: "NOT_HERE" } }),
  );
  await mockBackend(page);
  const answered = new Set<string>();
  const late = (ms: number) => new Promise((done) => setTimeout(done, ms));
  await page.route("https://pics.test/**", async (route) => {
    const url = route.request().url();
    const [, board, at] = /pics\.test\/(.+)-(\d+)\.png/.exec(url)!;
    await late(PICTURE_MS + Number(at) * STAGGER_MS);
    answered.add(url);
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
          const count = art.getAttribute("data-count");
          if (count !== null && entry.counts.at(-1) !== count) entry.counts.push(count);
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
        attributeFilter: ["data-count", "class"],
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
  await shoot(page, info, "0.5s");
  await at(2_800);
  await shoot(page, info, "2.8s");
  await at(3_400);
  await shoot(page, info, "3.4s");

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
    page.locator(`li[data-board="${COLLAGE}"] .board-tile__main > .art--collage > .art__shown img`),
  ).toHaveAttribute("src", /\/img\/collage\/coldList1\.webp/, { timeout: 20_000 });
  // A board with no pictures, and one whose pictures all failed: its tier colours.
  await expect(page.locator(`li[data-board="${BARE}"] .art--stripes`)).toHaveCount(1);
  await expect(page.locator(`li[data-board="${GONE}"] .art--stripes`)).toHaveCount(1, {
    timeout: 20_000,
  });
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(300);
  await shoot(page, info, "loaded");

  const seen = await tracked(page);
  await info.attach("seen", {
    body: JSON.stringify(seen, null, 1),
    contentType: "application/json",
  });
  for (const [uid, count] of Object.entries(MOSAICS)) {
    const tile = seen[uid]!;
    expect.soft(tile.stripes, `${uid}: tier stripes over a board with pictures`).toBe(false);
    // One layout from the first frame to the last: no 1, 2, 3, 2 × 2 on the way.
    expect
      .soft(new Set(tile.counts), `${uid}: its mosaic's layouts`)
      .toEqual(new Set([String(count)]));
    // Its pictures show together: none, then all.
    expect
      .soft(
        tile.shown.filter((n) => n !== 0 && n !== count),
        `${uid}: pictures shown one by one`,
      )
      .toEqual([]);
  }
  for (const uid of [COVER, COLLAGE]) {
    expect.soft(seen[uid]!.stripes, `${uid}: tier stripes over a board with pictures`).toBe(false);
  }
  // A cover or a collage a little slower than the tile's wait: its cards are
  // asked for meanwhile, but it comes first and is the first picture shown.
  for (const uid of [COVER, COLLAGE]) {
    expect.soft(seen[uid]!.fallback, `${uid}: its cards shown before it`).toBe(false);
  }
});

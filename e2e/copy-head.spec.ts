import { expect, test, type Page } from "@playwright/test";
import { LIST_ID, list, mockBackend } from "./fixtures";
import { signIn } from "./signedIn";

/*
 * The head of a copy of somebody's list on a narrow screen: its Share had no
 * place of its own in the head's grid, fell into the stretching column beside
 * Back and became an oval across the head (Danylo, 26.12.2026).
 */

const tierOf = (at: number) => ({
  uid: `t${at}`,
  label: list.tiers[at]!.label,
  caption: null,
  isPool: false,
  position: at,
  colorLight: list.tiers[at]!.colorLight,
  colorDark: list.tiers[at]!.colorDark,
});
const copy = {
  uid: "copy1",
  title: "Every A24 film, ranked",
  editedAt: 3_000_000,
  takenFrom: LIST_ID,
  origin: { listId: LIST_ID, version: list.updatedAt },
  tiers: [tierOf(0), tierOf(1), { uid: "pool", label: "Pool", isPool: true, position: 9 }],
  items: list.items.map((item, at) => ({
    uid: `c${at}`,
    title: item.title,
    imageUrl: null,
    deletedAt: null,
    sourceIndex: at,
    tierUid: "t0",
    position: at,
  })),
};

/** As if it had been sent to Rankings at `sentAt`, which only the device keeps. */
async function sent(page: Page, sentAt: number): Promise<void> {
  const kept = await page.evaluate(
    ({ list, sentAt }) => {
      const keys = Object.keys(localStorage).filter((key) => {
        try {
          return (JSON.parse(localStorage.getItem(key)!) as { uid?: string }).uid === "copy1";
        } catch {
          return false;
        }
      });
      for (const key of keys) {
        const board = JSON.parse(localStorage.getItem(key)!) as { editedAt: number };
        localStorage.setItem(
          key,
          JSON.stringify({
            ...board,
            rankingOf: list,
            rankingChoice: "ranking",
            publishedEditedAt: board.editedAt + sentAt,
          }),
        );
      }
      return keys.length;
    },
    { list: LIST_ID, sentAt },
  );
  expect(kept).toBe(1);
  await page.reload();
}

const WIDE = [600, 700, 840, 1024, 1280, 1366];

/** The rows a head wider than a phone's takes, and how far short of its end the worst of them stops. */
const wideHead = (page: Page) =>
  page.locator(".list-head").evaluate((head) => {
    const style = getComputedStyle(head);
    const rtl = style.direction === "rtl";
    const box = head.getBoundingClientRect();
    const rows: { top: number; bottom: number; gap: number }[] = [];
    const parts = head.querySelectorAll<HTMLElement>(
      ".list-head__back, .list-head__text, .list-head__tools > *, .ranking__bar--head > *",
    );
    for (const part of parts) {
      const { left, right, top, bottom, width } = part.getBoundingClientRect();
      if (width < 2) continue;
      const gap = rtl
        ? left - box.left - parseFloat(style.paddingLeft)
        : box.right - parseFloat(style.paddingRight) - right;
      const middle = (top + bottom) / 2;
      const row = rows.find((one) => middle > one.top && middle < one.bottom);
      if (row === undefined) rows.push({ top, bottom, gap });
      else row.gap = Math.min(row.gap, gap);
    }
    const share = head.querySelector<HTMLElement>(".share-button");
    return {
      rows: rows.length,
      end: Math.max(...rows.map((row) => row.gap)),
      over: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      share: [share?.offsetWidth ?? 0, share?.offsetHeight ?? 0],
    };
  });

for (const locale of ["en", "uk", "fr", "de", "ar"] as const) {
  test(`a copy's head is Back, Share, Play and ⋮, with Update when there is one: ${locale}`, async ({
    page,
  }, info) => {
    // Three states, each its own load.
    test.slow();
    const account = await signIn(page);
    account.boards.set(copy.uid, {
      uid: copy.uid,
      revision: 1,
      title: copy.title,
      deleted: false,
      body: copy,
    });
    await page.route(`**/lists/${LIST_ID}`, (route) => route.fulfill({ json: list }));
    await page.addInitScript((locale) => {
      localStorage.setItem("tyl:locale", locale);
      localStorage.setItem("tyl.tips", '{"off":true,"seen":[]}');
    }, locale);
    await page.goto(`/b/${copy.uid}`);
    const tools = page.locator(".board-page .list-head__tools");
    const publish = tools.locator("> .publish-button");
    const shots = process.env.E2E_SHOTS_DIR;
    /** Where everything stands, as if the page read left to right. */
    const look = () =>
      tools.evaluate((tools) => {
        const room = document.documentElement.clientWidth;
        const rtl = getComputedStyle(tools).direction === "rtl";
        const box = (one: Element) => {
          const { left, right, top, width, height } = one.getBoundingClientRect();
          return rtl
            ? { left: room - right, right: room - left, top, width, height }
            : { left, right, top, width, height };
        };
        const of = (what: string) => box(tools.querySelector(`:scope > ${what}`)!);
        const publish = tools.querySelector<HTMLElement>(":scope > .publish-button");
        const share = tools.querySelector(":scope > .share-button")!;
        return {
          back: box(document.querySelector(".board-page .list-head__back")!),
          title: box(document.querySelector(".board-page .list-head__title")!),
          head: box(document.querySelector(".board-page .list-head")!),
          lines: [
            ...document.querySelectorAll<HTMLElement>(
              ".board-page .list-head__text > *, .board-page .list-head .ranking__progress",
            ),
          ]
            .filter((line) => line.offsetWidth > 0)
            .map(box),
          publish: publish === null || publish.offsetWidth === 0 ? null : box(publish),
          icon: publish?.querySelector<HTMLElement>(".btn__icon")?.offsetWidth ?? 0,
          share: box(share),
          play: of(".play-button"),
          more: of(".menu:last-child"),
          round: getComputedStyle(share).borderRadius,
          room,
          over: document.documentElement.scrollWidth - room,
        };
      });
    for (const state of ["rank", "update", "shown"] as const) {
      if (state !== "rank") await sent(page, state === "update" ? -1 : 0);
      await expect(tools.locator("> .share-button")).toBeVisible({ timeout: 20_000 });
      await expect(publish).toHaveCount(state === "shown" ? 0 : 1);
      for (const width of [320, 360, 390, 412, 536, 599]) {
        await page.setViewportSize({ width, height: 340 });
        for (const scrolled of [false, true]) {
          await page.evaluate((to) => window.scrollTo(0, to), scrolled ? 400 : 0);
          await expect(page.locator(".list-head--tight")).toHaveCount(scrolled ? 1 : 0);
          const seen = await look();
          const at = `${state} at ${width}${scrolled ? ", scrolled" : ""}`;
          for (const [one, name] of [
            [seen.back, "back"],
            [seen.share, "share"],
            [seen.more, "more"],
          ] as const) {
            expect(one.width, `${name}, ${at}`).toBeCloseTo(48, 0);
            expect(one.height, `${name}, ${at}`).toBeCloseTo(48, 0);
          }
          expect(seen.round, at).toBe("50%");
          expect(seen.play.height, at).toBeCloseTo(48, 0);
          expect(seen.share.top, at).toBeCloseTo(seen.play.top, 0);
          expect(seen.back.left, at).toBeCloseTo(4, 0);
          expect(seen.more.right, at).toBeCloseTo(seen.room - 4, 0);
          expect(seen.play.left - seen.share.right, at).toBeCloseTo(8, 0);
          expect(seen.more.left - seen.play.right, at).toBeCloseTo(4, 0);
          // Show in Rankings is in ⋮; Update stays in the row, and gives way by its word.
          if (state === "update") {
            expect(seen.publish, at).not.toBeNull();
            expect(seen.share.left - seen.publish!.right, at).toBeCloseTo(8, 0);
            expect(seen.publish!.height, at).toBeCloseTo(48, 0);
            expect(seen.publish!.left - seen.back.right, at).toBeGreaterThanOrEqual(3.5);
            expect(seen.icon > 0, at).toBe(width >= 412);
          } else expect(seen.publish, at).toBeNull();
          if (scrolled) {
            const next = seen.publish ?? seen.share;
            expect(seen.title.left, at).toBeGreaterThanOrEqual(seen.back.right);
            // One row, with nothing of it under the buttons.
            for (const line of [seen.title, ...seen.lines])
              expect(line.right, at).toBeLessThanOrEqual(next.left + 0.5);
            expect(seen.head.height, at).toBeLessThanOrEqual(66);
            if (width >= 360)
              for (const line of [seen.title, ...seen.lines])
                expect(line.width, at).toBeGreaterThanOrEqual(line === seen.title ? 27 : 15);
          }
          expect(seen.over, at).toBe(0);
          if (shots && [360, 390, 536].includes(width))
            await page.screenshot({
              path: `${shots}/copy-head-${info.project.name}-${locale}-${state}-${width}${scrolled ? "-scrolled" : ""}.png`,
              clip: { x: 0, y: 0, width, height: 220 },
            });
        }
        await page.evaluate(() => window.scrollTo(0, 0));
      }
      // Wider: one row from 840 px, and whatever breaks ends where the head does.
      for (const width of WIDE) {
        await page.setViewportSize({ width, height: 700 });
        const at = `${state} at ${width}`;
        // Up to 1365 Show in Rankings is in ⋮ and Share is its circle; then both are words.
        const narrow = width < 1366;
        // The page lays itself out anew a moment after the window's size changes.
        await expect(async () => {
          const { rows, end, over, share } = await wideHead(page);
          expect(end, at).toBeLessThanOrEqual(1);
          if (width >= 840) expect(rows, at).toBe(1);
          expect(over, at).toBe(0);
          if (narrow) expect(share, at).toEqual([40, 40]);
          else expect(share[0], at).toBeGreaterThan(60);
        }).toPass({ timeout: 5_000 });
        if (state === "update") await expect(publish, at).toBeVisible();
        else if (state === "rank") await expect(publish, at).toBeVisible({ visible: !narrow });
        if (shots)
          await page.screenshot({
            path: `${shots}/copy-wide-${info.project.name}-${locale}-${state}-${width}.png`,
            clip: { x: 0, y: 0, width, height: 260 },
          });
      }
      if (state !== "rank") continue;
      // ⋮'s first item does what the button does from 1366 px on.
      const first = tools.locator("> .menu:last-child li").first();
      for (const width of [599, 1024]) {
        await page.setViewportSize({ width, height: 700 });
        await tools.locator("> .menu:last-child > summary").click();
        await expect(first.locator(".view-menu__icon")).toHaveText("leaderboard");
        if (shots)
          await page.screenshot({
            path: `${shots}/copy-menu-${info.project.name}-${locale}-${width}.png`,
          });
        await first.getByRole("button").click();
        await expect(page.getByRole("dialog")).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(page.getByRole("dialog")).toHaveCount(0);
      }
    }
  });
}

/*
 * The same in the heads that keep all their words: one's own list, before it
 * is out and with something to send, and somebody's list. A button with no
 * room in the first row stood alone at the other end of the second.
 */
for (const locale of ["en", "uk", "de"] as const) {
  test(`a wide head's buttons keep to its end on every row: ${locale}`, async ({ page }, info) => {
    test.slow();
    await mockBackend(page);
    await page.route(`**/lists/${LIST_ID}`, (route) => route.fulfill({ json: list }));
    const own = { ...copy, takenFrom: null, origin: undefined, deletedAt: null };
    const out = { ...own, uid: "out", publishedId: "pub1", publishedEditedAt: 2_000_000 };
    await page.addInitScript(
      ({ locale, boards }) => {
        localStorage.setItem("tyl:locale", locale);
        localStorage.setItem("tyl.tips", '{"off":true,"seen":[]}');
        for (const board of boards)
          localStorage.setItem(`tyl:board:${board.uid}`, JSON.stringify(board));
      },
      { locale, boards: [{ ...own, uid: "own" }, out] },
    );
    for (const path of ["/b/own", "/b/out", `/l/${LIST_ID}`]) {
      await page.setViewportSize({ width: 1366, height: 700 });
      await page.goto(path);
      await expect(page.locator(".list-head .play-button")).toBeVisible({ timeout: 20_000 });
      for (const width of WIDE) {
        await page.setViewportSize({ width, height: 700 });
        const at = `${path} at ${width}`;
        await expect(async () => {
          const { end, over } = await wideHead(page);
          expect(end, at).toBeLessThanOrEqual(1);
          expect(over, at).toBe(0);
        }).toPass({ timeout: 5_000 });
        const shots = process.env.E2E_SHOTS_DIR;
        if (shots && info.project.name === "desktop")
          await page.screenshot({
            path: `${shots}/wide${path.replaceAll("/", "-")}-${locale}-${width}.png`,
            clip: { x: 0, y: 0, width, height: 260 },
          });
      }
    }
  });
}

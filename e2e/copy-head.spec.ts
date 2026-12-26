import { expect, test, type Page } from "@playwright/test";
import { LIST_ID, list } from "./fixtures";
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

for (const locale of ["en", "uk", "fr", "de"] as const) {
  test(`a copy's Share is a round button beside Play: ${locale}`, async ({ page }, info) => {
    test.skip(info.project.name === "desktop" && locale === "uk", "one engine is enough for it");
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
    const words = new Set<string>();
    for (const state of ["rank", "update", "shown"] as const) {
      if (state !== "rank") await sent(page, state === "update" ? -1 : 0);
      await expect(tools.locator("> .share-button")).toBeVisible({ timeout: 20_000 });
      // In Rankings as it stands, there is nothing to send and no button for it.
      await expect(publish).toHaveCount(state === "shown" ? 0 : 1);
      if (state !== "shown") words.add((await publish.textContent()) ?? "");
      for (const width of [320, 360, 390, 430, 536, 599]) {
        await page.setViewportSize({ width, height: 700 });
        const seen = await tools.evaluate((tools) => {
          const box = (one: Element) => {
            const { left, right, top, width, height } = one.getBoundingClientRect();
            return { left, right, top, width, height };
          };
          const of = (what: string) => box(tools.querySelector(`:scope > ${what}`)!);
          const publish = tools.querySelector(":scope > .publish-button");
          return {
            back: box(document.querySelector(".board-page .list-head__back")!),
            publish: publish === null ? null : box(publish),
            share: of(".share-button"),
            play: of(".play-button"),
            more: of(".menu:last-child"),
            round: getComputedStyle(tools.querySelector(":scope > .share-button")!).borderRadius,
            over: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          };
        });
        const at = `${state} at ${width}`;
        expect(seen.share.width, at).toBeCloseTo(48, 0);
        expect(seen.share.height, at).toBeCloseTo(48, 0);
        expect(seen.round, at).toBe("50%");
        expect(seen.share.top, at).toBeCloseTo(seen.play.top, 0);
        // One gap between all of them, and what is free stands at the start.
        if (seen.publish !== null) {
          expect(seen.share.left - seen.publish.right, at).toBeCloseTo(4, 0);
          // However many lines its word takes, the row is as high as its round button.
          expect(seen.publish.height, at).toBeCloseTo(48, 0);
        }
        expect(seen.play.left - seen.share.right, at).toBeCloseTo(4, 0);
        expect(seen.more.left - seen.play.right, at).toBeCloseTo(4, 0);
        expect((seen.publish ?? seen.share).left - seen.back.right, at).toBeGreaterThanOrEqual(3.5);
        expect(seen.more.right, at).toBeGreaterThan(width - 20);
        expect(seen.over, at).toBe(0);
        const shots = process.env.E2E_SHOTS_DIR;
        if (shots && (width === 320 || width === 390 || width === 536))
          await page.screenshot({
            path: `${shots}/copy-head-${info.project.name}-${locale}-${state}-${width}.png`,
            clip: { x: 0, y: 0, width, height: 220 },
          });
      }
    }
    // Two words, and not one of them measured twice.
    expect(words.size).toBe(2);
  });
}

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

const WIDE = [600, 700, 840, 1023, 1024, 1199, 1200, 1280, 1366];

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

/** What a list of one's own shows in its head from 600 px on (the Designer, 27.12.2026). */
async function expectHead(page: Page, width: number, at: string, shares = true): Promise<boolean> {
  const head = page.locator(".list-head");
  const narrow = width < 1366;
  // The page lays itself out anew a moment after the window's size changes.
  await expect(async () => {
    const { rows, end, over, share } = await wideHead(page);
    expect(end, at).toBeLessThanOrEqual(1);
    if (width >= 840) expect(rows, at).toBe(1);
    expect(over, at).toBe(0);
    if (shares && narrow) expect(share, at).toEqual([40, 40]);
    if (shares && !narrow) expect(share[0], at).toBeGreaterThan(60);
  }).toPass({ timeout: 5_000 });
  await expect(head.locator(".view-button"), at).toBeVisible({
    visible: width < 840 || width >= 1200,
  });
  // Undo's word is a pixel for a screen reader where the arrow stands alone, with a hint.
  if (width >= 840) {
    const undo = head.locator(".ranking__undo");
    const word = await undo.locator("> span:not(.btn__icon)").boundingBox();
    expect(word!.width > 2, at).toBe(width >= 1024);
    await expect(undo, at).toHaveAttribute("title", /\S/);
    // So is the count's sentence beside its numbers.
    const count = head.locator(".ranking__count");
    if ((await count.count()) > 0) {
      expect((await count.boundingBox())!.width > 2, at).toBe(width >= 1024);
      await expect(head.locator(".ranking__count-short"), at).toBeVisible({
        visible: width < 1024,
      });
    }
  }
  return narrow;
}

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
          // The letter of the tier read under the head comes a moment after it, and takes room (CI, 27.12.2026).
          if (scrolled) await page.waitForTimeout(200);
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
      for (const width of info.project.use.hasTouch ? [840, 1024] : WIDE) {
        await page.setViewportSize({ width, height: 700 });
        const at = `${state} at ${width}`;
        const narrow = await expectHead(page, width, at);
        if (state === "update") await expect(publish, at).toBeVisible();
        else if (state === "rank") await expect(publish, at).toBeVisible({ visible: !narrow });
        if (shots)
          await page.screenshot({
            path: `${shots}/copy-wide-${info.project.name}-${locale}-${state}-${width}.png`,
            clip: { x: 0, y: 0, width, height: 260 },
          });
      }
      if (state !== "rank") continue;
      // Show in Rankings does what the button does from 1366 px on: ⋮'s first item, and on a
      // phone a row of the Share window (Designer, 01.01.2027).
      await page.setViewportSize({ width: 599, height: 700 });
      await tools.locator("> .share-button").click();
      await page
        .locator(".share-window__row")
        .filter({ has: page.locator(".ms", { hasText: "leaderboard" }) })
        .click();
      await expect(page.locator(".share-window")).toHaveCount(0);
      await expect(page.getByRole("dialog")).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog")).toHaveCount(0);
      const first = tools.locator("> .menu:last-child li").first();
      for (const width of [600, 1024]) {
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
        await tools.locator("> .share-button").click();
        await expect(page.getByRole("dialog")).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(page.getByRole("dialog")).toHaveCount(0);
      }
    }
  });
}

/*
 * One's own list, before it is out and with something to send: the same head,
 * whose Publish and Update keep their words.
 */
for (const locale of ["ru", "uk", "pl", "es", "fr", "de", "ar"] as const) {
  test(`one's own list has its head in one row from 840 px: ${locale}`, async ({ page }, info) => {
    test.skip(info.project.use.hasTouch === true, "a wide window's head");
    test.setTimeout(180_000);
    // WebKit takes four times as long: the widths where the head changes there, in three languages.
    const safari = info.project.name === "safari";
    test.skip(safari && !["ru", "de", "ar"].includes(locale), "its words are measured in Chromium");
    await mockBackend(page);
    await page.route(`**/lists/${LIST_ID}`, (route) => route.fulfill({ json: list }));
    const own = {
      ...copy,
      uid: "own",
      takenFrom: null,
      origin: undefined,
      // Tall enough for the page to scroll.
      items: Array.from({ length: 240 }, (_, at) => ({
        ...copy.items[0]!,
        uid: `c${at}`,
        title: `Film ${at}`,
        sourceIndex: null,
        tierUid: `t${at % 2}`,
        position: at,
      })),
    };
    const out = { ...own, uid: "out", publishedId: "pub1", publishedEditedAt: 2_000_000 };
    // The same length, a copy's; and with cards still to place, whose way down is in the count's place.
    const taken = { ...own, uid: "taken", takenFrom: LIST_ID, origin: copy.origin };
    const left = {
      ...out,
      uid: "left",
      items: own.items.map((item, at) => (at < 128 ? { ...item, tierUid: "pool" } : item)),
    };
    await page.addInitScript(
      ({ locale, boards }) => {
        localStorage.setItem("tyl:locale", locale);
        localStorage.setItem("tyl.tips", '{"off":true,"seen":[]}');
        for (const board of boards)
          localStorage.setItem(`tyl:board:${board.uid}`, JSON.stringify(board));
        // No sheet of the system's: Share answers with the page's own card.
        Object.defineProperty(navigator, "share", { value: undefined, configurable: true });
      },
      { locale, boards: [own, out, taken, left] },
    );
    const shots = process.env.E2E_SHOTS_DIR;
    for (const uid of ["own", "out", "taken", "left"]) {
      await page.setViewportSize({ width: 1366, height: 700 });
      await page.goto(`/b/${uid}`);
      const tools = page.locator(".list-head__tools");
      await expect(tools.locator(".play-button")).toBeVisible({ timeout: 20_000 });
      for (const width of safari ? [840, 1024, 1200] : WIDE) {
        const at = `${uid} at ${width}`;
        await page.evaluate(() => scrollTo(0, 0));
        await page.setViewportSize({ width, height: 700 });
        await expectHead(page, width, at, uid !== "own");
        const publish = tools.locator("> .publish-button");
        if (uid !== "taken") {
          await expect(publish, at).toBeVisible();
          expect((await publish.boundingBox())!.width, at).toBeGreaterThan(70);
        }
        const shoot = async (name: string) => {
          if (shots && info.project.name === "desktop")
            await page.screenshot({
              path: `${shots}/wide-${uid}-${locale}-${width}${name}.png`,
              clip: { x: 0, y: 0, width, height: 260 },
            });
        };
        await shoot("");
        if (width < 840 || width > 1280) continue;
        // Too low a window for the tray to keep to its foot: scrolled, + Add is in the head as well.
        await page.setViewportSize({ width, height: 500 });
        const add = page.locator(".list-head .ranking__add");
        // Again until the page is laid out for the new height: one scroll may come before it.
        await expect(async () => {
          await page.evaluate(() => scrollTo(0, 500));
          await expect(add, at).toBeVisible({ timeout: 500 });
        }).toPass({ timeout: 8_000 });
        await expectHead(page, width, `${at}, with + Add`, uid !== "own");
        expect(Math.round((await add.boundingBox())!.width), at).toBe(36);
        await expect(add, at).toHaveAttribute("title", /\S/);
        await shoot("-add");
        await page.setViewportSize({ width, height: 700 });
        await expect(add, at).toHaveCount(0);
        if (![840, 1024, 1199].includes(width)) continue;
        await page.evaluate(() => scrollTo(0, 400));
        await expect.poll(() => page.evaluate(() => scrollY), at).toBeGreaterThan(300);
        await expectHead(page, width, `${at}, scrolled`, uid !== "own");
        await shoot("-scrolled");
        // The view is in ⋮ there, with its three choices.
        await tools.locator("> .menu:last-child > summary").click();
        await expect(
          tools.locator("> .menu:last-child .view-menu__phone .view-menu__item"),
        ).toHaveCount(
          await tools
            .locator("> .menu:last-child .view-menu__phone .view-menu__item:visible")
            .count(),
        );
        await expect(
          tools.locator("> .menu:last-child .view-menu__phone .view-menu__item").first(),
        ).toBeVisible();
        await page.keyboard.press("Escape");
        if (uid === "own") continue;
        await tools.locator(".share-button").click();
        const card = page.getByRole("dialog");
        await expect(card, at).toBeVisible();
        const box = (await card.boundingBox())!;
        expect(box.x, at).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width, at).toBeLessThanOrEqual(width);
        expect(box.y, at).toBeGreaterThanOrEqual(0);
        await shoot("-share");
        await page.keyboard.press("Escape");
        await expect(card, at).toHaveCount(0);
      }
    }
  });
}

/*
 * Somebody's list from 840 px on is one row in every language, however long
 * its count (the Designer, 27.12.2026): from 840 to 1199 Start from scratch
 * is in ⋮ alone, and up to 1023 Undo is its arrow.
 */
const PLACED = 265;
const long = {
  ...list,
  itemCount: PLACED,
  items: Array.from({ length: PLACED }, (_, at) => ({
    title: `Card ${at + 1}`,
    imageUrl: null,
    tierIndex: at % 2,
  })),
};
for (const locale of ["uk", "de", "ru", "fr", "ar"] as const) {
  test(`a list's head is one row to its end, before the first move, after it and with + Add: ${locale}`, async ({
    page,
  }, info) => {
    test.skip(info.project.use.hasTouch === true, "a wide window's head");
    test.setTimeout(60_000);
    await mockBackend(page);
    await page.route(`**/lists/${LIST_ID}`, (route) => route.fulfill({ json: long }));
    await page.addInitScript((locale) => {
      localStorage.setItem("tyl:locale", locale);
      localStorage.setItem("tyl.tips", '{"off":true,"seen":[]}');
    }, locale);
    await page.setViewportSize({ width: 1366, height: 700 });
    await page.goto(`/l/${LIST_ID}`);
    const head = page.locator(".list-head");
    await expect(head.locator(".play-button")).toBeVisible({ timeout: 20_000 });
    // "low": a low window read past the pool, so the row has + Add as well.
    for (const state of ["before", "after", "low"] as const) {
      if (state === "after") {
        await page.getByRole("button", { name: "Card 1", exact: true }).click();
        await page.keyboard.press("2");
        await expect(head.locator(".ranking__undo")).toBeVisible();
      }
      for (const width of [840, 1023, 1024, 1199, 1200, 1280]) {
        await page.setViewportSize({ width, height: state === "low" ? 400 : 700 });
        const at = `${state} at ${width}`;
        if (state === "low") {
          await page.evaluate(() => window.scrollTo(0, 1500));
          await expect(head.locator(".ranking__add"), at).toBeVisible();
          await expect(head.locator(".ranking__add"), at).toHaveAttribute("title", /\S/);
        }
        await expect(async () => {
          const { rows, end, over } = await wideHead(page);
          expect(rows, at).toBe(1);
          expect(end, at).toBeLessThanOrEqual(1);
          expect(over, at).toBe(0);
        }).toPass({ timeout: 5_000 });
        const numbers = head.locator(".ranking__count-short");
        // In the browser's own digits: Safari writes an Arabic page's as ٢٦٥, Chrome as 265.
        const n = await page.evaluate(
          (placed) => new Intl.NumberFormat(document.documentElement.lang).format(placed),
          PLACED,
        );
        await expect(numbers, at).toHaveText(`${n}/${n}`);
        await expect(numbers, at).toBeVisible({ visible: width < 1200 });
        if (state === "before")
          await expect(head.locator(".ranking__stand-in"), at).toBeVisible({
            visible: width >= 1200,
          });
        else {
          const word = await head.locator(".ranking__undo > span:not(.btn__icon)").boundingBox();
          expect(word!.width > 2, at).toBe(width >= 1024);
        }
        const shots = process.env.E2E_SHOTS_DIR;
        if (shots && info.project.name === "desktop")
          await page.screenshot({
            path: `${shots}/l-${state}-${locale}-${width}.png`,
            clip: { x: 0, y: 0, width, height: 260 },
          });
      }
      await page.setViewportSize({ width: 1366, height: 700 });
    }
  });
}

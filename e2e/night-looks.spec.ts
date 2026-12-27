import { expect, test, type Page } from "@playwright/test";
import { CODE, list, LIST_ID, mockBackend } from "./fixtures";
import { shot } from "./signedIn";

/*
 * What the Designer decided on the night of 27.12.2026 (D16 to D25), each at
 * the sizes and in the languages it was drawn for.
 */

const box = async (page: Page, selector: string) => {
  const found = await page.locator(selector).first().boundingBox();
  expect(found, selector).not.toBeNull();
  return found!;
};
const middle = (one: { y: number; height: number }) => one.y + one.height / 2;

const expectNoOverflow = (page: Page, at: string) =>
  expect
    .poll(
      () =>
        page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        ),
      { message: at },
    )
    .toBe(0);

/** How much of the deck field's own words its end cuts off; less than 0 when they have room left. */
const fieldCut = (page: Page) =>
  page.locator("#card-input").evaluate((input: HTMLInputElement) => {
    const look = getComputedStyle(input);
    const pen = document.createElement("canvas").getContext("2d")!;
    pen.font = look.font;
    const room = input.clientWidth - parseFloat(look.paddingLeft) - parseFloat(look.paddingRight);
    return pen.measureText(input.placeholder).width - room;
  });

async function mocked(page: Page) {
  await mockBackend(page);
  await page.route("**/lists/stats", (route) => route.fulfill({ status: 204 }));
}

test.skip(({ isMobile }) => isMobile, "Each size is set here, once.");

for (const locale of ["uk-UA", "ru-RU", "de-DE", "fr-FR", "ar"]) {
  test.describe(locale, () => {
    test.use({ locale });
    const rtl = locale === "ar";

    test("Save stands beside Play on somebody's list from 600 up", async ({ page }) => {
      await mocked(page);
      await page.goto(`/l/${LIST_ID}`);
      await expect(page.locator(".list-head .play-button")).toBeVisible();
      for (const width of [600, 640, 699, 700, 768, 839]) {
        await page.setViewportSize({ width, height: 800 });
        await expect(page.locator(".list-head__save"), `${width}`).toBeVisible();
        const title = await box(page, ".list-head__title");
        const play = await box(page, ".list-head .play-button");
        const save = await box(page, ".list-head__save");
        const more = await box(page, ".list-head__tools > .menu");
        expect(Math.abs(middle(play) - middle(save)), `${width}`).toBeLessThan(3);
        if (width < 700) {
          expect(play.y, `${width}`).toBeGreaterThanOrEqual(title.y + title.height);
          // From the start of the line, as the title is.
          if (rtl) expect(Math.abs(play.x + play.width - title.x - title.width)).toBeLessThan(2);
          else expect(Math.abs(play.x - title.x)).toBeLessThan(2);
        } else {
          expect(Math.abs(middle(save) - middle(more)), `${width}`).toBeLessThan(3);
          expect(save.y, `${width}`).toBeLessThan(title.y + title.height + 20);
        }
        await expectNoOverflow(page, `${width}`);
        if (width === 640 || width === 768) await shot(page, `D16-${locale}-${width}`);
      }
    });

    test("the Share window fits, its main button on one line", async ({ page }) => {
      await mocked(page);
      await page.goto(`/l/${LIST_ID}`);
      await page.getByRole("button", { name: "The Witch", exact: true }).first().click();
      await page.keyboard.press("1");
      for (const [width, height] of [
        [320, 640],
        [390, 844],
        [844, 390],
        [1366, 768],
      ] as const) {
        const at = `${width}x${height}`;
        await page.setViewportSize({ width, height });
        await page.locator("[data-share]:visible").first().click();
        const window = page.locator(".share-ranking");
        await expect(window).toBeVisible();
        await expect(page.locator(".share-ranking__frame")).toBeVisible();
        // Come to rest, whatever the browser says of its animations.
        await expect(async () => {
          const before = await box(page, ".share-ranking__main");
          await page.waitForTimeout(80);
          expect(await box(page, ".share-ranking__main")).toEqual(before);
        }).toPass({ timeout: 5_000 });
        const main = await box(page, ".share-ranking__main");
        const frame = await box(page, ".share-ranking__frame");
        const image = await box(page, ".share-ranking__image");
        // A browser that copies no pictures has the one button.
        const copies = (await page.locator(".share-ranking__copy").count()) > 0;
        const last = copies ? await box(page, ".share-ranking__copy") : image;
        await shot(page, `D18-${locale}-${at}`);
        expect(main.height, at).toBeLessThanOrEqual(50);
        if (copies) expect(last.y, at).toBeGreaterThanOrEqual(image.y + image.height);
        if (width < 600) {
          expect(main.width, at).toBeGreaterThan(width - 60);
          expect([frame.width, frame.height]).toEqual([120, 150]);
          expect(frame.y, at).toBeGreaterThanOrEqual(main.y + main.height);
          const buttons = (image.y + last.y + last.height) / 2;
          expect(Math.abs(buttons - middle(frame)), at).toBeLessThan(3);
          expect(image.height, at).toBeGreaterThanOrEqual(48);
        } else {
          expect([frame.width, frame.height]).toEqual([140, 175]);
        }
        const hidden = await window.evaluate(
          (element) => element.scrollHeight - element.clientHeight,
        );
        expect(hidden, at).toBeLessThanOrEqual(0);
        await expectNoOverflow(page, at);
        await page.keyboard.press("Escape");
        await expect(window).toHaveCount(0);
      }
    });

    test("the version tabs say their words whole at 320", async ({ page }) => {
      await mocked(page);
      await page.setViewportSize({ width: 320, height: 640 });
      await page.goto(`/l/${LIST_ID}`);
      await page.getByRole("button", { name: "The Witch", exact: true }).first().click();
      await page.keyboard.press("1");
      const tabs = page.locator(".version-tabs__tab");
      await expect(tabs).toHaveCount(2);
      await shot(page, `D24-${locale}`);
      const [first, second] = [
        (await tabs.nth(0).boundingBox())!,
        (await tabs.nth(1).boundingBox())!,
      ];
      const gap = rtl ? first.x - second.x - second.width : second.x - first.x - first.width;
      expect(Math.abs(gap - 16)).toBeLessThan(1);
      await expectNoOverflow(page, "320");
    });

    test("no line of a list's head begins with a dot", async ({ page }) => {
      await mocked(page);
      await page.route(`**/lists/${LIST_ID}`, (route) =>
        route.fulfill({ json: { ...list, itemCount: 1234 } }),
      );
      await page.goto(`/l/${LIST_ID}`);
      for (const width of [320, 390, 640, 1024]) {
        await page.setViewportSize({ width, height: 700 });
        const seen = await page.locator(".list-head__pieces").evaluate((row) => {
          const { left, right } = row.getBoundingClientRect();
          const rightToLeft = getComputedStyle(row).direction === "rtl";
          const cut = rightToLeft ? right - 14 : left + 14;
          return [...row.querySelectorAll(".list-head__piece")].map((piece, at, all) => {
            const own = piece.getBoundingClientRect();
            const starts = rightToLeft ? own.right >= right - 1 : own.left <= left + 1;
            const before = all[at - 1]?.getBoundingClientRect();
            const alone = before === undefined || own.top >= before.bottom - 1;
            return {
              starts,
              alone,
              words: rightToLeft ? own.right - 14 <= cut + 1 : own.left + 14 >= cut - 1,
            };
          });
        });
        expect(seen.length).toBeGreaterThan(1);
        for (const one of seen) {
          expect(one.starts, `${width}`).toBe(one.alone);
          expect(one.words, `${width}`).toBe(true);
        }
        await expectNoOverflow(page, `${width}`);
      }
    });

    test("a long author's name does not widen a ranking's page", async ({ page }) => {
      await mocked(page);
      const name = "Oleksandra Kostiantynivna-Bila";
      await page.route(`**/api/rank/${CODE}`, (route) =>
        route.fulfill({
          json: {
            ...{ code: CODE, listId: LIST_ID, listAvailable: true, createdAt: 0 },
            ...{ rows: [[0], [1]], snapshot: { ...list, authorName: name }, yours: false },
          },
        }),
      );
      await page.goto(`/r/${CODE}`);
      const chips = page.locator(".list-page__views .chip");
      await expect(chips).toHaveCount(2);
      for (const width of [320, 360, 390, 1366]) {
        await page.setViewportSize({ width, height: 700 });
        await expect(chips.nth(1), `${width}`).toContainText(name);
        await expectNoOverflow(page, `${width}`);
        // The visitor's words are whole; only the name is cut.
        const cut = await chips
          .nth(0)
          .locator("span")
          .evaluate((words) => words.scrollWidth - words.clientWidth);
        expect(cut, `${width}`).toBeLessThanOrEqual(0);
        const { x, width: wide } = (await chips.nth(1).boundingBox())!;
        expect(x, `${width}`).toBeGreaterThanOrEqual(0);
        expect(x + wide, `${width}`).toBeLessThanOrEqual(width);
        if (width === 320) await shot(page, `D19-${locale}-320`);
      }
    });

    test("an empty deck beside the board shows its field's words whole", async ({ page }) => {
      await mocked(page);
      await page.goto("/b/new");
      for (const [width, height] of [
        [844, 390],
        [915, 412],
        [1024, 500],
      ] as const) {
        await page.setViewportSize({ width, height });
        const field = page.locator("#card-input");
        await expect(field).toBeVisible();
        expect(await fieldCut(page), `${width}`).toBeLessThanOrEqual(0);
        await expectNoOverflow(page, `${width}`);
      }
      await shot(page, `D27-${locale}`);
    });

    test("the deck under one's own board keeps its head to a row, or to two", async ({ page }) => {
      await mocked(page);
      await page.goto("/b/new");
      const field = page.locator("#card-input");
      for (const name of ["Uno", "Due", "Tre"]) {
        await field.fill(name);
        await field.press("Enter");
        await expect(page.locator(".pool [data-item]", { hasText: name })).toBeVisible();
      }
      const head = page.locator(".pool__head");
      for (const width of [840, 1024, 1100, 1159, 1160, 1199, 1200, 1280, 1366, 1439]) {
        await page.setViewportSize({ width, height: 768 });
        await expect(page.locator(".ranking--under"), `${width}`).toHaveCount(1);
        const two = width < 1160;
        const tall = (await head.boundingBox())!.height;
        expect(tall, `${width}`).toBeLessThanOrEqual(two ? 82 : 46);
        const line = middle(await box(page, ".pool__title"));
        for (const one of [".pool__tools .editor__field", ".cards__upload .btn", ".pool .dock"])
          expect(Math.abs(middle(await box(page, one)) - line), `${width} ${one}`).toBeLessThan(6);
        const says = await box(page, ".pool__say");
        if (two) expect(says.y, `${width}`).toBeGreaterThan(line + 12);
        else expect(Math.abs(middle(says) - line), `${width}`).toBeLessThan(6);
        // The hint is whole: not cut by its place.
        const cut = await page
          .locator(".pool__say .pool__hint-words")
          .first()
          .evaluate((words) => words.scrollHeight - words.clientHeight);
        expect(cut, `${width}`).toBeLessThanOrEqual(1);
        await expectNoOverflow(page, `${width}`);
        if (width === 840 || width === 1160 || width === 1366)
          await shot(page, `D26-${locale}-${width}`);
      }
    });

    test("somebody's list with every card placed has one row under it, and room in it for View picture", async ({
      page,
    }) => {
      await mocked(page);
      await page.addInitScript(() => {
        const under = { dock: "under" };
        localStorage.setItem("tyl:pool-dock", JSON.stringify({ narrow: under, wide: under }));
      });
      await page.route("https://img.test/**", (route) =>
        route.fulfill({
          contentType: "image/svg+xml",
          body: '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1200"/>',
        }),
      );
      const items = Array.from({ length: 12 }, (_, at) => ({
        ...{ title: `Card ${at + 1}`, imageUrl: `https://img.test/${at}.svg`, tierIndex: at % 2 },
      }));
      await page.route(`**/lists/${LIST_ID}`, (route) =>
        route.fulfill({ json: { ...list, itemCount: items.length, items } }),
      );
      await page.goto(`/l/${LIST_ID}`);
      const card = page.locator('.tile[data-item="0"]');
      const view = page.locator(".picked-ways .view-picture");
      const parts = [".pool__title", ".pool__tools .editor__field", ".cards__upload .btn"];
      const stand = async () => {
        const boxes = [];
        for (const one of [...parts, ".pool .dock", ".pool__head"])
          boxes.push(await box(page, one));
        return boxes;
      };
      // By the key: two clicks this close are a double click, the card's menu.
      const pick = () => card.press("Enter");
      await expect(card).toBeVisible();
      for (const width of [840, 1024, 1159, 1160, 1366]) {
        await page.setViewportSize({ width, height: 768 });
        await expect(view, `${width}`).toBeHidden();
        const before = await stand();
        expect(before.at(-1)!.height, `${width}`).toBeLessThanOrEqual(46);
        await pick();
        await expect(view, `${width}`).toBeVisible();
        // Picking the card moves nothing, and the button stands in the same row.
        expect(await stand(), `${width}`).toEqual(before);
        expect(
          Math.abs(middle(await box(page, ".picked-ways .view-picture")) - middle(before[1]!)),
        ).toBeLessThan(3);
        await expectNoOverflow(page, `${width}`);
        if (width === 840 || width === 1159) await shot(page, `D30-${locale}-${width}`);
        await pick();
      }

      // Back at what one changed, the line that says so has the second row, and the button with it.
      await page.setViewportSize({ width: 1024, height: 768 });
      await expect(view).toBeHidden();
      await pick();
      await page.keyboard.press("2");
      await expect(page.locator(".board > .tier").nth(1).locator('[data-item="0"]')).toBeVisible();
      await page.reload();
      const says = page.locator(".pool__picked-up");
      await expect(says).toBeVisible();
      const before = await stand();
      expect((await says.boundingBox())!.y).toBeGreaterThan(middle(before[1]!) + 12);
      await pick();
      await expect(view).toBeVisible();
      expect(await stand()).toEqual(before);
      expect((await box(page, ".picked-ways .view-picture")).y).toBeGreaterThan(
        middle(before[1]!) + 12,
      );
      await shot(page, `D30-${locale}-back`);
    });

    test("a hundred cards left keep the deck's head to a row, with names on its buttons or not", async ({
      page,
    }) => {
      await mocked(page);
      await page.addInitScript(() => {
        const under = { dock: "under" };
        localStorage.setItem("tyl:pool-dock", JSON.stringify({ narrow: under, wide: under }));
        const items = Array.from({ length: 127 }, (_, position) => ({
          ...{ uid: `c${position}`, title: `Can ${position}`, imageUrl: null },
          ...{ tierUid: "p", position, deletedAt: null },
        }));
        const tiers = [
          { uid: "s", label: "S", position: 0 },
          { uid: "p", label: "Pool", position: 1, isPool: true },
        ];
        const board = { uid: "mine", title: "Energy drinks", category: "food", tiers, items };
        localStorage.setItem("tyl:board:mine", JSON.stringify(board));
      });
      await page.goto("/b/mine");
      const head = page.locator(".pool__head");
      for (const width of [1159, 1160, 1200, 1366, 1440, 1480, 1535, 1536, 1600]) {
        await page.setViewportSize({ width, height: 900 });
        await expect(page.locator(".ranking--under"), `${width}`).toHaveCount(1);
        const most = width < 1160 ? 82 : 46;
        expect((await head.boundingBox())!.height, `${width}`).toBeLessThanOrEqual(most);
        // The long count leaves the field its own words, whole and with some to spare.
        expect(await fieldCut(page), `${width}`).toBeLessThanOrEqual(-10);
        const named = (await box(page, ".cards__upload .btn")).width > 60;
        expect(named, `${width}`).toBe(width >= 1536);
        await expectNoOverflow(page, `${width}`);
        if (width === 1535 || width === 1536) await shot(page, `Q16-${locale}-${width}`);
      }
    });

    test("how far a copy is stays in one piece on its tile", async ({ page }) => {
      await mocked(page);
      const items = Array.from({ length: 29 }, (_, at) => ({
        ...{ title: `Card ${at + 1}`, imageUrl: null, tierIndex: 0 },
      }));
      await page.route(`**/lists/${LIST_ID}`, (route) =>
        route.fulfill({ json: { ...list, itemCount: 29, items } }),
      );
      await page.goto(`/l/${LIST_ID}`);
      await page.locator(".list-head__save").first().click();
      await page.goto("/b");
      const meta = page.locator(".board-tile__meta").first();
      // WebKit on Linux writes Arabic in its own digits.
      await expect(meta).toContainText(/29|٢٩/);
      for (const width of [320, 390, 768, 1024, 1100, 1366]) {
        await page.setViewportSize({ width, height: 768 });
        const lines = await meta.evaluate((words) => {
          const range = document.createRange();
          range.selectNodeContents(words);
          const tops = [...range.getClientRects()].map((one) => one.top).sort((a, b) => a - b);
          // Letters and digits of two fonts stand a pixel or two apart in one line.
          return tops.filter((top, at) => at === 0 || top - tops[at - 1]! > 8).length;
        });
        expect(lines, `${width}`).toBe(1);
      }
    });

    test("a guest changes their own link from its page, while its version is here", async ({
      page,
    }) => {
      await mocked(page);
      await page.route("**/api/me/rankings", (route) =>
        route.fulfill({ json: { rankings: [], more: false } }),
      );
      await page.route(`**/api/rank/${CODE}`, (route) =>
        route.fulfill({
          json: {
            ...{ code: CODE, listId: LIST_ID, listAvailable: true, createdAt: 0 },
            ...{ rows: [[1], []], snapshot: list, yours: false },
          },
        }),
      );
      await page.goto(`/l/${LIST_ID}`);
      await page.getByRole("button", { name: "The Witch", exact: true }).first().click();
      await page.keyboard.press("1");
      await expect(page.locator(".board [data-item]", { hasText: "The Witch" })).toBeVisible();
      await page.locator("[data-share]:visible").first().click();
      await page.locator(".share-ranking__main").click();
      await expect(page.locator(".share-ranking__address input")).toHaveValue(
        new RegExp(`/r/${CODE}$`),
      );
      const draft = await page.evaluate(() => JSON.stringify(localStorage));

      const edit = page.locator(".list-page__edit");
      for (const width of [320, 390, 768, 1280]) {
        await page.setViewportSize({ width, height: 800 });
        // Another page first: at its own address the draft itself is opened again after a reload.
        await page.goto("/about");
        await page.goto(`/r/${CODE}`);
        await expect(edit, `${width}`).toBeVisible();
        await expectNoOverflow(page, `${width}`);
        const button = await box(page, ".list-page__edit");
        const views = await box(page, ".list-page__views");
        const chip = await box(page, ".list-page__views .chip");
        if (width < 600) {
          expect(button.y, `${width}`).toBeGreaterThanOrEqual(chip.y + chip.height);
          expect(button.width, `${width}`).toBeCloseTo(views.width, 0);
          expect(button.height, `${width}`).toBeGreaterThanOrEqual(48);
        }
        if (width !== 768) await shot(page, `Q11-${locale}-${width}`);
      }
      await edit.click();
      await expect(page.locator(".board [data-item]", { hasText: "The Witch" })).toBeVisible();
      await expect(page.locator("[data-share]:visible").first()).toBeVisible();

      // The draft is no more: no button, and no other arrangement passed off as it.
      await page.goto("/about");
      await page.evaluate((kept) => {
        for (const key of Object.keys(JSON.parse(kept) as Record<string, string>))
          if (/unsaved/i.test(key)) localStorage.removeItem(key);
      }, draft);
      await page.goto(`/r/${CODE}`);
      await expect(page.locator(".list-page__views .chip").first()).toBeVisible();
      await expect(page.locator(".list-page__views .skeleton")).toHaveCount(0);
      await expect(edit).toHaveCount(0);
    });

    test("a page with nothing to show stands in the middle with its ways", async ({ page }) => {
      await mocked(page);
      await page.route("**/lists/gone", (route) =>
        route.fulfill({ status: 404, json: { code: "NOT_FOUND" } }),
      );
      await page.route(`**/api/rank/${CODE}`, (route) =>
        route.fulfill({ status: 410, json: { code: "LINK_OFF", listId: LIST_ID } }),
      );
      for (const [address, ways] of [
        ["/l/gone", 2],
        ["/b/nobody", 1],
        ["/new?list=gone", 1],
      ] as const) {
        await page.goto(address);
        await expect(page.locator(".not-found__title")).toBeVisible();
        await expect(page.locator(".not-found__ways > *")).toHaveCount(ways);
        for (const width of [320, 390, 1024, 1920]) {
          await page.setViewportSize({ width, height: 700 });
          const title = await box(page, ".not-found__title");
          const at = `${address} ${width}`;
          expect(Math.abs(title.x + title.width / 2 - width / 2), at).toBeLessThan(10);
          const button = await box(page, ".not-found__ways > *");
          expect(button.height, at).toBeGreaterThanOrEqual(width < 600 ? 48 : 40);
          await expectNoOverflow(page, at);
          if (width === 390 || width === 1024)
            await shot(page, `D25-${locale}-${address.replaceAll(/\W/g, "_")}-${width}`);
        }
      }
    });
  });
}

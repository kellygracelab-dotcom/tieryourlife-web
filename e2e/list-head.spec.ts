import { expect, test } from "@playwright/test";
import { LIST_ID, mockBackend, nameNewList } from "./fixtures";
import { startFromScratch } from "./listVersion";
import { signIn } from "./signedIn";

// Artboard 13: on a phone somebody else's list keeps its whole title on a row
// of its own with ⋮ beside it, and Play and Save my list, 48 high, below.
test("a phone gives the list's title its own row, and Play and Save the row under it", async ({
  page,
}) => {
  test.skip((page.viewportSize()?.width ?? 0) >= 600, "the phone layout");
  await mockBackend(page);
  await page.goto(`/l/${LIST_ID}`);
  const head = page.locator(".list-head");
  const title = await head.getByRole("heading", { level: 1 }).boundingBox();
  const more = await head.getByLabel("More about this list").boundingBox();
  const play = await head.getByRole("button", { name: "Play", exact: true }).boundingBox();
  const save = await head.locator(".list-head__save").boundingBox();
  expect(title && more && play && save).toBeTruthy();
  // ⋮ on the title's row, at its end; the buttons under the title, side by side.
  expect(more!.y).toBeLessThan(title!.y + title!.height);
  expect(more!.x).toBeGreaterThan(title!.x + title!.width - 1);
  expect(play!.y).toBeGreaterThan(title!.y + title!.height);
  expect(Math.abs(play!.y - save!.y)).toBeLessThan(2);
  expect(play!.height).toBeGreaterThanOrEqual(48);
  expect(save!.height).toBeGreaterThanOrEqual(48);
});

// The Designer, 23.12.2026: Play, Save and Share where they fit one row; where
// they do not, Share keeps to Play and Save goes under them, as in the app.
// It was Share that went down, alone, at 320 in English and at 390 in German.
for (const locale of ["en-US", "ru-RU", "de-DE", "pl-PL", "fr-FR", "ar"]) {
  test.describe(`a phone's head in ${locale}`, () => {
    test.use({ locale });

    for (const account of ["a guest", "an account"] as const) {
      test(`Share stays beside Play where the three do not fit, for ${account}`, async ({
        page,
      }) => {
        await page.setViewportSize({ width: 390, height: 700 });
        if (account === "a guest") await mockBackend(page);
        else await signIn(page);
        await page.goto(`/l/${LIST_ID}`);
        const save = page.locator(".list-head__save");
        await expect(save).toBeVisible();
        // A guest's button says where the copy goes, on a second line.
        await expect(save.locator(".save-label__where")).toHaveCount(account === "a guest" ? 1 : 0);
        const rtl = locale === "ar";
        let rows = 0;
        // 260 is no phone: Arabic's short words fit every one, and it has to turn over too.
        for (const width of [260, 320, 360, 390, 430]) {
          await page.setViewportSize({ width, height: 700 });
          // Every place from the side the reading starts at, so Arabic reads as the rest.
          const at = await page.evaluate((mirrored) => {
            const head = document.querySelector(".list-head")!.getBoundingClientRect();
            const box = (query: string) => {
              const one = document.querySelector(`.list-head ${query}`)!.getBoundingClientRect();
              return {
                start: mirrored ? head.right - one.right : one.left - head.left,
                end: mirrored ? head.right - one.left : one.right - head.left,
                top: one.top,
                bottom: one.bottom,
                width: one.width,
              };
            };
            return {
              room: head.width,
              title: box(".list-head__title"),
              play: box(".play-button"),
              save: box(".list-head__save"),
              share: box(".list-head__share"),
              more: box(".menu"),
              scrolls: document.documentElement.scrollWidth > window.innerWidth,
            };
          }, rtl);
          const { play, share } = at;
          const fits = play.width + 10 + at.save.width + 10 + share.width <= at.room;
          expect(play.start, `${width}`).toBeCloseTo(0, 0);
          expect(share.top, `${width}`).toBeCloseTo(play.top, 0);
          expect(share.start, `${width}`).toBeCloseTo((fits ? at.save : play).end + 10, 0);
          expect(at.save.top, `${width}`).toBeCloseTo(fits ? play.top : play.bottom + 8, 0);
          expect(at.save.start, `${width}`).toBeCloseTo(fits ? play.end + 10 : 0, 0);
          // ⋮ at the end of the title's row, the buttons under both.
          expect(at.more.end, `${width}`).toBeCloseTo(at.room, 0);
          expect(at.more.top, `${width}`).toBeLessThan(at.title.bottom);
          expect(at.more.start, `${width}`).toBeGreaterThanOrEqual(at.title.end - 1);
          expect(play.top, `${width}`).toBeGreaterThanOrEqual(at.more.bottom);
          expect(at.scrolls, `${width}`).toBe(false);
          if (!fits) rows++;
        }
        // Both ways were seen.
        expect(rows).toBeGreaterThan(0);
        expect(rows).toBeLessThan(5);
      });
    }
  });
}

// Artboard 38 (on 18): one's own list on a phone has no site bar; back,
// Publish, Play and ⋮ in the first row, the name whole under them, then the
// count. Scrolled, the head stays at the top in one row, 64 high.
test("a phone gives one's own list its buttons over the whole name, and one row once scrolled", async ({
  page,
}) => {
  test.skip((page.viewportSize()?.width ?? 0) >= 600, "the phone layout");
  await mockBackend(page);
  await page.goto("/b");
  await page.getByRole("link", { name: "New list" }).first().click();
  await nameNewList(page, "Frieren characters, every one");
  const add = page.getByRole("textbox", { name: "Add a card" });
  if (!(await add.isVisible()))
    await page.getByRole("button", { name: "Search or type a name" }).click();
  await add.fill("Fern");
  await add.press("Enter");
  // A phone added it in a sheet of the window's height: Done closes it.
  const done = page.getByRole("button", { name: /^Done/ });
  if (await done.isVisible()) await done.click();
  await expect(page.locator(".top")).toBeHidden();
  const head = page.locator(".list-head");
  const heading = head.getByRole("heading", { level: 1 });
  const row = async () => {
    const publish = (await head
      .getByRole("button", { name: "Publish", exact: true })
      .boundingBox())!;
    const play = (await head.getByRole("button", { name: "Play", exact: true }).boundingBox())!;
    expect(Math.abs(publish.y - play.y)).toBeLessThan(2);
    expect(play.height).toBeGreaterThanOrEqual(48);
    return play;
  };

  let play = await row();
  let name = (await heading.boundingBox())!;
  expect(name.y).toBeGreaterThanOrEqual(play.y + play.height - 1);
  // The name whole, on as many lines as it takes.
  expect(await heading.evaluate((h) => h.scrollWidth <= h.clientWidth)).toBe(true);
  await expect(heading).toHaveText("Frieren characters, every one");
  let count = (await head.getByText(/of 1 placed/).boundingBox())!;
  expect(count.y).toBeGreaterThanOrEqual(name.y + name.height - 1);
  await expect(head.getByLabel(/^Display: /)).toBeHidden();

  // Room to scroll, then the head in one row at the top.
  await page.evaluate(() => {
    document.body.style.paddingBottom = "1200px";
    window.scrollTo(0, 400);
  });
  await expect(head).toHaveClass(/list-head--tight/);
  const box = (await head.boundingBox())!;
  expect(Math.abs(box.y)).toBeLessThan(2);
  expect(box.height).toBeLessThanOrEqual(72);
  play = await row();
  name = (await heading.boundingBox())!;
  expect(Math.abs(play.y + play.height / 2 - (box.y + box.height / 2))).toBeLessThan(6);
  count = (await head.getByText(/of 1 placed/).boundingBox())!;
  expect(count.y).toBeGreaterThanOrEqual(name.y + name.height - 1);

  // The letter of the tier read under it comes and goes as the page moves, and
  // moves nothing in the head: it once made it 5 px higher and the buttons jumped.
  const passed = await page.evaluate(async () => {
    const seen = { heights: new Set<number>(), letters: new Set<string>() };
    for (let y = 400; y > 60; y -= 10) {
      window.scrollTo(0, y);
      await new Promise((next) => requestAnimationFrame(() => requestAnimationFrame(next)));
      const now = document.querySelector(".list-head--tight");
      if (now === null) continue;
      seen.heights.add(now.getBoundingClientRect().height);
      seen.letters.add(now.querySelector(".ranking__tier")?.textContent ?? "");
    }
    return { heights: [...seen.heights], letters: [...seen.letters] };
  });
  expect(passed.letters.filter(Boolean).length).toBeGreaterThan(0);
  expect(passed.heights).toEqual([64]);

  // Back at the top, the name whole again.
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(head).not.toHaveClass(/list-head--tight/);
});

// Artboard 21: somebody else's list on a wide, tall window has its cards
// beside the board, the list's buttons over the board's right edge rather
// than the window's, and its section and count under the name.
test("a wide window shows somebody else's list with its cards beside the board", async ({
  page,
  hasTouch,
}) => {
  test.skip(hasTouch, "the desktop layout");
  await mockBackend(page);
  await page.setViewportSize({ width: 2560, height: 1271 });
  await page.goto(`/l/${LIST_ID}`);
  await expect(page.locator(".list-head__count")).toHaveText(/^.+ · \d+ cards?$/);
  const pool = (await page.locator(".ranking__side").boundingBox())!;
  const head = page.locator(".list-head");
  const lastTool = (await head.getByLabel("More about this list").boundingBox())!;
  expect(Math.abs(lastTool.x + lastTool.width - (pool.x + pool.width))).toBeLessThan(24);
  const title = (await head.getByRole("heading", { level: 1 }).boundingBox())!;
  const board = (await page.locator(".board").first().boundingBox())!;
  // The cards beside the board, level with its top, not docked under it.
  expect(pool.x).toBeGreaterThan(board.x + board.width);
  expect(Math.abs(pool.y - board.y)).toBeLessThan(24);
  expect(Math.abs(title.x - board.x)).toBeLessThan(24);
});

// Artboard 31: somebody else's list on a laptop has a column about a third of
// the window, cards 88 × 124 four to a row, one scroll (the page's), and Play
// filled among outlined buttons.
test("a laptop shows somebody else's cards four to a row in a column with no scroll of its own", async ({
  page,
  hasTouch,
}) => {
  test.skip(hasTouch, "the desktop layout");
  await mockBackend(page);
  await page.setViewportSize({ width: 1351, height: 870 });
  await page.goto(`/l/${LIST_ID}`);
  await startFromScratch(page);
  await page.getByRole("button", { name: "Cards beside the tiers" }).click();
  const pool = page.locator(".ranking:not(.ranking--under) .pool");
  await expect(pool).toBeVisible();
  const box = (await pool.boundingBox())!;
  expect(box.width).toBeGreaterThan(400);
  expect(box.width).toBeLessThan(460);
  const items = pool.locator(".pool__items");
  expect(await items.evaluate((list) => getComputedStyle(list).gridTemplateColumns)).toBe(
    "88px 88px 88px 88px",
  );
  const tile = (await pool.locator(".tile").first().boundingBox())!;
  expect(Math.round(tile.height)).toBe(124);
  expect(await items.evaluate((list) => getComputedStyle(list).overflowY)).toBe("visible");
  const count = (await pool.locator(".pool__title").boundingBox())!;
  expect(count.height).toBeLessThan(30);
  // One's unsaved version: Save is the filled button and Play steps back to outlined, as in the app.
  const play = page.locator(".list-head").getByRole("button", { name: "Play", exact: true });
  await expect(play).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(page.locator(".list-head__save")).not.toHaveCSS(
    "background-color",
    "rgba(0, 0, 0, 0)",
  );
});

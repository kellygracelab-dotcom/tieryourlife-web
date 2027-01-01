import { expect, test, type Page } from "@playwright/test";
import { LIST_ID, list, mockBackend } from "./fixtures";

/*
 * A phone's tray with every card placed folds to one line (UX review of
 * 23.12, item 7; the same on the app): "All placed", Undo while there is
 * something to undo, and a plus for the Add window. Share joins them only
 * while the head's own is out of sight. A card added or returned opens it.
 */

const LABELS = ["S", "A", "B", "C", "D"];
const COLOURS = ["#b03a32", "#c06a25", "#b88a00", "#3f7d53", "#3d6b9c"];
const TITLES = Array.from({ length: 22 }, (_, at) => `Pizza ${at + 1}`);

/** The author's ranking of 22 cards, the last `left` of them in the deck. */
const pizza = (left = 0) => ({
  ...list,
  title: "Pizza styles",
  itemCount: TITLES.length,
  tiers: LABELS.map((label, at) => ({
    label,
    caption: null,
    colorLight: COLOURS[at],
    colorDark: COLOURS[at],
  })),
  items: TITLES.map((title, at) => ({
    title,
    imageUrl: null,
    tierIndex: at < TITLES.length - left ? at % 5 : null,
  })),
});

async function openList(page: Page, left = 0, locale = "en") {
  await mockBackend(page);
  await page.route("**/lists/stats", (route) => route.fulfill({ json: {} }));
  await page.route(`**/lists/${LIST_ID}`, (route) => route.fulfill({ json: pizza(left) }));
  await page.addInitScript((chosen) => {
    if (chosen !== "en") localStorage.setItem("tyl:locale", chosen);
    // The share sheet and the clipboard write down what they were given.
    const links: string[] = [];
    Object.assign(window, { links });
    Object.defineProperty(navigator, "share", {
      configurable: true,
      value: (data: ShareData) => {
        links.push(data.url ?? "");
        return Promise.resolve();
      },
    });
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: (text: string) => {
          links.push(text);
          return Promise.resolve();
        },
      },
    });
  }, locale);
  await page.goto(`/l/${LIST_ID}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Pizza styles");
  // The plus comes with the account, a guest's here.
  await expect(page.locator(".pool__add")).toBeVisible();
}

/** One's own board published already, every card placed. */
async function openOwn(page: Page) {
  await mockBackend(page);
  await page.addInitScript(
    ({ labels, titles }) => {
      Object.assign(window, { links: [] as string[] });
      Object.defineProperty(navigator, "share", {
        configurable: true,
        value: (data: ShareData) => {
          (window as unknown as { links: string[] }).links.push(data.url ?? "");
          return Promise.resolve();
        },
      });
      // A phone whose sheet takes no files copies the link instead.
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: {
          writeText: (text: string) => {
            (window as unknown as { links: string[] }).links.push(text);
            return Promise.resolve();
          },
        },
      });
      localStorage.setItem(
        "tyl:board:mine",
        JSON.stringify({
          uid: "mine",
          title: "My pizzas",
          category: "food",
          publishedId: "abc",
          publishedEditedAt: 1796601600000,
          editedAt: 1796601600000,
          tiers: [
            ...labels.map((label, position) => ({ uid: `t${position}`, label, position })),
            { uid: "p", label: "Pool", isPool: true, position: labels.length },
          ],
          items: titles.map((title, at) => ({
            uid: `c${at}`,
            tierUid: `t${at % labels.length}`,
            title,
            position: at,
            deletedAt: null,
          })),
        }),
      );
    },
    { labels: LABELS, titles: TITLES },
  );
  await page.goto("/b/mine");
  await expect(page.locator(".pool__add")).toBeVisible();
}

const tray = (page: Page) => page.locator(".pool");
const line = (page: Page) => page.locator(".tray-line");
/** What the line says, the icon beside it left out. */
const words = (page: Page) => page.locator(".tray-line__title, .tray-line__hint");
const PLACED = /^(check_circle)?All placed$/;
const trayShare = (page: Page) => line(page).getByRole("button", { name: "Share", exact: true });
const undo = (page: Page) => page.getByRole("button", { name: "Undo", exact: true });
const card = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const cardsLeft = (page: Page) => page.getByRole("heading", { name: /^Cards left · / });
const links = (page: Page) => page.evaluate(() => (window as unknown as { links: string[] }).links);

/** A card picked, and a tier's key. */
async function place(page: Page, name: string, key: string) {
  await card(page, name).click();
  await page.keyboard.press(key);
}

/** The same card back to the deck by its menu, from the keyboard. */
async function sendBack(page: Page, name: string) {
  await card(page, name).press("Shift+F10");
  await page.getByRole("button", { name: "Back to Cards left" }).click();
}

test.describe("on a phone", () => {
  test.skip(({ hasTouch }) => hasTouch !== true, "a computer's pool stays as it is");

  test("the last card placed folds the tray, and Undo or a returned card opens it", async ({
    page,
    browserName,
  }) => {
    await openList(page, 1);
    await expect(line(page)).toHaveCount(0);
    await expect(cardsLeft(page)).toHaveText("Cards left · 1");
    const open = (await tray(page).boundingBox())!;

    await place(page, "Pizza 22", "1");
    await expect(words(page)).toHaveText(PLACED);
    await expect.poll(async () => (await tray(page).boundingBox())!.height).toBeLessThan(80);
    expect(open.height).toBeGreaterThan(120);
    // Said aloud too; the card keeps the focus in its new row.
    await expect(page.locator("[aria-live=polite]").filter({ hasText: "All placed" })).toHaveCount(
      1,
    );
    // Safari gives a pressed button no focus of its own.
    if (browserName !== "webkit") await expect(card(page, "Pizza 22")).toBeFocused();
    // One Undo on the screen, the line's.
    await expect(undo(page)).toHaveCount(1);
    await expect(line(page).getByRole("button", { name: "Undo" })).toBeVisible();

    await undo(page).focus();
    await page.keyboard.press("Enter");
    await expect(line(page)).toHaveCount(0);
    await expect(cardsLeft(page)).toHaveText("Cards left · 1");
    await expect(tray(page).getByRole("button", { name: "Pizza 22", exact: true })).toBeVisible();
    // Nothing more to undo: the focus is on the card that came back, not nowhere.
    await expect(card(page, "Pizza 22")).toBeFocused();

    // Still the picked one, as before it was placed.
    await expect(card(page, "Pizza 22")).toHaveAttribute("aria-pressed", "true");
    await page.keyboard.press("2");
    await expect(line(page)).toBeVisible();
    await sendBack(page, "Pizza 3");
    await expect(line(page)).toHaveCount(0);
    await expect(cardsLeft(page)).toHaveText("Cards left · 1");
  });

  test("Undo keeps the focus as it moves between the bar and the line", async ({ page }) => {
    await openList(page, 1);
    await place(page, "Pizza 1", "2");
    await place(page, "Pizza 22", "1");
    await undo(page).focus();
    await page.keyboard.press("Enter");
    await expect(cardsLeft(page)).toBeVisible();
    await expect(page.locator(".ranking__bar").getByRole("button", { name: "Undo" })).toBeFocused();
  });

  test("a card added through the plus opens the tray, and Add has the focus after", async ({
    page,
  }) => {
    await openList(page);
    await line(page).getByRole("button", { name: "Add", exact: true }).click();
    const sheet = page.getByRole("dialog", { name: "Add cards" });
    const field = sheet.getByRole("textbox", { name: "Add a card" });
    await expect(field).toBeFocused();
    await field.fill("Calzone");
    await field.press("Enter");
    await expect(sheet.getByRole("button", { name: /^Done/ })).toContainText("1");
    await sheet.getByRole("button", { name: /^Done/ }).click();
    await expect(line(page)).toHaveCount(0);
    await expect(cardsLeft(page)).toHaveText("Cards left · 1");
    await expect(tray(page).getByRole("button", { name: "Add", exact: true })).toBeFocused();
  });

  test("the author's ranking not touched yet says what to do, and the first move says All placed", async ({
    page,
  }) => {
    await openList(page);
    await expect(words(page)).toHaveText("Rank it yourself Drag any card");
    await expect(page.getByText("All placed")).toHaveCount(0);
    await expect(line(page).getByRole("button", { name: "Undo" })).toHaveCount(0);
    const height = (await tray(page).boundingBox())!.height;
    await place(page, "Pizza 1", "2");
    await expect(words(page)).toHaveText(PLACED);
    expect((await tray(page).boundingBox())!.height).toBe(height);
    await undo(page).click();
    await expect(words(page)).toHaveText("Rank it yourself Drag any card");
  });

  test("Share joins the line while the head's own is out of sight, never two and never a jump", async ({
    page,
  }) => {
    await openList(page);
    await place(page, "Pizza 1", "2");
    await expect(words(page)).toHaveText(PLACED);
    await expect(page.locator(".list-head__share")).toBeInViewport({ ratio: 1 });
    await expect(trayShare(page)).toHaveCount(0);

    // Down to the page's end and back, a little at a time, every frame looked at.
    const frames = await page.evaluate(async () => {
      const head = document.querySelector<HTMLElement>(".list-head [data-share]")!;
      const own = document.querySelector<HTMLElement>(".tray-line__share")!;
      const at = (name: string) => {
        const box = document.querySelector(name)!.getBoundingClientRect();
        return [box.left, box.top, box.width, box.height].map(Math.round).join(" ");
      };
      // Any of the head's button to be seen, down its middle.
      const seen = () => {
        const box = head.getBoundingClientRect();
        for (let y = box.top + 1; y < box.bottom - 1; y += 2) {
          const hit = document.elementFromPoint(box.left + box.width / 2, y);
          if (hit !== null && head.contains(hit)) return true;
        }
        return false;
      };
      const drawn: { y: number; head: boolean; tray: boolean; line: string }[] = [];
      const next = () => new Promise((done) => requestAnimationFrame(done));
      // The page's own listeners first, then this look at what they drew.
      const look = async () => {
        await next();
        await new Promise((done) => setTimeout(done, 0));
        drawn.push({
          y: window.scrollY,
          head: seen(),
          tray: getComputedStyle(own).visibility === "visible",
          line: `${at(".tray-line")} ${at(".tray-line__undo")} ${at(".tray-line__add")}`,
        });
      };
      const room = document.documentElement.scrollHeight - window.innerHeight;
      for (const by of [9, -9]) {
        for (let step = 0; step * 9 <= room + 9; step++) {
          window.scrollBy(0, by);
          await look();
        }
        for (let still = 0; still < 20; still++) await look();
      }
      return drawn;
    });
    expect(
      frames.filter((one) => one.head && one.tray),
      "two Shares in one frame",
    ).toEqual([]);
    expect(frames.some((one) => one.tray)).toBe(true);
    expect(new Set(frames.map((one) => one.line)).size, "the line moved").toBe(1);
    // On once going down; coming back it leaves as the head's comes, with no flicker between.
    const turns = frames.filter((one, i) => i > 0 && one.tray !== frames[i - 1]!.tray).length;
    expect(turns).toBeLessThanOrEqual(4);
    expect(frames.at(-1)).toMatchObject({ y: 0, head: true, tray: false });
  });

  test("the site's bar over the head's Share counts as out of sight", async ({ page }) => {
    await openList(page);
    await place(page, "Pizza 1", "2");
    // Down past it, then up just enough for the bar to come back over it.
    const share = page.locator(".list-head__share");
    const top = await share.evaluate((el) => el.getBoundingClientRect().top + window.scrollY);
    await page.evaluate((y) => window.scrollTo(0, y), top + 40);
    await expect(page.locator(".top--away")).toHaveCount(1);
    await page.evaluate((y) => window.scrollTo(0, y), top - 4);
    await expect(page.locator(".top--away")).toHaveCount(0);
    await expect(trayShare(page)).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(trayShare(page)).toHaveCount(0);
  });

  test("the line's Share does what the head's does: the link, and one's own ranking's window", async ({
    page,
    baseURL,
  }) => {
    // Short enough for the head to leave the screen whole: by a few pixels it did or did not.
    await page.setViewportSize({ width: page.viewportSize()!.width, height: 640 });
    await openList(page);
    const link = `${new URL(baseURL!).origin}/l/${LIST_ID}`;
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await trayShare(page).click();
    await expect.poll(() => links(page)).toEqual([link]);
    await expect(page.getByRole("dialog")).toHaveCount(0);

    await place(page, "Pizza 1", "2");
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await trayShare(page).click();
    const sheet = page.getByRole("dialog", { name: "Share your ranking" });
    await expect(sheet.locator(".share-window__picture")).toHaveAccessibleName(
      "View picture: My ranking · Pizza styles",
    );
    await page.keyboard.press("Escape");
    await expect(sheet).toHaveCount(0);
    await expect(trayShare(page)).toBeFocused();
    await trayShare(page).click();
    // The window's main button is one's own ranking's link (own-link.spec); the list's is below it.
    await sheet.getByRole("button", { name: /Link to the list/ }).click();
    await expect.poll(() => links(page)).toEqual([link, link]);
    // The word of it stands right over the line.
    const said = (await page.locator(".snackbar").boundingBox())!;
    const at = (await tray(page).boundingBox())!;
    expect(said.y + said.height).toBeLessThanOrEqual(at.y);
    expect(at.y - (said.y + said.height)).toBeLessThan(24);
  });

  test("the last row is clear of the tray at the page's end, open or folded, and stays put", async ({
    page,
  }) => {
    await openList(page, 1);
    const last = page.locator(".board > .tier").last();
    const clear = async () => {
      const row = (await last.boundingBox())!;
      const top = (await tray(page).boundingBox())!.y;
      expect(row.y + row.height).toBeLessThanOrEqual(top);
      return row.y;
    };
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const open = await clear();
    // Into D, with room for it in the row: no row changes its height.
    await place(page, "Pizza 22", "5");
    await expect(line(page)).toBeVisible();
    await page.waitForTimeout(400);
    expect(await clear()).toBeCloseTo(open, 0);
    await undo(page).click();
    await expect(cardsLeft(page)).toBeVisible();
    await page.waitForTimeout(400);
    expect(await clear()).toBeCloseTo(open, 0);
  });

  test("a list opened with every card placed is folded from the start, and nothing moves", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      const slid: string[] = [];
      Object.assign(window, { slid });
      const real = Element.prototype.animate;
      Element.prototype.animate = function (...args) {
        if (this.closest(".pool") !== null) slid.push(JSON.stringify(args[0]));
        return real.apply(this, args);
      };
    });
    const slides = () => page.evaluate(() => (window as unknown as { slid: string[] }).slid);
    await openList(page);
    await expect(line(page)).toBeVisible();
    expect(await slides()).toEqual([]);

    // Opened by hand it is uncovered upward; for someone who asked for less motion it does not.
    await place(page, "Pizza 1", "2");
    await sendBack(page, "Pizza 3");
    await expect(cardsLeft(page)).toBeVisible();
    expect((await slides()).filter((one) => one.includes("clipPath"))).toHaveLength(1);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await undo(page).click();
    await expect(line(page)).toBeVisible();
    await sendBack(page, "Pizza 3");
    await expect(cardsLeft(page)).toBeVisible();
    expect((await slides()).filter((one) => one.includes("clipPath"))).toHaveLength(1);
  });

  test("one's own list: no card is not All placed, and Share waits for the head's to go", async ({
    page,
  }) => {
    await openOwn(page);
    await expect(words(page)).toHaveText(PLACED);
    // Undo goes from the head to the line and back, and the count's row keeps its height:
    // the board under it stays where it was.
    const bar = page.locator(".ranking__bar");
    await sendBack(page, "Pizza 3");
    await expect(line(page)).toHaveCount(0);
    await expect(bar.getByRole("button", { name: "Undo" })).toBeVisible();
    // The deck is right there: the bar does not offer the way down to it.
    await page.waitForTimeout(400);
    await expect(page.locator(".ranking__to-pool")).toHaveCount(0);
    const tall = (await bar.boundingBox())!.height;
    await undo(page).click();
    await expect(line(page)).toBeVisible();
    await place(page, "Pizza 1", "2");
    await expect(line(page).getByRole("button", { name: "Undo" })).toBeVisible();
    await expect(undo(page)).toHaveCount(1);
    expect((await bar.boundingBox())!.height).toBeCloseTo(tall, 0);
    // A phone's head stays at the top with its Share: the line never needs one.
    await page.setViewportSize({ width: 390, height: 640 });
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect(page.locator(".list-head .share-button")).toBeInViewport({ ratio: 1 });
    await expect(trayShare(page)).toHaveCount(0);
    // A tablet's scrolls away.
    await page.setViewportSize({ width: 700, height: 640 });
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(page.locator(".list-head .share-button")).toBeInViewport({ ratio: 1 });
    await expect(trayShare(page)).toHaveCount(0);
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await trayShare(page).click();
    await page.locator(".share-window__link").click();
    await expect.poll(() => links(page)).toHaveLength(1);

    await page.goto("/b");
    await page.getByRole("link", { name: "New list" }).first().click();
    await expect(page.locator(".first-cards")).toBeVisible();
    await expect(page.getByText("All placed")).toHaveCount(0);
    await expect(line(page)).toHaveCount(0);
  });

  test("on its side the line stands over the board, whole", async ({ page }) => {
    await openList(page, 1);
    await page.setViewportSize({ width: 740, height: 360 });
    await place(page, "Pizza 22", "1");
    await expect(words(page)).toHaveText(PLACED);
    await expect(tray(page)).not.toHaveCSS("position", "fixed");
    const at = (await line(page).boundingBox())!;
    const first = (await page.locator(".board > .tier").first().boundingBox())!;
    expect(at.height).toBe(48);
    expect(at.y + at.height).toBeLessThanOrEqual(first.y);
  });

  for (const locale of ["en", "ru", "uk", "de", "es", "fr", "ja", "pl", "pt-BR", "tr", "ar"]) {
    test(`one line whole at every width: ${locale}`, async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 780 });
      await openList(page, 0, locale);
      const whole = async (at: string) => {
        for (const width of [320, 360, 390]) {
          await page.setViewportSize({ width, height: 780 });
          await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
          await expect(page.locator(".tray-line__share--on")).toHaveCount(1);
          expect((await line(page).boundingBox())!.height, `${at} at ${width}`).toBe(48);
          const spill = await line(page).evaluate((row) => {
            const parts = [...row.children].map((one) => one.getBoundingClientRect());
            const rtl = getComputedStyle(row).direction === "rtl";
            return {
              cut: [row, ...row.querySelectorAll<HTMLElement>("p, strong, p span")]
                .filter((one) => one.scrollWidth > one.clientWidth + 1 && one.clientWidth > 0)
                .map((one) => one.textContent),
              tall: row.querySelector("p")!.getBoundingClientRect().height > 48,
              off: parts.some((box) => box.left < 0 || box.right > window.innerWidth),
              over: parts.some(
                (box, i) =>
                  i > 0 &&
                  (rtl
                    ? box.right > parts[i - 1]!.left + 0.5
                    : box.left < parts[i - 1]!.right - 0.5),
              ),
            };
          });
          expect(spill, `${at} at ${width}`).toEqual({
            cut: [],
            tall: false,
            off: false,
            over: false,
          });
        }
      };
      await whole("untouched");
      await place(page, "Pizza 1", "2");
      await expect(page.locator(".tray-line__undo")).toBeVisible();
      await whole("all placed");
      // Back to it later: the line that says so stands over this one, and Start over
      // leaves the author's ranking with an Undo.
      await page.reload();
      await expect(page.locator(".pool__picked-up")).toBeVisible();
      await expect(page.locator(".tray-line__add")).toBeVisible();
      await whole("picked up");
      const above = (await page.locator(".pool__picked-up").boundingBox())!;
      expect(above.y + above.height).toBeLessThanOrEqual((await line(page).boundingBox())!.y);
      // Taller by that line, the tray is clear of the last row at the page's end all the same.
      const last = (await page.locator(".board > .tier").last().boundingBox())!;
      expect(last.y + last.height).toBeLessThanOrEqual((await tray(page).boundingBox())!.y);
      await page.locator(".pool__picked-up button").click();
      await expect(page.locator(".pool__picked-up")).toHaveCount(0);
      await expect(page.locator(".tray-line__undo")).toBeFocused();
      await expect(page.locator(".tray-line__hint")).toBeVisible();
      await whole("untouched, with Undo");
    });
  }
});

test("a computer's pool keeps its place and its words", async ({ page, hasTouch }) => {
  test.skip(hasTouch === true, "a phone's tray folds");
  await openList(page, 1).catch(() => undefined);
  await place(page, "Pizza 22", "1");
  await expect(line(page)).toHaveCount(0);
  await expect(page.getByText("All placed", { exact: true })).toHaveCount(0);
  await expect(
    page.locator(".list-head__bar, .ranking__bar").getByRole("button", { name: "Undo" }).first(),
  ).toBeVisible();
});

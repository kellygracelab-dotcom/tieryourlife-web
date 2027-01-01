import { expect, test, type Page } from "@playwright/test";
import { mockBackend } from "./fixtures";
import { shot, signIn } from "./signedIn";

/*
 * Share on a list of one's own (Danylo, 01.01.2027): the picture for
 * everybody, out or not, and a list that is not out gets its link by being
 * published. The window stands whole at any width, and Share has its place in
 * the head or, where there is none, in ⋮.
 */

const COLOURS = ["#b03a32", "#c06a25", "#b88a00", "#3f7d53", "#3d6b9c"];
const boardOf = (cards: number, more: Record<string, unknown> = {}) => ({
  uid: "mine",
  title: "Brawlers",
  category: "games",
  editedAt: 2_000_000,
  publishedId: null,
  tiers: [
    ...["S", "A", "B", "C", "D"].map((label, position) => ({
      uid: `t${position}`,
      label,
      caption: null,
      isPool: false,
      position,
      colorLight: COLOURS[position],
      colorDark: COLOURS[position],
    })),
    { uid: "pool", label: "Pool", isPool: true, position: 9 },
  ],
  items: Array.from({ length: cards }, (_, at) => ({
    uid: `c${at}`,
    title: `Brawler ${at}`,
    tierUid: `t${at % 5}`,
    position: at,
    imageUrl: null,
    deletedAt: null,
  })),
  ...more,
});

async function openBoard(page: Page, board: ReturnType<typeof boardOf>, locale = "en") {
  await page.addInitScript(
    ({ board, locale }) => {
      localStorage.setItem("tyl:locale", locale);
      localStorage.setItem("tyl.tips", '{"off":true,"seen":[]}');
      if (localStorage.getItem("tyl:board:mine") === null)
        localStorage.setItem("tyl:board:mine", JSON.stringify(board));
    },
    { board, locale },
  );
  await page.goto("/b/mine");
  await expect(page.locator(".list-head")).toBeVisible();
}

const share = (page: Page) => page.locator(".list-head [data-share]");
const sheet = (page: Page) => page.locator(".share-window");

test("Publish and get a link goes by the ordinary window, and the link is there when it is out", async ({
  page,
  baseURL,
}) => {
  const account = await signIn(page);
  const board = boardOf(6);
  account.boards.set(board.uid, {
    uid: board.uid,
    revision: 1,
    title: board.title,
    deleted: false,
    body: board,
  });
  await page.addInitScript(() => {
    const copied: string[] = [];
    Object.assign(window, { copied });
    Object.defineProperty(navigator, "share", { value: undefined, configurable: true });
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: async (text: string) => void copied.push(text) },
    });
  });
  await page.goto("/b/mine");
  await share(page).click();
  await expect(sheet(page)).toContainText("Everyone will be able to see this list and your name.");
  await expect(page.locator(".share-window__full:not([aria-disabled])")).toBeVisible();
  await shot(page, "share-unpublished");
  await sheet(page).getByRole("button", { name: "Publish and get a link" }).click();
  await expect(sheet(page)).toHaveCount(0);
  const publish = page.getByRole("dialog", { name: "Publish “Brawlers”" });
  await expect(publish).toBeVisible();
  expect(account.publishes).toEqual([]);

  await publish.getByRole("button", { name: "Publish", exact: true }).click();
  const link = `${new URL(baseURL!).origin}/l/L1`;
  await expect(sheet(page).locator(".share-window__address input")).toHaveValue(link);
  await expect(publish).toHaveCount(0);
  expect(account.publishes).toHaveLength(1);
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { copied: string[] }).copied))
    .toEqual([link]);
  await shot(page, "share-just-published");
  await page.keyboard.press("Escape");
  await expect(sheet(page)).toHaveCount(0);
  await expect(share(page)).toHaveClass(/btn--filled/);
});

test("the whole list or the short picture from 41 cards: nothing moves between the two", async ({
  page,
}) => {
  await mockBackend(page);
  await openBoard(page, boardOf(40));
  await share(page).click();
  await expect(page.locator(".share-window__full:not([aria-disabled])")).toBeVisible();
  await expect(sheet(page).getByRole("radio")).toHaveCount(0);

  await page.evaluate(
    (board) => localStorage.setItem("tyl:board:mine", JSON.stringify(board)),
    boardOf(90),
  );
  await page.reload();
  await share(page).click();
  await expect(page.locator(".share-window__full:not([aria-disabled])")).toBeVisible();
  const before = await sheet(page).boundingBox();
  const button = await page.locator(".share-window__full").boundingBox();
  await sheet(page).getByRole("radio", { name: "Short" }).click();
  await expect(page.locator(".share-window__full:not([aria-disabled])")).toBeVisible();
  expect(await sheet(page).boundingBox()).toEqual(before);
  expect(await page.locator(".share-window__full").boundingBox()).toEqual(button);
  expect(
    await page
      .locator(".share-window__canvas canvas")
      .evaluate((canvas) => (canvas as HTMLCanvasElement).height),
  ).toBe(1350);

  // Large at a press, and Escape leaves the window there.
  await page.locator(".share-window__picture").click();
  const large = page.locator(".held-picture--look");
  await expect(large.getByRole("img")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(large).toHaveCount(0);
  await expect(sheet(page)).toBeVisible();
});

for (const locale of ["en", "ru", "de", "ar"]) {
  test(`one's own list has Share and its window whole at every width: ${locale}`, async ({
    page,
    hasTouch,
  }) => {
    test.setTimeout(120_000);
    await mockBackend(page);
    await openBoard(page, boardOf(60), locale);
    for (const [width, height] of [
      [320, 640],
      [360, 740],
      [390, 664],
      ...(hasTouch
        ? []
        : [
            [600, 900],
            [740, 400],
            [768, 1024],
            [1024, 768],
            [1365, 768],
            [1440, 900],
          ]),
    ] as [number, number][]) {
      const at = `${locale} ${width}x${height}`;
      await page.setViewportSize({ width, height });
      // ⋮ is never pushed off, whatever else the head has.
      const more = page.locator(".list-head__tools > .menu:last-child > summary");
      await expect(more).toBeVisible();
      await expect
        .poll(async () => {
          const box = (await more.boundingBox())!;
          return box.x >= 0 && box.x + box.width <= width;
        }, at)
        .toBe(true);
      // Room for it from 360 on; on the narrowest phones Publish is too long a word in two languages.
      if (width === 320 && (locale === "ru" || locale === "de")) {
        await expect(share(page)).toBeHidden();
        await more.click();
        await page.locator(".list-head__tools > .menu:last-child .menu__action").first().click();
      } else await share(page).click();
      await expect(page.locator(".share-window__full:not([aria-disabled])")).toBeVisible();
      await shot(page, `share-own-${locale}-${width}x${height}`);
      const seen = await sheet(page).evaluate((element) => {
        const window = element.getBoundingClientRect();
        const parts = [
          ".share-window__place",
          ".share-window__act.btn--filled",
          ".share-window__publish",
          ".share-window__note",
        ].map((one) => element.querySelector(one)!.getBoundingClientRect());
        return {
          inside:
            window.left >= 0 &&
            window.top >= 0 &&
            window.right <= innerWidth &&
            window.bottom <= innerHeight,
          // The picture, both buttons and what publishing means, without a scroll.
          cut: parts.filter((part) => part.top < window.top || part.bottom > window.bottom).length,
          picture: Math.round(parts[0]!.height),
          spill: [...element.querySelectorAll<HTMLElement>("button, p, h2")]
            .filter((one) => one.scrollWidth > one.clientWidth + 1)
            .map((one) => one.textContent),
        };
      });
      expect(seen, at).toMatchObject({ inside: true, cut: 0, spill: [] });
      expect(seen.picture, at).toBeGreaterThanOrEqual(200);
      await page.keyboard.press("Escape");
      await expect(sheet(page)).toHaveCount(0);
    }
  });
}

test("the buttons stand where they stood while they say what they did", async ({
  page,
  hasTouch,
}) => {
  await mockBackend(page);
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "share", { value: undefined, configurable: true });
    Object.defineProperty(window, "ClipboardItem", {
      value: class {
        data: Record<string, Promise<Blob>>;
        constructor(data: Record<string, Promise<Blob>>) {
          this.data = data;
        }
      },
      configurable: true,
    });
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async () => undefined,
        write: async ([item]: { data: Record<string, Promise<Blob>> }[]) =>
          void (await Promise.all(Object.values(item!.data))),
      },
    });
  });
  await openBoard(page, boardOf(12, { publishedId: "L1", publishedEditedAt: 2_000_000 }), "uk");
  const stand = () =>
    page.locator(".share-window__act").evaluateAll((acts) =>
      acts.map((act) => {
        const { x, y, width, height } = act.getBoundingClientRect();
        return [x, y, width, height].map(Math.round).join();
      }),
    );
  for (const width of [700, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await share(page).click();
    await expect(page.locator(".share-window__full:not([aria-disabled])")).toBeVisible();
    const before = await stand();
    if (!hasTouch) {
      await page.locator(".share-window__copy").click();
      await expect(page.locator(".share-window__copy")).toHaveAccessibleName(
        "Картинку скопійовано",
      );
      expect(await stand(), `${width}`).toEqual(before);
    }
    await page.locator(".share-window__link").click();
    await expect(page.locator(".share-window__link")).toHaveAccessibleName("Посилання скопійовано");
    expect(await stand(), `${width}`).toEqual(before);
    await shot(page, `share-copied-uk-${width}`);
    await page.keyboard.press("Escape");
    await expect(sheet(page)).toHaveCount(0);
  }
});

for (const cards of [267, 30]) {
  test(`the button that opens the picture stands beside it: ${cards} cards`, async ({
    page,
    hasTouch,
  }) => {
    test.setTimeout(90_000);
    await mockBackend(page);
    for (const locale of ["en", "ar"]) {
      await openBoard(page, boardOf(cards), locale);
      for (const [width, height] of [
        [320, 640],
        [390, 844],
        ...(hasTouch
          ? []
          : [
              [600, 400],
              [700, 900],
              [740, 400],
              [800, 900],
              [820, 1180],
              [1440, 900],
            ]),
      ] as [number, number][]) {
        const at = `${cards} ${locale} ${width}x${height}`;
        await page.setViewportSize({ width, height });
        await share(page).click();
        const full = page.locator(".share-window__full:not([aria-disabled])");
        await expect(full).toBeVisible();
        for (const kind of await sheet(page)
          .getByRole("radio")
          .all()
          .then((all) => (all.length > 0 ? all : [null]))) {
          await kind?.click();
          await expect(full).toBeVisible();
          const seen = await page.locator(".share-window__place").evaluate((place) => {
            const rtl = document.documentElement.dir === "rtl";
            const picture = place.querySelector(".share-window__picture")!.getBoundingClientRect();
            // The circle that is seen, without the edge that is only pressed.
            const whole = place.querySelector(".share-window__full")!.getBoundingClientRect();
            const button = new DOMRect(whole.x + 4, whole.y + 4, whole.width - 8, whole.height - 8);
            const box = place.getBoundingClientRect();
            return {
              gap: Math.round(rtl ? picture.left - button.right : button.left - picture.right),
              level: Math.round(button.top - picture.top),
              end: Math.round(rtl ? button.left - box.left : box.right - button.right),
              start: Math.round(rtl ? box.right - picture.right : picture.left - box.left),
              below: Math.round(picture.bottom - box.bottom),
              round: [Math.round(button.width), Math.round(button.height)],
              side:
                innerWidth >= 600 && (innerWidth >= 800 || innerHeight < 600)
                  ? Math.round(
                      document.querySelector(".share-window__side")!.getBoundingClientRect().width,
                    )
                  : null,
            };
          });
          expect(seen.gap, at).toBeGreaterThanOrEqual(8);
          expect(seen.start, at).toBeGreaterThanOrEqual(0);
          expect(seen.below, at).toBeLessThanOrEqual(0);
          expect([seen.level, seen.end, ...seen.round], at).toEqual([0, 0, 40, 40]);
          if (seen.side !== null) expect(seen.side, at).toBeGreaterThanOrEqual(303);
        }
        await shot(page, `share-beside-${cards}-${locale}-${width}x${height}`);
        await page.keyboard.press("Escape");
        await expect(sheet(page)).toHaveCount(0);
      }
    }
  });
}

// Chrome writes a canvas to a file when the page is idle, and may put it off for seconds: on CI
// the whole picture stood there and its buttons waited for the file (01.01.2027).
test("the picture is ready although the browser puts writing its file off", async ({ page }) => {
  await mockBackend(page);
  await page.addInitScript(() => {
    HTMLCanvasElement.prototype.toBlob = () => undefined;
  });
  await openBoard(page, boardOf(267));
  await share(page).click();
  await expect(page.locator(".share-window__full:not([aria-disabled])")).toBeVisible();
  const saved = page.waitForEvent("download");
  await sheet(page).getByRole("button", { name: "Save picture" }).click();
  const file = await (await saved).path();
  const { readFile } = await import("node:fs/promises");
  const bytes = await readFile(file);
  expect([...bytes.subarray(0, 3)]).toEqual([0xff, 0xd8, 0xff]);
  expect(bytes.length).toBeGreaterThan(50_000);
});

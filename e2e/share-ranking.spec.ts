import { expect, test, type Page } from "@playwright/test";
import { CODE, LIST_ID, list, mockBackend } from "./fixtures";

/*
 * Share on somebody else's list (UX review of 23.12, items 2 and 3): one
 * press for the link while the board shows the author's ranking; with one's
 * own on it, the window every list has: the ranking's picture and the link to it.
 * And the picture itself: photos keep their proportions in the upright cards.
 */

/** A photo of any shape with a round plate in its middle, as much across as down. */
const plate = (width: number, height: number) => {
  const r = Math.min(width, height) / 4;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#204060"/><circle cx="${width / 2}" cy="${height / 2}" r="${r}" fill="#ff00ff"/></svg>`;
};
const SHAPES: Record<string, string> = {
  square: plate(1200, 1200),
  wide: plate(1600, 900),
  tall: plate(900, 1600),
};
const TITLES = ["Square", "Wide", "Tall"];
const pizza = {
  ...list,
  title: "Pizza styles",
  items: Object.keys(SHAPES).map((shape, at) => ({
    title: TITLES[at]!,
    imageUrl: `https://img.test/${shape}.svg`,
    tierIndex: at === 2 ? null : 0,
  })),
};

interface Taken {
  links: string[];
  pictures: { type: string; size: number }[];
  sent: { files: string[]; text: string }[];
}

/**
 * Every request answered here. The clipboard and the share sheet are the
 * page's own stand-ins, which write down what they were given: a browser's
 * real ones ask the person, each in its own way.
 */
async function openList(
  page: Page,
  baseURL: string | undefined,
  { sheet = false, locale = "en", copies = true, served = pizza } = {},
) {
  const origin = new URL(baseURL ?? "http://127.0.0.1").origin;
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin === origin && !/^\/(api|lists)\//.test(url.pathname)) return route.fallback();
    return route.abort();
  });
  await mockBackend(page);
  await page.route(`**/lists/${LIST_ID}`, (route) => route.fulfill({ json: served }));
  await page.route("https://img.test/**", (route) => {
    const shape = /(square|wide|tall)/.exec(route.request().url())?.[1] ?? "square";
    return route.fulfill({
      contentType: "image/svg+xml",
      headers: { "access-control-allow-origin": "*" },
      body: SHAPES[shape]!,
    });
  });
  await page.addInitScript(
    ({ sheet, locale, copies }) => {
      if (locale !== "en") localStorage.setItem("tyl:locale", locale);
      const taken: Taken = { links: [], pictures: [], sent: [] };
      Object.assign(window, { taken });
      class Item {
        data: Record<string, Promise<Blob>>;
        constructor(data: Record<string, Promise<Blob>>) {
          this.data = data;
        }
      }
      Object.defineProperty(window, "ClipboardItem", {
        value: copies ? Item : undefined,
        configurable: true,
      });
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: {
          writeText: async (text: string) => void taken.links.push(text),
          write: async (items: Item[]) => {
            const picture = await items[0]!.data["image/png"]!;
            taken.pictures.push({ type: picture.type, size: picture.size });
          },
        },
      });
      Object.defineProperty(navigator, "canShare", {
        value: sheet ? () => true : undefined,
        configurable: true,
      });
      Object.defineProperty(navigator, "share", {
        configurable: true,
        value: sheet
          ? async (data: ShareData) =>
              void taken.sent.push({
                files: (data.files ?? []).map((file) => file.name),
                text: data.text ?? data.url ?? "",
              })
          : undefined,
      });
    },
    { sheet, locale, copies },
  );
  await page.goto(`/l/${LIST_ID}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(served.title);
}

const taken = (page: Page) => page.evaluate(() => (window as unknown as { taken: Taken }).taken);
const share = (page: Page) => page.locator(".list-head__share");
const sheetOf = (page: Page) => page.getByRole("dialog", { name: "Share your ranking" });
/** The picture, drawn to its last cover: it can be opened large only then. */
const picture = (page: Page) => page.locator(".share-window__picture:has(.share-window__full)");
const canvas = (page: Page) => page.locator(".share-window__canvas canvas");

/** The card still in the deck goes to the first tier: the board is one's own from here on. */
async function placeTall(page: Page) {
  await page.getByRole("button", { name: "Tall", exact: true }).click();
  await page.keyboard.press("1");
  await expect(page.getByRole("tab", { name: /Unsaved/ })).toHaveAttribute("aria-selected", "true");
}

test("the author's ranking is a link in one press; one's own opens the window with its picture", async ({
  page,
  baseURL,
  hasTouch,
}) => {
  await openList(page, baseURL);
  const link = `${new URL(baseURL!).origin}/l/${LIST_ID}`;
  await share(page).click();
  await expect(page.locator(".snackbar")).toContainText("Link copied");
  await expect(sheetOf(page)).toHaveCount(0);
  expect((await taken(page)).links).toEqual([link]);

  await placeTall(page);
  await share(page).click();
  const sheet = sheetOf(page);
  await expect(sheet).toBeVisible();
  await expect(sheet.locator(".share-window__act").first()).toBeFocused();
  // The place holds the picture's room from the start: nothing moves when it comes.
  const before = await sheet.boundingBox();
  await expect(picture(page)).toBeVisible();
  expect(await sheet.boundingBox()).toEqual(before);
  await expect(picture(page)).toHaveAccessibleName("View picture: My ranking · Pizza styles");

  const download = page.waitForEvent("download");
  await sheet.getByRole("button", { name: "Save picture" }).click();
  expect((await download).suggestedFilename()).toBe("pizza-styles-tieryourlife.jpg");
  await expect(page.locator(".snackbar")).toContainText("Picture saved to your downloads");
  // It stays: the link may be wanted too.
  await expect(sheet).toBeVisible();

  if (!hasTouch) {
    await sheet.getByRole("button", { name: "Copy picture" }).click();
    await expect(sheet.getByRole("button", { name: "Picture copied" })).toBeVisible();
    const [copied] = (await taken(page)).pictures;
    expect(copied?.type).toBe("image/png");
    expect(copied?.size).toBeGreaterThan(1000);
    await expect(sheet.getByRole("button", { name: "Copy picture" })).toBeVisible();
  }

  await sheet.getByRole("button", { name: /Link to the list/ }).click();
  await expect(page.locator(".snackbar")).toContainText("Link copied");
  expect((await taken(page)).links).toEqual([link, link]);
  await sheet.getByRole("button", { name: "Close" }).click();
  await expect(sheet).toHaveCount(0);
  await expect(share(page)).toBeFocused();

  // The author's tab: the board shows their ranking, and Share is the link again.
  await page.getByRole("tab", { name: "Author’s ranking" }).click();
  await share(page).click();
  await expect.poll(async () => (await taken(page)).links.length).toBe(3);
  await expect(sheet).toHaveCount(0);

  // One's own, saved: the window still.
  await page.getByRole("tab", { name: "Yours · Unsaved" }).click();
  await page.locator(".list-head__save").click();
  await expect(page.locator(".snackbar")).toContainText("Saved to your lists.");
  await share(page).click();
  await expect(sheet).toBeVisible();
});

test("nothing left in the tiers: one press copies the link", async ({ page, baseURL }) => {
  await openList(page, baseURL);
  await page.locator(".ranking__stand-in").click();
  await expect(page.getByText("0 of 3 placed")).toBeVisible();
  await share(page).click();
  await expect(sheetOf(page)).toHaveCount(0);
  await expect.poll(async () => (await taken(page)).links.length).toBe(1);
});

test("Escape and a press outside close the window, and nothing else", async ({ page, baseURL }) => {
  await openList(page, baseURL);
  await placeTall(page);
  const sheet = sheetOf(page);
  await share(page).click();
  await expect(sheet).toBeVisible();
  // The board's keys wait while the window is open.
  await page.keyboard.press("2");
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
  await expect(share(page)).toBeFocused();
  await expect(page.getByText("3 of 3 placed").first()).toBeAttached();

  await share(page).click();
  await expect(sheet).toBeVisible();
  await page.mouse.click(4, 4);
  await expect(sheet).toHaveCount(0);
  await expect(share(page)).toBeFocused();

  // Tab goes round inside it.
  await share(page).click();
  for (let step = 0; step < 6; step++) {
    await page.keyboard.press("Tab");
    expect(await sheet.evaluate((box) => box.contains(document.activeElement))).toBe(true);
  }
});

test("Back closes the window and stays on the list, then leaves it", async ({ page, baseURL }) => {
  await openList(page, baseURL);
  // Come to the list from another page of the site: a ranking of it, by its title.
  await page.route(`**/api/rank/${CODE}`, (route) =>
    route.fulfill({
      json: {
        code: CODE,
        listId: LIST_ID,
        listAvailable: true,
        createdAt: 0,
        rows: [[1], [0]],
        snapshot: pizza,
      },
    }),
  );
  await page.goto(`/r/${CODE}`);
  await page.getByRole("link", { name: "Pizza styles" }).click();
  await placeTall(page);
  await share(page).click();
  await expect(sheetOf(page)).toBeVisible();
  await page.evaluate(() => history.back());
  await expect(sheetOf(page)).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(`/l/${LIST_ID}$`));
  await expect(share(page)).toBeFocused();
  await page.evaluate(() => history.back());
  await expect(page).toHaveURL(new RegExp(`/r/${CODE}$`));
});

test("a phone hands the picture to its share sheet, with the list's link beside it", async ({
  page,
  baseURL,
  hasTouch,
}) => {
  test.skip(!hasTouch, "a computer saves the file");
  await openList(page, baseURL, { sheet: true, copies: false });
  await placeTall(page);
  await share(page).click();
  const sheet = sheetOf(page);
  await expect(picture(page)).toBeVisible();
  await expect(sheet.getByRole("button", { name: "Copy picture" })).toHaveCount(0);
  await sheet.getByRole("button", { name: "Share image" }).click();
  await expect.poll(async () => (await taken(page)).sent.length).toBe(1);
  await expect(sheet).toBeVisible();
  const { sent } = await taken(page);
  expect(sent).toEqual([
    {
      files: ["pizza-styles-tieryourlife.jpg"],
      text: `Pizza styles\n${new URL(baseURL!).origin}/l/${LIST_ID}`,
    },
  ]);
});

/** A browser that refuses the clipboard; its older copy command answers [command]. */
const refuseClipboard = (page: Page, command: boolean) =>
  page.evaluate((allowed) => {
    navigator.clipboard.writeText = () => Promise.reject(new DOMException("no", "NotAllowedError"));
    Object.assign(window, { byCommand: [] });
    document.execCommand = () => {
      const field = document.activeElement as HTMLTextAreaElement;
      (window as unknown as { byCommand: string[] }).byCommand.push(field.value);
      return allowed;
    };
  }, command);

test("a link the clipboard refuses is copied the older way", async ({ page, baseURL }) => {
  await openList(page, baseURL);
  await refuseClipboard(page, true);
  await share(page).click();
  await expect(page.locator(".snackbar")).toContainText("Link copied");
  expect(
    await page.evaluate(() => (window as unknown as { byCommand: string[] }).byCommand),
  ).toEqual([`${new URL(baseURL!).origin}/l/${LIST_ID}`]);
});

for (const locale of ["en", "ar"]) {
  test(`a link that cannot be copied at all is there to be selected: ${locale}`, async ({
    page,
    baseURL,
  }) => {
    await openList(page, baseURL, { locale });
    await refuseClipboard(page, false);
    await share(page).click();
    const notice = page.locator(".snackbar");
    const field = notice.getByRole("textbox");
    const link = `${new URL(baseURL!).origin}/l/${LIST_ID}`;
    await expect(field).toHaveValue(link);
    const box = (await notice.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
    await field.click();
    expect(
      await field.evaluate((element) => {
        const { value, selectionStart, selectionEnd } = element as HTMLInputElement;
        return value.slice(selectionStart!, selectionEnd!);
      }),
    ).toBe(link);
    await notice.getByRole("button").click();
    await expect(notice).toHaveCount(0);
  });
}

test("inside another app, which saves no files, the picture is shown to be held", async ({
  page,
  baseURL,
}) => {
  await page.addInitScript(() => {
    const own = navigator.userAgent;
    Object.defineProperty(navigator, "userAgent", { get: () => `${own} Barcelona 361.0.0.46` });
  });
  await openList(page, baseURL);
  await placeTall(page);
  await share(page).click();
  const sheet = sheetOf(page);
  await expect(picture(page)).toBeVisible();
  let downloads = 0;
  page.on("download", () => (downloads += 1));
  const main = sheet.getByRole("button", { name: "Save picture" });
  await main.click();

  const view = page.getByRole("dialog", { name: "Save picture" });
  const large = view.getByRole("img");
  await expect(large).toBeVisible();
  await expect(view).toContainText("Press and hold the picture to save it.");
  await expect(view.getByRole("button", { name: "Close" })).toBeFocused();
  // Whole on the screen, its own shape kept, nothing over it: this is what a finger holds.
  const seen = await large.evaluate((element) => {
    const image = element as HTMLImageElement;
    const box = image.getBoundingClientRect();
    const middle = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
    return {
      whole: box.top >= 0 && box.left >= 0 && box.bottom <= innerHeight && box.right <= innerWidth,
      bent: Math.abs(box.width / box.height - image.naturalWidth / image.naturalHeight),
      held: middle === image,
      hint: document.querySelector(".held-picture__hint")!.getBoundingClientRect().bottom,
      screen: innerHeight,
    };
  });
  expect(seen).toMatchObject({ whole: true, held: true });
  expect(seen.bent).toBeLessThan(0.02);
  expect(seen.hint).toBeLessThanOrEqual(seen.screen);

  // Back closes the picture alone, and the window is there to choose something else.
  await page.evaluate(() => history.back());
  await expect(view).toHaveCount(0);
  await expect(sheet).toBeVisible();
  await expect(page.locator(".snackbar")).toHaveCount(0);
  await expect(main).toBeFocused();
  await main.click();
  await expect(view).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(view).toHaveCount(0);
  await expect(sheet).toBeVisible();
  expect(downloads).toBe(0);
});

test("a picture that could not be made says so, and the next press makes it", async ({
  page,
  baseURL,
}) => {
  await openList(page, baseURL);
  await placeTall(page);
  await page.evaluate(() => {
    const real = HTMLCanvasElement.prototype.toBlob;
    HTMLCanvasElement.prototype.toBlob = (done) => done(null);
    Object.assign(window, { mend: () => (HTMLCanvasElement.prototype.toBlob = real) });
  });
  await share(page).click();
  const sheet = sheetOf(page);
  await expect(sheet.getByRole("alert")).toHaveText("Could not make the image. Try again.");
  await page.evaluate(() => void (window as unknown as { mend: () => void }).mend());
  const download = page.waitForEvent("download");
  await sheet.getByRole("button", { name: "Save picture" }).click();
  await download;
  await expect(sheet.getByRole("alert")).toHaveCount(0);
});

test("round stays round in the picture: a square, a wide and a tall photo", async ({
  page,
  baseURL,
}) => {
  await openList(page, baseURL);
  await placeTall(page);
  await share(page).click();
  await expect(picture(page)).toBeVisible();
  const read = () =>
    canvas(page).evaluate((element) => {
      const drawn = element as HTMLCanvasElement;
      const copy = document.createElement("canvas");
      copy.width = drawn.width;
      copy.height = drawn.height;
      const context = copy.getContext("2d")!;
      context.drawImage(drawn, 0, 0);
      // The first tier's first three cards (WHOLE in picturePlan.ts): 150 wide, 5 apart.
      return [0, 1, 2].map((at) => {
        const [width, height] = [150, 218];
        const { data } = context.getImageData(124 + at * 155, 188, width, height);
        const xs: number[] = [];
        const ys: number[] = [];
        for (let y = 0; y < height; y++) {
          for (let x = 0; x < width; x++) {
            const i = (y * width + x) * 4;
            if (data[i]! > 200 && data[i + 1]! < 60 && data[i + 2]! > 200) {
              xs.push(x);
              ys.push(y);
            }
          }
        }
        return {
          width: Math.max(...xs) - Math.min(...xs) + 1,
          height: Math.max(...ys) - Math.min(...ys) + 1,
        };
      });
    });
  // Safari now and then draws a finished picture blank on the test's canvas
  // (CI, 24.12: the picture itself was right). A blank is read again; a plate
  // that is really missing still fails.
  let plates: Awaited<ReturnType<typeof read>> = [];
  await expect
    .poll(async () => {
      plates = await read();
      return plates.map(({ width }) => width > 30);
    })
    .toEqual([true, true, true]);
  for (const { width, height } of plates) {
    expect(width).toBeGreaterThan(30);
    expect(Math.abs(width - height)).toBeLessThanOrEqual(2);
  }
});

const TITLE: Record<string, string> = {
  en: "Share your ranking",
  ru: "Поделиться своим рейтингом",
  de: "Deine Rangliste teilen",
  ar: "شارك ترتيبك",
};
for (const locale of Object.keys(TITLE)) {
  test(`the window stands whole in the screen at every width: ${locale}`, async ({
    page,
    baseURL,
    hasTouch,
  }) => {
    await openList(page, baseURL, { locale });
    await placeAny(page);
    for (const width of hasTouch ? [320, 360, 390] : [320, 360, 390, 640, 800, 1280]) {
      await page.setViewportSize({ width, height: 700 });
      await share(page).click();
      const sheet = page.getByRole("dialog", { name: TITLE[locale]! });
      await expect(picture(page)).toBeVisible();
      const box = (await sheet.boundingBox())!;
      const at = `${locale} at ${width}`;
      expect(box.x, at).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width, at).toBeLessThanOrEqual(width);
      expect(box.y, at).toBeGreaterThanOrEqual(0);
      expect(box.y + box.height, at).toBeLessThanOrEqual(700);
      // No word cut and nothing past an edge.
      const spill = await sheet.evaluate((element) =>
        [element, ...element.querySelectorAll<HTMLElement>("button, p, h2")]
          .filter((one) => one.scrollWidth > one.clientWidth + 1)
          .map((one) => one.textContent),
      );
      expect(spill, at).toEqual([]);
      if (width >= 600) {
        // In the middle of the screen.
        expect(Math.abs(box.x + box.width / 2 - width / 2), at).toBeLessThanOrEqual(1);
        expect(Math.abs(box.y + box.height / 2 - 350), at).toBeLessThanOrEqual(1);
      } else {
        expect(box.y + box.height, at).toBe(700);
        expect(box.width, at).toBe(width);
      }
      await page.keyboard.press("Escape");
      await expect(sheet).toHaveCount(0);
    }
  });
}

/** One's own board in any language: the card in the deck to the first tier. */
async function placeAny(page: Page) {
  await page.getByRole("button", { name: "Tall", exact: true }).click();
  await page.keyboard.press("1");
  await expect(page.locator(".version-tabs [role=tab]")).toHaveCount(2);
}

test("a list of 150 pictured cards: the window comes at once, and the page is not held up", async ({
  page,
  baseURL,
  browserName,
}) => {
  const shapes = Object.keys(SHAPES);
  const items = Array.from({ length: 150 }, (_, at) => ({
    title: at === 149 ? "Tall" : `Card ${at}`,
    imageUrl: `https://img.test/${shapes[at % 3]!}-${at}.svg`,
    tierIndex: at === 149 ? null : at % 2,
  }));
  await openList(page, baseURL, {
    served: { ...pizza, itemCount: 150, items },
  });
  await placeTall(page);
  if (browserName === "chromium") {
    await page.evaluate(() => {
      const long: number[] = [];
      Object.assign(window, { long });
      new PerformanceObserver((seen) => {
        for (const entry of seen.getEntries()) long.push(entry.duration);
      }).observe({ type: "longtask" });
    });
  }
  await share(page).click();
  await expect(sheetOf(page)).toBeVisible();
  await expect(picture(page)).toBeVisible({ timeout: 20_000 });
  if (browserName === "chromium") {
    const long = await page.evaluate(() => (window as unknown as { long: number[] }).long);
    // Generous for a busy machine: drawn from full-size photos it was one task of four seconds.
    expect(Math.max(0, ...long), `long tasks, ms: ${long.join(", ")}`).toBeLessThan(1000);
  }
});

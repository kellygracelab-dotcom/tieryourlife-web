import { expect, test, type Page } from "@playwright/test";
import { LIST_ID, list, mockBackend } from "./fixtures";
import { shot } from "./signedIn";

/*
 * A card's picture seen whole (Designer, 25.12.2026, Danylo's yes the same
 * day): from the panel once a card is picked, from the card's menu and from
 * its window on a phone. The board under it waits as it was.
 */

const LABELS = ["S", "A", "B", "C", "D"];
const COLOURS = ["#b03a32", "#c06a25", "#b88a00", "#3f7d53", "#3d6b9c"];
/** The card with no picture, and one whose file is small. */
const BARE = 3;
const SMALL = 5;

async function open(page: Page, width: number, height: number, cards = 12) {
  await mockBackend(page);
  await page.route("**/lists/stats", (route) => route.fulfill({ json: {} }));
  await page.route("https://img.test/**", (route) => {
    const n = Number(/(\d+)\.svg/.exec(route.request().url())![1]);
    const [w, h] = n === SMALL ? [160, 220] : n % 2 === 0 ? [1200, 800] : [800, 1200];
    return route.fulfill({
      contentType: "image/svg+xml",
      body: `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="hsl(${n * 47} 50% 45%)"/></svg>`,
    });
  });
  await page.route(`**/lists/${LIST_ID}`, (route) =>
    route.fulfill({
      json: {
        ...list,
        title: "Animals",
        itemCount: cards,
        tiers: LABELS.map((label, at) => ({
          label,
          caption: null,
          colorLight: COLOURS[at],
          colorDark: COLOURS[at],
        })),
        items: Array.from({ length: cards }, (_, n) => ({
          title: `Animal ${n}`,
          imageUrl: n === BARE ? null : `https://img.test/${n}.svg`,
          tierIndex: null,
          attribution: { source: "wikimedia", author: "Jane", license: "CC BY 4.0" },
        })),
      },
    }),
  );
  await page.setViewportSize({ width, height });
  await page.goto(`/l/${LIST_ID}`);
  await expect(tile(page, 0)).toBeVisible();
}

const tile = (page: Page, n: number) => page.locator(`.tile[data-item="${n}"]`);
const view = (page: Page) => page.locator(".picture-view");
/** The large picture as it is drawn. */
const drawn = async (page: Page) => {
  const picture = page.locator(".picture-view__stage img").last();
  await expect(picture).toHaveCSS("opacity", "1");
  return (await picture.boundingBox())!;
};

for (const colorScheme of ["light", "dark"] as const) {
  test.describe(`with a mouse, ${colorScheme}`, () => {
    test.use({ colorScheme });

    test("View picture, the arrows, and the board's keys afterwards", async ({
      page,
      hasTouch,
    }) => {
      test.skip(hasTouch, "a computer's");
      await open(page, 1440, 900);
      const pool = await page.locator(".pool__items").boundingBox();
      await expect(page.getByRole("button", { name: "View picture" })).toHaveCount(0);
      await tile(page, 2).click();
      const button = page.getByRole("button", { name: "View picture" });
      await expect(button).toBeVisible();
      // Nothing moved for it.
      expect(await page.locator(".pool__items").boundingBox()).toEqual(pool);
      await button.click();
      // The card without a picture is neither shown nor counted.
      await expect(view(page)).toHaveAccessibleName("Animal 2, Cards left, 3 of 11");
      const box = await drawn(page);
      expect(box.width / box.height).toBeCloseTo(1.5, 1);
      await shot(page, `view-1440-${colorScheme}`);
      await page.keyboard.press("ArrowRight");
      await expect(view(page)).toHaveAccessibleName("Animal 4, Cards left, 4 of 11");
      // A tier's number does nothing here.
      await page.keyboard.press("1");
      await page.keyboard.press("ArrowRight");
      await expect(view(page)).toHaveAccessibleName("Animal 5, Cards left, 5 of 11");
      // A small file is not blown up: 1.25 of its own pixels at most.
      expect((await drawn(page)).width).toBeLessThanOrEqual(201);
      await page.keyboard.press("Escape");
      await expect(view(page)).toHaveCount(0);
      await expect(tile(page, 2)).toBeFocused();
      await expect(tile(page, 2)).toHaveAttribute("aria-pressed", "true");
      await expect(page.locator(".tier .tile")).toHaveCount(0);
      // The arrows move the card along its row and a number places it, as before.
      const order = () =>
        page
          .locator(".pool__items .tile")
          .evaluateAll((tiles) => tiles.slice(0, 4).map((one) => one.getAttribute("data-item")));
      await page.keyboard.press("ArrowRight");
      await expect.poll(order).toEqual(["0", "1", "3", "2"]);
      await tile(page, BARE).click();
      await expect(page.getByRole("button", { name: "View picture" })).toHaveCount(0);
      await page.keyboard.press("2");
      await expect(page.locator(".tier").nth(1).locator(".tile")).toHaveCount(1);
    });
  });
}

test("the menu has it second, and gives the card back", async ({ page, hasTouch }) => {
  test.skip(hasTouch, "a computer's");
  await open(page, 1440, 900);
  await tile(page, 1).click({ button: "right" });
  const items = page.getByRole("menu").getByRole("menuitem");
  await expect(items.nth(0)).toContainText("Move to a tier");
  await expect(items.nth(1)).toHaveText("View picture");
  await items.nth(1).click();
  await expect(view(page)).toHaveAccessibleName(/^Animal 1, /);
  await expect(view(page).getByRole("button", { name: "Close" })).toBeFocused();
  await view(page).getByRole("button", { name: "Close" }).click();
  await expect(tile(page, 1)).toBeFocused();
  await page.keyboard.press("1");
  await expect(page.locator(".tier").first().locator(".tile")).toHaveCount(1);
  // A card with no picture has no such item.
  await tile(page, BARE).click({ button: "right" });
  await expect(page.getByRole("menuitem", { name: "Move to a tier" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "View picture" })).toHaveCount(0);
});

test("a list of 266 cards opens and turns at once, asking only for the pictures beside", async ({
  page,
  hasTouch,
}) => {
  test.skip(hasTouch, "a computer's");
  await open(page, 1440, 900, 266);
  await tile(page, 100).scrollIntoViewIfNeeded();
  await tile(page, 100).click();
  await page.getByRole("button", { name: "View picture" }).click();
  await expect(view(page)).toHaveAccessibleName("Animal 100, Cards left, 100 of 265");
  for (let n = 0; n < 20; n++) await page.keyboard.press("ArrowRight");
  await expect(view(page)).toHaveAccessibleName("Animal 120, Cards left, 120 of 265");
  await drawn(page);
  await page.keyboard.press("Escape");
  await expect(tile(page, 100)).toBeFocused();
});

for (const [width, height] of [
  [320, 568],
  [600, 900],
] as const) {
  test(`with a finger at ${width}: the panel's row, the card's window, the whole picture`, async ({
    page,
    hasTouch,
  }) => {
    test.skip(!hasTouch, "a phone's");
    await open(page, width, height);
    const tray = await page.locator(".pool").boundingBox();
    await tile(page, 1).tap();
    const row = page.locator(".picked-card");
    await expect(row).toContainText("Animal 1");
    expect(await page.locator(".pool").boundingBox()).toEqual(tray);
    await row.getByRole("button", { name: "View picture" }).tap();
    const box = await drawn(page);
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width + 0.5);
    await shot(page, `view-${width}`);
    for (const name of ["Close", "Previous picture", "Next picture"]) {
      const target = (await view(page).getByRole("button", { name }).boundingBox())!;
      expect(Math.min(target.width, target.height)).toBeGreaterThanOrEqual(48);
    }
    await view(page).getByRole("button", { name: "Next picture" }).tap();
    await expect(view(page)).toHaveAccessibleName(/^Animal 2, /);
    await view(page).getByRole("button", { name: "Close" }).tap();
    await expect(view(page)).toHaveCount(0);

    // Twice on the card: its own window, every tier in reach under the picture.
    const sheet = page.getByRole("dialog", { name: "Animal 1" });
    await expect(async () => {
      // Two taps have 300 ms between them; a busy machine may be slower once.
      await page.waitForTimeout(400);
      await tile(page, 1).tap();
      await tile(page, 1).tap();
      await expect(sheet).toBeVisible({ timeout: 500 });
    }).toPass({ timeout: 15_000 });
    for (const label of LABELS) {
      const tier = sheet.locator(".move-sheet__tier", { hasText: label });
      await expect(tier).toBeInViewport({ ratio: 0.99 });
    }
    await shot(page, `sheet-${width}`);
    await sheet.getByRole("button", { name: "View picture" }).tap();
    await expect(view(page)).toHaveAccessibleName(/^Animal 1, /);
    await view(page).getByRole("button", { name: "Close" }).tap();
    await expect(sheet.getByRole("button", { name: "View picture" })).toBeFocused();
    await sheet.locator(".move-sheet__tier", { hasText: "B" }).tap();
    await expect(sheet).toHaveCount(0);
    await expect(page.locator(".tier").nth(2).locator(".tile")).toHaveCount(1);

    // The card the board picks next leaves the tray its own line, until it is tapped.
    await tile(page, 0).tap();
    await page.locator(".tier").first().locator(".tier__place").tap();
    await expect(page.locator(".pool [aria-pressed=true].tile")).toHaveCount(1);
    await expect(row).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Add", exact: true })).toBeVisible();

    // Without a picture: the name and the tiers, no empty room and no button.
    await tile(page, BARE).tap();
    await expect(row).toContainText("Animal 3");
    await expect(row.getByRole("button", { name: "View picture" })).toHaveCount(0);
  });
}

test("a swipe turns to the next picture and a swipe down closes", async ({
  page,
  hasTouch,
  browserName,
}) => {
  test.skip(!hasTouch || browserName !== "chromium", "touches by Chromium's own protocol");
  await open(page, 390, 780);
  await tile(page, 0).tap();
  await page.getByRole("button", { name: "View picture" }).tap();
  await drawn(page);
  const hands = await page.context().newCDPSession(page);
  const swipe = async (dx: number, dy: number) => {
    const at = (step: number) => [{ x: 195 + (dx * step) / 8, y: 350 + (dy * step) / 8 }];
    await hands.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: at(0) });
    for (let step = 1; step <= 8; step++) {
      await hands.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: at(step) });
    }
    await hands.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  };
  await swipe(-140, 0);
  await expect(view(page)).toHaveAccessibleName(/^Animal 1, /);
  await swipe(140, 0);
  await expect(view(page)).toHaveAccessibleName(/^Animal 0, /);
  await swipe(0, 160);
  await expect(view(page)).toHaveCount(0);
});

test("one tap leads to the card's window too, and to Remove from list, with Undo", async ({
  page,
  hasTouch,
}) => {
  test.skip(!hasTouch, "a phone's");
  await open(page, 360, 640);
  for (const n of [1, BARE]) {
    await tile(page, n).tap();
    const more = page.locator(".picked-card__more");
    await expect(more).toHaveAccessibleName(`More for Animal ${n}`);
    await more.tap();
    const sheet = page.getByRole("dialog", { name: `Animal ${n}` });
    await expect(sheet.getByRole("button", { name: "Remove from list" })).toBeInViewport();
    // Closed, the card has the focus, nothing is picked, and the tray has its own line.
    await page.keyboard.press("Escape");
    await expect(sheet).toHaveCount(0);
    await expect(tile(page, n)).toBeFocused();
    await expect(page.locator(".picked-card")).toHaveCount(0);
  }
  // One in a tier as well, and it goes. Two taps on one card within 300 ms are a double tap.
  await page.waitForTimeout(400);
  await tile(page, 1).tap();
  await page.locator(".tier").nth(1).locator(".tier__place").tap();
  await page.waitForTimeout(400);
  await tile(page, 1).tap();
  await page.locator(".picked-card__more").tap();
  // The window lets a double tap's second click pass.
  await page.waitForTimeout(600);
  await page.getByRole("button", { name: "Remove from list" }).tap();
  await expect(page.locator(".tier").nth(1).locator(".tile")).toHaveCount(0);
  const said = page.locator(".snackbar", { hasText: "Removed Animal 1" });
  await said.getByRole("button", { name: "Undo" }).tap();
  await expect(page.locator(".tier").nth(1).locator(".tile")).toHaveCount(1);
});

for (const locale of ["en", "de", "ru", "uk", "es", "fr", "pt-BR", "pl", "tr", "ja", "ar"]) {
  test.describe(locale, () => {
    test.use({ locale });
    test("the panel's row holds what it has at every phone's width", async ({ page, hasTouch }) => {
      test.skip(!hasTouch, "a phone's");
      await open(page, 320, 640);
      for (const width of [320, 359, 360, 390, 411, 412, 430, 440]) {
        await page.setViewportSize({ width, height: 700 });
        // By the keyboard: taps this close together would be a double tap.
        await tile(page, 1).press("Enter");
        const row = page.locator(".picked-card");
        await expect(row).toBeVisible();
        const at = await row.evaluate(async (one) => {
          await document.fonts.ready;
          for (let frame = 0; frame < 2; frame++) await new Promise(requestAnimationFrame);
          const boxes = [...one.children]
            .map((part) => part.getBoundingClientRect())
            .filter((box) => box.width > 0)
            .sort((a, b) => a.left - b.left);
          const cut = (part: string) => {
            const it = one.querySelector(part)!;
            return it.scrollWidth > it.clientWidth;
          };
          const apart = (name: string, hint: string) => {
            const [a, b] = [name, hint].map((part) => {
              const words = document.createRange();
              words.selectNodeContents(one.querySelector(part)!);
              return words.getBoundingClientRect();
            });
            const gap = document.dir === "rtl" ? a!.right - b!.right : a!.left - b!.left;
            return Math.abs(gap) > 1;
          };
          return {
            over: boxes.some((box, n) => n > 0 && box.left < boxes[n - 1]!.right - 4.5),
            hintCut: cut(".picked-card__hint"),
            buttonCut: cut(".view-picture"),
            // The name begins where its hint does, whichever way either is written.
            apart: apart(".picked-card__name", ".picked-card__hint"),
            sideways: document.documentElement.scrollWidth - innerWidth,
          };
        });
        expect(at, `${width}`).toEqual({
          ...{ over: false, hintCut: false, buttonCut: false, apart: false, sideways: 0 },
        });
        if (width !== 359 && width !== 411) await shot(page, `more-${locale}-${width}`);
        await page.keyboard.press("Escape");
        await expect(row).toHaveCount(0);
      }
    });

    test("the panel's row and the view keep to a window 320 wide", async ({ page, hasTouch }) => {
      test.skip(!hasTouch, "a phone's");
      await open(page, 320, 640);
      await tile(page, 1).tap();
      const button = page.locator(".picked-card .view-picture");
      await expect(button).toBeInViewport({ ratio: 0.99 });
      expect(await button.evaluate((one) => one.scrollWidth <= one.clientWidth)).toBe(true);
      // The name keeps some room beside it.
      const name = (await page.locator(".picked-card__name").boundingBox())!;
      expect(name.width).toBeGreaterThan(60);
      await shot(page, `row-320-${locale}`);
      await button.tap();
      await expect(view(page)).toBeVisible();
      const wide = await page.evaluate(() => document.documentElement.scrollWidth);
      expect(wide).toBeLessThanOrEqual(320);
      await expect(page.locator(".picture-view__about")).toBeInViewport({ ratio: 0.99 });
    });
  });
}

for (const locale of ["ru", "uk", "de", "fr", "ar"]) {
  test.describe(`on its side, ${locale}`, () => {
    test.use({ locale });
    // The panel is 230 px beside the board: the words by the button widened the page (CI, 25.12).
    test("the panel's button keeps to the panel, and the page to the window", async ({ page }) => {
      await open(page, 844, 390);
      const width = () => page.evaluate(() => document.documentElement.scrollWidth);
      expect(await width()).toBe(844);
      await tile(page, 0).click();
      const button = page.locator(".picked-ways .view-picture");
      await expect(button).toBeVisible();
      const panel = (await page.locator(".pool").boundingBox())!;
      const box = (await button.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(panel.x - 0.5);
      expect(box.x + box.width).toBeLessThanOrEqual(panel.x + panel.width + 0.5);
      expect(await width()).toBe(844);
      await shot(page, `side-${locale}`);
      await button.click();
      await expect(view(page)).toBeVisible();
    });
  });
}

/*
 * Back is how a phone closes a picture. Who came by a link has no page of the
 * site's before this one, and Back left the site (Coordinator, 25.12.2026).
 */
test("Back closes the picture and nothing else, also for one who came by a link", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 664 });
  await page.route("https://before.test/", (route) =>
    route.fulfill({ contentType: "text/html", body: "<title>Before</title>before" }),
  );
  await page.goto("https://before.test/");
  await open(page, 390, 664, 40);
  const here = page.url();
  await page.evaluate(() => window.scrollTo(0, 60));
  let top = 0;
  const steps = () => page.evaluate(() => (history.state as { backStep?: number }).backStep ?? 0);
  const show = async () => {
    await page.getByRole("button", { name: "View picture" }).click();
    await expect(view(page)).toBeVisible();
    await expect.poll(steps).toBe(1);
    top = await page.evaluate(() => window.scrollY);
    expect(top).toBeGreaterThan(0);
  };
  const asItWas = async () => {
    await expect(view(page)).toHaveCount(0);
    await expect.poll(steps).toBe(0);
    expect(page.url()).toBe(here);
    await expect(tile(page, 1)).toHaveAttribute("aria-pressed", "true");
    expect(await page.evaluate(() => window.scrollY)).toBe(top);
  };
  await tile(page, 1).click();
  await show();
  await view(page).getByRole("button", { name: "Next" }).click();
  await page.evaluate(() => history.back());
  await asItWas();
  // About the picture lies over it: Back closes that first.
  await show();
  await page.getByRole("button", { name: "About the picture" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(2);
  await expect.poll(steps).toBe(2);
  await page.evaluate(() => history.back());
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await expect(view(page)).toBeVisible();
  await page.evaluate(() => history.back());
  await asItWas();
  // Forward has nothing to open: the page stays.
  await page.evaluate(() => history.forward());
  await page.waitForTimeout(300);
  await asItWas();
  // The cross and Escape leave no step behind, however quickly it is opened again.
  await show();
  await view(page).getByRole("button", { name: "Close" }).click();
  await show();
  await page.keyboard.press("Escape");
  await asItWas();
  await page.evaluate(() => history.back());
  await expect(page).toHaveURL("https://before.test/");
});

test("Back closes the picture over the card's own window, then the window", async ({
  page,
  hasTouch,
}) => {
  test.skip(!hasTouch, "a phone's");
  await open(page, 390, 664);
  const here = page.url();
  const sheet = page.getByRole("dialog", { name: "Animal 1" });
  await expect(async () => {
    // Two taps have 300 ms between them; a busy machine may be slower once.
    await page.waitForTimeout(400);
    await tile(page, 1).tap();
    await tile(page, 1).tap();
    await expect(sheet).toBeVisible({ timeout: 500 });
  }).toPass({ timeout: 15_000 });
  await sheet.getByRole("button", { name: "View picture" }).tap();
  await expect(view(page)).toBeVisible();
  await expect.poll(() => page.evaluate(() => history.state.backStep)).toBe(2);
  await page.evaluate(() => history.back());
  await expect(view(page)).toHaveCount(0);
  await expect(sheet).toHaveCount(1);
  await page.evaluate(() => history.back());
  await expect(sheet).toHaveCount(0);
  expect(page.url()).toBe(here);
});

/*
 * Danylo, 26.12.2026: the large picture came up blurred. The small copy
 * stood stretched while the large one was asked for: 355 to 572 ms on the
 * site. It is asked for before the press now, and fades in over the small.
 */
test("the large picture is asked for before its view opens, and never for a card only picked", async ({
  page,
  hasTouch,
}) => {
  await open(page, hasTouch ? 390 : 1440, hasTouch ? 664 : 900);
  const asked: string[] = [];
  const file = (n: number) => `https://image.tmdb.org/t/p/w342/card${n}.jpg`;
  await page.route("https://image.tmdb.org/**", async (route) => {
    const url = route.request().url();
    const large = /w780|original/.test(url);
    if (large) {
      asked.push(url);
      await new Promise((done) => setTimeout(done, 400));
    }
    const [w, h] = large ? [780, 1170] : [342, 513];
    await route
      .fulfill({
        contentType: "image/svg+xml",
        // TMDB lets any page read its posters, and the page asks for them so.
        headers: { "cache-control": "max-age=600", "access-control-allow-origin": "*" },
        body: `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="#497bcb"/></svg>`,
      })
      .catch(() => undefined);
  });
  await page.route(`**/lists/${LIST_ID}`, (route) =>
    route.fulfill({
      json: {
        ...list,
        items: [0, 1, 2].map((n) => ({ title: `Film ${n}`, imageUrl: file(n), tierIndex: null })),
      },
    }),
  );
  await page.reload();
  await tile(page, 0).click();
  const button = page.getByRole("button", { name: "View picture" });
  await expect(button).toBeVisible();
  await page.waitForTimeout(300);
  expect(asked).toEqual([]);
  if (hasTouch) await button.dispatchEvent("pointerdown");
  else await button.hover();
  await expect.poll(() => asked.length).toBe(1);
  // Come whole, however slow the machine is; the same address again is the one already here.
  await page.evaluate((src) => {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.src = src;
    return image.decode();
  }, asked[0]!);
  // How it looks in every frame from the first it is in.
  await page.evaluate(() => {
    const seen: string[] = [];
    Object.assign(window, { seen });
    const look = () => {
      const large = document.querySelector(".whole__large");
      if (large !== null) seen.push(getComputedStyle(large).opacity);
      requestAnimationFrame(look);
    };
    look();
  });
  await button.click();
  // It is the very copy asked for, there from the first moment and not faded in.
  await expect(page.locator(".whole__large")).toBeVisible();
  await page.waitForTimeout(300);
  const seen = await page.evaluate(() => (window as unknown as { seen: string[] }).seen);
  expect([...new Set(seen)]).toEqual(["1"]);
  const shown = await page.locator(".whole__large").getAttribute("src");
  expect(shown).toBe(asked[0]);
  expect(asked.filter((url) => url === shown)).toHaveLength(1);
  // The small one under it goes once it is covered.
  await expect(page.locator(".whole__picture")).toHaveCount(1);
});

test("a card's menu asks for its large picture as it opens", async ({ page, hasTouch }) => {
  test.skip(hasTouch, "a computer's");
  await open(page, 1440, 900);
  await page.route("https://image.tmdb.org/**", (route) => route.abort());
  const asked: string[] = [];
  page.on("request", (request) => {
    if (/tmdb.*(w780|original)/.test(request.url())) asked.push(request.url());
  });
  await page.route(`**/lists/${LIST_ID}`, (route) =>
    route.fulfill({
      json: {
        ...list,
        items: [
          { title: "Film", imageUrl: "https://image.tmdb.org/t/p/w342/one.jpg", tierIndex: null },
        ],
      },
    }),
  );
  await page.reload();
  await tile(page, 0).click({ button: "right" });
  await expect.poll(() => asked.length).toBe(1);
});

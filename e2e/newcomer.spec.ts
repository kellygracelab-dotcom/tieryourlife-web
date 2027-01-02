import { expect, test, type Locator, type Page } from "@playwright/test";
import { LIST_ID, list, mockBackend } from "./fixtures";
import { shot } from "./signedIn";

/*
 * What a newcomer stumbled on (the Designer's walk, 02.01.2027): whose list a
 * link opened, a tier's letter that opened its settings with a card picked, a
 * catalogue that did not answer, and Publish under the edge of its window.
 */

const AT = 1_790_000_000_000;
const COLOURS = ["#b03a32", "#c06a25", "#b88a00", "#3d8b5a", "#3a64b0"];
const LOOKS = [
  { locale: "uk", theme: "light" },
  { locale: "en", theme: "dark" },
] as const;

const set = (page: Page, kept: Record<string, string>) =>
  page.addInitScript((all) => {
    for (const [key, value] of Object.entries(all)) {
      if (localStorage.getItem(key) === null) localStorage.setItem(key, value);
    }
  }, kept);

const press = (target: Locator, touch: boolean) => (touch ? target.tap() : target.click());

const card = (page: Page, at: number) => page.locator(`.tile[data-item="${at}"]`);

/** A press on the middle of a tier's letter, whatever stands there. */
async function pressLetter(page: Page, tier: number, touch: boolean) {
  const band = page.locator(".board > .tier").nth(tier).locator(".tier__band");
  const box = (await band.boundingBox())!;
  const at = [box.x + box.width / 2, box.y + box.height / 2] as const;
  if (touch) await page.touchscreen.tap(...at);
  else await page.mouse.click(...at);
}

/** A guest's own list, three cards in the pool, one with words of theirs. */
async function openOwn(page: Page, locale = "en", theme = "light") {
  await mockBackend(page);
  await page.route("**/lists/sections", (route) => route.fulfill({ json: { sections: [] } }));
  await page.emulateMedia({ reducedMotion: "reduce" });
  const names = ["Coffee", "Tea", "Cocoa"];
  await set(page, {
    "tyl:locale": locale,
    "tyl:theme": theme,
    "tyl:board:drinks": JSON.stringify({
      uid: "drinks",
      title: "Drinks",
      displayMode: "WRAP",
      category: null,
      createdAt: AT,
      editedAt: AT,
      tiers: [..."SABCD", "Pool"].map((label, at) => ({
        uid: label,
        label,
        isPool: label === "Pool",
        position: at,
        colorLight: COLOURS[at] ?? "#888888",
        colorDark: COLOURS[at] ?? "#888888",
      })),
      items: names.map((title, at) => ({
        uid: `c${at}`,
        title,
        imageUrl: null,
        tierUid: "Pool",
        position: at,
        deletedAt: null,
      })),
    }),
    "tyl:note:drinks": JSON.stringify({ c0: { text: "Strong", createdAt: AT, updatedAt: AT } }),
  });
  await page.goto("/b/drinks");
  await expect(page.locator(".pool [data-item]")).toHaveCount(3);
}

const house = {
  ...list,
  title: "Ukrainian cuisine",
  category: "food",
  authorUid: "",
  authorName: "",
  anonymous: true,
  items: list.items.map((item, at) => ({ ...item, tierIndex: at % 2 })),
};

test("a tier's letter takes the picked card, and opens the tier with none picked", async ({
  page,
  hasTouch,
}, info) => {
  await openOwn(page);
  const inTier = (tier: string) =>
    page.getByRole("list", { name: tier, exact: true }).getByRole("button");
  const dialog = page.getByRole("dialog", { name: "Edit tier" });
  await press(card(page, 0), hasTouch);
  await shot(page, `${info.project.name}-letter-picked`);
  await pressLetter(page, 0, hasTouch);
  await expect(inTier("S")).toHaveCount(1);
  await expect(dialog).toHaveCount(0);
  // The next card is picked by itself: one press, one card.
  await expect(card(page, 1)).toHaveAttribute("aria-pressed", "true");
  await pressLetter(page, 1, hasTouch);
  await expect(inTier("A")).toHaveCount(1);
  await expect(page.locator(".pool [data-item]")).toHaveCount(1);
  await shot(page, `${info.project.name}-letter-placed`);

  // The last one let go: now the letter is the tier's.
  // The board picked it, so the first press makes it the person's pick and the second lets it go.
  const last = card(page, 2);
  await press(last, hasTouch);
  await page.waitForTimeout(600);
  await press(last, hasTouch);
  await expect(last).toHaveAttribute("aria-pressed", "false");
  await pressLetter(page, 0, hasTouch);
  await expect(dialog).toBeVisible();
  await expect(inTier("S")).toHaveCount(1);
});

test("a tier is carried by its letter with a card picked, and the card stays", async ({
  page,
  hasTouch,
}) => {
  test.skip(hasTouch, "a mouse's pull; a finger's is BoardPage.test's");
  await openOwn(page);
  await card(page, 0).click();
  const letter = (at: number) => page.locator(".board > .tier").nth(at).locator(".tier__band");
  const from = (await letter(0).boundingBox())!;
  const to = (await letter(1).boundingBox())!;
  await page.mouse.move(from.x + 20, from.y + 20);
  await page.mouse.down();
  await page.mouse.move(from.x + 20, to.y + to.height - 4, { steps: 8 });
  await page.mouse.up();
  await expect(letter(0)).toHaveText("A");
  await expect(letter(1)).toHaveText("S");
  await expect(page.locator(".pool [data-item]")).toHaveCount(3);
});

for (const { locale, theme } of LOOKS) {
  test(`a house list says whose it is, and a person's says what it did: ${locale}`, async ({
    page,
  }, info) => {
    await mockBackend(page);
    await set(page, { "tyl:locale": locale, "tyl:theme": theme });
    await page.route(`**/lists/${LIST_ID}`, (route) => route.fulfill({ json: house }));
    await page.goto(`/l/${LIST_ID}`);
    const [whose, start, theirs] =
      locale === "uk"
        ? [
            "Список TierYourLife",
            "Це наш рейтинг. Перемістіть картку — почнеться ваш.",
            "Перемістіть картку, щоб почати свою версію.",
          ]
        : [
            "TierYourLife list",
            "This is our ranking. Move a card and yours begins.",
            "Move a card to start your version.",
          ];
    await expect(page.locator(".list-head__piece").first()).toHaveText(whose);
    await expect(page.locator(".list-head__start")).toHaveText(start);
    await shot(page, `${info.project.name}-house-${locale}`);

    await page.route(`**/lists/${LIST_ID}`, (route) => route.fulfill({ json: list }));
    await page.reload();
    await expect(page.locator(".list-head__start")).toContainText(theirs);
    await expect(page.locator(".list-head")).not.toContainText(whose);
  });
}

test("the site's name stands whole beside its icon, or not at all", async ({ page, hasTouch }) => {
  test.skip(!hasTouch, "a phone's bar");
  await mockBackend(page);
  const seen: Record<string, number[]> = {};
  for (const locale of ["en", "uk", "de", "fr", "pt-BR", "ar"]) {
    await page.goto(`/l/${LIST_ID}`);
    await page.evaluate((tongue) => localStorage.setItem("tyl:locale", tongue), locale);
    await page.reload();
    await expect(page.locator(".list-head__title")).toBeVisible();
    for (const width of [320, 340, 360, 375, 390, 412, 430, 599]) {
      await page.setViewportSize({ width, height: 760 });
      const bar = await page.locator(".top").evaluate((top) => {
        const name = top.querySelector<HTMLElement>(".brand__name")!;
        const box = name.getBoundingClientRect();
        const words = document.createRange();
        words.selectNodeContents(name);
        const text = words.getBoundingClientRect();
        const first = top.querySelector(".top__actions")!.getBoundingClientRect();
        return {
          shown: text.top < box.bottom - 1,
          whole: text.left >= box.left - 0.5 && text.right <= box.right + 0.5,
          apart: text.right <= first.left + 0.5 || text.left >= first.right - 0.5,
          sideways: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        };
      });
      expect(bar.sideways, `${locale} ${width}`).toBe(0);
      if (!bar.shown) continue;
      expect(bar.whole && bar.apart, `${locale} ${width}: the name cut`).toBe(true);
      (seen[locale] ??= []).push(width);
    }
  }
  // Room for it on an ordinary phone, in the languages people come with.
  expect(seen.uk).toContain(390);
  expect(seen.en).toContain(390);
});

for (const { locale, theme } of LOOKS) {
  test(`Publish stays at the foot of its window while the middle scrolls: ${locale}`, async ({
    page,
    hasTouch,
  }, info) => {
    await openOwn(page, locale, theme);
    await press(page.locator(".list-head .publish-button"), hasTouch);
    const dialog = page.locator(".publish-window");
    await expect(dialog).toBeVisible();
    const foot = async (height: number) => {
      await page.setViewportSize({ width: page.viewportSize()!.width, height });
      const go = (await dialog.locator(".dialog__actions .btn--filled").boundingBox())!;
      const box = (await dialog.boundingBox())!;
      expect(go.y + go.height).toBeLessThanOrEqual(box.y + box.height);
      const middle = (await dialog.locator(".publish-window__scroll").boundingBox())!;
      expect(go.y - (middle.y + middle.height)).toBeGreaterThanOrEqual(8);
      expect(box.y + box.height).toBeLessThanOrEqual(height);
      return dialog.locator(".publish-window__scroll").evaluate((body) => {
        body.scrollTop = body.scrollHeight;
        const last = body.lastElementChild!.getBoundingClientRect();
        const edge = body.getBoundingClientRect();
        const reached = last.bottom <= edge.bottom + 0.5;
        body.scrollTop = 0;
        return { scrolls: body.scrollHeight > body.clientHeight + 1, reached };
      });
    };
    expect(await foot(620)).toEqual({ scrolls: true, reached: true });
    await shot(page, `${info.project.name}-publish-${locale}`);
    // Room for all of it: nothing scrolls, and the window is no taller than what it holds.
    expect((await foot(1400)).scrolls).toBe(false);
  });
}

for (const { locale, theme } of LOOKS) {
  test(`a pasted list says the catalogue is down, and Try again finds the pictures: ${locale}`, async ({
    page,
    hasTouch,
  }, info) => {
    await mockBackend(page);
    await set(page, { "tyl:locale": locale, "tyl:theme": theme });
    let down = true;
    await page.route("**/lists/pictures**", (route) =>
      down
        ? route.fulfill({ status: 401, json: { error: "APP_CHECK" } })
        : route.fulfill({
            json: {
              items: [
                {
                  id: "wikidata:Q1",
                  title: new URL(route.request().url()).searchParams.get("q"),
                  subtitle: null,
                  imageUrl: "https://img.test/one.svg",
                  thumbUrl: null,
                  source: "wikidata",
                  kind: "thing",
                },
              ],
              hasMore: false,
              notices: [],
            },
          }),
    );
    await page.route("https://img.test/**", (route) =>
      route.fulfill({
        contentType: "image/svg+xml",
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96"><rect width="96" height="96" fill="teal"/></svg>',
      }),
    );
    await page.goto("/new?title=Cities");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Cities", { timeout: 20_000 });
    const uk = locale === "uk";
    const paste = uk ? "Вставити список назв" : "Paste a list of names";
    await press(page.getByRole("button", { name: paste }), hasTouch);
    await page.locator("#paste-input").fill("Kyiv\nLviv");
    await press(page.locator(".cards__paste button[type='submit']"), hasTouch);
    const check = page.locator(".cards__paste--check");
    const words = uk
      ? "Каталог не відповідає. Картки за назвою все одно працюють."
      : "The catalogue is not answering. Cards by name still work.";
    await expect(check.getByText(words)).toBeVisible({ timeout: 15_000 });
    await shot(page, `${info.project.name}-paste-down-${locale}`);
    down = false;
    const again = check.getByRole("button", { name: uk ? "Спробувати ще раз" : "Try again" });
    await press(again, hasTouch);
    await expect(check.locator(".paste-row__picture img")).toHaveCount(2, { timeout: 15_000 });
    await expect(check.getByText(words)).toHaveCount(0);
    await expect(again).toHaveCount(0);
  });
}

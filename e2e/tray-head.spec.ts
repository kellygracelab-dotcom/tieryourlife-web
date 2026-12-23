import { expect, test, type Page } from "@playwright/test";
import { LIST_ID, list, mockBackend } from "./fixtures";
import { popularBackend } from "./suggestedLists";

/*
 * The tray's head on a narrow phone is one line in every language (QA
 * 23.12, M1): the count, + Add, the arrow and One by one. Where the line has
 * no room for Add's word, the button is its plus in a circle. And the words over
 * the popular cards break after their dot, not before it (M2).
 */

const LOCALES = ["en", "ru", "uk", "de", "es", "fr", "ja", "pl", "pt-BR", "tr", "ar"];
const WIDTHS = [320, 340, 360, 390, 430];

const deck = (cards: number) => ({
  ...list,
  title: "Pizza styles",
  itemCount: cards,
  items: Array.from({ length: cards }, (_, at) => ({
    title: `Pizza ${at + 1}`,
    imageUrl: null,
    tierIndex: null,
  })),
});

const headOf = (page: Page) =>
  page.evaluate(() => {
    const tray = document.querySelector(".pool")!.getBoundingClientRect();
    const box = (part: string) => {
      const element = document.querySelector<HTMLElement>(`.pool ${part}`)!;
      const { left, right, top, bottom, width, height } = element.getBoundingClientRect();
      return { part, left, right, top, bottom, width, height };
    };
    const parts = [".pool__title", ".pool__add", ".pool__expand", ".one-toggle"].map(box);
    const [title, add, arrow, toggle] = parts as [
      (typeof parts)[0],
      (typeof parts)[0],
      (typeof parts)[0],
      (typeof parts)[0],
    ];
    const word = box(".pool__add > span:last-child");
    const plus = box(".pool__add > .btn__icon");
    const inOrder = parts.toSorted((a, b) => a.left - b.left);
    const middle = (of: { top: number; bottom: number }) => (of.top + of.bottom) / 2;
    const seen = word.top < add.bottom - 1;
    return {
      tray: tray.height,
      add: add.width,
      seen,
      oneLine: parts.every((one) => Math.abs(middle(one) - middle(title)) < 3),
      apart: inOrder.every((one, at) => at === 0 || one.left - inOrder[at - 1]!.right >= 5.5),
      inside: inOrder[0]!.left >= tray.left + 13 && inOrder[3]!.right <= tray.right - 13,
      // The word is there whole or not at all, and the plus always.
      whole:
        (!seen || (word.left >= add.left + 7 && word.right <= add.right - 7)) &&
        plus.left >= add.left &&
        plus.right <= add.right &&
        Math.abs(middle(plus) - middle(add)) < 1.5 &&
        Math.abs(middle(box(".pool__expand > .ms")) - middle(toggle)) < 1 &&
        plus.width === 36,
      pressable:
        add.height >= 36 &&
        add.width >= 48 &&
        [arrow, toggle].every((one) => one.width >= 36 && one.height >= 36),
      // The count and the hint under it start at one edge.
      level: [title, box(".pool__hint--touch")].every((one) =>
        document.documentElement.dir === "rtl"
          ? Math.abs(tray.right - 14 - one.right) < 1
          : Math.abs(one.left - tray.left - 14) < 1,
      ),
      sideways: document.documentElement.scrollWidth > window.innerWidth,
    };
  });

for (const locale of LOCALES) {
  test(`the tray's head is one line on every phone, in ${locale}`, async ({ page, hasTouch }) => {
    test.skip(!hasTouch, "the phone's tray");
    test.slow();
    let cards = 22;
    await mockBackend(page);
    await page.route("**/lists/stats", (route) => route.fulfill({ json: {} }));
    await page.route(`**/lists/${LIST_ID}`, (route) => route.fulfill({ json: deck(cards) }));
    await page.addInitScript((to) => localStorage.setItem("tyl:locale", to), locale);
    for (cards of [22, 100]) {
      await page.goto(`/l/${LIST_ID}`);
      await expect(page.locator(".pool .pool__expand")).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      let tall = 0;
      for (const width of WIDTHS) {
        await page.setViewportSize({ width, height: 700 });
        const where = `${cards} cards at ${width}`;
        let head = await headOf(page);
        // Asked again until the page has settled at its new width and its font is in.
        await expect(async () => {
          head = await headOf(page);
          expect(head, where).toMatchObject({
            oneLine: true,
            apart: true,
            inside: true,
            whole: true,
            pressable: true,
            level: true,
            sideways: false,
          });
        }).toPass({ timeout: 5_000 });
        const { tray, add, seen } = head;
        tall ||= tray;
        expect(tray, where).toBeCloseTo(tall, 0);
        // An ordinary phone has the word, and in the first three languages every phone.
        if (width >= 390 || (cards === 22 && ["en", "ru", "de"].includes(locale)))
          expect(seen, `${where}, ${add} wide`).toBe(true);
      }
    }
    // Read out by its word though only the plus is seen, and it opens the window.
    await page.setViewportSize({ width: 320, height: 700 });
    const add = page.locator(".pool .pool__add");
    await expect(add).toHaveAccessibleName(/\p{L}{2,}/u);
    await add.tap();
    await expect(page.locator(".add-sheet")).toBeVisible();
  });
}

test("the words over the popular cards never break before their dot", async ({
  page,
  hasTouch,
}) => {
  test.skip(hasTouch, "a computer's dock");
  test.slow();
  await popularBackend(page);
  await page.goto("/b");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  for (const locale of LOCALES) {
    await page.evaluate((to) => localStorage.setItem("tyl:locale", to), locale);
    for (const category of ["film_tv", "games", "books"]) {
      await page.goto(`/b/new?title=New&category=${category}&start=1`);
      await expect(page.locator(".suggested__card")).toHaveCount(12);
      for (const width of [1024, 1280]) {
        await page.setViewportSize({ width, height: 800 });
        const at = await page.evaluate(() => {
          const title = document.querySelector(".suggested__title")!;
          const [what, how] = [title.firstChild!, title.lastChild!].map((node) => {
            const range = document.createRange();
            range.selectNodeContents(node);
            return [...range.getClientRects()].filter((one) => one.width > 0);
          }) as [DOMRect[], DOMRect[]];
          const box = title.getBoundingClientRect();
          const words = document.createRange();
          words.selectNodeContents(document.querySelector(".pool__title")!);
          const count = words.getBoundingClientRect();
          const rtl = document.documentElement.dir === "rtl";
          return {
            dotEnds: title.firstChild!.textContent!.endsWith(" ·"),
            whatLines: new Set(what.map((one) => Math.round(one.top))).size,
            howUnder: how.at(-1)!.top > what[0]!.top + 5,
            cut: title.scrollWidth > title.clientWidth + 1,
            narrow: box.width <= 160,
            level: Math.abs(rtl ? count.right - box.right : count.left - box.left) < 1,
            low: box.height <= document.querySelector(".suggested__card")!.clientHeight,
          };
        });
        expect(at, `${locale}, ${category} at ${width}`).toEqual({
          dotEnds: true,
          whatLines: 1,
          howUnder: true,
          cut: false,
          narrow: true,
          level: true,
          low: true,
        });
      }
    }
  }
});

import { expect, test, type Page } from "@playwright/test";
import { mockBackend } from "./fixtures";

// Designer, 23.12: on the small cards of Paused, the result and a saved game no word is broken in two.
const uid = "qa-preview-names";
const title = "Preview names fixture";

const NAMES = {
  "en-US": ["Everything Everywhere All at Once", "Neverendingness", "Heat", "Interstellar"],
  "ru-RU": ["Достопримечательность мира", "Всё везде и сразу", "Интерстеллар", "Жара"],
  "de-DE": [
    "Donaudampfschifffahrtsgesellschaft",
    "Die unendliche Geschichte",
    "Lichter",
    "Nosferatu",
  ],
  "ja-JP": ["千と千尋の神隠し", "アメイジング・スパイダーマン", "もののけ姫", "君の名は。"],
  ar: ["الاستقلالية والمسؤوليات", "كل شيء في كل مكان", "الإمبراطورية", "حرارة"],
};

async function openBoard(page: Page, names: readonly string[]) {
  await mockBackend(page);
  await page.route("**/lists/sections", (r) => r.fulfill({ json: { sections: [] } }));
  await page.route("**/lists/stats", (r) => r.fulfill({ status: 204 }));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addInitScript(({ key, text }) => localStorage.setItem(key, text), {
    key: "tyl:board:" + uid,
    text: JSON.stringify({
      ...{ uid, title },
      tiers: ["S", "A", "B", "Pool"].map((label, position) => ({
        ...{ uid: label, label, position, caption: null, isPool: label === "Pool" },
        ...{ colorLight: "#b03a32", colorDark: "#f1948c" },
      })),
      items: names.map((name, i) => ({
        ...{ uid: "c" + i, title: name, imageUrl: null, tierUid: "Pool", position: i },
        deletedAt: null,
      })),
    }),
  });
  await page.goto("/b");
  await page
    .getByRole("link", { name: new RegExp(title) })
    .first()
    .click();
}

/** Every name's words: the lines each stands on, and whether it is inside its card or ends in an ellipsis. */
const wordsOf = (page: Page) =>
  page.locator(".tier-preview__name").evaluateAll((all) =>
    all.flatMap((name) => {
      const card = name.parentElement!.getBoundingClientRect();
      const { fontSize } = getComputedStyle(name);
      return [...name.querySelectorAll<HTMLElement>("[data-word]")].map((word) => {
        const box = word.getBoundingClientRect();
        return {
          word: word.textContent,
          size: parseFloat(fontSize),
          lines: word.getClientRects().length,
          inside: box.left >= card.left - 0.5 && box.right <= card.right + 0.5,
          cut: word.scrollWidth > word.clientWidth && getComputedStyle(word).display === "block",
        };
      });
    }),
  );

for (const [locale, names] of Object.entries(NAMES)) {
  for (const { width, height } of [
    { width: 1280, height: 800 },
    { width: 390, height: 664 },
  ]) {
    test.describe(`${locale}, ${width} wide`, () => {
      test.use({ locale, viewport: { width, height } });

      test("the small cards of Paused and of the result break no word", async ({ page }) => {
        await openBoard(page, names);
        await page.locator(".play-button").click();
        await page.locator(".play-start").click();
        const heading = page.locator(".duel__title");
        /** Every word on one line; Japanese, which has no spaces, breaks where it may. */
        const whole = async () => {
          const words = await wordsOf(page);
          expect(words.length).toBeGreaterThan(0);
          for (const one of words) {
            expect(one.inside, one.word).toBe(true);
            if (locale !== "ja-JP") expect(one.lines, one.word).toBe(1);
          }
          // An ellipsis only once the type is at its smallest.
          for (const one of words.filter(({ cut }) => cut)) expect(one.size, one.word).toBe(7);
          return words;
        };
        const answer = async () => {
          const before = await heading.allTextContents();
          // Over already.
          if (before.length === 0) return;
          await page.keyboard.press("ArrowLeft");
          await expect.poll(() => heading.allTextContents()).not.toEqual(before);
        };
        await answer();
        await answer();
        await page.keyboard.press("Escape");
        await expect(page.locator(".play-paused .tier-preview")).toBeVisible();
        await whole();
        await page.keyboard.press("Escape");
        await expect(page.locator(".play-paused")).toHaveCount(0);
        while ((await heading.count()) > 0) await answer();
        await expect(page.locator(".game-ready .tier-preview")).toBeVisible();
        const words = await whole();
        if (locale === "de-DE") expect(words.some(({ cut }) => cut)).toBe(true);
      });
    });
  }
}

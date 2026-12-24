import { expect, test, type Page } from "@playwright/test";
import { list, mockBackend } from "./fixtures";
import { shot, signIn } from "./signedIn";

/*
 * The way to the Android app, open to everyone on Google Play: the card under
 * the home page's lists, the foot, About, Settings and the account's menu, in
 * every language and at a phone's, a tablet's and a computer's width. An
 * iPhone and an iPad are offered no app: there is none for them.
 */

const LOCALES = ["en", "ru", "uk", "de", "es", "fr", "ja", "pl", "pt-BR", "tr", "ar"];
const PLAY = "https://play.google.com/store/apps/details?id=com.artiuillab.tieryourlife";
const href = (slot: string) => `${PLAY}&referrer=utm_source%3Dweb%26utm_medium%3D${slot}`;

const summary = {
  id: list.id,
  title: list.title,
  authorUid: list.authorUid,
  authorName: list.authorName,
  authorPhotoUrl: null,
  category: list.category,
  itemCount: list.itemCount,
  coverImageUrl: null,
  previewImages: [],
  tierColors: list.tierColors,
  updatedAt: list.updatedAt,
  takeCount: list.takeCount,
};

const ways = (page: Page) => page.locator('a[href*="play.google.com"]');

/** The link and what holds it stay inside the window, its words whole and unbroken by an edge. */
async function fits(page: Page, slot: string) {
  const way = page.locator(`a[href="${href(slot)}"]`);
  await expect(way).toBeVisible();
  await expect(way).toHaveAttribute("target", "_blank");
  const at = await way.evaluate(async (link) => {
    // In the site's own font, not the one before it.
    await document.fonts.ready;
    const holder = link.closest(".app-card, .about__card, .settings__card, .foot") ?? link;
    const inside = (outer: DOMRect, inner: DOMRect) =>
      inner.left >= outer.left - 0.5 &&
      inner.right <= outer.right + 0.5 &&
      inner.top >= outer.top - 0.5 &&
      inner.bottom <= outer.bottom + 0.5;
    const box = link.getBoundingClientRect();
    const words = [...link.querySelectorAll("*")].map((one) => one.getBoundingClientRect());
    const card = holder.getBoundingClientRect();
    const text = holder.querySelector(".app-card__text")?.getBoundingClientRect();
    const close = holder.querySelector(".app-card__close")?.getBoundingClientRect();
    return {
      inWindow: box.left >= 0 && box.right <= document.documentElement.clientWidth,
      inHolder: inside(card, box),
      // German's button once ended a pixel from the card's edge at 320.
      offTheEdge:
        !holder.matches(".app-card") ||
        [box.left - card.left, card.right - box.right].every((gap) => gap >= 8),
      whole: words.every((one) => inside(box, one)),
      clearOfClose:
        close === undefined ||
        [box, text!].every(
          (one) => one.right <= close.left || one.left >= close.right || one.top >= close.bottom,
        ),
      sideways: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  });
  expect(at, slot).toEqual({
    inWindow: true,
    inHolder: true,
    offTheEdge: true,
    whole: true,
    clearOfClose: true,
    sideways: 0,
  });
}

for (const locale of LOCALES) {
  test(`every page leads to the app on Google Play, in ${locale}`, async ({
    page,
    hasTouch,
  }, info) => {
    await mockBackend(page);
    await page.route("**/lists?**", (route) =>
      route.fulfill({ json: { lists: [summary], nextCursor: null } }),
    );
    await page.addInitScript((to) => localStorage.setItem("tyl:locale", to), locale);
    const apple = info.project.name === "iphone";
    for (const [path, slot] of [
      ["/", "home"],
      ["/about", "about"],
      ["/settings", "settings"],
    ] as const) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
      const foot = page.getByRole("contentinfo");
      await expect(foot).toBeVisible();
      if (apple) {
        await expect(ways(page)).toHaveCount(0);
        await shot(page, `${info.project.name}-${locale}-${slot}`);
        continue;
      }
      for (const width of hasTouch ? [320, 412] : [820, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        await fits(page, slot);
        await fits(page, "footer");
        await page
          .locator(`a[href="${href(slot)}"]`)
          .evaluate((way) => way.scrollIntoView({ block: "center" }));
        await shot(page, `${info.project.name}-${locale}-${width}-${slot}`);
      }
    }
  });
}

test("the account's menu leads to the app, and not on an iPhone", async ({ page }, info) => {
  await signIn(page);
  await page.goto("/settings");
  await page.getByLabel("Your account", { exact: true }).click();
  const rows = page.locator(".menu__list");
  await expect(rows.getByRole("link", { name: "Your lists" })).toBeVisible();
  const app = rows.getByRole("link", { name: "Get the Android app" });
  if (info.project.name === "iphone") {
    await expect(app).toHaveCount(0);
    return;
  }
  await expect(app).toHaveAttribute("href", href("menu"));
  await fits(page, "menu");
  await shot(page, `${info.project.name}-menu`);
});

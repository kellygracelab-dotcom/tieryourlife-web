import { expect, test, type Page } from "@playwright/test";
import { list, mockBackend, openPoolSearch } from "./fixtures";
import { PIXEL } from "./signedIn";

const title = "Sign in to add this image from the web.";
const dish = {
  id: "wikidata:food",
  title: "Ratatouille dish",
  source: "wikidata",
  kind: "thing",
  imageUrl: "https://img.test/dish.png",
};
const film = {
  id: "tmdb:movie",
  title: "Ratatouille poster",
  source: "tmdb",
  kind: "movie",
  imageUrl: "https://img.test/movie.png",
};
const external = {
  id: "web:recipe",
  title: "Ratatouille recipe photo",
  source: "web",
  kind: "web",
  imageUrl: "https://img.test/recipe.png",
};

const pizza = { ...dish, id: "wikidata:pizza", title: "Pizza Margherita" };
const ooni = { ...external, title: "Margherita Pizza – Ooni Pizza Ovens" };

async function kitchen(page: Page) {
  await mockBackend(page);
  await page.route("**/lists/sections", (r) => r.fulfill({ json: { sections: [] } }));
  await page.route("https://img.test/**", (r) =>
    r.fulfill({ contentType: "image/png", body: PIXEL }),
  );
  const asks: URLSearchParams[] = [];
  await page.route("**/lists/pictures?*", (r) => {
    const ask = new URL(r.request().url()).searchParams;
    asks.push(ask);
    const empty = ask.get("q") === "zzempty";
    const margherita = ask.get("q") === "Margherita pizza";
    const strict = empty ? [] : [margherita ? pizza : dish];
    const broad = margherita
      ? [
          pizza,
          ...Array.from({ length: 8 }, (_, index) => ({
            ...external,
            id: `web:pizza-${index}`,
            title: `Pizza recipe ${index}`,
          })),
          ooni,
        ]
      : [dish, film, external];
    const items = ask.get("scope") === "food" ? strict : broad;
    return r.fulfill({ json: { items, hasMore: false, notices: [] } });
  });
  return asks;
}

test("a Food board starts strict, broadens matching and empty queries, and can choose Food again", async ({
  page,
  hasTouch,
}) => {
  const asks = await kitchen(page);
  await page.addInitScript(() => {
    localStorage.setItem(
      "tyl:board:qa-food",
      JSON.stringify({
        uid: "qa-food",
        title: "Dinner",
        category: "food",
        tiers: [
          { uid: "S", label: "S", position: 0 },
          { uid: "pool", label: "Pool", position: 1, isPool: true },
        ],
        items: [],
      }),
    );
  });
  await page.goto("/b/qa-food");
  if (hasTouch) await page.getByRole("button", { name: "Search or type a name" }).click();
  const field = page.getByRole("textbox", { name: "Add a card" });
  const chip = page.getByRole("button", { name: "Food", exact: true });
  const everywhere = page.getByRole("button", { name: "Search everywhere", exact: true });
  await field.fill("Ratatouille");
  await expect(chip).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: /Ratatouille dish/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /Ratatouille poster/ })).toHaveCount(0);
  expect(asks.at(-1)?.get("scope")).toBe("food");
  await everywhere.click();
  await expect(page.getByRole("button", { name: /Ratatouille poster/ })).toBeVisible();
  expect(asks.at(-1)?.get("scope")).toBe("all");
  expect(asks.at(-1)?.get("web")).toBe("1");
  expect(asks.at(-1)?.get("page")).toBe("1");
  const outside = page.getByRole("button", { name: /Ratatouille recipe photo/ });
  await outside.click();
  const prompt = page.getByRole("dialog", { name: title });
  await expect(prompt).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(outside).toBeFocused();
  await expect(field).toHaveValue("Ratatouille");
  await chip.click();
  await field.fill("zzempty");
  await expect(everywhere).toBeVisible();
  await everywhere.click();
  await expect(page.getByRole("button", { name: /Ratatouille poster/ })).toBeVisible();
  expect(asks.at(-1)?.get("q")).toBe("zzempty");
  expect(asks.at(-1)?.get("web")).toBe("1");
});

test("a Community guest sees the web image prompt at the action and adds a catalogue picture with one click", async ({
  page,
  hasTouch,
}) => {
  const asks = await kitchen(page);
  await page.route("**/lists/" + list.id, (r) =>
    r.fulfill({ json: { ...list, title: "Pizza styles", category: "food" } }),
  );
  const here = "/l/" + list.id;
  await page.goto(here);
  const field = await openPoolSearch(page);
  const add = hasTouch
    ? page.getByRole("dialog", { name: "Add cards" })
    : page.locator(".pool__tools");
  const upload = add.getByRole("button", { name: "Upload images" });
  const paste = add.getByRole("button", { name: "Paste a list of names" });
  await expect(field).toBeFocused();
  await expect(upload).toBeVisible();
  await expect(paste).toBeVisible();
  if (hasTouch)
    expect((await field.boundingBox())!.y).toBeLessThan((await upload.boundingBox())!.y);
  await field.fill("Margherita pizza");
  await expect(page.getByRole("button", { name: "Food", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.getByRole("button", { name: /Pizza Margherita/ })).toBeVisible();
  await expect(add.locator(".cards__link-hint:visible")).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath("community-add.png") });
  expect(asks.at(-1)?.get("scope")).toBe("food");
  await page.getByRole("button", { name: "Search everywhere", exact: true }).click();
  const choice = page.getByRole("button", { name: /Ooni Pizza Ovens/ });
  await choice.scrollIntoViewIfNeeded();
  const scroll = () =>
    choice.evaluate((el) => {
      const container = el.closest('[role="dialog"]') ?? el.closest(".cards__found")!;
      return [window.scrollY, container.scrollTop, el.closest(".cards__picks")!.scrollTop];
    });
  const before = await scroll();
  const started = Date.now();
  if (hasTouch) await choice.tap();
  else await choice.press("Enter");
  const prompt = page.getByRole("dialog", { name: title });
  await expect(prompt).toHaveCount(1);
  await expect(prompt.getByText("We’ll save a copy to your account.")).toBeVisible({
    timeout: 3000,
  });
  const sign = prompt.getByRole("button", { name: "Sign in", exact: true });
  await expect(sign).toBeInViewport({ ratio: 1, timeout: 3000 });
  expect(Date.now() - started).toBeLessThan(3000);
  if (!hasTouch) {
    const search = (await add.locator(".cards__found").boundingBox())!;
    const centered = async () => {
      const panel = (await prompt.boundingBox())!;
      expect(Math.abs(panel.x + panel.width / 2 - search.x - search.width / 2)).toBeLessThan(2);
      expect(Math.abs(panel.y + panel.height / 2 - search.y - search.height / 2)).toBeLessThan(2);
    };
    await centered();
    const original = await page.evaluate(() => document.documentElement.dir);
    await page.evaluate(() => (document.documentElement.dir = "rtl"));
    await centered();
    await page.evaluate((dir) => (document.documentElement.dir = dir), original);
  }
  await page.screenshot({ path: test.info().outputPath("guest-web-image.png") });
  if (hasTouch) {
    // Mobile browsers can leave layout height unchanged while the on-screen keyboard
    // covers part of the visual viewport. Exercise its resize and scroll events.
    await page.evaluate(() => {
      const view = window.visualViewport!;
      Object.defineProperty(view, "height", { configurable: true, value: 370 });
      Object.defineProperty(view, "offsetTop", { configurable: true, value: 35 });
      view.dispatchEvent(new Event("resize"));
    });
    const area = await prompt.boundingBox();
    const button = await sign.boundingBox();
    expect(button!.width).toBeGreaterThan(area!.width * 0.8);
    expect(button!.y + button!.height).toBeLessThanOrEqual(405);
    expect(button!.y).toBeGreaterThanOrEqual(35);
    await page.evaluate(() => {
      const view = window.visualViewport!;
      Reflect.deleteProperty(view, "height");
      Reflect.deleteProperty(view, "offsetTop");
      view.dispatchEvent(new Event("resize"));
    });
    await prompt.getByRole("button", { name: "Close" }).tap();
  } else {
    await page.keyboard.press("Tab");
    await expect(sign).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(choice).toBeFocused();
    await choice.press("Space");
    await expect(prompt).toHaveCount(1);
    await prompt.getByRole("button", { name: "Close" }).click();
  }
  await expect(choice).toBeFocused();
  expect(await scroll()).toEqual(before);
  await expect(field).toHaveValue("Margherita pizza");
  await expect(page).toHaveURL(here);
  expect(
    await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("tyl:board:"))),
  ).toHaveLength(0);
  await page.getByRole("button", { name: /Pizza Margherita/ }).click();
  await expect(page).toHaveURL(here);
  const close = page.locator(".add-sheet__done:visible");
  if (await close.count()) await close.click();
  await expect(page.getByRole("tab", { name: "Yours · Unsaved" })).toBeVisible();
  await expect(page.locator(".pool .tile").filter({ hasText: pizza.title })).toBeVisible();
});

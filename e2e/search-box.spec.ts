import { expect, test, type Page } from "@playwright/test";
import { list, mockBackend } from "./fixtures";

/*
 * The search box as one sees it (audit WU03, WU10, WU15, 03.12): the
 * magnifier sends the words as Enter does, the placeholder can be read in
 * both themes, and the field drawn at a width is the one the typing reaches.
 */

async function backend(page: Page) {
  await mockBackend(page);
  await page.route("**/lists?**", (route) =>
    route.fulfill({ json: { lists: [], nextCursor: null } }),
  );
  await page.route("**/lists/topics?**", (route) => route.fulfill({ json: { topics: [] } }));
  await page.route("**/fonts.googleapis.com/**", (route) => route.abort());
  await page.route("**/fonts.gstatic.com/**", (route) => route.abort());
}

test("the magnifier and Enter open the same results", async ({ page }) => {
  await backend(page);
  const resultsBy = async (send: () => Promise<void>) => {
    await page.goto("/");
    await page.getByRole("searchbox").fill("studio ghibli");
    await send();
    await expect(page).toHaveURL(/\/search\?q=/);
    return new URL(page.url()).search;
  };
  const pressed = await resultsBy(() =>
    page.getByRole("main").getByRole("button", { name: "Search lists" }).click(),
  );
  const entered = await resultsBy(() => page.getByRole("searchbox").press("Enter"));
  expect(pressed).toBe("?q=studio%20ghibli");
  expect(entered).toBe(pressed);
});

/** WCAG's contrast of two sRGB colours. */
function contrast(a: number[], b: number[]): number {
  const luminance = (rgb: number[]) => {
    const [r, g, b] = rgb.map((v) => {
      const c = v / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
  };
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light! + 0.05) / (dark! + 0.05);
}

/** The placeholder's contrast on the field drawn around the input. */
async function placeholderContrast(box: ReturnType<Page["getByRole"]>): Promise<number> {
  const { text, field, opacity } = await box.evaluate((input) => ({
    text: getComputedStyle(input, "::placeholder").color,
    opacity: Number(getComputedStyle(input, "::placeholder").opacity),
    field: getComputedStyle(input.closest("form")!).backgroundColor,
  }));
  const channels = (colour: string) => colour.match(/[\d.]+/g)!.map(Number);
  const [r, g, b, own = 1] = channels(text);
  const alpha = own * opacity;
  const back = channels(field);
  // The field is a solid fill; the placeholder may be ink at an alpha over it.
  expect(back[3] ?? 1).toBe(1);
  const seen = [r!, g!, b!].map((v, at) => v * alpha + back[at]! * (1 - alpha));
  return contrast(seen, back.slice(0, 3));
}

for (const scheme of ["light", "dark"] as const) {
  test(`the search box's placeholder reads at 4.5:1 in the ${scheme} theme`, async ({ page }) => {
    await backend(page);
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto("/");
    const box = page.getByRole("main").getByRole("searchbox");
    await expect(box).toBeVisible();
    // Its name is kept, whatever the placeholder's colour.
    await expect(box).toHaveAccessibleName("Search lists — anime, games, films…");
    expect(await placeholderContrast(box)).toBeGreaterThanOrEqual(4.5);
  });

  test(`the bar's search field's placeholder reads at 4.5:1 in the ${scheme} theme`, async ({
    page,
  }) => {
    await backend(page);
    await page.emulateMedia({ colorScheme: scheme });
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`/l/${list.id}`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(list.title);
    const box = page.getByRole("banner").getByRole("searchbox", { name: "Search lists" });
    await expect(box).toBeVisible();
    expect(await placeholderContrast(box)).toBeGreaterThanOrEqual(4.5);
  });
}

/*
 * A colour theme draws the fields in its own surfaces. Every ready colour and
 * an own hue every 90 degrees, in both schemes, both boxes: the bar's field
 * on a list's page, the page's own box at home.
 */
const colours = [
  { name: "matcha", hue: null, changedAt: 1 },
  { name: "peach", hue: null, changedAt: 1 },
  { name: "sky", hue: null, changedAt: 1 },
  ...[0, 90, 180, 270].map((hue) => ({ name: "custom", hue, changedAt: 1 })),
];
for (const scheme of ["light", "dark"] as const) {
  test(`both placeholders read at 4.5:1 on every colour's ${scheme} fields`, async ({ page }) => {
    test.slow();
    await backend(page);
    await page.emulateMedia({ colorScheme: scheme });
    await page.setViewportSize({ width: 1280, height: 900 });
    const bar = page.getByRole("banner").getByRole("searchbox", { name: "Search lists" });
    const main = page.getByRole("main").getByRole("searchbox");
    const seen: string[] = [];
    await page.goto("/");
    // The home page settled before the colours are written and the pages opened.
    await expect(main).toBeVisible();
    for (const colour of colours) {
      await page.evaluate((c) => localStorage.setItem("tyl:colour", JSON.stringify(c)), colour);
      // The bar has its field on a list's page; the home page draws its own box.
      for (const [where, path, box] of [
        ["bar", `/l/${list.id}`, bar],
        ["page", "/", main],
      ] as const) {
        await page.goto(path);
        await expect(page.locator("style#tyl-colour")).toHaveCount(1);
        await expect(box).toBeVisible();
        const ratio = await placeholderContrast(box);
        if (ratio < 4.5) seen.push(`${JSON.stringify(colour)} ${where} ${ratio.toFixed(2)}:1`);
      }
    }
    expect(seen).toEqual([]);
  });
}

/*
 * The bar has its field from 720 px; narrower, its magnifier opens the search
 * page, whose own box is drawn. Typed at once after opening, every letter
 * lands in the field one sees: between 600 and 719 the box used to wait for
 * a focus that never came.
 */
for (const width of [599, 600, 719, 720]) {
  test(`at ${width} px the first letters typed after opening search arrive`, async ({ page }) => {
    await backend(page);
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`/l/${list.id}`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(list.title);
    const bar = page.getByRole("banner");
    const field =
      width < 720
        ? page.getByRole("main").getByRole("searchbox")
        : bar.getByRole("searchbox", { name: "Search lists" });
    await (width < 720 ? bar.getByRole("link", { name: "Search lists" }) : field).click();
    await page.keyboard.type("ghibli");
    await expect(field).toBeVisible();
    await expect(field).toBeFocused();
    await expect(field).toHaveValue("ghibli");
    await expect(page).toHaveURL(/\/search\?q=ghibli$/);
    // On the search page the focus is still in the field one sees, and only one is drawn.
    await expect(field).toBeFocused();
    await expect(page.getByRole("searchbox").locator("visible=true")).toHaveCount(1);
  });
}

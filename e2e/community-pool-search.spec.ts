import { saveVisit } from "./fixtures";
import { expect, test, type Page } from "@playwright/test";
import { list, mockBackend, openPoolSearch } from "./fixtures";

async function prepare(page: Page, empty: boolean, side: boolean) {
  await mockBackend(page);
  const items = [
    { title: "First", imageUrl: null, tierIndex: 0 },
    { title: "Second", imageUrl: null, tierIndex: empty ? 1 : null },
  ];
  await page.route("**/lists/" + list.id, (r) =>
    r.fulfill({ json: { ...list, items, itemCount: items.length } }),
  );
  await page.addInitScript(
    ({ items, side }) => {
      const mode = side ? "beside" : "under";
      localStorage.setItem(
        "tyl:pool-dock",
        JSON.stringify({ narrow: { dock: mode }, wide: { dock: mode } }),
      );
      if (!localStorage.getItem("tyl:board:reference"))
        localStorage.setItem(
          "tyl:board:reference",
          JSON.stringify({
            uid: "reference",
            title: "My test board",
            category: "film_tv",
            tiers: [
              { uid: "s", label: "S", position: 0 },
              { uid: "a", label: "A", position: 1 },
              { uid: "p", label: "Pool", position: 2, isPool: true },
            ],
            items: items.map((item, i) => ({
              ...item,
              uid: "r" + i,
              deletedAt: null,
              position: 0,
              tierUid: item.tierIndex === null ? "p" : item.tierIndex === 0 ? "s" : "a",
            })),
          }),
        );
    },
    { items, side },
  );
}

for (const setup of [
  { width: 1280, height: 800, side: false },
  { width: 1440, height: 900, side: true },
  { width: 390, height: 844, side: false },
]) {
  for (const empty of [false, true])
    test(
      "Community and personal search share the same pool entry with " +
        (empty ? "zero cards" : "one card") +
        " at " +
        setup.width +
        "px",
      async ({ page, browserName, hasTouch }, info) => {
        test.skip(
          browserName !== "chromium" || hasTouch !== (setup.width === 390),
          "One matching desktop or touch profile per size.",
        );
        test.slow();
        await page.setViewportSize(setup);
        await prepare(page, empty, setup.side);
        await page.goto("/b/reference");
        const owning = page.locator(".pool");
        await expect(owning).toBeVisible();
        const controls = async (pool: typeof owning) => {
          await pool
            .locator(".editor__field input:visible,.pool__add:visible,.pool__add-chip:visible")
            .first()
            .waitFor();
          await page.evaluate(() => document.fonts.ready.then(() => undefined));
          return pool.evaluate((el) => {
            const visible = (selector: string) =>
              Array.from(el.querySelectorAll<HTMLElement>(selector)).find(
                (one) => one.getClientRects().length > 0,
              );
            const field = visible(".editor__field input");
            const button = visible(".pool__add,.pool__add-chip");
            const entry = field ?? button;
            if (!entry) throw new Error("No search entry in the pool");
            const bounds = entry.getBoundingClientRect();
            const parent = el.getBoundingClientRect();
            return {
              field: !!field,
              button: !!button,
              rect: [
                bounds.left - parent.left,
                bounds.top - parent.top,
                bounds.width,
                bounds.height,
              ],
            };
          });
        };
        const reference = await controls(owning);
        await expect(await openPoolSearch(page)).toBeVisible();
        await page.goto("/l/" + list.id);
        const publicPool = page.locator(".pool");
        await expect(publicPool).toBeVisible();
        const actual = await controls(publicPool);
        expect(actual.field).toEqual(reference.field);
        expect(actual.button).toEqual(reference.button);
        for (const [i, value] of actual.rect.entries()) {
          expect(Math.abs(value - reference.rect[i]!)).toBeLessThanOrEqual(1);
        }
        const field = await openPoolSearch(page);
        await expect(page.locator(".list-head__add-cards")).toHaveCount(0);
        await field.fill("Discarded");
        await field.press("Escape");
        if (hasTouch) await page.locator(".add-sheet__done").click();
        const copies = () =>
          page.evaluate(() =>
            Object.keys(localStorage).filter(
              (k) => k.startsWith("tyl:board:") && k !== "tyl:board:reference",
            ),
          );
        expect(await copies()).toEqual([]);
        if (empty) {
          // Move a real card to another tier while the pool tools stay mounted.
          await page.locator('.tier[data-drop="tier:0"] [data-item]').first().click();
          await page.keyboard.press("2");
          await expect(page.locator('.tier[data-drop="tier:1"] [aria-label="First"]')).toHaveCount(
            1,
          );
          await expect(page).toHaveURL("/l/" + list.id);
          await openPoolSearch(page);
          await field.fill("New card");
          await field.press("Enter");
          if (await page.locator(".add-sheet__done:visible").count())
            await page.locator(".add-sheet__done:visible").click();
          await expect(page).toHaveURL("/l/" + list.id);
          expect(await copies()).toHaveLength(0);
          await expect(page.locator(".pool [aria-label='New card']")).toHaveCount(1);
          await expect(page.locator('.tier[data-drop="tier:1"] [aria-label="First"]')).toHaveCount(
            1,
          );
          await saveVisit(page);
          expect(await copies()).toHaveLength(1);
        } else {
          const mode = page.getByRole("button", { name: "One by one", exact: true });
          await mode.click();
          await expect(mode).toHaveAttribute("aria-pressed", "true");
          await expect(page.locator(".one")).toBeVisible();
          await mode.click();
          expect(await copies()).toEqual([]);
          await page.screenshot({
            path: info.outputPath("community-pool-" + setup.width + ".png"),
          });
        }
      },
    );
}

test("Ukrainian add actions fit their buttons on a 390px screen", async ({
  page,
  hasTouch,
  browserName,
}, info) => {
  test.skip(!hasTouch || browserName !== "chromium", "Narrow touch layout.");
  await page.setViewportSize({ width: 390, height: 844 });
  await prepare(page, false, false);
  await page.addInitScript(() => localStorage.setItem("tyl:locale", "uk"));
  for (const url of ["/b/reference", "/l/" + list.id]) {
    await page.goto(url);
    await page.locator(".pool__add:visible,.pool__add-chip:visible").first().click();
    const actions = page.locator(".add-sheet:visible .cards__alternatives button");
    await expect(actions).toHaveCount(2);
    await expect(actions.nth(0)).toHaveAccessibleName("Завантажити зображення");
    await expect(actions.nth(1)).toHaveAccessibleName("Вставити назви списком");
    for (const action of await actions.all()) {
      const overflow = await action.evaluate((el) => {
        const label = el.querySelector("span:last-child")!;
        const range = document.createRange();
        range.selectNodeContents(label);
        const text = range.getBoundingClientRect(),
          button = el.getBoundingClientRect();
        return Math.max(
          button.left - text.left,
          text.right - button.right,
          button.top - text.top,
          text.bottom - button.bottom,
        );
      });
      expect(overflow).toBeLessThanOrEqual(1);
    }
  }
  await page.screenshot({ path: info.outputPath("ukrainian-actions.png") });
});

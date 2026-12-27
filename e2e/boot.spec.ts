import { expect, test, type Page } from "@playwright/test";
import { list, mockBackend } from "./fixtures";

/** The app's own piece: a file of the build, or the module as the development server hands it. */
const APP = /\/(assets\/App-[\w-]+\.js|src\/App\.tsx)/;
const PALETTE = /\/(assets\/palette-[\w-]+\.js|src\/lib\/palette\.ts)/;

/** How many times the page itself was asked for. */
function loadsOf(page: Page): () => number {
  let loads = 0;
  page.on("request", (request) => {
    if (request.isNavigationRequest() && request.frame() === page.mainFrame()) loads += 1;
  });
  return () => loads;
}

// The app is imported after the dictionary, as a piece of its own. When that
// piece does not arrive there used to be a blank page and not a word.
test("a part of the site that fails to arrive once is fetched again, and nobody notices", async ({
  page,
}) => {
  await mockBackend(page);
  const loads = loadsOf(page);
  // Not in the first load at all: the build asks for it twice there, ahead of its turn and at it.
  await page.route(APP, (route) =>
    loads() === 1 ? route.abort("connectionreset") : route.continue(),
  );

  await page.goto(`/l/${list.id}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(list.title);
  expect(loads()).toBe(2);
  await expect(page.getByRole("alert")).toHaveCount(0);
  // The note that a reload was tried does not outlive the start that worked.
  expect(await page.evaluate(() => sessionStorage.getItem("tyl:boot-retry"))).toBeNull();
});

test("says so, with a way out, when the site cannot start at all", async ({ page }) => {
  await mockBackend(page);
  let down = true;
  const loads = loadsOf(page);
  await page.route(APP, (route) => (down ? route.abort("connectionreset") : route.continue()));

  await page.goto(`/l/${list.id}`);
  const trouble = page.getByRole("alert");
  await expect(trouble.getByRole("heading", { level: 1 })).toHaveText("The site could not start");
  await expect(trouble).toContainText("Reloading usually does it.");
  // Dressed as the error page, by the first stylesheet alone: no app came to draw it.
  await expect(trouble).toHaveClass(/reload-notice/);
  await expect(trouble).toHaveCSS("display", "flex");
  await expect(trouble.locator(".reload-notice__loose")).toBeVisible();
  // One quiet reload and no more: it must not go round for ever.
  expect(loads()).toBe(2);

  down = false;
  await trouble.getByRole("button", { name: "Reload" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(list.title);
  await expect(page.getByRole("alert")).toHaveCount(0);
});

// Safari drops the files still coming the moment the page is left, and their
// imports fail: the site's own quiet reload used to take over from there.
for (const [what, from, piece, retry] of [
  ["it is still loading", `/l/${list.id}`, APP, "tyl:boot-retry"],
  // The palette is asked for by the open page, with nothing on it waiting (27.12.2026).
  ["a piece of it is", "/settings", PALETTE, "tyl:chunk-retry"],
] as const) {
  test(`a page left while ${what} goes where the person went`, async ({ page, isMobile }) => {
    await mockBackend(page);
    let held = 0;
    // The way there takes a moment too, as it does anywhere but on this machine.
    await page.route("**/about", async (route) => {
      await new Promise((later) => setTimeout(later, 700));
      await route.continue();
    });
    await page.route(piece, async (route) => {
      if (held++ > 0) return route.continue();
      await new Promise((later) => setTimeout(later, 3_000));
      await route.continue().catch(() => undefined);
    });
    const opened: string[] = [];
    page.on("request", (request) => {
      if (request.isNavigationRequest() && request.frame() === page.mainFrame()) {
        opened.push(new URL(request.url()).pathname);
      }
    });

    await page.goto(from, { waitUntil: "commit" });
    // On a phone the palette comes with the colours, which are a row to open.
    if (isMobile && from === "/settings")
      await page.getByRole("button", { name: "Colour" }).click();
    await expect.poll(() => held).toBe(1);
    await page.evaluate(() => window.location.assign("/about"));
    await expect(page).toHaveURL(/\/about$/);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    expect(opened).toEqual([from, "/about"]);
    expect(await page.evaluate((key) => sessionStorage.getItem(key), retry)).toBeNull();
  });
}

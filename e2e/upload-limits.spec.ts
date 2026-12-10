import { expect, test, type Page } from "@playwright/test";
import { mockBackend, openPoolSearch } from "./fixtures";
import { signIn } from "./signedIn";

// Audit WB34: a guest hears that their own pictures need an account before the
// picker opens (WU08), and a selection cut to today's limit says how many of
// it went in (BU16).

const greenPng =
  "iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAE0lEQVR4nGNk+M+AFTBhFx6sEgDMQgEPMsBb2QAAAABJRU5ErkJggg==";
const file = (name: string) => ({
  name,
  mimeType: "image/png",
  buffer: Buffer.from(greenPng, "base64"),
});

/** Every call the dev server would hand to the backend, answered here: nothing listens in CI. */
async function noBackend(page: Page) {
  const proxied = ["/lists", "/boards", "/api", "/img", "/adoptGuestCredits", "/3/search", "/og"];
  const site = new URL(test.info().project.use.baseURL!).host;
  await page.route(
    (url) => url.host === site && proxied.some((path) => url.pathname.startsWith(path)),
    (route) => route.fulfill({ status: 404, json: { code: "NOT_FOUND" } }),
  );
}

const uploadButton = (page: Page) =>
  page
    .getByRole("button", { name: "Upload images", exact: true })
    .filter({ visible: true })
    .first();

test("guestKnowsUploadRequirementBeforePicker", async ({ page, hasTouch }) => {
  await noBackend(page);
  await mockBackend(page);
  // The system's picker, stubbed: Playwright takes it over and counts it.
  let pickers = 0;
  page.on("filechooser", () => {
    pickers += 1;
  });
  // The sign-in, stubbed: a computer's sign-in tab is only counted.
  await page.addInitScript(() => {
    const opened: string[] = [];
    Object.assign(window, { opened });
    window.open = (url) => {
      opened.push(String(url));
      return null;
    };
  });
  await page.goto("/new?title=Snacks");

  const upload = uploadButton(page);
  await upload.click();
  const prompt = page.getByRole("dialog", { name: "Sign in to add your own pictures." });
  await expect(prompt).toBeVisible();
  await expect(prompt.getByText("They’re kept in your account.")).toBeVisible();
  await expect(prompt.getByRole("button", { name: "Sign in", exact: true })).toBeInViewport();
  expect(pickers).toBe(0);

  // Cancel: the page as it was, the focus back on Upload images, no picker.
  await prompt.getByRole("button", { name: "Cancel" }).click();
  await expect(prompt).toHaveCount(0);
  await expect(upload).toBeFocused();
  await expect(page.getByRole("dialog", { name: "Add cards" })).toHaveCount(0);
  expect(pickers).toBe(0);

  // Escape dismisses it the same way.
  await upload.click();
  await expect(prompt).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(prompt).toHaveCount(0);
  await expect(upload).toBeFocused();

  // A card by its name needs no account.
  const field = await openPoolSearch(page);
  await field.fill("Totoro");
  await field.press("Enter");
  await expect(page.locator('button[data-item][aria-label="Totoro"]')).toHaveCount(1);
  expect(pickers).toBe(0);

  // Sign in from the prompt starts the sign-in; the picker waits for the next press.
  if (!hasTouch) {
    await uploadButton(page).click();
    await prompt.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(prompt).toHaveCount(0);
    await expect
      .poll(() => page.evaluate(() => (window as unknown as { opened: string[] }).opened))
      .toEqual([expect.stringContaining("/signin")]);
    expect(pickers).toBe(0);
  }
});

test("partialBatchReportsActualUploadedFiles", async ({ page }) => {
  await noBackend(page);
  await signIn(page);
  // One picture left today, whatever is asked.
  await page.route("**/lists/pictures/uploads*", (r) =>
    r.fulfill({ json: { uploads: { used: 49, left: 1, limit: 50 } } }),
  );
  await page.goto("/new?title=Snacks");
  const cards = page.locator("button[data-item]");
  const note = page.locator(".cards__note--warn").filter({ visible: true });

  let chooser = page.waitForEvent("filechooser");
  await uploadButton(page).click();
  await (await chooser).setFiles([file("a.png"), file("b.png"), file("c.png")]);
  await expect(note).toHaveText("Added 1 of 3 pictures. That’s the limit for today.");
  await expect(cards).toHaveCount(1);

  // The one picture that fits is refused by the bucket: none went in, and the line says why.
  await page.route("**/firebasestorage.googleapis.com/**", (route) =>
    route.request().method() === "GET"
      ? route.fallback()
      : route.fulfill({ status: 403, json: { error: { code: 403, message: "denied" } } }),
  );
  chooser = page.waitForEvent("filechooser");
  await uploadButton(page).click();
  await (await chooser).setFiles([file("d.png"), file("e.png"), file("f.png")]);
  await expect(note).toHaveText(
    "None of the 3 pictures were added. d.png could not be uploaded. Try again.",
  );
  await expect(cards).toHaveCount(1);
});

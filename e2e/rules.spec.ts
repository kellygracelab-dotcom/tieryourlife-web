import { expect, test, type Locator, type Page } from "@playwright/test";
import { nameNewList } from "./fixtures";
import { shot, signIn } from "./signedIn";

/*
 * The rules for public content (audit WB10, CONTRACT, Rules for public
 * content): an account's first public contribution shows them whenever
 * the account has not accepted the version in force, whether or not the
 * server requires them yet (QA О1), and goes only after the person accepts
 * them.
 */

const VERSION = "2026-12-03";

const press = (target: Locator, touch: boolean) => (touch ? target.tap() : target.click());

/**
 * The proxy's rules for the account, on top of `signedIn.ts`'s mocks:
 * required and not yet accepted unless said otherwise.
 */
async function mockRules(
  page: Page,
  { required = true, accepted = null as string | null } = {},
): Promise<{ accepted: unknown[] }> {
  const seen = { accepted: [] as unknown[] };
  let acceptedVersion = accepted;
  const wire = () => ({
    version: VERSION,
    acceptedVersion,
    acceptedAt: acceptedVersion === null ? null : 1_800_000_000_000,
    required,
  });
  await page.route(
    (url) => /\/boards\/settings(\/rules)?$/.test(url.pathname),
    async (route) => {
      const request = route.request();
      const rulesPath = request.url().endsWith("/rules");
      if (request.method() === "GET" && !rulesPath) {
        return route.fulfill({ json: { colour: null, photo: null, rules: wire() } });
      }
      if (request.method() === "PUT" && rulesPath) {
        const body = request.postDataJSON() as { version?: unknown };
        seen.accepted.push(body);
        acceptedVersion = String(body.version);
        return route.fulfill({ json: wire() });
      }
      return route.fallback();
    },
  );
  return seen;
}

/** Signs in, starts a list and presses Publish in its window. */
async function pressPublish(
  page: Page,
  hasTouch: boolean,
  rulesAre: Parameters<typeof mockRules>[1] = {},
) {
  const account = await signIn(page);
  const rules = await mockRules(page, rulesAre);

  await page.goto("/b");
  await page.getByRole("link", { name: "New list" }).first().click();
  await nameNewList(page, "Films for a rainy day");
  if (hasTouch) await press(page.getByRole("button", { name: "Search or type a name" }), hasTouch);
  const box = page.getByRole("textbox", { name: "Add a card" });
  await box.fill("Ex Machina");
  await box.press("Enter");
  await expect(page.getByRole("button", { name: "Ex Machina", exact: true })).toBeVisible();
  if (hasTouch) await press(page.getByRole("button", { name: /^Done/ }), hasTouch);

  await press(page.locator(".list-head .publish-button"), hasTouch);
  const window = page.getByRole("dialog", { name: "Publish “Films for a rainy day”" });
  await press(window.getByRole("radio", { name: "Film & TV" }), hasTouch);
  const publishButton = window.getByRole("button", { name: "Publish", exact: true });
  await press(publishButton, hasTouch);

  const asked = page.getByRole("dialog", { name: "Rules for what you post on TierYourLife" });
  return { account, rules, window, publishButton, asked };
}

/** Signs in, starts a list and presses Publish: the rules are asked. */
async function askRules(page: Page, hasTouch: boolean) {
  const pressed = await pressPublish(page, hasTouch);
  await expect(pressed.asked).toBeVisible();
  return pressed;
}

test("shows the rules before the first list goes public, and publishes once they are accepted", async ({
  page,
  hasTouch,
}) => {
  const { account, rules, window, publishButton, asked } = await askRules(page, hasTouch);

  // The rules, every one of them, before anything goes.
  await expect(asked.getByRole("listitem")).toHaveCount(7);
  await expect(asked).toContainText("No sexual content or nudity.");
  await shot(page, `rules-${hasTouch ? "phone" : "desktop"}`);

  // Not now: nothing is sent, and the Publish window says why.
  await press(asked.getByRole("button", { name: "Not now" }), hasTouch);
  await expect(asked).toHaveCount(0);
  await expect(
    window.getByRole("alert").filter({ hasText: "Nothing was made public." }),
  ).toBeVisible();
  expect(account.publishes).toHaveLength(0);
  expect(rules.accepted).toHaveLength(0);

  // Accepted: the version shown is kept with the account, then the list goes.
  await press(publishButton, hasTouch);
  await press(asked.getByRole("button", { name: "I accept" }), hasTouch);
  await expect(page.locator(".snackbar")).toContainText("Your list is live");
  expect(rules.accepted).toEqual([{ version: VERSION }]);
  expect(account.publishes).toHaveLength(1);
});

test("shows the rules while the server does not require them yet, as the phone does (QA О1)", async ({
  page,
  hasTouch,
}) => {
  const { account, rules, window, publishButton, asked } = await pressPublish(page, hasTouch, {
    required: false,
  });
  await expect(asked).toBeVisible();

  // Not now keeps this list back, as it does once they are required.
  await press(asked.getByRole("button", { name: "Not now" }), hasTouch);
  await expect(asked).toHaveCount(0);
  await expect(
    window.getByRole("alert").filter({ hasText: "Nothing was made public." }),
  ).toBeVisible();
  expect(account.publishes).toHaveLength(0);

  await press(publishButton, hasTouch);
  await press(asked.getByRole("button", { name: "I accept" }), hasTouch);
  await expect(page.locator(".snackbar")).toContainText("Your list is live");
  expect(rules.accepted).toEqual([{ version: VERSION }]);
  expect(account.publishes).toHaveLength(1);
});

test("publishes at once for an account that accepted the version in force (QA О1)", async ({
  page,
  hasTouch,
}) => {
  const { account, rules, asked } = await pressPublish(page, hasTouch, {
    required: false,
    accepted: VERSION,
  });
  await expect(page.locator(".snackbar")).toContainText("Your list is live");
  await expect(asked).toHaveCount(0);
  expect(rules.accepted).toHaveLength(0);
  expect(account.publishes).toHaveLength(1);
});

/** WCAG's contrast of two sRGB colours given as CSS rgb() strings. */
function contrast(a: string, b: string): number {
  const luminance = (colour: string) => {
    const [r, g, bl] = colour
      .match(/[\d.]+/g)!
      .slice(0, 3)
      .map((v) => {
        const c = Number(v) / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      });
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * bl!;
  };
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light! + 0.05) / (dark! + 0.05);
}

/*
 * The designer's variant A (03.12): the same words, the first on a tinted
 * card, I accept a filled button rather than a dangerous one. On a phone
 * of 412 x 915 it fits whole; on 320 x 640 it scrolls, a line over the
 * buttons and the last lines fading until the end is reached.
 */
test("draws the rules as variant A, fitting a phone and scrolling with a fade on a small one", async ({
  page,
  hasTouch,
}) => {
  const { asked } = await askRules(page, hasTouch);
  // The phone's window, with the rules open: they are laid out again in it.
  await page.setViewportSize({ width: 412, height: 915 });
  await expect(asked.locator("ol")).toHaveCount(0);
  const lead = asked.getByRole("listitem").first();
  await expect(lead).toContainText("is public: anybody can see it, under your name.");
  await expect(lead).toHaveClass(/rules__rule--lead/);
  await expect(asked.locator(".rules__rule--no")).toHaveCount(4);
  const accept = asked.getByRole("button", { name: "I accept" });
  await expect(accept).toHaveClass(/btn--filled/);
  await expect(accept).not.toHaveClass(/dialog__danger/);
  await expect(asked).toContainText("Before anything of yours goes public, please read");
  await expect(asked).not.toHaveClass(/dialog--overflows/);
  await shot(page, `rules-a-412-${hasTouch ? "touch" : "mouse"}`);

  await page.setViewportSize({ width: 320, height: 640 });
  await expect(asked).toHaveClass(/dialog--overflows/);
  await expect(asked).toHaveClass(/dialog--more/);
  await shot(page, `rules-a-320-${hasTouch ? "touch" : "mouse"}`);
  await asked.locator(".dialog__reading").evaluate((reading) => {
    reading.scrollTop = reading.scrollHeight;
  });
  await expect(asked).not.toHaveClass(/dialog--more/);
  await expect(asked).toHaveClass(/dialog--overflows/);
  await expect(accept).toBeInViewport();
});

/* The first rule's card in the site's tokens: lavender, and every ready colour's palette. */
for (const scheme of ["light", "dark"] as const) {
  for (const name of ["lavender", "matcha", "peach", "sky"]) {
    test(`the first rule's card reads at 4.5:1 in ${name}, ${scheme}`, async ({
      page,
      hasTouch,
    }) => {
      test.skip(test.info().project.name !== "desktop", "colours, not a device");
      await page.emulateMedia({ colorScheme: scheme });
      await page.addInitScript((name) => {
        localStorage.setItem("tyl:colour", JSON.stringify({ name, hue: null, changedAt: 1 }));
      }, name);
      const { asked } = await askRules(page, hasTouch);
      await expect(page.locator("style#tyl-colour")).toHaveCount(name === "lavender" ? 0 : 1);
      const { ink, card } = await asked.locator(".rules__rule--lead").evaluate((element) => ({
        ink: getComputedStyle(element).color,
        card: getComputedStyle(element).backgroundColor,
      }));
      expect(contrast(ink, card)).toBeGreaterThanOrEqual(4.5);
      await shot(page, `rules-a-${name}-${scheme}`);
    });
  }
}

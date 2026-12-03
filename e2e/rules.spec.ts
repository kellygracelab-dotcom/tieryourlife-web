import { expect, test, type Locator, type Page } from "@playwright/test";
import { nameNewList } from "./fixtures";
import { shot, signIn } from "./signedIn";

/*
 * The rules for public content (audit WB10, CONTRACT, Rules for public
 * content): once the server requires them, an account's first public
 * contribution shows them, and goes only after the person accepts them.
 */

const VERSION = "2026-12-03";

const press = (target: Locator, touch: boolean) => (touch ? target.tap() : target.click());

/** The proxy's rules for the account, on top of `signedIn.ts`'s mocks: required, not yet accepted. */
async function mockRules(page: Page): Promise<{ accepted: unknown[] }> {
  const seen = { accepted: [] as unknown[] };
  let acceptedVersion: string | null = null;
  const wire = () => ({
    version: VERSION,
    acceptedVersion,
    acceptedAt: acceptedVersion === null ? null : 1_800_000_000_000,
    required: true,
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

test("shows the rules before the first list goes public, and publishes once they are accepted", async ({
  page,
  hasTouch,
}) => {
  const account = await signIn(page);
  const rules = await mockRules(page);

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

  // The rules, every one of them, before anything goes.
  const asked = page.getByRole("dialog", { name: "Rules for what you post on TierYourLife" });
  await expect(asked).toBeVisible();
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
  await press(asked.getByRole("button", { name: "Accept and continue" }), hasTouch);
  await expect(page.locator(".snackbar")).toContainText("Your list is live");
  expect(rules.accepted).toEqual([{ version: VERSION }]);
  expect(account.publishes).toHaveLength(1);
});

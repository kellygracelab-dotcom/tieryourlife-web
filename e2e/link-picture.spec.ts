import { expect, test } from "@playwright/test";
import { list, mockBackend } from "./fixtures";

// The chat a link goes to asks for its picture first and may not wait for the
// drawing: the page that hands the link over has it drawn meanwhile.
test("sharing a list has its link's picture drawn at once", async ({ page }) => {
  await mockBackend(page);
  const asked: string[] = [];
  await page.route("**/og/**", (route) => {
    asked.push(new URL(route.request().url()).pathname);
    return route.fulfill({ status: 200, body: "" });
  });
  await page.route(`**/l/${list.id}`, (route) =>
    route.request().isNavigationRequest()
      ? route.fallback()
      : route.fulfill({
          contentType: "text/html",
          body: `<meta property="og:image" content="https://tieryourlife.com/og/l/${list.id}.png?v=1.10" />`,
        }),
  );

  await page.goto(`/l/${list.id}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(list.title);
  expect(asked).toEqual([]);
  await page.locator(".list-head__share").first().click();
  await expect.poll(() => asked).toEqual([`/og/l/${list.id}.png`]);
});

import { expect, test, type Locator, type Page } from "@playwright/test";
import { gate, mockBackend, nameNewList } from "./fixtures";
import { PIXEL } from "./signedIn";

/** A press the way the project's device makes it: a finger taps, a mouse clicks. */
const press = (target: Locator, touch: boolean) => (touch ? target.tap() : target.click());

const hit = (q: string, at: number) => ({
  id: `tmdb:${q}${at}`,
  title: `${q} ${at}`,
  subtitle: "2001",
  imageUrl: `https://img.test/${at}.png`,
  thumbUrl: null,
  source: "tmdb",
  kind: "movie",
});

/**
 * Every request the page makes is answered here: the backend's own by the
 * fixtures and each test, and anything else the page fetches by a plain 404,
 * so nothing depends on a server listening (none does in CI).
 */
async function stubbed(page: Page) {
  await page.route("**/*", (route) => {
    const request = route.request();
    const kind = request.resourceType();
    const path = new URL(request.url()).pathname;
    if ((kind === "fetch" || kind === "xhr") && !/^\/(@|src\/|node_modules\/)/.test(path)) {
      return route.fulfill({ status: 404, json: { error: "Not here", code: "NOT_FOUND" } });
    }
    return route.fallback();
  });
  await mockBackend(page);
  await page.route("https://img.test/**", (route) =>
    route.fulfill({ contentType: "image/png", body: PIXEL }),
  );
}

/** A new list of one's own, with its box that brings cards in open. */
async function newList(page: Page, touch: boolean) {
  await page.goto("/b");
  await page.getByRole("link", { name: "New list" }).first().click();
  await nameNewList(page, "Films");
  if (touch) await press(page.getByRole("button", { name: "Search or type a name" }), touch);
}

const HINT = "You can also paste an image link here.";

test.describe("a picked catalogue thumbnail", () => {
  test.use({ viewport: { width: 1360, height: 900 }, hasTouch: false, isMobile: false });

  test("stays painted in the pool, under the pointer and in the tier until the larger image arrives", async ({
    page,
  }) => {
    await stubbed(page);
    const full = gate();
    const thumbUrl = "https://img.test/thumbnail.svg";
    const imageUrl = "https://img.test/original.svg";
    const image = (colour: string) =>
      `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><rect width="100" height="100" fill="${colour}"/></svg>`;
    await page.route(thumbUrl, (route) =>
      route.fulfill({ contentType: "image/svg+xml", body: image("red") }),
    );
    await page.route(imageUrl, async (route) => {
      await full.promise;
      await route.fulfill({ contentType: "image/svg+xml", body: image("lime") });
    });
    await page.route("**/lists/pictures?*", (route) =>
      route.fulfill({
        json: {
          items: [{ ...hit("Catalogue", 0), thumbUrl, imageUrl, source: "igdb", kind: "game" }],
          hasMore: false,
          notices: [],
        },
      }),
    );

    // Sample the screenshot that the browser painted, including its canvas,
    // rather than assuming that a load event or a visible element has pixels.
    const painted = async (tile: Locator) => {
      const bytes = await tile.screenshot();
      return page.evaluate(async (base64) => {
        const picture = new Image();
        picture.src = `data:image/png;base64,${base64}`;
        await picture.decode();
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 1;
        const context = canvas.getContext("2d")!;
        context.drawImage(picture, -Math.floor(picture.width / 2), -Math.floor(picture.height / 2));
        const [red, green] = context.getImageData(0, 0, 1, 1).data;
        return red! > green! + 70 ? "thumbnail" : green! > red! + 70 ? "original" : "other";
      }, bytes.toString("base64"));
    };

    try {
      await newList(page, false);
      await page.getByRole("textbox", { name: "Add a card" }).fill("Catalogue");
      const pick = page.locator(".cards__pick").first();
      await expect.poll(() => painted(pick.locator("img"))).toBe("thumbnail");
      await pick.click();
      const tile = page.getByRole("button", { name: "Catalogue 0", exact: true });
      await expect.poll(() => painted(tile)).toBe("thumbnail");
      await page.getByRole("textbox", { name: "Add a card" }).fill("");
      const box = (await tile.boundingBox())!;
      const tier = page.locator('.tier[data-drop="tier:0"]');
      const target = (await tier.boundingBox())!;
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2, {
        steps: 8,
      });
      await expect.poll(() => painted(page.locator(".ghost"))).toBe("thumbnail");
      await page.mouse.up();
      const dropped = tier.getByRole("button", { name: "Catalogue 0", exact: true });
      await expect.poll(() => painted(dropped)).toBe("thumbnail");
      full.resolve();
      await expect.poll(() => painted(dropped)).toBe("original");
    } finally {
      full.resolve();
    }
  });
});

// Audit D12: the bulk paste is named for names, and a picture's link has its own line.
test("the first add screen names the paste of names and says where a picture link goes", async ({
  page,
  hasTouch,
}) => {
  await stubbed(page);
  await page.goto("/b");
  await page.getByRole("link", { name: "New list" }).first().click();
  await nameNewList(page, "Films");
  if (hasTouch) {
    // The phone's first cards' card says it under its field, and so does the sheet.
    await expect(page.locator(".first-cards").getByText(HINT)).toBeVisible();
    await press(page.getByRole("button", { name: "Search or type a name" }), hasTouch);
    // The empty sheet says it under its field too (Codex review 22.12, 6).
    await expect(page.getByRole("dialog").getByText(HINT)).toBeVisible();
    const paste = page.getByRole("dialog").getByRole("button", { name: "Paste a list of names" });
    await expect(paste).toBeVisible();
    await expect(paste.locator(".ms").first()).toHaveText("content_paste");
    // The link hint stays in the first-cards entry. The open search keeps the result in view.
    await page.getByRole("textbox", { name: "Add a card" }).fill("Dune");
    await expect(page.getByRole("dialog").getByText(HINT)).toHaveCount(0);
  } else {
    // A wide dock with room names Paste a list of names beside the field, and the field
    // says where a link goes to a screen reader (its words were cut short, 27.12): the empty pool's line that repeated it is gone (Codex review 22.12, 6).
    await expect(page.getByRole("button", { name: "Paste a list of names" })).toHaveText(
      /Paste a list of names/,
    );
    await expect(page.getByRole("textbox", { name: "Add a card" })).toHaveAttribute(
      "aria-description",
      /paste a picture link/,
    );
    await expect(
      page.getByText(
        "Add cards by name or from the catalogue, or paste a picture link into the field.",
      ),
    ).toBeHidden();
  }
});

// Audit D04: a result says in words whether it was added now or the list had it.
test("a result picked now reads Added, one the list had reads In the list", async ({
  page,
  hasTouch,
}) => {
  await stubbed(page);
  await page.route("**/lists/pictures?*", (route) => {
    const q = new URL(route.request().url()).searchParams.get("q") ?? "";
    const items = Array.from({ length: 6 }, (_, at) => hit(q, at));
    return route.fulfill({ json: { items, hasMore: false, notices: [] } });
  });
  await newList(page, hasTouch);
  const add = page.getByRole("textbox", { name: "Add a card" });
  await add.fill("Spirited Away");
  await press(page.getByRole("button", { name: /Spirited Away 0/ }), hasTouch);
  const first = page.locator(".cards__pick", { hasText: "Spirited Away 0" });
  await expect(first.locator(".cards__pick-mark")).toHaveText(/Added/);

  // The field emptied and the same words again: that card is on the list now.
  await add.fill("");
  await add.fill("Spirited Away");
  await press(page.getByRole("button", { name: /Spirited Away 1/ }), hasTouch);
  await expect(first.locator(".cards__pick-mark")).toHaveText(/In the list/);
  const second = page.locator(".cards__pick", { hasText: "Spirited Away 1" });
  await expect(second.locator(".cards__pick-mark")).toHaveText(/Added/);
  await expect(second).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".cards__pick-mark")).toHaveCount(2);
});

// Audit BU06: the whole search failing after an empty quick answer is no "nothing found".
test("a search that could not finish says so and finishes on Try again", async ({
  page,
  hasTouch,
}) => {
  await stubbed(page);
  let fails = true;
  await page.route("**/lists/pictures?*", (route) => {
    const params = new URL(route.request().url()).searchParams;
    if (params.get("part") === "quick") {
      return route.fulfill({ json: { items: [], hasMore: false, notices: [], rest: true } });
    }
    if (fails) return route.fulfill({ status: 500, json: { error: "down" } });
    return route.fulfill({ json: { items: [hit("Kamikakushi", 0)], hasMore: false, notices: [] } });
  });
  await newList(page, hasTouch);
  await page.getByRole("textbox", { name: "Add a card" }).fill("Kamikakushi");
  await expect(
    page.getByText("Couldn’t finish the search. There may be more pictures."),
  ).toBeVisible();
  await expect(page.getByText(/Nothing in the catalogue by that name/)).toHaveCount(0);
  fails = false;
  await press(page.getByRole("button", { name: "Try again" }), hasTouch);
  await expect(page.getByRole("button", { name: /Kamikakushi 0/ })).toBeVisible();
  await expect(page.getByText(/Couldn’t finish the search/)).toHaveCount(0);
});

// Audit BU11: a next page refused, the searches used up, keeps the first and says when.
test("a next page past the search limit keeps the results and says when more come", async ({
  page,
  hasTouch,
}) => {
  await stubbed(page);
  const retryAt = Date.now() + 25 * 60_000;
  const pages: string[] = [];
  await page.route("**/lists/pictures?*", (route) => {
    const params = new URL(route.request().url()).searchParams;
    const q = params.get("q") ?? "";
    pages.push(params.get("page") ?? "1");
    if (params.get("page") === "2") {
      return route.fulfill({
        status: 429,
        headers: { "Retry-After": "1500" },
        json: { error: "Too many picture searches", code: "SEARCH_LIMIT", retryAt },
      });
    }
    const items = Array.from({ length: 6 }, (_, at) => hit(q, at));
    return route.fulfill({ json: { items, hasMore: true, notices: [] } });
  });
  await newList(page, hasTouch);
  await page.getByRole("textbox", { name: "Add a card" }).fill("Dune");
  const more = page.getByRole("button", { name: "Show more" });
  await press(more, hasTouch);
  await expect(page.getByText(/^Too many picture searches\. More pictures at /)).toBeVisible();
  await expect(page.getByRole("button", { name: /Dune 5/ })).toBeVisible();
  await expect(more).toBeDisabled();
  expect(pages.filter((one) => one === "2")).toHaveLength(1);
});

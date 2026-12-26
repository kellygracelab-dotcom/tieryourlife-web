import { expect, test, type Page } from "@playwright/test";
import { gate, list, mockBackend } from "./fixtures";

// Audit WB19: the first steps a newcomer takes are where a hand or a key
// reaches them, and stay put while the page fills in.

const ready = {
  id: "euro",
  title: "Eurovision winners since 2000",
  authorUid: "h",
  authorName: "TierYourLife",
  authorPhotoUrl: null,
  category: "music",
  itemCount: 25,
  coverImageUrl: null,
  previewImages: [],
  tierColors: [],
  updatedAt: 0,
  takeCount: 900,
};

// BU03: the feed answers late; its ready list must not push the suggestions down.
for (const [width, height] of [
  [320, 640],
  [1280, 800],
] as const) {
  test(`readyListArrivalKeepsStarterActionsStable at ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await mockBackend(page);
    const late = gate();
    await page.route("**/lists?**", async (route) => {
      await late.promise;
      await route.fulfill({ json: { lists: [ready], nextCursor: null } });
    });
    await page.goto("/b");
    const films = page.getByRole("link", { name: "Films" });
    const books = page.getByRole("link", { name: "Books" });
    await expect(books).toBeVisible();
    const before = [await films.boundingBox(), await books.boundingBox()];

    late.resolve();
    await expect(page.getByRole("link", { name: "Try it" })).toBeVisible();
    expect([await films.boundingBox(), await books.boundingBox()]).toEqual(before);
    // The ready list after them, in sight on a phone too.
    const tryIt = (await page.getByRole("link", { name: "Try it" }).boundingBox())!;
    expect(tryIt.y).toBeGreaterThan(before[1]!.y);
    await expect(page.getByRole("link", { name: "Try it" })).toBeInViewport();
  });
}

// WU04: with no answer from the feed, the shelf still has its way to a ready list.
test("emptyShelfKeepsExampleRouteWhenRecommendationFails", async ({ page }) => {
  await mockBackend(page);
  let fail = true;
  await page.route("**/lists?**", (route) =>
    fail
      ? route.fulfill({ status: 503, json: { error: "unavailable" } })
      : route.fulfill({ json: { lists: [ready], nextCursor: null } }),
  );
  await page.goto("/b");
  const browse = page.getByRole("link", { name: "Browse lists" });
  await expect(browse).toBeVisible();
  await expect(page.getByRole("heading", { name: "Ready lists from the community" })).toBeVisible();
  fail = false;
  await browse.click();
  await expect(page).toHaveURL("/");
});

// WU12: Upload and Paste on an empty board, 44 to a finger, neither over the other.
test("emptyBoardTouchActionsHaveEnoughHitArea at 320x568", async ({ page }, info) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await mockBackend(page);
  await page.goto("/b/new");
  const upload = page.getByRole("button", { name: "Upload images" });
  const paste = page.getByRole("button", { name: "Paste a list of names" });
  await expect(upload).toBeVisible();
  const field = (await page.getByRole("button", { name: "Search or type a name" }).boundingBox())!;
  const boxes = [(await upload.boundingBox())!, (await paste.boundingBox())!];
  for (const box of boxes) {
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.width).toBeGreaterThanOrEqual(44);
    // Under the field, not over it.
    expect(box.y).toBeGreaterThanOrEqual(field.y + field.height);
  }
  const [a, b] = boxes as [(typeof boxes)[0], (typeof boxes)[0]];
  const apart =
    a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;
  expect(apart).toBe(true);
  // Each press is its own: the very edge of Paste's box, outside its outline, opens Paste.
  const edge = { x: boxes[1]!.x + boxes[1]!.width / 2, y: boxes[1]!.y + 2 };
  if (info.project.use.hasTouch === true) await page.touchscreen.tap(edge.x, edge.y);
  else await page.mouse.click(edge.x, edge.y);
  await expect(page.getByRole("textbox", { name: "Paste a list" })).toBeVisible();
});

// WU05 and D01: a list whose header and five empty tiers fill the window.
const SUBJECTS = [
  "Mathematics",
  "Physics",
  "Chemistry",
  "Biology",
  "History",
  "Geography",
  "Literature",
  "English",
  "Art",
  "Music",
  "Physical education",
  "Computer science",
  "Economics",
  "Philosophy",
  "Drama",
];
const school = (title: string) => ({
  ...list,
  id: "school",
  title,
  authorUid: "house",
  authorName: "TierYourLife",
  category: "education",
  itemCount: SUBJECTS.length,
  tiers: ["S", "A", "B", "C", "D"].map((label, i) => ({
    label,
    caption: "",
    colorLight: ["#b03a32", "#c06a25", "#b8932a", "#4f8a3c", "#3c6e9a"][i]!,
    colorDark: ["#f1948c", "#e9a867", "#e5c46b", "#9bcf86", "#8fb7dc"][i]!,
  })),
  // Nothing placed by the author: the page opens on one's own board, 0 of 15 placed.
  items: SUBJECTS.map((name) => ({ title: name, imageUrl: null, tierIndex: null })),
});

async function openSchool(page: Page, title: string) {
  await mockBackend(page);
  await page.route("**/lists/school", (route) => route.fulfill({ json: school(title) }));
  await page.goto("/l/school");
  const first = page.locator(".pool button[data-item]").first();
  await expect(first).toBeAttached();
  return first;
}

test("in a window too low for the tray the count says how many cards are left, and leads to them", async ({
  page,
}, info) => {
  test.skip(info.project.use.hasTouch === true, "a phone on its side has its cards over the board");
  await page.setViewportSize({ width: 700, height: 400 });
  const first = await openSchool(page, "School subjects");
  await expect(first).not.toBeInViewport();
  const way = page.locator(".ranking__to-pool");
  await expect(way).toHaveAccessibleName("15 cards left");
  // The count is still said, to a screen reader.
  await expect(page.locator(".ranking__progress")).toContainText("0 of 15 placed");
  // Down the board, no tier's letter beside it: "S, 15 cards left" read as cards for S.
  await page.evaluate(() => window.scrollTo(0, 330));
  await expect(way).toBeVisible();
  await expect(page.locator(".ranking__tier")).toHaveCount(0);

  // By keyboard: the button, then Enter.
  await way.focus();
  await page.keyboard.press("Enter");
  await expect(first).toBeFocused();
  await expect(first).toBeInViewport();
  await expect(way).toBeHidden();
  await expect(page.getByText("0 of 15 placed")).toBeVisible();
});

// Danylo, 26.12.2026: a narrow window with a mouse had its cards under the window's foot.
for (const width of [420, 600, 700, 800]) {
  for (const height of [600, 900]) {
    test(`the cards wait at the window's foot, for a mouse too, ${width}x${height}`, async ({
      page,
    }, info) => {
      await page.setViewportSize({ width, height });
      const first = await openSchool(page, "School subjects");
      const pool = (await page.locator(".pool").boundingBox())!;
      expect(pool.y + pool.height).toBeCloseTo(height, 0);
      await expect(first).toBeInViewport({ ratio: 1 });
      await page.waitForTimeout(300);
      await expect(page.locator(".ranking__to-pool")).toHaveCount(0);
      if (info.project.use.hasTouch === true) return;

      // The keys: pick, then a tier's number. The next card is up at once, and nothing jumps.
      const top = (await page.locator(".pool__items").boundingBox())!.y;
      await first.click();
      expect((await page.locator(".pool__items").boundingBox())!.y).toBeCloseTo(top, 0);
      await page.keyboard.press("1");
      await expect(page.getByText("1 of 15 placed")).toBeVisible();
      await page.keyboard.press("5");
      await expect(page.getByText("2 of 15 placed")).toBeVisible();

      // The mouse: from the tray into the first tier's row. On its way the card passes the
      // board's edge, which scrolls it: a hand follows the row, and so does this one.
      const card = (await page.locator(".pool button[data-item]").first().boundingBox())!;
      const row = page.locator(".tier").first();
      await page.mouse.move(card.x + card.width / 2, card.y + card.height / 2);
      await page.mouse.down();
      await page.mouse.move(card.x + 40, card.y - 30, { steps: 5 });
      for (let aim = 0; aim < 4; aim++) {
        const at = (await row.boundingBox())!;
        await page.mouse.move(at.x + at.width * 0.6, at.y + at.height / 2, { steps: 10 });
        await page.waitForTimeout(100);
      }
      await page.mouse.up();
      await expect(page.getByText("3 of 15 placed")).toBeVisible();
      await expect(row.locator("button[data-item]")).toHaveCount(2);
    });
  }
}

test.describe("in Russian", () => {
  test.use({ locale: "ru-RU" });

  test("shortViewportShowsUsableFirstCard at 360x388", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 388 });
    const first = await openSchool(
      page,
      "Школьные предметы, которые мы любили и ненавидели все одиннадцать лет учёбы",
    );
    await expect(page.locator("html")).toHaveAttribute("lang", "ru");
    // One action at most: the way to the cards where they are out of sight, a click on the card itself where not.
    const pick = page.getByRole("button", { name: "Осталось 15 карточек" });
    await expect(pick.or(first).first()).toBeVisible();
    if (await pick.isVisible()) {
      await pick.click();
      await expect(first).toBeFocused();
    }
    await expect(first).toBeInViewport();

    // A short window keeps Play and Save in one row, Share in the menu.
    const head = page.locator(".list-head");
    await expect(head.getByRole("button", { name: "Поделиться", exact: true })).toBeHidden();
    await page.evaluate(() => window.scrollTo(0, 0));
    await head.getByLabel("Ещё об этом списке").click();
    await expect(page.getByRole("button", { name: "Скопировать ссылку" })).toBeVisible();
  });
});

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
  const paste = page.getByRole("button", { name: "Paste names as a list" });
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

for (const [width, height] of [
  [420, 772],
  [390, 844],
] as const) {
  test(`the count turns into Pick a card while the pool is under the window, ${width}x${height}`, async ({
    page,
  }, info) => {
    // A phone docks the pool at the window's foot: it is in sight already.
    test.skip(info.project.use.hasTouch === true, "a narrow window with a mouse");
    await page.setViewportSize({ width, height });
    const first = await openSchool(page, "School subjects");
    await expect(first).not.toBeInViewport();
    const pick = page.getByRole("button", { name: "Pick a card" });
    await expect(pick).toBeVisible();
    // The count is still said, to a screen reader.
    await expect(page.locator(".ranking__progress")).toContainText("0 of 15 placed");

    // By keyboard: the button, then Enter.
    await pick.focus();
    await page.keyboard.press("Enter");
    await expect(first).toBeFocused();
    await expect(first).toBeInViewport();
    await expect(pick).toBeHidden();
    await expect(page.getByText("0 of 15 placed")).toBeVisible();
  });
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
    // One action at most: Pick a card where the cards are out of sight, a click on the card itself where not.
    const pick = page.getByRole("button", { name: "Выбрать карточку" });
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

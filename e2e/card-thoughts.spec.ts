import { expect, test, type Page } from "@playwright/test";
import { CODE, LIST_ID, list, mockBackend } from "./fixtures";
import { shot, signIn } from "./signedIn";

/*
 * A person may show the words on their cards to everybody (Danylo,
 * 02.01.2027; DESIGN «Показать мои мысли»). Off at first; nothing comes out
 * that they were not asked about, and the words go nowhere but the list's own
 * page. Every answer is a fixture.
 */

const SECRET = "zqxwords";
const AT = 1_790_000_000_000;
const COLOURS = ["#b03a32", "#d9822b", "#3d8b5a", "#3a64b0", "#6b4fa0"];
const poster = (hue: number) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="780" height="1170"><rect width="100%" height="100%" fill="hsl(${hue} 70% 45%)"/><circle cx="50%" cy="35%" r="230" fill="hsl(${hue + 40} 80% 70%)"/></svg>`;
const pictureOf = (at: number) => `https://image.tmdb.org/t/p/w500/poster-${at * 40}.svg`;

/** Everything the page sends or writes down with the words in it, but where they belong. */
function watchWords(page: Page, belongs: (method: string, path: string, body: unknown) => boolean) {
  const leaks: string[] = [];
  page.on("request", (request) => {
    const text = request.postData() ?? "";
    if (!(decodeURIComponent(request.url()) + text).includes(SECRET)) return;
    const path = new URL(request.url()).pathname;
    let body: unknown = null;
    try {
      body = JSON.parse(text);
    } catch {
      // Not JSON: nowhere the words belong.
    }
    if (!belongs(request.method(), path, body)) leaks.push(`${request.method()} ${path}`);
  });
  page.on("console", (message) => {
    if (message.text().includes(SECRET)) leaks.push(`console ${message.type()}`);
  });
  return leaks;
}

const drawPosters = (page: Page) =>
  page.route(/poster-\d+\.svg/, (route) =>
    route.fulfill({
      contentType: "image/svg+xml",
      headers: { "access-control-allow-origin": "*" },
      body: poster(Number(/poster-(\d+)/.exec(route.request().url())![1])),
    }),
  );

// ---------------------------------------------------------------- the author

const FILMS = ["Ex Machina", "The Witch", "Climax", "Heat"];
const board = {
  uid: "films",
  title: "Films for a rainy day",
  displayMode: "WRAP",
  category: "film_tv",
  createdAt: AT,
  editedAt: AT,
  tiers: [..."SABCD", "Pool"].map((label, at) => ({
    uid: label,
    label,
    isPool: label === "Pool",
    position: at,
    colorLight: COLOURS[at] ?? "#888888",
    colorDark: COLOURS[at] ?? "#888888",
  })),
  items: FILMS.map((title, at) => ({
    uid: `c${at}`,
    title,
    imageUrl: pictureOf(at),
    tierUid: at < 3 ? "S" : "A",
    position: at < 3 ? at : 0,
    deletedAt: null,
    ...(at < 2
      ? { note: { text: `Mine ${SECRET} ${at}`, createdAt: AT, updatedAt: AT } }
      : { note: null }),
  })),
};

async function openOwn(page: Page, body = board) {
  const account = await signIn(page);
  account.boards.set("films", {
    uid: "films",
    revision: 1,
    title: board.title,
    deleted: false,
    body,
  });
  await drawPosters(page);
  await page.goto("/b/films");
  await expect(page.locator(".tier [data-item]")).toHaveCount(4);
  await expect(page.locator(".tile.noted")).toHaveCount(2);
  return account;
}
const header = (page: Page) => page.locator(".list-head .publish-button");
const cardOf = (page: Page) => page.locator(".card-page, .card-panel");

/** Twice on a card, as a finger or a mouse would. */
async function openCard(page: Page, at: number, touch: boolean) {
  const card = page.locator(`.tile[data-item="${at}"]`);
  await card.scrollIntoViewIfNeeded();
  if (!touch) return card.dblclick();
  const box = (await card.boundingBox())!;
  const spot = [box.x + box.width / 2, box.y + box.height / 2] as const;
  await page.touchscreen.tap(...spot);
  await page.touchscreen.tap(...spot);
}

test("the words come out by the switch, are hidden one by one, and go nowhere else", async ({
  page,
  hasTouch,
}) => {
  const account = await openOwn(page);
  const leaks = watchWords(page, (method, path, body) => {
    if (method === "PUT" && path.endsWith("/boards/films")) return true;
    // Beside the cards, never on them.
    if (method !== "POST" || !/\/lists(\/L1)?$/.test(path)) return false;
    return !JSON.stringify({ ...(body as object), notes: null }).includes(SECRET);
  });

  await header(page).click();
  const publish = page.getByRole("dialog", { name: /^Publish / });
  const toggle = publish.getByRole("switch", { name: "Show my thoughts" });
  await expect(toggle).not.toBeChecked();
  await expect(publish.getByText("2 cards have text. Only you see it.")).toBeVisible();
  await toggle.click();
  await expect(publish.getByText("Everyone will see the text on 2 cards.")).toBeVisible();
  await shot(page, `publish-${hasTouch ? "touch" : "mouse"}`);
  await publish.getByRole("button", { name: "Publish", exact: true }).click();
  await expect.poll(() => account.notes.get("L1")?.notes.length).toBe(2);
  await page.keyboard.press("Escape");

  // One card's words taken back: said so only once the server did it.
  await openCard(page, 0, hasTouch);
  await expect(cardOf(page).getByText("Everyone sees this")).toBeVisible();
  let answer: () => void = () => undefined;
  const held = new Promise<void>((done) => (answer = done));
  await page.route("**/lists/L1/notes", async (route) => {
    if (route.request().method() === "PUT") await held;
    return route.fallback();
  });
  await cardOf(page)
    .getByRole("button", { name: "Hide your text on Ex Machina from others" })
    .click();
  await expect(cardOf(page).getByText("Hidden from others")).toHaveCount(0);
  expect(account.notes.get("L1")!.hidden).toEqual([]);
  answer();
  await expect(cardOf(page).getByText("Hidden from others")).toBeVisible();
  expect(account.notes.get("L1")!.hidden).toEqual(["c0"]);
  await shot(page, `hidden-${hasTouch ? "touch" : "mouse"}`);
  await page.keyboard.press("Escape");
  await expect(page.locator(".card-page")).toHaveCount(0);

  // None of it is an edit: Share stays, and its picture is drawn without the words.
  await expect(header(page)).toHaveCount(0);
  await page.locator(".list-head [data-share]").click();
  await expect(page.locator(".share-window__full:not([aria-disabled])")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator(".share-window")).toHaveCount(0);

  // Off for the whole list, and nobody sees any.
  await page.getByLabel("More about this list").click();
  await page.getByRole("button", { name: "Publishing settings" }).click();
  await page.getByRole("switch", { name: "Show my thoughts" }).click();
  await expect.poll(() => account.notes.get("L1")).toMatchObject({ show: false, notes: [] });
  await expect(page.getByRole("switch", { name: "Show my thoughts" })).not.toBeChecked();
  expect(JSON.stringify(account.usageBatches)).not.toContain(SECRET);
  expect(leaks).toEqual([]);
});

test("a list out already asks before its words go, and keeps them on a no", async ({
  page,
  hasTouch,
}) => {
  const account = await openOwn(page);
  await header(page).click();
  const publish = page.getByRole("dialog", { name: /^Publish / });
  await publish.getByRole("button", { name: "Publish", exact: true }).click();
  await expect.poll(() => account.publishes.length).toBe(1);
  await page.keyboard.press("Escape");
  // As a list published before there was such a choice.
  account.notes.delete("L1");
  await page.reload();
  await expect(page.locator(".tile.noted")).toHaveCount(2);
  if ((await page.locator(".tile[aria-pressed='true']").count()) === 0) {
    await page.locator('.tile[data-item="2"]').click();
  }
  await page.getByRole("button", { name: /^Place Climax.* in A$/ }).press("Enter");
  await header(page).click();
  const question = page.getByRole("dialog", { name: "Show your thoughts in this list?" });
  await expect(question).toBeVisible();
  await shot(page, `first-question-${hasTouch ? "touch" : "mouse"}`);
  await page.keyboard.press("Escape");
  await expect(question).toHaveCount(0);
  expect(account.publishes).toHaveLength(1);
  await header(page).click();
  await question.getByRole("button", { name: "Keep to myself" }).click();
  await expect.poll(() => account.publishes.length, { timeout: 15_000 }).toBe(2);
  expect(JSON.stringify(account.publishes)).not.toContain(SECRET);
  expect(account.notes.get("L1")).toMatchObject({ show: false, notes: [] });
});

/**
 * Where the line under the words has its parts, `room` px wider than they need
 * to stand in one row, or as wide as it is when null. What they need is the
 * font's to say, and the fonts here and in CI are not the same.
 */
const seenLine = (page: Page, room: number | null) =>
  cardOf(page)
    .locator(".seen-line")
    .evaluate((line: HTMLElement, more) => {
      const part = (name: string) => line.querySelector<HTMLElement>(`.seen-line__${name}`)!;
      const [icon, words, act] = [part("icon"), part("words"), part("act")];
      const box = (one: Element | Range) => {
        const { left, right, top, bottom } = one.getBoundingClientRect();
        return { left, right, top, bottom };
      };
      // Whatever room a finger has around them.
      const letters = (one: Element) => {
        const range = document.createRange();
        range.selectNodeContents(one);
        return box(range);
      };
      line.style.width = "3000px";
      // The icon's 18, and 8 on each side of the words.
      const needs = 34 + words.getBoundingClientRect().width + act.getBoundingClientRect().width;
      line.style.width = more === null ? "" : `${needs + more}px`;
      const now = {
        needs,
        line: box(line),
        icon: box(icon),
        words: box(words),
        act: box(act),
        said: letters(words),
        word: letters(act),
      };
      line.style.width = "";
      return now;
    }, room);

for (const { locale, long } of [
  { locale: "ru", long: true },
  { locale: "de", long: true },
  { locale: "ar", long: true },
  { locale: "ru", long: false },
]) {
  test(`Hide stands beside the words, or under them where it has no room: ${locale}, ${long ? "long" : "short"}`, async ({
    page,
    hasTouch,
  }, info) => {
    // Measured where it stands, not on its way there.
    await page.emulateMedia({ reducedMotion: "reduce" });
    const text = long ? LONG : `Mine ${SECRET}`;
    const account = await openOwn(page, {
      ...board,
      items: board.items.map((item, at) =>
        at === 0 ? { ...item, note: { text, createdAt: AT, updatedAt: AT } } : item,
      ),
    });
    await header(page).click();
    const publish = page.getByRole("dialog", { name: /^Publish / });
    await publish.getByRole("switch", { name: "Show my thoughts" }).click();
    await publish.getByRole("button", { name: "Publish", exact: true }).click();
    await expect.poll(() => account.notes.get("L1")?.notes.length).toBe(2);
    // Others still read what was there before: the longest thing the line says.
    account.notes.get("L1")!.notes[0]!.text = "Earlier";
    await page.evaluate((tongue) => localStorage.setItem("tyl:locale", tongue), locale);
    await page.reload();
    await expect(page.locator(".tile.noted")).toHaveCount(2);
    await openCard(page, 0, hasTouch);
    await expect(cardOf(page).locator(".seen-line__act")).toBeVisible();
    await cardOf(page).locator(".seen-line").scrollIntoViewIfNeeded();
    await shot(page, `${info.project.name}-seen-${locale}-${long ? "long" : "short"}`);
    const rtl = locale === "ar";
    /** From the end of the first to the start of the second, as the language reads. */
    const gap = (one: { left: number; right: number }, two: { left: number; right: number }) =>
      rtl ? one.left - two.right : two.left - one.right;
    for (const room of [null, -2, 2]) {
      const at = await seenLine(page, room);
      const width = at.line.right - at.line.left;
      const fits = width >= at.needs;
      if (room !== null) expect(fits).toBe(room > 0);
      // Within a hair of what it needs, either is right.
      else if (Math.abs(width - at.needs) < 1) continue;
      expect(Math.abs(gap(at.icon, at.said) - 8)).toBeLessThanOrEqual(1);
      expect(at.icon.left).toBeGreaterThanOrEqual(at.line.left - 1);
      expect(at.icon.right).toBeLessThanOrEqual(at.line.right + 1);
      if (fits) {
        expect(Math.abs(gap(at.words, at.act) - 8)).toBeLessThanOrEqual(1);
        const middles = [at.words, at.act].map(({ top, bottom }) => (top + bottom) / 2);
        expect(Math.abs(middles[0]! - middles[1]!)).toBeLessThanOrEqual(1);
        continue;
      }
      expect(at.word.top).toBeGreaterThanOrEqual(at.said.bottom);
      if (long || !hasTouch) {
        const starts = rtl ? at.said.right - at.word.right : at.said.left - at.word.left;
        expect(Math.abs(starts)).toBeLessThanOrEqual(1);
      } else {
        const middle = (at.line.left + at.line.right) / 2;
        expect(Math.abs((at.word.left + at.word.right) / 2 - middle)).toBeLessThanOrEqual(1);
      }
    }
  });
}

// ---------------------------------------------------------------- the reader

const LONG = [
  `We saw it in an empty hall ${SECRET}, and the whole row came out quiet.`,
  "The house is the third character. Every door that closes is a decision, and the film never explains it aloud.",
  "I would cut ten minutes before the dance: https://example.com/film",
].join("\n\n");
const read = {
  ...list,
  authorName: "Mara",
  itemCount: FILMS.length,
  tiers: [
    ...list.tiers,
    { label: "B", caption: null, colorLight: "#3a64b0", colorDark: "#9ab4e8" },
  ],
  items: FILMS.map((title, at) => ({
    title,
    imageUrl: at === 3 ? null : pictureOf(at),
    tierIndex: at === 3 ? null : at,
  })),
  notes: { version: 3, cards: [0, 1, 3] },
};
const words = {
  version: 3,
  notes: [
    { at: 0, text: LONG },
    { at: 1, text: `The goat is the best of them ${SECRET}.` },
    { at: 3, text: `Not placed yet ${SECRET}.` },
  ],
};

async function openRead(page: Page, { locale = "en", theme = "light", colour = "lavender" } = {}) {
  const backend = await mockBackend(page);
  await drawPosters(page);
  await page.route(`**/lists/${LIST_ID}`, (route) => route.fulfill({ json: read }));
  await page.route(`**/lists/${LIST_ID}/notes`, (route) => route.fulfill({ json: words }));
  await page.route("**/api/me/rankings", (route) =>
    route.fulfill({ json: { rankings: [], more: false } }),
  );
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addInitScript(
    ({ locale: tongue, theme: look, colour: name }) => {
      localStorage.setItem("tyl:locale", tongue);
      localStorage.setItem("tyl:theme", look);
      localStorage.setItem("tyl:colour", JSON.stringify({ name, hue: null, changedAt: 1 }));
    },
    { locale, theme, colour },
  );
  await page.goto(`/l/${LIST_ID}`);
  await expect(page.locator(".tile.noted")).toHaveCount(3);
  return backend;
}
const readPage = (page: Page) => page.locator(".card-page");

test("a reader's copy, ranking, link and picture have none of the author's words", async ({
  page,
  hasTouch,
}) => {
  const leaks = watchWords(page, () => false);
  const backend = await openRead(page);
  await openCard(page, 0, hasTouch);
  await expect(readPage(page).getByText(/empty hall/)).toBeVisible();
  // Text and nothing more: the address in it is no link.
  await expect(readPage(page).getByRole("link")).toHaveCount(1);
  await shot(page, `read-${hasTouch ? "touch" : "mouse"}`);
  await readPage(page).getByRole("button", { name: "Next card" }).click();
  await expect(readPage(page).getByText(/The goat/)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(readPage(page)).toHaveCount(0);

  // One's own version, its link and its picture.
  await page.getByRole("button", { name: "Climax", exact: true }).first().click();
  await page.keyboard.press("1");
  await expect(page.locator(".tile.noted")).toHaveCount(0);
  await page.locator("[data-share]:visible").first().click();
  await expect(page.locator(".share-window__full:not([aria-disabled])")).toBeVisible();
  await page.locator(".share-window__link").click();
  await expect.poll(() => backend.rankRequests.length).toBeGreaterThan(0);
  await page.keyboard.press("Escape");
  await expect(page.locator(".share-window")).toHaveCount(0);

  await page.getByRole("button", { name: "Save my version" }).first().click();
  await expect(page.getByText("Saved to your lists.")).toBeVisible();
  const kept = await page.evaluate(
    () => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }),
  );
  expect(kept).toContain("Climax");
  expect(kept).not.toContain(SECRET);
  expect(leaks).toEqual([]);
});

test("a link to a ranking shows no corners and asks for no words", async ({ page }) => {
  await mockBackend(page);
  await drawPosters(page);
  const asked: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname.endsWith("/notes")) asked.push(request.url());
  });
  await page.route(`**/lists/${LIST_ID}`, (route) => route.fulfill({ json: read }));
  await page.route(`**/api/rank/${CODE}`, (route) =>
    route.fulfill({
      json: {
        code: CODE,
        listId: LIST_ID,
        listAvailable: true,
        createdAt: 0,
        rows: [[0], [1], [2]],
        snapshot: read,
        yours: false,
      },
    }),
  );
  await page.goto(`/r/${CODE}`);
  await expect(page.locator(".tile").first()).toBeVisible();
  await expect(page.locator(".tile.noted")).toHaveCount(0);
  expect(asked).toEqual([]);
});

// ------------------------------------------------------------------- staff

test("staff read the new words before they can let an Update out", async ({ page, hasTouch }) => {
  await signIn(page);
  await drawPosters(page);
  const side = (title: string) => ({ ...read, id: "L-held", title, updatedAt: Date.now() });
  const held = {
    id: "L-held",
    revision: 5,
    submittedAt: Date.now() - 5 * 60_000,
    why: { words: null, pictures: [], texts: { sexual: 0.71, unchecked: false } },
    before: side("Every A24 film"),
    after: side("Every A24 film, ranked"),
    publishedBy: { uid: "u2", name: "Fern" },
  };
  await page.route("**/lists/sections", (route) =>
    route.fulfill({ json: { sections: [], role: "moderator", version: 1 } }),
  );
  await page.route("**/lists/admin/updates", (route) =>
    route.fulfill({ json: { updates: [held] } }),
  );
  let come: () => void = () => undefined;
  const here = new Promise<void>((done) => (come = done));
  await page.route("**/lists/admin/updates/L-held", async (route) => {
    await here;
    await route.fulfill({
      json: {
        ...held,
        notes: {
          before: [{ at: 1, text: "The goat is fine." }],
          after: [
            { at: 0, text: LONG, was: null },
            { at: 1, text: `The goat is the best of them ${SECRET}.`, was: "The goat is fine." },
          ],
        },
      },
    });
  });
  const approved: unknown[] = [];
  await page.route("**/lists/admin/updates/L-held/approve", (route) => {
    approved.push(route.request().postDataJSON());
    return route.fulfill({ status: 204 });
  });
  await page.goto("/admin/updates");
  const entry = page.getByRole("list", { name: "Updates to check" }).locator(".queue__card");
  await expect(entry).toContainText("Card texts: 0.71 sexual");
  const approve = entry.getByRole("button", { name: "Approve update" });
  await expect(approve).toBeDisabled();
  await expect(entry.getByRole("button", { name: "Refuse" })).toBeEnabled();
  come();
  await expect(entry.getByText(/The goat is the best/)).toBeVisible();
  await expect(approve).toBeEnabled();
  const box = (await entry.locator(".card-texts").boundingBox())!;
  expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  await entry.locator(".card-texts").scrollIntoViewIfNeeded();
  await shot(page, `staff-${hasTouch ? "touch" : "mouse"}`);
  await approve.click();
  await expect.poll(() => approved).toEqual([{ revision: 5 }]);
});

/** Every looked-at state by itself: for the designer's eyes, and that nothing stands out of the page. */
for (const { name, locale, theme, size, colour = "lavender" } of [
  { name: "arabic", locale: "ar", theme: "light", size: null },
  { name: "dark", locale: "uk", theme: "dark", size: null },
  { name: "tablet", locale: "en", theme: "light", size: { width: 820, height: 1180 } },
  {
    name: "on-its-side",
    locale: "de",
    theme: "light",
    size: { width: 844, height: 390 },
  },
  // Three times larger in the browser, as large print reads it.
  { name: "zoomed", locale: "ru", theme: "light", size: { width: 320, height: 420 } },
  { name: "matcha", locale: "pl", theme: "light", size: null, colour: "matcha" },
  { name: "peach-dark", locale: "ja", theme: "dark", size: null, colour: "peach" },
]) {
  test(`the author's words fit: ${name}`, async ({ page, hasTouch }, info) => {
    if (size !== null) await page.setViewportSize(size);
    await openRead(page, { locale, theme, colour });
    await shot(page, `${info.project.name}-${name}-board`);
    await openCard(page, 0, hasTouch);
    await expect(readPage(page).getByText(/empty hall/)).toBeVisible();
    await shot(page, `${info.project.name}-${name}-page`);
    const over = await readPage(page).evaluate((box) => {
      const edge = box.getBoundingClientRect();
      return [...box.querySelectorAll("button, a, p, h2")]
        .map((one) => one.getBoundingClientRect())
        .filter((one) => one.width > 1)
        .filter((one) => one.left < edge.left - 1 || one.right > edge.right + 1).length;
    });
    expect(over).toBe(0);
  });
}

import { expect, test, type Page } from "@playwright/test";
import { mockBackend } from "./fixtures";
import { shot, signIn } from "./signedIn";

/*
 * A person's own words on a card of their list (DESIGN of 02.01.2027): the
 * folded corner, the card's page and, from 1200 px, its panel beside the
 * board. Every answer is a fixture.
 */

const LONG = [
  "Saw it again on a rainy Sunday and it holds up better than anything else from that year.",
  "The house is the third character. Every door that closes is a decision, and the film never explains it aloud.",
  "I would cut ten minutes before the dance, and not touch a second of the last half hour.",
  "Next time with subtitles.",
].join("\n\n");
const SHORT = "The ending still gets me.";

/** A drawn poster, so the page has a colour to take and a shape to hold. */
const poster = (hue: number, width = 780, height = 1170) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="hsl(${hue} 70% 45%)"/><circle cx="50%" cy="35%" r="230" fill="hsl(${hue + 40} 80% 70%)"/><rect y="75%" width="100%" height="25%" fill="#111"/></svg>`;

interface Made {
  title: string;
  picture?: number;
  tier: number | null;
  words?: string;
}

const CARDS: Made[] = [
  { title: "Ex Machina", picture: 200, tier: 0, words: LONG },
  { title: "The Witch", picture: 20, tier: 0, words: SHORT },
  { title: "Climax", picture: 340, tier: 0 },
  { title: "Long name of a film without a picture", tier: 1, words: SHORT },
  { title: "Heat", tier: 1 },
  ...Array.from({ length: 14 }, (_, at) => ({
    title: `Film ${at + 1}`,
    picture: at * 25,
    tier: at < 6 ? 2 : null,
    ...(at % 5 === 0 ? { words: SHORT } : {}),
  })),
];

const AT = 1_790_000_000_000;
const COLOURS = ["#b03a32", "#d9822b", "#3d8b5a", "#3a64b0", "#6b4fa0"];

const boardOf = (cards: readonly Made[]) => ({
  uid: "films",
  title: "Films for a rainy day",
  displayMode: "WRAP",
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
  items: cards.map((card, at) => ({
    uid: `c${at}`,
    title: card.title,
    imageUrl:
      card.picture === undefined
        ? null
        : `https://image.tmdb.org/t/p/w500/poster-${card.picture}.svg`,
    tierUid: card.tier === null ? "Pool" : "SABCD"[card.tier],
    position: at,
    deletedAt: null,
  })),
});

const notesOf = (cards: readonly Made[]) =>
  Object.fromEntries(
    cards.flatMap(({ words }, at) =>
      words === undefined ? [] : [[`c${at}`, { text: words, createdAt: AT, updatedAt: AT }]],
    ),
  );

/** A list of one's own as this browser keeps it, its cards' words beside it. */
async function openBoard(
  page: Page,
  {
    locale = "en",
    theme = "light",
    cards = CARDS,
  }: { locale?: string; theme?: string; cards?: readonly Made[] } = {},
) {
  await mockBackend(page);
  await page.route("**/lists/sections", (r) => r.fulfill({ json: { sections: [] } }));
  await page.route(/poster-\d+\.svg/, (route) => {
    const hue = Number(/poster-(\d+)/.exec(route.request().url())![1]);
    return route.fulfill({
      contentType: "image/svg+xml",
      headers: { "access-control-allow-origin": "*" },
      body: poster(hue),
    });
  });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addInitScript(
    ({ board, notes, locale: tongue, theme: look }) => {
      localStorage.setItem("tyl:locale", tongue);
      localStorage.setItem("tyl:theme", look);
      if (localStorage.getItem("tyl:board:films") !== null) return;
      localStorage.setItem("tyl:board:films", JSON.stringify(board));
      localStorage.setItem("tyl:note:films", JSON.stringify(notes));
    },
    { board: boardOf(cards), notes: notesOf(cards), locale, theme },
  );
  await page.goto("/b/films");
  await expect(page.locator(".tier [data-item]")).toHaveCount(11);
}

const tile = (page: Page, at: number) => page.locator(`.tile[data-item="${at}"]`);
const cardPage = (page: Page) => page.locator(".card-page");
const panel = (page: Page) => page.locator(".card-panel");

/** Twice on a card, as a finger or a mouse would. */
async function openCard(page: Page, at: number, touch: boolean) {
  const card = tile(page, at);
  await card.scrollIntoViewIfNeeded();
  if (!touch) return card.dblclick();
  const box = (await card.boundingBox())!;
  const spot = [box.x + box.width / 2, box.y + box.height / 2] as const;
  await page.touchscreen.tap(...spot);
  await page.touchscreen.tap(...spot);
}

/** The words of a card as this browser keeps them. */
const kept = (page: Page, at: number) =>
  page.evaluate(
    (uid) =>
      (
        JSON.parse(localStorage.getItem("tyl:note:films") ?? "{}") as Record<
          string,
          { text: string } | null
        >
      )[uid]?.text ?? null,
    `c${at}`,
  );

const field = (page: Page) => page.getByRole("textbox", { name: /^Your thoughts on / });

test("a card with words has a folded corner of its size, at the line's end, and its ring is whole", async ({
  page,
  hasTouch,
}) => {
  await openBoard(page);
  const fold = tile(page, 0).locator(".noted__fold");
  await expect(tile(page, 0)).toHaveAccessibleName("Ex Machina, has text");
  await expect(tile(page, 2)).toHaveAccessibleName("Climax");
  await expect(tile(page, 2).locator(".noted__fold")).toHaveCount(0);
  const corner = async () => {
    const card = (await tile(page, 0).boundingBox())!;
    const leaf = (await fold.boundingBox())!;
    return {
      width: Math.round(card.width),
      side: Math.round(leaf.width),
      end: Math.round(card.x + card.width - leaf.x - leaf.width),
      start: Math.round(leaf.x - card.x),
      top: Math.round(leaf.y - card.y),
    };
  };
  const ltr = await corner();
  expect(ltr).toMatchObject({ side: hasTouch ? 14 : 18, end: 0, top: 0 });
  // The content is cut, not the card: whatever is drawn round it goes round all of it.
  expect(await tile(page, 0).evaluate((card) => getComputedStyle(card).clipPath)).toBe("none");
  await shot(page, `card-text-board-${hasTouch ? "phone" : "computer"}`);
});

test("the corner stands at the left in Arabic, and the dark theme has it too", async ({
  page,
  hasTouch,
}) => {
  await openBoard(page, { locale: "ar", theme: "dark" });
  const card = (await tile(page, 0).boundingBox())!;
  const leaf = (await tile(page, 0).locator(".noted__fold").boundingBox())!;
  expect(Math.round(leaf.x - card.x)).toBe(0);
  await shot(page, `card-text-board-ar-dark-${hasTouch ? "phone" : "computer"}`);
  await openCard(page, 0, hasTouch);
  await expect(cardPage(page).or(panel(page))).toBeVisible();
  await shot(page, `card-text-ar-dark-${hasTouch ? "phone" : "computer"}`);
});

test("the corner goes by its switch under Names on cards, which waits for the first words", async ({
  page,
  hasTouch,
}) => {
  await openBoard(page);
  const menu = hasTouch ? page.getByLabel("More about this list") : page.getByLabel(/^Display: /);
  await menu.click();
  const row = page.getByRole("menuitemcheckbox", { name: /Corner on cards with text/ });
  await expect(row.filter({ visible: true })).toHaveAttribute("aria-checked", "true");
  await shot(page, `card-text-switch-${hasTouch ? "phone" : "computer"}`);
  await row.filter({ visible: true }).click();
  await expect(tile(page, 0).locator(".noted__fold")).toBeHidden();
  // Still said to who cannot see it, and off after a reload.
  await expect(tile(page, 0)).toHaveAccessibleName("Ex Machina, has text");
  // The menu's own step in the history goes a moment after it, and would call a reload off (lib/backSteps.ts).
  const stepGone = () =>
    expect
      .poll(() => page.evaluate(() => (history.state as { backStep?: number }).backStep ?? 0))
      .toBe(0);
  await stepGone();
  await page.reload();
  await expect(tile(page, 0).locator(".noted__fold")).toBeHidden();
  await stepGone();
  await page.evaluate(() => localStorage.setItem("tyl:note:films", "{}"));
  await page.reload();
  await expect(tile(page, 0)).toHaveAccessibleName("Ex Machina");
  await menu.click();
  await expect(row).toHaveCount(0);
});

test("a narrower window opens a card on a page: read, written where pressed, and left as it was found", async ({
  page,
  hasTouch,
}) => {
  if (!hasTouch) await page.setViewportSize({ width: 1000, height: 700 });
  await openBoard(page);
  await openCard(page, 1, hasTouch);
  await expect(cardPage(page)).toHaveClass(/card-page--short/);
  await expect(field(page)).toHaveCount(0);
  await expect(page.locator(".card-page .whole__large")).toBeVisible();
  await shot(page, `card-text-page-short-${hasTouch ? "phone" : "tablet"}`);

  const words = cardPage(page).getByText(SHORT);
  if (hasTouch) await words.tap();
  else await words.click();
  await expect(field(page)).toBeFocused();
  // In a few words the caret is at their end, wherever they were pressed.
  await page.keyboard.type(" Still.");
  await expect(cardPage(page).getByRole("status")).toHaveText("Saved");
  await shot(page, `card-text-writing-${hasTouch ? "phone" : "tablet"}`);
  // Back is out of writing first, then off the page; the board is where it was.
  await page.goBack();
  await expect(field(page)).toHaveCount(0);
  await expect(cardPage(page)).toContainText(`${SHORT} Still.`);
  await page.goBack();
  await expect(cardPage(page)).toHaveCount(0);
  await expect(page).toHaveURL(/\/b\/films$/);
  expect(await kept(page, 1)).toBe(`${SHORT} Still.`);

  await openCard(page, 0, hasTouch);
  await expect(cardPage(page)).toHaveClass(/card-page--long/);
  await expect(page.locator(".card-page .whole__large")).toBeVisible();
  await shot(page, `card-text-page-long-${hasTouch ? "phone" : "tablet"}`);
  await cardPage(page).getByRole("button", { name: "Next card" }).click();
  await cardPage(page).getByRole("button", { name: "Next card" }).click();
  await expect(cardPage(page)).toHaveAccessibleName("Climax");
  await shot(page, `card-text-page-empty-${hasTouch ? "phone" : "tablet"}`);
});

test("the caret stands at the letter pressed, in a long text too", async ({ page, hasTouch }) => {
  if (!hasTouch) await page.setViewportSize({ width: 1000, height: 700 });
  await openBoard(page);
  await openCard(page, 0, hasTouch);
  const spot = await cardPage(page)
    .getByText(/^The house is/)
    .evaluate((line) => {
      const range = document.createRange();
      range.setStart(line.firstChild!, 10);
      range.setEnd(line.firstChild!, 11);
      const { left, top, height } = range.getBoundingClientRect();
      return { x: left + 1, y: top + height / 2 };
    });
  if (hasTouch) await page.touchscreen.tap(spot.x, spot.y);
  else await page.mouse.click(spot.x, spot.y);
  await expect(field(page)).toBeFocused();
  const caret = await field(page).evaluate((box) => (box as HTMLTextAreaElement).selectionStart);
  expect(Math.abs(caret - (LONG.indexOf("The house is") + 10))).toBeLessThanOrEqual(1);
});

test("a list written in a column reads as one, and a press in it is at its letter", async ({
  page,
  hasTouch,
}, info) => {
  const column = "one\ntwo\n\nthree";
  const cards = CARDS.map((card, at) => (at === 4 ? { ...card, words: column } : card));
  await page.setViewportSize({ width: 390, height: 844 });
  await openBoard(page, { cards });
  await openCard(page, 4, hasTouch);
  const paragraphs = cardPage(page).locator(".card-page__words > p");
  await expect(paragraphs).toHaveCount(2);
  // Two lines with nothing between them, then the gap of a paragraph.
  const [first, second] = [
    (await paragraphs.nth(0).boundingBox())!,
    (await paragraphs.nth(1).boundingBox())!,
  ];
  expect(first.height).toBeCloseTo(56, 0);
  expect(second.y - first.y - first.height).toBeCloseTo(14, 0);
  await shot(page, `card-text-column-${info.project.name}`);

  const spot = await paragraphs.nth(0).evaluate((words) => {
    const range = document.createRange();
    range.setStart(words.firstChild!, 5);
    range.setEnd(words.firstChild!, 6);
    const { left, top, height } = range.getBoundingClientRect();
    return { x: left + 1, y: top + height / 2 };
  });
  if (hasTouch) await page.touchscreen.tap(spot.x, spot.y);
  else await page.mouse.click(spot.x, spot.y);
  await expect(field(page)).toBeFocused();
  const caret = await field(page).evaluate((box) => (box as HTMLTextAreaElement).selectionStart);
  expect(Math.abs(caret - 5)).toBeLessThanOrEqual(1);
});

test("without a picture the name stands where the design has it", async ({ page, hasTouch }) => {
  const cards = CARDS.map((card, at) => (at === 4 ? { ...card, words: LONG } : card));
  for (const [width, height, short, long] of [
    [390, 844, 88, 24],
    [820, 1180, 88, 24],
    [1000, 700, 24, 24],
    [844, 390, 16, 16],
  ] as const) {
    await page.setViewportSize({ width, height });
    await openBoard(page, { cards });
    for (const [at, room] of [
      [3, short],
      [4, long],
    ] as const) {
      await openCard(page, at, hasTouch);
      const under = await cardPage(page).evaluate((box) => {
        const end = box.querySelector(".card-page__bar")!.getBoundingClientRect().bottom;
        return box.querySelector(".card-page__title")!.getBoundingClientRect().top - end;
      });
      expect(under, `${width}x${height}, card ${at}`).toBeCloseTo(room, 0);
      await page.keyboard.press("Escape");
      await expect(cardPage(page)).toHaveCount(0);
      // The next two presses are another double one.
      await page.waitForTimeout(500);
    }
  }
});

test("words typed right before the tab goes are there when it is opened again", async ({
  page,
  hasTouch,
}) => {
  await openBoard(page);
  await openCard(page, 2, hasTouch);
  if (hasTouch) await cardPage(page).getByText("Your thoughts…").tap();
  else await field(page).click();
  await field(page).fill("Typed and gone");
  // At once: the words have not waited their moment yet.
  await page.reload();
  await expect(tile(page, 2)).toHaveAccessibleName("Climax, has text");
  expect(await kept(page, 2)).toBe("Typed and gone");
});

test("from 1200 px the card opens beside the board, and the keys stay the board's", async ({
  page,
  hasTouch,
}) => {
  test.skip(hasTouch, "a computer's window");
  await page.setViewportSize({ width: 1600, height: 900 });
  await openBoard(page);
  const before = (await tile(page, 0).boundingBox())!;
  await openCard(page, 0, false);
  await expect(panel(page)).toBeVisible();
  await expect(panel(page).locator(".whole__large")).toBeVisible();
  const after = (await tile(page, 0).boundingBox())!;
  expect(Math.abs(after.y - before.y)).toBeLessThan(2);
  const box = (await panel(page).boundingBox())!;
  expect(box.width).toBe(440);
  const board = (await page.locator(".board").boundingBox())!;
  expect(Math.round(box.x - board.x - board.width)).toBe(24);
  // Above the dock, all of it.
  const dock = (await page.locator(".pool").boundingBox())!;
  expect(box.y + box.height).toBeLessThanOrEqual(dock.y);
  await shot(page, "card-text-panel");

  await expect(field(page)).not.toBeFocused();
  await page.keyboard.press("2");
  await expect(page.locator(".tier").nth(1).locator("[data-item='0']")).toHaveCount(1);
  await field(page).click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type(" 3");
  await expect(panel(page).getByRole("status")).toHaveText("Saved");
  await page.keyboard.press("Escape");
  await expect(panel(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(panel(page)).toHaveCount(0);
  expect(await kept(page, 0)).toBe(`${LONG} 3`);
});

test("the panel stands over the column of cards left, says how many, and takes one back", async ({
  page,
  hasTouch,
}) => {
  test.skip(hasTouch, "a computer's window");
  await page.setViewportSize({ width: 1600, height: 900 });
  await openBoard(page);
  await page.getByRole("button", { name: "Cards beside the tiers" }).click();
  await expect(page.locator(".ranking--under")).toHaveCount(0);
  await openCard(page, 1, false);
  await expect(panel(page)).toBeVisible();
  await expect(page.locator(".pool")).toBeHidden();
  const left = panel(page).getByRole("button", { name: "8 cards left" });
  // Whole above the window's foot.
  const beside = (await panel(page).boundingBox())!;
  expect(900 - beside.y - beside.height).toBeGreaterThanOrEqual(20);
  await shot(page, "card-text-panel-column");

  const card = (await tile(page, 2).boundingBox())!;
  const line = (await left.boundingBox())!;
  await page.mouse.move(card.x + card.width / 2, card.y + card.height / 2);
  await page.mouse.down();
  await page.mouse.move(card.x + 60, card.y + 60, { steps: 4 });
  await page.mouse.move(line.x + line.width / 2, line.y + line.height / 2, { steps: 8 });
  await page.mouse.up();
  const more = panel(page).getByRole("button", { name: "9 cards left" });
  await expect(more).toBeVisible();
  await more.click();
  await expect(panel(page)).toHaveCount(0);
  await expect(page.locator(".pool [data-item]")).toHaveCount(9);
  await expect(page.locator(".pool [data-item]").last()).toHaveAttribute("data-item", "2");
});

test("emptying the trash says whose words go too", async ({ page, hasTouch }) => {
  await openBoard(page);
  await page.evaluate(() => {
    const board = JSON.parse(localStorage.getItem("tyl:board:films")!) as Record<string, unknown>;
    localStorage.setItem("tyl:board:films", JSON.stringify({ ...board, deletedAt: Date.now() }));
  });
  await page.goto("/trash");
  await page.getByText("More options").or(page.getByLabel("More options")).first().click();
  await page.getByRole("button", { name: "Empty trash" }).click();
  const noted = CARDS.filter(({ words }) => words !== undefined).length;
  await expect(page.getByRole("dialog")).toContainText(
    `Your text on ${noted} cards will be deleted too.`,
  );
  await shot(page, `card-text-trash-${hasTouch ? "phone" : "computer"}`);
});

/*
 * Only their owner ever sees the words. Everything the site sends while a
 * list is written on, published, shared and updated is read here, whatever it
 * is for and wherever it goes; the words may be in the account's own copy of
 * the list and nowhere else.
 */
test("a card's words go to the owner's own list in the account and nowhere else", async ({
  page,
  hasTouch,
}) => {
  const SECRET = "zqxwords";
  const account = await signIn(page);
  const body = boardOf(CARDS);
  account.boards.set("films", {
    uid: "films",
    revision: 1,
    title: body.title,
    deleted: false,
    body: { ...body, category: "movies" },
  });
  const leaks: string[] = [];
  let synced = 0;
  page.on("request", (request) => {
    const url = new URL(request.url());
    const own = request.method() === "PUT" && url.pathname.endsWith("/boards/films");
    const sent = decodeURIComponent(request.url()) + (request.postData() ?? "");
    if (!sent.includes(SECRET)) return;
    if (own) synced++;
    else leaks.push(`${request.method()} ${url.pathname}`);
  });
  page.on("console", (message) => {
    if (message.text().includes(SECRET)) leaks.push(`console ${message.type()}`);
  });
  await page.route(/poster-\d+\.svg/, (route) =>
    route.fulfill({
      contentType: "image/svg+xml",
      headers: { "access-control-allow-origin": "*" },
      body: poster(20),
    }),
  );
  await page.goto("/b/films");
  await expect(page.locator(".tier [data-item]")).toHaveCount(11);
  const publish = page.locator(".list-head .publish-button");
  await publish.click();
  await page
    .getByRole("dialog", { name: /^Publish / })
    .getByRole("button", { name: "Publish", exact: true })
    .click();
  await expect.poll(() => account.publishes.length).toBe(1);
  await page.keyboard.press("Escape");

  await openCard(page, 2, hasTouch);
  if (hasTouch) await cardPage(page).getByText("Your thoughts…").tap();
  else await field(page).click();
  await field(page).fill(`Mine alone ${SECRET}`);
  await expect.poll(() => synced, { timeout: 15_000 }).toBeGreaterThan(0);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(cardPage(page).or(panel(page))).toHaveCount(0);

  // Not an edit of the list: Share stays Share, and the picture is drawn without them.
  await expect(page.locator(".list-head .publish-button")).toHaveCount(0);
  const share = page.locator(".list-head [data-share]");
  await expect(share).toBeVisible();
  await share.click();
  await expect(page.locator(".share-window__full:not([aria-disabled])")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator(".share-window")).toHaveCount(0);

  // A move is one, and its Update says nothing of them either.
  if ((await page.locator(".tile[aria-pressed='true']").count()) === 0) {
    await tile(page, 2).click();
  }
  await page.getByRole("button", { name: /^Place Climax.* in A$/ }).press("Enter");
  await expect(publish).toBeVisible();
  await publish.click();
  const update = page.getByRole("dialog").getByRole("button", { name: /^Update/ });
  if ((await update.count()) > 0) await update.first().click();
  await expect.poll(() => account.publishes.length, { timeout: 15_000 }).toBe(2);
  expect(JSON.stringify(account.publishes)).not.toContain(SECRET);
  expect(JSON.stringify(account.usageBatches)).not.toContain(SECRET);
  expect(leaks).toEqual([]);
  expect(JSON.stringify(account.boards.get("films")!.body)).toContain(SECRET);
});

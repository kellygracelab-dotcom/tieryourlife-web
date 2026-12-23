import { expect, test, type Locator, type Page } from "@playwright/test";
import { list, LIST_ID, mockBackend } from "./fixtures";
import { signIn } from "./signedIn";

// Quick sort (Designer's brief of 22.12, for 50 cards and more): a tap a card, then duels inside the first tier.
const uid = "qa-quick-sort";
const key = "tyl:board:" + uid;
const title = "Quick sort fixture";
const LABELS = ["S", "A", "B", "C", "D"];

/** Names of every length, some with no picture: nothing on the screen may move for them. */
const nameOf = (i: number) =>
  i % 5 === 0
    ? `Card ${i}, whose name goes on for far longer than a card is wide and then a little more`
    : `Card ${i}`;

const boardOf = (
  cards = 60,
  labels = LABELS,
  placed: (i: number) => string | null = () => null,
) => ({
  uid,
  title,
  tiers: [...labels, "Pool"].map((label, position) => ({
    ...{ uid: label, label, position, caption: null },
    ...{ colorLight: "#b03a32", colorDark: "#f1948c", isPool: label === "Pool" },
  })),
  items: Array.from({ length: cards }, (_, i) => ({
    uid: "c" + i,
    title: nameOf(i),
    imageUrl: i % 3 === 0 ? null : "/favicon.svg",
    tierUid: placed(i) ?? "Pool",
    position: i,
    deletedAt: null,
  })),
});

async function openBoard(page: Page, fixture = boardOf()) {
  await mockBackend(page);
  await page.route("**/lists/sections", (r) => r.fulfill({ json: { sections: [] } }));
  await page.route("**/lists/stats", (r) => r.fulfill({ status: 204 }));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addInitScript(
    ({ name, stored }) => {
      if (!localStorage.getItem(name)) localStorage.setItem(name, JSON.stringify(stored));
    },
    { name: key, stored: fixture },
  );
  await page.goto("/b");
  await page
    .getByRole("link", { name: new RegExp(title) })
    .first()
    .click();
  await expect(page.getByRole("heading", { name: title })).toBeVisible();
}

const stored = (page: Page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k)!), key);
/** How many cards stand in each tier, the pool's last. */
const counts = async (page: Page): Promise<Record<string, number>> => {
  const { items } = (await stored(page)) as { items: { tierUid: string }[] };
  const found: Record<string, number> = {};
  for (const { tierUid } of items) found[tierUid] = (found[tierUid] ?? 0) + 1;
  return found;
};
const window = (page: Page) => page.getByRole("dialog", { name: "Play", exact: true });
const sorting = (page: Page) => page.locator(".duel--sort");
const tierButton = (page: Page, label: string) =>
  sorting(page).getByRole("button", { name: new RegExp(`^${label}, `) });
const heading = (page: Page) => page.locator(".duel__title");
const ready = (page: Page) => page.getByRole("dialog", { name: "Your ranking is ready" });
const paused = (page: Page) => page.getByRole("dialog", { name: "Paused" });

async function start(page: Page) {
  await page.locator(".play-button").click();
  await window(page)
    .getByRole("button", { name: /^Start (?!over)/ })
    .click();
  await expect(sorting(page)).toBeVisible();
}

const boxOf = async (target: Locator) => {
  const box = await target.boundingBox();
  expect(box).not.toBeNull();
  return box!;
};

/** Duels to the end, the first card of each winning: the last number a heading gave one. */
async function duelsToTheEnd(page: Page): Promise<number> {
  let seen = 0;
  for (;;) {
    // Read once: between the last duel and the result the heading goes by itself.
    const before = await heading(page).allTextContents();
    if (before.length === 0) return seen;
    seen = Number(/^Duel (\d+)/.exec(before[0]!)?.[1] ?? seen);
    await page.keyboard.press("ArrowLeft");
    await expect.poll(() => heading(page).allTextContents()).not.toEqual(before);
  }
}

test("a big board opens on Quick sort: a tap a card, duels inside S, and the result on the board", async ({
  page,
}) => {
  await openBoard(page);
  await page.locator(".play-button").click();
  await expect(window(page).locator(".play-tile__name")).toHaveText([
    "Quick sort",
    "Smart",
    "Losers stay",
    "King of the hill",
  ]);
  await expect(window(page).getByRole("radio", { name: /Quick sort/ })).toBeChecked();
  await window(page)
    .getByRole("button", { name: /^Start Quick sort · / })
    .click();
  await expect(heading(page)).toHaveText("Card 1 of 60");

  // Nothing moves from card to card, whatever the name is and whether there is a picture.
  const parts = [
    ".sort-card",
    ".sort__name",
    ".sort__tiers",
    ".duel--sort .duel__skip",
    ".duel--sort .duel__help",
  ].map((one) => page.locator(one));
  const spots = async () =>
    (await Promise.all(parts.map(boxOf))).map((box) => [box.x, box.y, box.width, box.height]);
  const first = await spots();
  for (let i = 0; i < 12; i++) {
    // The same button again sooner than a person reads a card is taken for a bounced press.
    await page.waitForTimeout(160);
    await tierButton(page, i % 3 === 0 ? "S" : "B").click();
    await expect(heading(page)).toHaveText(`Card ${i + 2} of 60`);
    expect(await spots()).toEqual(first);
  }
  await expect(tierButton(page, "S")).toHaveAccessibleName("S, 4 cards");
  await expect(tierButton(page, "B")).toHaveAccessibleName("B, 8 cards");
  await sorting(page).getByRole("button", { name: "Skip" }).click();
  for (let i = 0; i < 47; i++) await page.keyboard.press(i < 40 ? "3" : "d");

  await expect(heading(page)).toHaveText(/^Duel 1 of \d$/);
  await expect(page.locator(".duel__line")).toHaveText("Quick sort · Duels inside S");
  const most = Number(/\d+$/.exec((await heading(page).textContent())!)![0]);
  const seen = await duelsToTheEnd(page);
  await expect(ready(page)).toContainText(/59 cards · \d+ duels/);
  const played = Number(/· (\d+) duels/.exec((await ready(page).textContent())!)![1]);
  // Never more than the first duel said, and sooner over once the order is certain.
  // The very last one is headed "Last duel" where the game goes to its limit.
  expect(played).toBeLessThanOrEqual(most);
  expect([seen, seen + 1]).toContain(played);
  expect(await counts(page)).toEqual({ S: 4, B: 48, D: 7, Pool: 1 });
  expect((await stored(page)).play).toBeNull();

  // The next tier of the board has none, so nothing more is offered; and one Undo takes it all back.
  await expect(ready(page).getByRole("button", { name: /^Play .* too$/ })).toHaveCount(0);
  await ready(page).getByRole("button", { name: "See my list" }).click();
  await page.getByRole("button", { name: "Undo", exact: true }).first().click();
  await expect.poll(() => counts(page)).toEqual({ Pool: 60 });
});

test("stopped part way: Paused, the tiers so far on the list, and on from the same card after a reload", async ({
  page,
}) => {
  // Six stand in D already; the ones not reached or skipped stay there.
  await openBoard(
    page,
    boardOf(60, LABELS, (i) => (i < 6 ? "D" : null)),
  );
  await start(page);
  for (const press of ["1", "2", "2", "2", "ArrowDown"]) await page.keyboard.press(press);
  await expect(heading(page)).toHaveText("Card 6 of 60");
  await page.keyboard.press("Escape");
  await expect(paused(page)).toContainText("Card 6 of 60 · your tiers so far");
  await paused(page).getByRole("button", { name: "Keep playing" }).click();
  await expect(paused(page)).toHaveCount(0);
  await page.keyboard.press("u");
  await expect(heading(page)).toHaveText("Card 5 of 60");
  const asked = await sorting(page).locator(".sort-card").getAttribute("aria-label");
  await sorting(page).getByRole("button", { name: "Quit" }).click();
  await paused(page).getByRole("button", { name: "Put on my list" }).click();
  await expect(ready(page)).toContainText("4 cards sorted into tiers");
  const after = await counts(page);
  expect([after.S, after.A]).toEqual([1, 3]);
  expect(Object.values(after).reduce((sum, n) => sum + n)).toBe(60);
  await ready(page).getByRole("button", { name: "See my list" }).click();

  await page.reload();
  await page.locator(".play-button").click();
  await expect(window(page).locator(".play-saved__line")).toHaveText("Quick sort · 4 of 60");
  await expect(window(page).locator(".quick-stage")).toHaveText([
    "1 · Sort into tiers · 4/60",
    "2 · Duels inside S",
  ]);
  await window(page).getByRole("button", { name: "Continue" }).click();
  await expect(heading(page)).toHaveText("Card 5 of 60");
  expect(await sorting(page).locator(".sort-card").getAttribute("aria-label")).toBe(asked);
});

test("a board of one tier is sorted into S–D: put on the list part way, the game goes on in the same tiers", async ({
  page,
}) => {
  await openBoard(
    page,
    boardOf(50, ["Films"], () => "Films"),
  );
  await page.locator(".play-button").click();
  await expect(window(page).getByRole("radio", { name: /Quick sort/ })).toHaveCount(0);
  await window(page).getByRole("button", { name: "Place into S–D" }).click();
  await expect(window(page).getByRole("radio", { name: /Quick sort/ })).toBeChecked();
  await window(page)
    .getByRole("button", { name: /^Start Quick sort/ })
    .click();
  await expect(page.locator(".duel__line")).toHaveText("Quick sort · into S–D");
  for (const press of ["s", "a", "d"]) await page.keyboard.press(press);
  await expect(heading(page)).toHaveText("Card 4 of 50");
  await page.keyboard.press("Escape");
  await paused(page).getByRole("button", { name: "Put on my list" }).click();
  await ready(page).getByRole("button", { name: "See my list" }).click();
  const tiers = async () =>
    ((await stored(page)).tiers as { label: string; isPool: boolean }[])
      .filter((tier) => !tier.isPool)
      .map((tier) => tier.label);
  const all = await tiers();
  expect(all).toHaveLength(6);
  // Undo gives the cards back; the tiers stay, since the game still sorts into them.
  await page.getByRole("button", { name: "Undo", exact: true }).first().click();
  await expect.poll(() => counts(page)).toEqual({ Films: 50 });
  expect(await tiers()).toEqual(all);
  await page.locator(".play-button").click();
  await window(page).getByRole("button", { name: "Continue" }).click();
  await expect(heading(page)).toHaveText("Card 4 of 50");
  for (let i = 0; i < 47; i++) await page.keyboard.press("a");
  // One card in S: no duels to ask.
  await expect(ready(page)).toContainText("50 cards sorted into tiers");
  await expect(ready(page).getByRole("button", { name: "Play A too" })).toBeVisible();
  await ready(page).getByRole("button", { name: "See my list" }).click();
  await page.getByRole("button", { name: "Undo", exact: true }).first().click();
  await expect.poll(() => counts(page)).toEqual({ Films: 50 });
  await expect.poll(tiers).toEqual(["Films"]);
});

test("into S to B alone, to the result: skipped cards stay where they stood", async ({ page }) => {
  // Ten stand in C, under the tiers chosen.
  await openBoard(
    page,
    boardOf(60, LABELS, (i) => (i < 10 ? "C" : null)),
  );
  await page.locator(".play-button").click();
  const letters = window(page).getByRole("group", { name: "Place into" });
  await letters.getByRole("button", { name: "Tier B" }).click();
  await expect(letters.locator("[aria-pressed=true]")).toHaveText(["S", "A", "B"]);
  await expect(window(page).getByRole("radio", { name: /Quick sort/ })).toBeChecked();
  await expect(window(page).getByRole("switch")).toHaveCount(0);
  await expect(window(page)).toContainText("Play will rearrange 60 cards into S, A and B.");
  // The other games still ask what becomes of the rest.
  await window(page).locator("label.play-tile").filter({ hasText: "Losers stay" }).click();
  await expect(window(page).getByRole("switch")).toBeChecked();
  await window(page).locator("label.play-tile").filter({ hasText: "Quick sort" }).click();
  await expect(window(page).getByRole("switch")).toHaveCount(0);
  await window(page)
    .getByRole("button", { name: /^Start Quick sort/ })
    .click();
  await expect(page.locator(".duel__line")).toHaveText("Quick sort · into S–B");
  await expect(sorting(page).locator(".sort__tiers button")).toHaveCount(3);

  for (const press of ["1", "2", "3"]) await page.keyboard.press(press);
  const { play } = await stored(page);
  expect(play).toMatchObject({ kind: "quick", tiers: 3, into: ["S", "A", "B"] });
  expect(play).not.toHaveProperty("leaveRest");
  // Two more in S, so there are duels; every fourth of the rest is skipped.
  for (let i = 3; i < 60; i++)
    await page.keyboard.press(i < 5 ? "1" : i % 4 === 0 ? "ArrowDown" : i % 2 === 0 ? "2" : "3");
  await expect(heading(page)).toHaveText(/^Duel 1 of \d$/);
  await duelsToTheEnd(page);
  await expect(ready(page)).toContainText(/47 cards · \d+ duels/);
  await expect(ready(page)).not.toContainText("Cards left");
  const after = await counts(page);
  expect(after).toMatchObject({ S: 3 });
  expect((after.S ?? 0) + (after.A ?? 0) + (after.B ?? 0)).toBe(47);
  // None is sent to Cards left: the skipped are still in C or in Cards left, where they were.
  expect(after.D).toBeUndefined();
  expect((after.C ?? 0) + (after.Pool ?? 0)).toBe(13);
  const { items } = (await stored(page)) as { items: { uid: string; tierUid: string }[] };
  for (const { uid: card, tierUid } of items)
    if (tierUid === "C" || tierUid === "Pool")
      expect(tierUid).toBe(Number(card.slice(1)) < 10 ? "C" : "Pool");
});

test("fifty and more cards picked on the list are sorted by Quick sort", async ({ page }) => {
  await openBoard(
    page,
    boardOf(60, LABELS, (i) => (i < 4 ? "S" : null)),
  );
  await page.locator(".play-button").click();
  const pick = async () => {
    await window(page).locator(".play-cards").click();
    await page.getByRole("button", { name: "Pick on the list" }).click();
    return page.getByRole("dialog", { name: "Pick cards to play" });
  };
  let picking = await pick();
  await picking.getByRole("button", { name: "Select all", exact: true }).click();
  for (const n of [1, 2, 6, 7, 8]) {
    await picking.getByRole("button", { name: `Card ${n}`, exact: true }).click();
  }
  await picking.getByRole("button", { name: "Play 55 cards" }).click();
  await expect(window(page).locator(".play-cards")).toContainText("55 chosen cards");
  await expect(window(page).getByRole("radio", { name: /Quick sort/ })).toBeChecked();
  await expect(window(page)).toContainText("Play will rearrange your 2 placed cards.");

  // Six fewer, and the knockout is back in its place.
  picking = await pick();
  for (const n of [9, 11, 12, 13, 14, 16]) {
    await picking.getByRole("button", { name: `Card ${n}`, exact: true }).click();
  }
  await picking.getByRole("button", { name: "Play 49 cards" }).click();
  await expect(window(page).getByRole("radio", { name: /Quick sort/ })).toHaveCount(0);
  await expect(window(page).getByRole("radio", { name: /Bracket/ })).toHaveCount(1);
  picking = await pick();
  await picking.getByRole("button", { name: "Card 9", exact: true }).click();
  await picking.getByRole("button", { name: "Play 50 cards" }).click();
  await window(page)
    .getByRole("button", { name: /^Start Quick sort/ })
    .click();
  await expect(heading(page)).toHaveText("Card 1 of 50");
  for (let i = 0; i < 50; i++) await page.keyboard.press("5");
  await expect(ready(page)).toContainText("50 cards sorted into tiers");
  // The ten not picked are where they were: Card 1 and Card 2 in S, eight in Cards left.
  expect(await counts(page)).toEqual({ S: 2, D: 50, Pool: 8 });
});

test("a game begun on the phone goes on here, and its answers go back to the account", async ({
  page,
}) => {
  const quick = {
    ...{ kind: "quick", count: 5, seed: 7, refine: false },
    ids: ["c0", "c1", "c2", "c3", "c4"],
    ...{ history: [], sorted: [0, -1, 1], round: 0, startedAt: Date.now() - 60_000 },
    ...{ tiers: 2, into: ["S", "A"] },
  };
  const board = boardOf(5, ["S", "A", "B"]);
  const account = await signIn(page, {
    boards: new Map([
      [
        uid,
        {
          ...{ uid, revision: 3, title, deleted: false },
          body: {
            ...board,
            items: board.items.map((item) => ({ ...item, pictureId: null, imageUrl: null })),
            ...{ displayMode: "WRAP", category: null, coverImageUrl: null, coverImageUrls: [] },
            ...{ authorName: null, publishedId: null, deletedAt: null, play: quick },
          },
        },
      ],
    ]),
  });
  await page.route("**/lists/sections", (r) => r.fulfill({ json: { sections: [] } }));
  await page.route("**/lists/stats", (r) => r.fulfill({ status: 204 }));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/b");
  await page
    .getByRole("link", { name: new RegExp(title) })
    .first()
    .click();
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await window(page).getByRole("button", { name: "Continue" }).click();
  await expect(heading(page)).toHaveText("Card 4 of 5");
  await page.keyboard.press("1");
  const kept = () => account.boards.get(uid)?.body.play as Record<string, unknown> | null;
  await expect.poll(() => kept()?.sorted, { timeout: 15_000 }).toEqual([0, -1, 1, 0]);
  // The same game, its keys in the order every device fingerprints them.
  expect(JSON.stringify(kept())).toBe(JSON.stringify({ ...quick, sorted: [0, -1, 1, 0] }));
  await page.keyboard.press("1");
  await duelsToTheEnd(page);
  await expect(ready(page)).toBeVisible();
  await expect.poll(kept, { timeout: 15_000 }).toBeNull();
});

test("on somebody else's list it fills one's own version, over cards chosen too", async ({
  page,
}) => {
  await mockBackend(page);
  const items = Array.from({ length: 64 }, (_, i) => ({
    ...{ title: nameOf(i), imageUrl: null, tierIndex: i < 10 ? 0 : null },
  }));
  await page.route(`**/lists/${LIST_ID}`, (route) =>
    route.fulfill({ json: { ...list, items, itemCount: items.length } }),
  );
  await page.route(`**/lists/${LIST_ID}/rankings*`, (route) =>
    route.fulfill({ json: { rankings: [], total: 0 } }),
  );
  await page.route("**/lists/sections", (r) => r.fulfill({ json: { sections: [] } }));
  await page.route("**/lists/follow/*", (route) => route.fulfill({ json: { following: false } }));
  await page.route("**/lists/stats", (route) => route.fulfill({ status: 204 }));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`/l/${LIST_ID}`);
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect(window(page).getByRole("radio", { name: /Quick sort/ })).toBeChecked();
  // Cards left alone, 54 of them.
  await window(page).locator(".play-cards").click();
  const choose = page.getByRole("dialog", { name: "Choose cards" });
  await choose.getByRole("checkbox", { name: /^S/ }).uncheck();
  await choose.getByRole("button", { name: "Continue" }).click();
  await window(page)
    .getByRole("button", { name: /^Start Quick sort/ })
    .click();
  await expect(heading(page)).toHaveText("Card 1 of 54");
  for (let i = 0; i < 54; i++) await page.keyboard.press(i < 2 ? "1" : "2");
  await expect(ready(page)).toContainText("54 cards sorted into tiers");
  await expect(ready(page).getByRole("button", { name: "Play A too" })).toBeVisible();
});

for (const { locale, width, height } of [
  { locale: "en-US", width: 320, height: 568 },
  { locale: "ru-RU", width: 360, height: 640 },
  { locale: "ar", width: 360, height: 640 },
  { locale: "de-DE", width: 390, height: 664 },
  { locale: "ru-RU", width: 844, height: 390 },
]) {
  test.describe(`${locale}, ${width} by ${height}`, () => {
    test.use({ locale, viewport: { width, height } });

    test("the card, six tiers of long names, Skip and its line stand in sight", async ({
      page,
    }) => {
      await openBoard(
        page,
        boardOf(50, ["S", "Absolute masterpiece", "Good", "Не досмотрел", "D", "Never again"]),
      );
      await page.locator(".play-button").click();
      await page.locator(".play-start").click();
      await expect(sorting(page)).toBeVisible();
      const parts = [
        ".duel__title",
        ".duel__line",
        ".sort-card",
        ".duel--sort .duel__skip",
        ".duel--sort .duel__help",
      ].map((one) => page.locator(one));
      const buttons = await page.locator(".sort__button").all();
      expect(buttons).toHaveLength(6);
      for (const part of [...parts, ...buttons, ...(await page.locator(".sort__count").all())]) {
        const box = await boxOf(part);
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(width);
        expect(box.y).toBeGreaterThanOrEqual(0);
        expect(box.y + box.height).toBeLessThanOrEqual(height + 0.5);
      }
      for (const button of buttons) expect((await boxOf(button)).height).toBeGreaterThanOrEqual(48);
      // The tiers it sorts into are said whole, on a second line where they need one.
      const line = page.locator(".duel__line");
      expect(await line.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThan(2);
      expect(await line.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThan(4);
      // No name is cut on its button: it fits, or its first letter stands for it. Fonts differ by a
      // pixel or three in the height of one line, which cuts nothing.
      const cut = await page
        .locator(".sort__label")
        .evaluateAll((all) =>
          all.filter(
            (one) =>
              one.scrollWidth > one.clientWidth + 1 || one.scrollHeight > one.clientHeight + 4,
          ),
        );
      expect(cut).toEqual([]);
      expect(await sorting(page).evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThan(
        2,
      );
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    });
  });
}

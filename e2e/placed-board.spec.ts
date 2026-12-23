import { expect, test, type Page } from "@playwright/test";
import { list, LIST_ID, mockBackend } from "./fixtures";
import { signIn } from "./signedIn";

/*
 * The two games over a board already placed (Designer's brief of 22.12):
 * Place the new cards and Check the tier edges.
 */
const uid = "qa-placed";
const key = "tyl:board:" + uid;
const title = "Placed fixture";

// Its names say its tiers; B is empty. The strength of a card in a duel is its place in ORDER.
const ROWS: Record<string, string[]> = {
  S: ["Alien", "Brazil"],
  A: ["Cabaret", "Dune", "Eraserhead"],
  B: [],
  C: ["Fargo", "Gravity"],
  Pool: ["Heat", "Ikiru"],
};

const boardOf = (rows = ROWS) => ({
  uid,
  title,
  tiers: Object.keys(rows).map((label, position) => ({
    ...{ uid: label, label: label === "Pool" ? "Unranked" : label, position, caption: null },
    ...{ colorLight: "#b03a32", colorDark: "#f1948c", isPool: label === "Pool" },
  })),
  items: Object.entries(rows).flatMap(([tierUid, names]) =>
    names.map((name, position) => ({
      ...{ uid: name, title: name, imageUrl: null, tierUid, position, deletedAt: null },
    })),
  ),
});

async function toTheBoard(page: Page) {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/b");
  await page
    .getByRole("link", { name: new RegExp(title) })
    .first()
    .click();
  await expect(page.getByRole("heading", { name: title })).toBeVisible();
}

async function openBoard(page: Page, fixture = boardOf()) {
  await mockBackend(page);
  await page.route("**/lists/sections", (r) => r.fulfill({ json: { sections: [] } }));
  await page.route("**/lists/stats", (r) => r.fulfill({ status: 204 }));
  await page.addInitScript(
    ({ name, stored }) => {
      if (!localStorage.getItem(name)) localStorage.setItem(name, JSON.stringify(stored));
    },
    { name: key, stored: fixture },
  );
  await toTheBoard(page);
}

const stored = (page: Page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k)!), key);
/** The board as it is kept: each tier's cards in order. */
const kept = async (page: Page) => {
  const { items } = (await stored(page)) as {
    items: { title: string; tierUid: string; position: number }[];
  };
  const found: Record<string, string[]> = Object.fromEntries(
    Object.keys(ROWS).map((tier) => [tier, []]),
  );
  for (const one of [...items].sort((a, b) => a.position - b.position))
    found[one.tierUid]!.push(one.title);
  return found;
};

const button = (page: Page) => page.locator(".play-button");
const window = (page: Page) => page.getByRole("dialog", { name: "Play", exact: true });
const place = (page: Page) => window(page).getByRole("button", { name: /^Place the .*new card/ });
const edges = (page: Page) =>
  window(page).getByRole("button", { name: /^Check the tier edges, start, / });
const heading = (page: Page) => page.locator(".duel__title");
const line = (page: Page) => page.locator(".duel__line");
const ready = (page: Page) => page.getByRole("dialog", { name: "Your ranking is ready" });
const paused = (page: Page) => page.getByRole("dialog", { name: "Paused" });

/** One duel answered, the card earlier in `order` winning. */
async function answer(page: Page, order: string, between = " ") {
  const strength = order.split(between);
  const picks = page.locator(".duel-card");
  await expect(picks).toHaveCount(2);
  const names = (
    await picks.evaluateAll((all) => all.map((one) => one.getAttribute("aria-label")!))
  ).map((name) => strength.indexOf(name.replace("Pick ", "")));
  // Each is answered by its key: the names say no more than which is which.
  const asked = async () => (await heading(page).allTextContents()).join();
  const before = `${await asked()} ${names.join()}`;
  await page.keyboard.press(names[0]! < names[1]! ? "ArrowLeft" : "ArrowRight");
  await expect
    .poll(async () => {
      const now = await page
        .locator(".duel-card")
        .evaluateAll((all) => all.map((one) => one.getAttribute("aria-label")!));
      return `${await asked()} ${now.map((name) => strength.indexOf(name.replace("Pick ", ""))).join()}`;
    })
    .not.toBe(before);
}

async function toTheEnd(page: Page, order: string, between = " "): Promise<number> {
  // After the last duel the heading stands empty for a moment before it goes.
  const asks = async () => (await heading(page).allTextContents()).join() !== "";
  let n = 0;
  for (; await asks(); n++) await answer(page, order, between);
  await expect(ready(page)).toBeVisible();
  return n;
}

test("the new cards find their places among the others, and one Undo takes them back", async ({
  page,
}) => {
  await openBoard(page);
  await button(page).click();
  await expect(window(page)).toContainText("7 cards are placed. 2 new ones wait in Cards left.");
  await expect(window(page)).toContainText("Up to 4 duels · each finds its place");
  await expect(window(page)).toContainText("Up to 6 duels · a card moves only if it keeps losing");
  await expect(window(page).getByRole("button", { name: /^Start Smart · / })).toBeVisible();
  await expect(window(page).getByRole("button", { name: /^Start over/ })).toHaveCount(0);
  // The offer is the window's first and main action, reached by the keys.
  await expect(place(page)).toHaveClass(/play-main/);
  await place(page).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: "Place the 2 new cards" })).toBeVisible();
  await expect(heading(page)).toHaveText("Duel 1 of 4");
  await expect(line(page)).toHaveText("Place the 2 new cards");
  // Heat is the best but for Alien; Ikiru the worst.
  const duels = await toTheEnd(
    page,
    "Alien Heat Brazil Cabaret Dune Eraserhead Fargo Gravity Ikiru",
  );
  await expect(ready(page)).toContainText(`2 cards placed from ${duels} duels`);
  await ready(page).getByRole("button", { name: "See my list" }).click();
  expect(await kept(page)).toEqual({
    S: ["Alien", "Heat", "Brazil"],
    A: ["Cabaret", "Dune", "Eraserhead"],
    B: [],
    C: ["Fargo", "Gravity", "Ikiru"],
    Pool: [],
  });
  expect((await stored(page)).play).toBeNull();
  await page.getByRole("button", { name: "Undo", exact: true }).first().click();
  await expect.poll(() => kept(page)).toEqual(ROWS);
});

test("a card put on the list part way, then undone and skipped, stays where it stands; the skipped wait on", async ({
  page,
}) => {
  await openBoard(page);
  await button(page).click();
  await place(page).click();
  const order = "Alien Heat Brazil Cabaret Dune Eraserhead Fargo Gravity Ikiru";
  await answer(page, order);
  await answer(page, order);
  await page.keyboard.press("Escape");
  await expect(paused(page)).toContainText("your tiers so far");
  await paused(page).getByRole("button", { name: "Put on my list" }).click();
  await expect(ready(page)).toContainText("1 card placed from 2 of 4 duels");
  await ready(page).getByRole("button", { name: "See my list" }).click();
  const withHeat = { ...ROWS, S: ["Alien", "Heat", "Brazil"], Pool: ["Ikiru"] };
  expect(await kept(page)).toEqual(withHeat);

  // Over a reload, and on from the same duel.
  await page.reload();
  await button(page).click();
  await expect(window(page).locator(".play-saved__line")).toHaveText(
    "Place the 2 new cards · 2 of 4",
  );
  await expect(place(page)).toHaveCount(0);
  await window(page).getByRole("button", { name: "Continue" }).click();
  await expect(heading(page)).toHaveText("Duel 3 of 4");
  await page.keyboard.press("u");
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("button", { name: "Pick Ikiru" })).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await expect(ready(page)).toBeVisible();
  await ready(page).getByRole("button", { name: "See my list" }).click();
  expect(await kept(page)).toEqual(withHeat);
});

test("the edges: a card that lost to all it met goes right under them, no card goes up", async ({
  page,
}) => {
  await openBoard(page, boardOf({ ...ROWS, Pool: [] }));
  await button(page).click();
  await expect(window(page)).toContainText("7 cards are placed.");
  await expect(place(page)).toHaveCount(0);
  await expect(edges(page)).toHaveClass(/play-main/);
  await edges(page).click();
  await expect(line(page)).toHaveText("Check the tier edges");
  await toTheEnd(page, "Alien Cabaret Dune Brazil Eraserhead Fargo Gravity");
  await expect(ready(page)).toContainText("1 card moved one tier down");
  await ready(page).getByRole("button", { name: "See my list" }).click();
  const before = { ...ROWS, Pool: [] };
  expect(await kept(page)).toEqual({
    ...before,
    S: ["Alien"],
    A: ["Cabaret", "Dune", "Brazil", "Eraserhead"],
  });
  await page.getByRole("button", { name: "Undo", exact: true }).first().click();
  await expect.poll(() => kept(page)).toEqual(before);

  // Again, and every card holds: the board stays, with nothing to undo.
  await button(page).click();
  await edges(page).click();
  await toTheEnd(page, "Alien Brazil Cabaret Dune Eraserhead Fargo Gravity");
  await expect(ready(page)).toContainText("Every card held its tier");
  await ready(page).getByRole("button", { name: "See my list" }).click();
  expect(await kept(page)).toEqual(before);
});

for (const kind of ["place", "edges"] as const) {
  test(`${kind}: begun on the phone, it goes on here, and the account gets the same form back`, async ({
    page,
  }) => {
    const game = {
      place: {
        ...{ kind, count: 5, seed: 7, refine: false },
        ids: ["Heat", "Ikiru", "Brazil", "Eraserhead", "Gravity"],
        ...{ history: [[0, 3, 0]], round: 0, startedAt: Date.now() - 60_000 },
        ...{ tiers: 3, into: ["S", "A", "C"] },
      },
      edges: {
        ...{ kind, count: 7, seed: 7, refine: false },
        ids: ["Alien", "Brazil", "Cabaret", "Dune", "Eraserhead", "Fargo", "Gravity"],
        ...{ history: [[1, 2, 2]], round: 0, startedAt: Date.now() - 60_000 },
        ...{ tiers: 3, groups: [2, 3, 2], into: ["S", "A", "C"] },
      },
    }[kind];
    const board = boardOf();
    const account = await signIn(page, {
      boards: new Map([
        [
          uid,
          {
            ...{ uid, revision: 3, title, deleted: false },
            body: {
              ...board,
              items: board.items.map((item) => ({ ...item, pictureId: null, source: "USER" })),
              ...{ displayMode: "WRAP", category: null, coverImageUrl: null, coverImageUrls: [] },
              ...{ authorName: null, publishedId: null, deletedAt: null, play: game },
            },
          },
        ],
      ]),
    });
    await page.route("**/lists/stats", (r) => r.fulfill({ status: 204 }));
    await toTheBoard(page);
    await page.getByRole("button", { name: "Play", exact: true }).click();
    await window(page).getByRole("button", { name: "Continue" }).click();
    await expect(heading(page)).toHaveText(kind === "place" ? "Duel 2 of 4" : "Duel 2 of 6");
    await page.keyboard.press("ArrowLeft");
    const sent = () => account.boards.get(uid)?.body.play as typeof game | null;
    await expect.poll(() => sent()?.history.length, { timeout: 15_000 }).toBe(2);
    // Key for key: every device takes its fingerprint of the same text.
    const { history } = sent()!;
    expect(JSON.stringify(sent())).toBe(JSON.stringify({ ...game, history }));
    await toTheEnd(page, "Alien Brazil Cabaret Dune Eraserhead Fargo Gravity Heat Ikiru");
    await expect.poll(sent, { timeout: 15_000 }).toBeNull();
  });
}

const listPlay = (page: Page) => page.getByRole("button", { name: "Play", exact: true });

/** Somebody else's list with two of its cards in no tier. */
async function openList(page: Page) {
  await mockBackend(page);
  const items = Object.entries(ROWS).flatMap(([tier, names]) =>
    names.map((name) => ({
      ...{ title: name, imageUrl: null },
      tierIndex: tier === "S" ? 0 : tier === "A" || tier === "C" ? 1 : null,
    })),
  );
  await page.route(`**/lists/${LIST_ID}`, (route) =>
    route.fulfill({ json: { ...list, items, itemCount: items.length } }),
  );
  await page.route(`**/lists/${LIST_ID}/rankings*`, (route) =>
    route.fulfill({ json: { rankings: [], total: 0 } }),
  );
  await page.route("**/lists/follow/*", (route) => route.fulfill({ json: { following: false } }));
  await page.route("**/lists/stats", (route) => route.fulfill({ status: 204 }));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`/l/${LIST_ID}`);
  await listPlay(page).click();
}

const row = (page: Page, at: number) =>
  page
    .locator(`.board > .tier >> nth=${at} >> .tile`)
    .evaluateAll((all) => all.map((one) => one.getAttribute("aria-label")));

test("edges that hold so far have nothing to put on the list, and say why", async ({ page }) => {
  await openBoard(page, boardOf({ ...ROWS, Pool: [] }));
  await button(page).click();
  await edges(page).click();
  const order = "Cabaret Alien Brazil Dune Eraserhead Fargo Gravity";
  await answer(page, "Alien Brazil Cabaret Dune Eraserhead Fargo Gravity");
  await page.keyboard.press("Escape");
  const put = paused(page).getByRole("button", { name: "Put on my list" });
  await expect(put).toBeDisabled();
  await expect(put).toHaveAccessibleDescription("Every card held its tier");
  await expect(paused(page).getByRole("button", { name: "Keep playing" })).toBeFocused();
  // Reached and read out, but pressing it does nothing.
  await put.press("Enter");
  await paused(page).getByRole("button", { name: "Continue later" }).click();
  await button(page).click();
  await expect(window(page).locator(".play-saved")).not.toContainText("So far");
  const now = window(page).getByRole("button", { name: "Put on my list now" });
  await expect(now).toBeDisabled();
  await expect(now).toHaveAccessibleDescription("Every card held its tier");
  await window(page).getByRole("button", { name: "Continue" }).click();
  await toTheEnd(page, order);
  await expect(ready(page)).toBeVisible();
});

test("the cards chip stands by “Or a new game”, between the offers and the games", async ({
  page,
}) => {
  await openBoard(page);
  await button(page).click();
  const chip = window(page).locator(".play-choice__new .play-cards");
  await expect(chip).toHaveText(/All 9 cards/);
  await expect(window(page).locator(".play-cards")).toHaveCount(1);
  // WebKit's Tab leaves buttons out, so the order is the document's.
  const order = await window(page)
    .locator("button:visible, input")
    .evaluateAll((all) =>
      all.map((one) => (one instanceof HTMLInputElement ? "tile" : one.className)),
    );
  const letter = expect.stringContaining("play-into__letter");
  expect(order.slice(0, 8)).toEqual([
    expect.stringContaining("placed-offer__start"),
    expect.stringContaining("placed-offer__start"),
    "play-cards",
    // S, A, B and C of "Place into".
    ...[letter, letter, letter, letter],
    "tile",
  ]);
  await chip.click();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(chip).toBeFocused();
});

test("a big board has both offers and, for a new game, Quick sort chosen", async ({ page }) => {
  const named = (tier: string, count: number) =>
    Array.from({ length: count }, (_, at) => `${tier} ${at + 1}`);
  const big = { S: named("S", 12), A: named("A", 20), B: [], C: named("C", 20), Pool: ["New 1"] };
  await openBoard(page, boardOf(big));
  await button(page).click();
  await expect(window(page)).toContainText("52 cards are placed. 1 new one waits in Cards left.");
  await expect(place(page)).toHaveClass(/play-main/);
  await expect(edges(page)).toBeVisible();
  await expect(window(page).getByRole("radio").first()).toBeChecked();
  const start = window(page).getByRole("button", { name: /^Start Quick sort · / });
  await expect(start).toHaveClass(/btn--outlined/);
  if ((page.viewportSize()?.width ?? 0) >= 1280) {
    // "Place into" stands by its letters, and Start is whole without a scroll.
    await page.setViewportSize({ width: 1280, height: 800 });
    const label = (await window(page).locator(".play-into__label").boundingBox())!;
    const letters = (await window(page).locator(".play-into__row").boundingBox())!;
    expect(label.x + label.width).toBeLessThanOrEqual(letters.x);
    expect(label.y).toBeGreaterThan(letters.y);
    await expect(start).toBeInViewport({ ratio: 1 });
  }
  // One card finds its place; the other fifty-two keep theirs.
  await place(page).click();
  await toTheEnd(page, ["New 1", ...big.S, ...big.A, ...big.C].join("|"), "|");
  await expect(ready(page)).toContainText("1 card placed from 2 duels");
  await ready(page).getByRole("button", { name: "See my list" }).click();
  expect(await kept(page)).toEqual({
    ...big,
    S: [...big.S.slice(0, -1), "New 1", big.S.at(-1)],
    Pool: [],
  });
  // The new game, over the same board: every card anew, a tap each.
  await button(page).click();
  await expect(place(page)).toHaveCount(0);
  await expect(edges(page)).toHaveClass(/play-main/);
  await start.click();
  await expect(heading(page)).toHaveText("Card 1 of 53");
});

test("on somebody else's list they come once one's own version is begun, and fill it", async ({
  page,
}) => {
  const order = "Heat Alien Brazil Cabaret Dune Eraserhead Fargo Gravity Ikiru";
  await openList(page);
  // The author's placing is not one's own to go on from.
  await expect(window(page)).toContainText("Pick your favourite in each pair.");
  await expect(page.locator(".placed-offer")).toHaveCount(0);
  await window(page).getByRole("button", { name: "Cancel" }).click();
  await expect(window(page)).toHaveCount(0);
  await page.getByRole("button", { name: "Eraserhead", exact: true }).click();
  await page.keyboard.press("1");
  await expect.poll(() => row(page, 0)).toEqual(["Alien", "Brazil", "Eraserhead"]);
  await listPlay(page).click();
  await expect(window(page)).toContainText("Only your version changes.");
  await place(page).click();
  await answer(page, order);
  await page.keyboard.press("Escape");
  await paused(page).getByRole("button", { name: "Continue later" }).click();
  await listPlay(page).click();
  await expect(window(page).locator(".play-saved__line")).toHaveText(
    "Place the 2 new cards · 1 of 2",
  );
  await window(page).getByRole("button", { name: "Continue" }).click();
  await toTheEnd(page, order);
  await expect(ready(page)).toContainText("2 cards placed from 2 duels");
  await ready(page).getByRole("button", { name: "See my list" }).click();
  expect(await row(page, 0)).toEqual(["Alien", "Brazil", "Heat", "Eraserhead"]);
  expect((await row(page, 1)).at(-1)).toBe("Ikiru");
  await page.getByRole("button", { name: "Undo", exact: true }).first().click();
  await expect.poll(() => row(page, 0)).toEqual(["Alien", "Brazil", "Eraserhead"]);
});

test("one begun over somebody else's list on the phone goes on here", async ({ page }) => {
  // As the account's Continue keeps it here: whole, as the phone sent it.
  const other = {
    ...{ kind: "edges", count: 4, seed: 7, refine: false, ids: ["0", "1", "2", "3"] },
    ...{ history: [[1, 2, 2]], round: 0, startedAt: Date.now() - 60_000, tiers: 2 },
    ...{ groups: [2, 2], into: ["0", "1"] },
  };
  await page.addInitScript(({ name, text }) => localStorage.setItem(name, text), {
    name: `play:list:${LIST_ID}`,
    text: JSON.stringify({
      ...{ version: 1, savedAt: Date.now() - 60_000, other },
      snapshot: `${list.updatedAt}:9`,
    }),
  });
  await openList(page);
  await expect(window(page).locator(".play-saved__line")).toHaveText(
    "Check the tier edges · 1 of 3",
  );
  await window(page).getByRole("button", { name: "Continue" }).click();
  await toTheEnd(page, "Alien Cabaret Dune Brazil");
  await expect(ready(page)).toContainText("1 card moved one tier down");
  await ready(page).getByRole("button", { name: "See my list" }).click();
  expect(await row(page, 0)).toEqual(["Alien"]);
  expect((await row(page, 1)).slice(0, 4)).toEqual(["Cabaret", "Dune", "Brazil", "Eraserhead"]);
});

for (const { locale, width, height } of [
  { locale: "en-US", width: 320, height: 568 },
  { locale: "ru-RU", width: 360, height: 740 },
  { locale: "ar", width: 360, height: 740 },
  { locale: "de-DE", width: 390, height: 664 },
  { locale: "fr-FR", width: 844, height: 390 },
]) {
  test.describe(`${locale}, ${width} by ${height}`, () => {
    test.use({ locale, viewport: { width, height } });

    test("both offers and their buttons fit, the first in sight as the window opens", async ({
      page,
    }) => {
      await openBoard(page);
      await button(page).click();
      const offers = page.locator(".placed-offer");
      await expect(offers).toHaveCount(2);
      const main = page.locator(".placed-offer__start").first();
      await expect(main).toBeInViewport({ ratio: 1 });
      for (const one of await page.locator(".placed-offer, .placed-offer *:visible").all()) {
        const spill = await one.evaluate((el) => {
          const box = el.getBoundingClientRect();
          const sheet = el.closest(".play-sheet")!.getBoundingClientRect();
          return {
            out: box.left < sheet.left - 0.5 || box.right > sheet.right + 0.5,
            cut: el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).display !== "inline",
          };
        });
        expect(spill).toEqual({ out: false, cut: false });
      }
      // Under the text both say Start; beside it the second keeps to its time.
      const stacked = width < 380;
      const second = page.locator(".placed-offer__start").nth(1);
      await expect(second.locator(".placed-offer__full")).toBeVisible({ visible: stacked });
      await expect(second.locator(".placed-offer__time")).toBeVisible({ visible: !stacked });
      const chip = page.locator(".play-choice__new .play-cards");
      const inside = await chip.evaluate((el) => {
        const box = el.getBoundingClientRect();
        const row = el.parentElement!.getBoundingClientRect();
        return box.left >= row.left - 0.5 && box.right <= row.right + 0.5;
      });
      expect(inside).toBe(true);
      const heights = await page
        .locator(".placed-offer__start")
        .evaluateAll((all) => all.map((one) => one.getBoundingClientRect().height));
      expect(Math.min(...heights)).toBeGreaterThanOrEqual(44);
    });
  });
}

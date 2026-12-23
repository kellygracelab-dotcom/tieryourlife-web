import { expect, test, type Page } from "@playwright/test";
import { list, LIST_ID, mockBackend } from "./fixtures";
import { signIn, type Account } from "./signedIn";

/*
 * Games begun by a newer app (Proxy #272): one that names the tiers its
 * result goes into is played on here, and a kind this site cannot play goes
 * back to the account as it came.
 */

const UID = "placed";
const TITLE = "Films from the phone";
const CARDS = ["Alien", "Brazil", "Cabaret", "Dune", "Eraserhead", "Fargo", "Gravity"];
const startedAt = Date.now() - 60_000;

const smart = {
  kind: "smart",
  count: 5,
  seed: 7,
  refine: false,
  // Alien stands in S, the rest in Cards left; Brazil and Gravity sit the game out.
  ids: ["c0", "c2", "c3", "c4", "c5"],
  history: [],
  round: 0,
  startedAt,
  tiers: 3,
  into: ["t-a", "t-b"],
  leaveRest: true,
};

/** The new cards into a placed board: a kind this site has no screen for. */
const foreign = {
  kind: "place",
  count: 5,
  seed: 7,
  refine: false,
  ids: ["c0", "c2", "c3", "c4", "c5"],
  history: [],
  round: 0,
  startedAt,
  tiers: 3,
  groups: [1, 0, 0],
  into: ["t-s", "t-a", "t-b"],
};

/** The board the phone left in the account, with its game. */
const withGame = (play: object) =>
  new Map([
    [
      UID,
      {
        uid: UID,
        revision: 3,
        title: TITLE,
        deleted: false,
        body: {
          title: TITLE,
          displayMode: "WRAP",
          category: null,
          coverImageUrl: null,
          coverImageUrls: [],
          authorName: null,
          publishedId: null,
          deletedAt: null,
          play,
          tiers: ["S", "A", "B", "Unranked"].map((label, position) => ({
            uid: label === "Unranked" ? "t-pool" : `t-${label.toLowerCase()}`,
            position,
            label,
            caption: null,
            colorLight: "#b03a32",
            colorDark: "#f1948c",
            isPool: label === "Unranked",
          })),
          items: CARDS.map((title, i) => ({
            uid: `c${i}`,
            pictureId: null,
            tierUid: i === 0 ? "t-s" : i === 1 ? "t-a" : i === 6 ? "t-b" : "t-pool",
            position: i,
            title,
            imageUrl: null,
            source: "USER",
            deletedAt: null,
          })),
        },
      },
    ],
  ]);

const keptPlay = (account: Account) => account.boards.get(UID)?.body.play as object | null;

async function openBoard(page: Page) {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/b");
  await page
    .getByRole("link", { name: new RegExp(TITLE) })
    .first()
    .click();
  await expect(page.getByRole("heading", { name: TITLE })).toBeVisible();
}

async function renameTo(page: Page, name: string) {
  await page.getByRole("button", { name: "Edit list name" }).click();
  const field = page.getByRole("textbox", { name: "Title" });
  await field.fill(name);
  await field.press("Enter");
}

const play = (page: Page) => page.getByRole("button", { name: "Play", exact: true });

/** What a list's page asks beside the list itself: nobody ranked it, nobody is followed. */
async function quietList(page: Page) {
  await page.route(`**/lists/${LIST_ID}/rankings*`, (route) =>
    route.fulfill({ json: { rankings: [], total: 0 } }),
  );
  await page.route("**/lists/follow/*", (route) => route.fulfill({ json: { following: false } }));
  await page.route("**/lists/stats", (route) => route.fulfill({ status: 204 }));
}

/** One duel answered, the name earlier in the alphabet winning; whether another is asked. */
async function answer(page: Page): Promise<boolean> {
  const heading = page.getByRole("heading", { name: /^(Duel|Last duel)/ });
  const picks = page.getByRole("button", { name: /^Pick / });
  await expect(picks).toHaveCount(2);
  const names = await picks.evaluateAll((all) => all.map((one) => one.getAttribute("aria-label")!));
  // Read in one go: the heading leaves with the last duel, and a read that waits for it would hang.
  const asked = async () => (await heading.allTextContents()).join();
  const before = await asked();
  await picks.nth(names[0]! < names[1]! ? 0 : 1).click();
  await expect.poll(asked).not.toBe(before);
  return (await asked()) !== "";
}

const names = (page: Page, of: string) =>
  page.locator(of).evaluateAll((all) => all.map((one) => one.getAttribute("aria-label")));
const rows = async (page: Page) => [
  ...(await Promise.all([0, 1, 2].map((i) => names(page, `.board > .tier >> nth=${i} >> .tile`)))),
  await names(page, ".pool__items .tile"),
];

/** Answers to the end, and closes the window that says the result is on the board. */
async function playToTheEnd(page: Page) {
  const ready = page.getByRole("dialog", { name: "Your ranking is ready" });
  await expect(page.getByRole("heading", { name: /^(Duel|Last duel)/ })).toBeVisible();
  for (let i = 0; i < 40 && (await answer(page)); i++);
  await expect(ready).toBeVisible();
  const letters = await ready.locator(".tier-preview__band").allTextContents();
  await ready.getByRole("button", { name: "See my list" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  return letters;
}

test("a game that names its tiers is played on: its cards in them, the rest in Cards left, Undo puts all back", async ({
  page,
}) => {
  const account = await signIn(page, { boards: withGame({ ...smart, history: [[0, 1, 0]] }) });
  await openBoard(page);
  const before = await rows(page);
  expect(before).toEqual([["Alien"], ["Brazil"], ["Gravity"], CARDS.slice(2, 6)]);

  await play(page).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await answer(page);
  await page.getByRole("button", { name: "Quit" }).click();
  await page.getByRole("button", { name: "Continue later" }).click();
  // The next write carries the game further on, its tiers with it.
  await renameTo(page, `${TITLE}, continued`);
  await expect
    .poll(() => account.boards.get(UID)?.title, { timeout: 15_000 })
    .toBe(`${TITLE}, continued`);
  expect(keptPlay(account)).toMatchObject({
    kind: "smart",
    tiers: 3,
    into: ["t-a", "t-b"],
    leaveRest: true,
  });
  expect((keptPlay(account) as typeof smart).history).toHaveLength(2);

  await play(page).click();
  await page.getByRole("button", { name: "Continue" }).click();
  // The window names the tiers the cards are in now, by their own letters.
  expect(await playToTheEnd(page)).toEqual(["A", "B"]);
  const [s, a, b, pool] = await rows(page);
  // Alien won its way out of S; the cards that sat out stay where they stood.
  expect(s).toEqual([]);
  expect(a![0]).toBe("Alien");
  expect(a!.at(-1)).toBe("Brazil");
  expect(b!.at(-1)).toBe("Gravity");
  // The group cut below the two tiers is in Cards left, never the winner.
  expect(pool!.length).toBeGreaterThan(0);
  expect([...a!, ...b!, ...pool!].sort()).toEqual(CARDS);
  await expect.poll(() => keptPlay(account), { timeout: 15_000 }).toBeNull();

  // Back in its tier, or in Cards left, whose order Undo of a game never kept.
  await page.getByRole("button", { name: "Undo", exact: true }).first().click();
  const sorted = (all: (string | null)[][]) => [...all.slice(0, 3), [...all[3]!].sort()];
  await expect.poll(async () => sorted(await rows(page))).toEqual(sorted(before));
});

test("a game of a kind the site cannot play goes back to the account as it came with an edit", async ({
  page,
}) => {
  const account = await signIn(page, { boards: withGame(foreign) });
  await openBoard(page);
  await renameTo(page, `${TITLE}, edited`);
  await expect
    .poll(() => account.boards.get(UID)?.title, { timeout: 15_000 })
    .toBe(`${TITLE}, edited`);
  expect(JSON.stringify(keptPlay(account))).toBe(JSON.stringify(foreign));
  // Nothing to resume here, and Play is as ever.
  await play(page).click();
  await expect(page.getByRole("button", { name: /^Start/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "Continue" })).toHaveCount(0);
});

test("on somebody else's list the cards that do not reach its tiers land in Cards left too", async ({
  page,
}) => {
  await mockBackend(page);
  await quietList(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addInitScript(({ key, text }) => localStorage.setItem(key, text), {
    key: `play:list:${LIST_ID}`,
    text: JSON.stringify({
      version: 1,
      savedAt: startedAt,
      snapshot: `${list.updatedAt}:${list.items.length}`,
      game: {
        spec: { kind: "hill", count: 3, seed: 1, refine: false },
        ids: ["0", "1", "2"],
        history: [],
        startedAt,
        chosen: { kind: "all" },
        into: ["1"],
        leaveRest: true,
      },
    }),
  });
  await page.goto(`/l/${LIST_ID}`);
  await expect(page.locator(".ranking .tile")).toHaveCount(3);
  const before = await rows(page);
  expect(before[0]).toEqual(["Ex Machina"]);
  await play(page).click();
  await page.getByRole("button", { name: "Continue" }).click();
  expect(await playToTheEnd(page)).toEqual(["A"]);
  const [s, a, , pool] = await rows(page);
  expect(s).toEqual([]);
  expect(a![0]).toBe("Climax");
  expect(pool!.length).toBeGreaterThan(0);
  expect([...a!, ...pool!].sort()).toEqual(["Climax", "Ex Machina", "The Witch"]);
  await page.getByRole("button", { name: "Undo", exact: true }).first().click();
  await expect.poll(() => rows(page)).toEqual(before);
});

test("somebody else's list with a game the site cannot play is opened and moved about, and the game stays the account's", async ({
  page,
}) => {
  const kept = {
    ...foreign,
    count: 3,
    ids: ["0", "1", "2"],
    groups: [1, 0],
    tiers: 2,
    into: ["0", "1"],
  };
  const account = await signIn(page, {
    started: new Map([
      [
        LIST_ID,
        {
          listId: LIST_ID,
          updatedAt: 5,
          changedAt: startedAt,
          listVersion: list.updatedAt,
          itemCount: 3,
          tierCount: 2,
          title: list.title,
          picture: null,
          pictures: [],
          category: "film_tv",
          rows: [[0], []],
          placed: 1,
          play: kept,
        },
      ],
    ]),
  });
  await quietList(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  const stored = () => page.evaluate((id) => localStorage.getItem(`play:list@me:${id}`), LIST_ID);
  await page.goto("/b");
  const block = page.getByRole("region", { name: "In progress" });
  await block.getByRole("link", { name: /^Continue “/ }).click();
  await expect(page.locator(".pool__items .tile")).toHaveCount(2);
  const before = await stored();
  expect(JSON.parse(before!).other).toEqual(kept);

  await page.locator('.tile[data-item="2"]').click();
  await page.getByRole("button", { name: /Place Climax in S/ }).click();
  await expect(page.locator(".pool__items .tile")).toHaveCount(1);
  // A game begun over it and left with nothing answered takes nothing's place.
  await play(page).click();
  await expect(page.getByRole("button", { name: "Continue" })).toHaveCount(0);
  await page.getByRole("button", { name: /^Start/ }).click();
  await expect(page.getByRole("heading", { name: /^(Duel|Last duel)/ })).toBeVisible();
  await page.getByRole("button", { name: "Quit" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(await stored()).toBe(before);

  // The moves are this visit's; what goes up next from here is Discard, and its Undo with the game whole.
  await page.goto("/b");
  await block.getByRole("button", { name: `More for ${list.title}` }).click();
  await page.getByRole("menuitem", { name: /Discard your version/ }).click();
  await expect.poll(() => account.started.get(LIST_ID)?.removed).toBe("discard");
  await page.locator(".snackbar").getByRole("button", { name: "Undo" }).click();
  await expect.poll(() => account.started.get(LIST_ID)?.removed).toBeUndefined();
  expect(JSON.stringify(account.started.get(LIST_ID)!.play)).toBe(JSON.stringify(kept));
  expect(account.calls.filter((call) => call.includes("/boards/started/"))).toEqual([
    `DELETE /boards/started/${LIST_ID}`,
    `PUT /boards/started/${LIST_ID}`,
  ]);
});

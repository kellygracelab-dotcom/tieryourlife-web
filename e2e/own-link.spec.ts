import { expect, test, type Locator, type Page } from "@playwright/test";
import { CODE, LIST_ID, list, mockBackend } from "./fixtures";
import { withPreload } from "../functions/src/sectionPaint";
import { apiPicture, pagePicture } from "../src/test/addresses";
import { shot, signIn } from "./signedIn";

/*
 * Danylo, 26.12.2026: they arranged somebody's list their own way, pressed
 * Share, and the link opened the original. The link is to one's own ranking
 * now, from the list's page, from its copy in Your lists and from the bar.
 */

interface Kept {
  rows: number[][];
  poolOrder?: number[];
  removed?: number[];
  ownCards?: { revision: number; keys: string[] };
  tierLabels?: (string | null)[];
}

/** The page's own clipboard, which writes down what it was given; no share sheet, so that every browser copies. */
function ownClipboard() {
  const copied: string[] = [];
  Object.assign(window, { copied });
  class Item {
    data: Record<string, Promise<Blob>>;
    constructor(data: Record<string, Promise<Blob>>) {
      this.data = data;
    }
  }
  Object.defineProperty(window, "ClipboardItem", { value: Item, configurable: true });
  Object.defineProperty(navigator, "share", { value: undefined, configurable: true });
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: {
      writeText: async (text: string) => void copied.push(text),
      write: async ([item]: Item[]) => {
        const text = await item!.data["text/plain"]!;
        copied.push(await text.text());
      },
    },
  });
}

/** The site's own rankings, kept for the test: what a friend then opens is what was sent. */
async function rankings(page: Page, owner = false) {
  await page.addInitScript(ownClipboard);
  const sent: { method: string; body: Kept | null }[] = [];
  let kept: Kept | null = null;
  const note = (method: string, body: Kept | null) => {
    sent.push({ method, body });
    kept = body;
  };
  await page.route("**/api/me/rankings", (route) =>
    route.fulfill({ json: { rankings: [], more: false } }),
  );
  await page.route("**/api/rank", (route) => {
    note("POST", route.request().postDataJSON() as Kept);
    return route.fulfill({ status: 201, json: { code: CODE, claimToken: "secret" } });
  });
  await page.route(`**/api/rank/${CODE}`, (route) => {
    const method = route.request().method();
    if (method === "PUT") {
      note("PUT", route.request().postDataJSON() as Kept);
      return route.fulfill({ json: { code: CODE } });
    }
    if (method === "DELETE") {
      note("DELETE", null);
      return route.fulfill({ status: 204, body: "" });
    }
    if (kept === null) return route.fulfill({ status: 404, json: { code: "NOT_FOUND" } });
    return route.fulfill({
      json: {
        code: CODE,
        listId: LIST_ID,
        listAvailable: true,
        createdAt: 0,
        rows: kept.rows,
        poolOrder: kept.poolOrder,
        snapshot: list,
        yours: owner,
      },
    });
  });
  return sent;
}

const window_ = (page: Page) => page.locator(".share-window");
const shareButton = (page: Page) => page.locator("[data-share]:visible").first();
const copyLink = (page: Page) => window_(page).locator(".share-window__link");
const address = (page: Page) => window_(page).locator(".share-window__address input");
/** Copy link pressed, and the link to one's own ranking on the clipboard. */
async function copied(page: Page) {
  const all = () => page.evaluate(() => (window as unknown as { copied: string[] }).copied);
  const before = (await all()).length;
  await copyLink(page).click();
  await expect
    .poll(async () => (await all()).slice(before))
    .toEqual([`${new URL(page.url()).origin}/r/${CODE}`]);
  // The browser took it: no address to be copied by hand.
  await expect(address(page)).toHaveCount(0);
}
/** Reload pressed and the new page here: the old one answers, window and all, until it comes. */
async function reloaded(page: Page, button: Locator) {
  const come = page.waitForEvent("domcontentloaded");
  await button.click();
  await come;
}
const path = (page: Page) => page.evaluate(() => location.pathname + location.search);

/** A card to the tier by its number key, as from any keyboard. */
async function place(page: Page, title: string, key: string) {
  await page.getByRole("button", { name: title, exact: true }).first().click();
  await page.keyboard.press(key);
}

test("a guest's link opens their ranking, is one for the list, and stands in the bar", async ({
  page,
  browser,
  baseURL,
}) => {
  await mockBackend(page);
  const sent = await rankings(page);
  await page.goto(`/l/${LIST_ID}`);
  await place(page, "The Witch", "1");
  await expect(page.getByRole("tab", { name: /Unsaved/ })).toBeVisible();
  await shareButton(page).click();
  await expect(window_(page).locator(".share-window__act").first()).toBeFocused();
  await expect(window_(page)).toContainText("Opens your ranking");
  await page.waitForTimeout(300);
  // Nothing leaves the browser before the press, and the bar has the page's own address.
  expect(sent).toEqual([]);
  expect(await path(page)).toBe(`/l/${LIST_ID}`);

  await copied(page);
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({ method: "POST", body: { listId: LIST_ID } });
  const first = sent[0]!.body!.rows;
  expect(first[0]).toContain(1);
  // Every card of the list is said, placed or not.
  expect([...first.flat(), ...sent[0]!.body!.poolOrder!].sort()).toEqual(
    list.items.map((_, at) => at),
  );
  await expect.poll(() => path(page)).toBe(`/r/${CODE}`);
  await page.keyboard.press("Escape");
  await expect(window_(page)).toHaveCount(0);
  await expect.poll(() => path(page)).toBe(`/r/${CODE}`);

  // The same again asks nothing; a changed one changes the same link.
  await shareButton(page).click();
  await copied(page);
  expect(sent).toHaveLength(1);
  await page.keyboard.press("Escape");
  await expect(window_(page)).toHaveCount(0);
  await place(page, "The Witch", "2");
  await shareButton(page).click();
  await copied(page);
  expect(sent.map((one) => one.method)).toEqual(["POST", "PUT"]);
  expect(sent[1]!.body!.rows[1]).toContain(1);
  await page.keyboard.press("Escape");

  // Reloaded, it is the person's own board still, not the page a friend sees.
  await page.reload();
  await expect(page.getByRole("tab", { name: /Unsaved/ })).toBeVisible();
  await expect.poll(() => path(page)).toBe(`/r/${CODE}`);

  // Another page and Back.
  await page.locator('a[href="/"]:visible').first().click();
  await expect.poll(() => path(page)).toBe("/");
  await page.goBack();
  await expect(page.getByRole("tab", { name: /Unsaved/ })).toBeVisible();
  await expect.poll(() => path(page)).toBe(`/r/${CODE}`);

  // A friend with that address.
  const context = await browser.newContext({ baseURL });
  const friend = await context.newPage();
  await mockBackend(friend);
  await friend.route(`**/api/rank/${CODE}`, (route) =>
    route.fulfill({
      json: {
        code: CODE,
        listId: LIST_ID,
        listAvailable: true,
        createdAt: 0,
        rows: sent[1]!.body!.rows,
        poolOrder: sent[1]!.body!.poolOrder,
        snapshot: list,
        yours: false,
      },
    }),
  );
  await friend.goto(`/r/${CODE}`);
  await expect(
    friend.getByRole("list", { name: "A", exact: true }).getByRole("button", { name: "The Witch" }),
  ).toBeVisible();
  await shot(friend, "friend");
  // The way to rank it oneself is in sight at once, on a phone and with a board of any length.
  await expect(friend.getByRole("link", { name: "Rank this list" })).toBeInViewport();
  await friend.getByRole("link", { name: "Rank this list" }).click();
  await expect(friend).toHaveURL(new RegExp(`/l/${LIST_ID}$`));
  await context.close();
});

/** A copy of the list in this browser's Your lists: one card of one's own, one of the list's gone. */
const copy = {
  uid: "copy1",
  title: "Every A24 film, ranked",
  editedAt: 2_000_000,
  takenFrom: LIST_ID,
  tiers: [
    ...list.tiers.map((tier, position) => ({
      uid: `t${position}`,
      label: tier.label,
      caption: tier.caption,
      isPool: false,
      position,
      colorLight: tier.colorLight,
      colorDark: tier.colorDark,
    })),
    { uid: "pool", label: "Pool", isPool: true, position: 9 },
  ],
  items: [
    { uid: "c1", title: list.items[1]!.title, tierUid: "t0", position: 0 },
    // Found by search: such a key has a colon in it.
    { uid: "wikidata:123", title: "My own film", tierUid: "t0", position: 1 },
    { uid: "c3", title: list.items[2]!.title, tierUid: "pool", position: 0 },
  ].map((item) => ({ imageUrl: null, deletedAt: null, ...item })),
};

for (const locale of ["en", "uk"]) {
  test(`a copy in Your lists has Share, which says what its link leaves out: ${locale}`, async ({
    page,
  }) => {
    await mockBackend(page);
    const sent = await rankings(page);
    await page.addInitScript(
      ({ copy, locale }) => {
        localStorage.setItem("tyl:locale", locale);
        if (localStorage.getItem(`tyl:board:${copy.uid}`) === null)
          localStorage.setItem(`tyl:board:${copy.uid}`, JSON.stringify(copy));
      },
      { copy, locale },
    );
    await page.goto(`/b/${copy.uid}`);
    await shareButton(page).click();
    const box = window_(page);
    await expect(box).toContainText(locale === "en" ? "Your own cards (1)" : "власних карток (1)");
    await expect(box).toContainText(
      locale === "en" ? "Sign in to share a link with your own cards" : "Увійдіть, щоб поділитися",
    );
    await expect(
      box.getByRole("button", { name: locale === "en" ? "Sign in" : "Увійти" }),
    ).toBeVisible();
    await expect(page.locator(".share-window__full:not([aria-disabled])")).toBeVisible();
    await shot(page, `copy-${locale}`);
    await copied(page);
    // The card taken away is said, the guest's own is not.
    expect(sent[0]!.body).toMatchObject({ poolOrder: [2], removed: [0] });
    expect(sent[0]!.body).not.toHaveProperty("ownCards");
    expect(sent[0]!.body!.rows[0]).toEqual([1]);
    // The whole window is in the screen, whatever it has to say.
    const seen = (await box.boundingBox())!;
    expect(seen.y).toBeGreaterThanOrEqual(0);
    expect(seen.y + seen.height).toBeLessThanOrEqual(page.viewportSize()!.height + 1);
    expect(await box.evaluate((one) => one.scrollWidth <= one.clientWidth)).toBe(true);
    await shot(page, `copy-made-${locale}`);
    await expect.poll(() => path(page)).toBe(`/r/${CODE}`);
    await page.reload();
    await expect(page.locator(".board-page")).toBeVisible();
    await expect.poll(() => path(page)).toBe(`/r/${CODE}`);
  });
}

test("a copy whose list is gone offers the picture alone", async ({ page }) => {
  await mockBackend(page);
  await page.route(`**/lists/${LIST_ID}`, (route) =>
    route.fulfill({ status: 404, json: { code: "NOT_FOUND" } }),
  );
  await page.addInitScript(
    (copy) => localStorage.setItem(`tyl:board:${copy.uid}`, JSON.stringify(copy)),
    copy,
  );
  await page.goto(`/b/${copy.uid}`);
  await shareButton(page).click();
  await expect(window_(page)).toContainText("The original list isn’t available anymore");
  await expect(copyLink(page)).toHaveAttribute("aria-disabled", "true");
});

test("an account's link has its own cards, and says what is moved afterwards", async ({ page }) => {
  const account = await signIn(page);
  const sent = await rankings(page, true);
  account.boards.set(copy.uid, {
    uid: copy.uid,
    revision: 1,
    title: copy.title,
    deleted: false,
    body: copy,
  });
  await page.route(`**/lists/${LIST_ID}`, (route) => route.fulfill({ json: list }));
  const cards: unknown[] = [];
  await page.route(`**/lists/${LIST_ID}/shared-cards/mine`, (route) => {
    cards.push(route.request().postDataJSON());
    return route.fulfill({ json: { id: "set1", revision: 3, addedCards: 1 } });
  });
  await page.goto(`/b/${copy.uid}`);
  await shareButton(page).click();
  await expect(window_(page)).toContainText("Anyone with the link will see your own cards");
  await shot(page, "own-cards");
  expect(cards).toEqual([]);
  await copied(page);
  expect(cards).toHaveLength(1);
  await expect(window_(page)).toContainText("A card of your own you add later");
  await shot(page, "own-made");
  expect(sent[0]!.body).toMatchObject({
    rows: [[1, 3], []],
    poolOrder: [2],
    removed: [0],
    ownCards: { revision: 3, keys: ["wikidata:123"] },
  });
  await page.keyboard.press("Escape");
  await expect(window_(page)).toHaveCount(0);

  // Moved and left alone: the same link says it, without a press, the cards not sent again.
  await place(page, "My own film", "2");
  await expect.poll(() => sent.length, { timeout: 20_000 }).toBe(2);
  expect(sent[1]).toMatchObject({ method: "PUT", body: { rows: [[1], [3]] } });
  expect(cards).toHaveLength(1);
  // Moved, and another tab or app opened at once.
  await place(page, "My own film", "1");
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { get: () => "hidden" });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect.poll(() => sent.length).toBe(3);
  expect(sent[2]!.body!.rows[1]).toEqual([]);
});

for (const [who, locale] of [
  ["guest", "en"],
  ["guest", "de"],
] as const) {
  test(`a ${who} turns the link off where it was made: ${locale}`, async ({ page }) => {
    await mockBackend(page);
    const sent = await rankings(page);
    await page.addInitScript((locale) => localStorage.setItem("tyl:locale", locale), locale);
    await page.goto(`/l/${LIST_ID}`);
    await place(page, "The Witch", "1");
    await shareButton(page).click();
    await copied(page);
    const box = window_(page);
    await expect(box).toContainText(
      locale === "en" ? "only turn this link off in this browser" : "nur in diesem Browser",
    );
    // The whole window is in the screen, whatever it has to say.
    const seen = (await box.boundingBox())!;
    expect(seen.y).toBeGreaterThanOrEqual(0);
    expect(seen.y + seen.height).toBeLessThanOrEqual(page.viewportSize()!.height + 1);
    await shot(page, `guest-${locale}`);
    await box.locator(".share-window__row").last().click();
    await box
      .getByRole("button", { name: locale === "en" ? "Turn off the link" : "Link abschalten" })
      .click();
    await expect.poll(() => sent.map((one) => one.method)).toEqual(["POST", "DELETE"]);
    await expect.poll(() => path(page)).toBe(`/l/${LIST_ID}`);
    // Off is off: a card moved afterwards makes no other link.
    await place(page, "The Witch", "2");
    await page.locator('a[href="/"]:visible').first().click();
    await expect.poll(() => path(page)).toBe("/");
    expect(sent).toHaveLength(2);
  });
}

for (const listId of [LIST_ID, undefined]) {
  test(`a friend is told the link is off, ${listId ? "with the list to open" : "and the list gone"}`, async ({
    page,
  }) => {
    await mockBackend(page);
    await page.route(`**/api/rank/${CODE}`, (route) =>
      route.fulfill({ status: 410, json: { code: "LINK_OFF", listId } }),
    );
    await page.goto(`/r/${CODE}`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("This link is turned off");
    await shot(page, `off-${listId ? "list" : "gone"}`);
    if (listId) {
      await page.getByRole("link", { name: "Open the original list" }).click();
      await expect(page).toHaveURL(new RegExp(`/l/${LIST_ID}$`));
    } else {
      await page.locator("main").getByRole("link", { name: "Community" }).click();
      await expect.poll(() => path(page)).toBe("/");
    }
  });
}

for (const off of [true, false]) {
  // An ad blocker stops the check the API asks for; the page has said it already.
  test(`a browser that fails the check still learns that the link is ${off ? "off" : "not there"}`, async ({
    page,
  }) => {
    await mockBackend(page);
    let asked = 0;
    await page.route(`**/api/rank/${CODE}`, (route) => {
      asked++;
      return route.fulfill({ status: 401, json: { code: "APP_UNVERIFIED" } });
    });
    await page.route(
      (url) => url.pathname === `/r/${CODE}`,
      async (route) => {
        if (route.request().resourceType() !== "document") return route.fallback();
        const response = await route.fetch();
        const said = { kind: "noRanking", code: CODE, ...(off ? { off, listId: LIST_ID } : {}) };
        return route.fulfill({ response, body: withPreload(await response.text(), said) });
      },
    );
    await page.goto(`/r/${CODE}`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      off ? "This link is turned off" : "This ranking isn’t available",
    );
    expect(asked).toBe(0);
  });
}

test("a friend reports the cards somebody added", async ({ page }) => {
  await mockBackend(page);
  await page.route(`**/api/rank/${CODE}`, (route) =>
    route.fulfill({
      json: {
        code: CODE,
        listId: LIST_ID,
        listAvailable: true,
        createdAt: 0,
        rows: [[0], []],
        snapshot: list,
        ownCards: 1,
        yours: false,
      },
    }),
  );
  const reports: unknown[] = [];
  await page.route("**/lists/report", (route) => {
    reports.push(route.request().postDataJSON());
    return route.fulfill({ json: {} });
  });
  await page.goto(`/r/${CODE}`);
  await page.getByRole("button", { name: "Report this ranking" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("radio").first().check();
  await shot(page, "report");
  await dialog.getByRole("button", { name: "Report", exact: true }).click();
  await expect.poll(() => reports).toHaveLength(1);
  expect(reports[0]).toMatchObject({ target: { kind: "link", code: CODE } });
});

test("an account turns its link off, and the bar has the page's own address again", async ({
  page,
}) => {
  await signIn(page);
  const sent = await rankings(page, true);
  await page.route(`**/lists/${LIST_ID}`, (route) => route.fulfill({ json: list }));
  await page.goto(`/l/${LIST_ID}`);
  await place(page, "The Witch", "1");
  await shareButton(page).click();
  await copied(page);
  await expect.poll(() => path(page)).toBe(`/r/${CODE}`);
  const off = window_(page).getByRole("button", { name: /^Turn off the link/ });
  await off.click();
  await expect(window_(page)).toContainText("The address will stop opening your ranking");
  await shot(page, "turn-off");
  await off.click();
  await expect(page.locator(".snackbar")).toContainText("The link is off");
  expect(sent.map((one) => one.method)).toEqual(["POST", "DELETE"]);
  await expect.poll(() => path(page)).toBe(`/l/${LIST_ID}`);
});

test("a personal list's address tells a stranger what it is", async ({ page }) => {
  await mockBackend(page);
  await page.goto("/b/c7ad8f2e-0000-4000-8000-000000000000");
  await expect(page.getByRole("heading", { name: "This is a personal list" })).toBeVisible();
  await shot(page, "stranger");
});

test("Show in Rankings puts the ranking's address in the bar, and one's own is one tab", async ({
  page,
}) => {
  await signIn(page);
  const sent = await rankings(page, true);
  let shown = false;
  // The author has Ex Machina in S: with The Witch beside it that is what is sent.
  const mine = {
    uid: "me",
    authorName: "Danylo",
    authorPhotoUrl: null,
    mine: true,
    likedByMe: false,
    updatedAtMs: 1_700_000_000_000,
    rows: [[0, 1], []],
    arrangement: [0, 0, null],
    tierLabels: [],
  };
  await page.route(`**/lists/${LIST_ID}`, (route) => route.fulfill({ json: list }));
  await page.route(`**/lists/${LIST_ID}/rankings*`, (route) =>
    route.fulfill({ json: { rankings: shown ? [mine] : [], nextCursor: null } }),
  );
  await page.route(`**/lists/${LIST_ID}/rankings/mine`, (route) => {
    if (route.request().method() !== "PUT")
      return route.fulfill({ status: 404, json: { code: "NOT_FOUND" } });
    shown = true;
    return route.fulfill({ json: { ...mine, created: true } });
  });
  await page.goto(`/l/${LIST_ID}`);
  await place(page, "The Witch", "1");
  expect(sent).toEqual([]);
  const more = page.getByLabel("More about this list");
  await more.click();
  await page.getByRole("button", { name: "Show in Rankings" }).click();
  await expect.poll(() => path(page)).toBe(`/r/${CODE}`);
  expect(sent.map((one) => one.method)).toEqual(["POST"]);

  // The one sent and the one on the board are the same: no second tab of one's own.
  const openMine = async () => {
    await more.click();
    await page.getByRole("button", { name: /^Rankings/ }).click();
    await page
      .getByRole("dialog", { name: "Rankings" })
      .getByRole("button", { name: /^(Danylo|You)/ })
      .first()
      .click();
    await expect(page.getByRole("dialog", { name: "Rankings" })).toHaveCount(0);
  };
  await openMine();
  await expect(page.getByRole("tab", { name: /^Yours/ })).toHaveCount(1);
  await expect(page.getByRole("tab", { name: "Yours · Unsaved" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  // Changed since: two, each saying which it is.
  await place(page, "The Witch", "2");
  await openMine();
  await expect(page.getByRole("tab", { name: "Yours · In Rankings" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(page.getByRole("tab", { name: "Yours · Unsaved" })).toBeVisible();
});

test("a day with no more links says so and leaves the picture", async ({ page }) => {
  await mockBackend(page);
  await rankings(page);
  await page.route("**/api/rank", (route) =>
    route.fulfill({ status: 503, json: { code: "DAILY_CEILING", error: "Daily limit reached" } }),
  );
  await page.goto(`/l/${LIST_ID}`);
  await place(page, "The Witch", "1");
  await shareButton(page).click();
  await copyLink(page).click();
  await expect(window_(page).getByRole("alert")).toContainText(
    "No more links can be made right now. Try again later, or share the picture.",
  );
  await expect(window_(page).locator(".share-window__save")).not.toHaveAttribute(
    "aria-disabled",
    "true",
  );
});

test("inside another app that refuses the clipboard, the address is there to be held", async ({
  page,
  baseURL,
}) => {
  await mockBackend(page);
  await rankings(page);
  await page.addInitScript(() => {
    const own = navigator.userAgent;
    Object.defineProperty(navigator, "userAgent", { get: () => `${own} Barcelona 361.0.0.46` });
    Object.defineProperty(navigator, "clipboard", { get: () => undefined });
    document.execCommand = () => false;
  });
  await page.goto(`/l/${LIST_ID}`);
  await place(page, "The Witch", "1");
  await shareButton(page).click();
  await copyLink(page).click();
  await expect(window_(page)).toContainText("Copy the address by hand:");
  const link = `${new URL(baseURL!).origin}/r/${CODE}`;
  await expect(address(page)).toHaveValue(link);
  await address(page).click();
  expect(
    await address(page).evaluate((element) => {
      const field = element as HTMLInputElement;
      return field.value.slice(field.selectionStart!, field.selectionEnd!);
    }),
  ).toBe(link);
});

/*
 * As production gives one list (the Coordinator, live, 26.12.2026): the page's
 * own data names the pictures at Storage, the backend's answer at the site. A
 * board begun from the first had no card of the second, and so no link.
 */
for (const who of ["guest", "account"] as const) {
  test(`a list opened by its address has a link to one's ranking: ${who}`, async ({ page }) => {
    if (who === "account") await signIn(page);
    else await mockBackend(page);
    const sent = await rankings(page, who === "account");
    const ownCards: unknown[] = [];
    await page.route(`**/lists/${LIST_ID}/shared-cards/mine`, (route) => {
      ownCards.push(route.request().postDataJSON());
      return route.fulfill({ json: { id: "set1", revision: 1, addedCards: 3 } });
    });
    await page.route(/img\/|firebasestorage/, (route) => route.abort());
    const translations = { uk: { "The Witch": "Відьма" } };
    const listWith = (picture: (name: string) => string) => ({
      ...list,
      translations,
      items: list.items.map((item, at) => ({ ...item, imageUrl: picture(`w-${at}`) })),
    });
    let answered = 0;
    await page.route(`**/lists/${LIST_ID}`, (route) => {
      answered++;
      return route.fulfill({ json: listWith((name) => apiPicture(LIST_ID, name)) });
    });
    await page.route(
      (url) => url.pathname === `/l/${LIST_ID}`,
      async (route) => {
        if (route.request().resourceType() !== "document") return route.fallback();
        const response = await route.fetch();
        const own = { kind: "list", list: listWith((name) => pagePicture(LIST_ID, name)) };
        const data = JSON.stringify(own).replace(/</g, "\\u003c");
        const html = (await response.text()).replace(
          "</head>",
          `<script id="tyl-preload" type="application/json">${data}</script></head>`,
        );
        return route.fulfill({ response, body: html });
      },
    );
    await page.goto(`/l/${LIST_ID}?hl=uk`);
    await place(page, "Відьма", "1");
    await place(page, "Climax", "2");
    await shareButton(page).click();
    await expect(copyLink(page)).not.toHaveAttribute("aria-disabled", "true");
    await copied(page);
    // The board was begun from the page's data, and the link from the backend's answer.
    expect(answered).toBeGreaterThan(0);
    expect(sent).toHaveLength(1);
    // Ex Machina is where the author has it.
    expect(sent[0]!.body).toMatchObject({ rows: [[0, 1], [2]], poolOrder: [] });
    expect(sent[0]!.body).not.toHaveProperty("ownCards");
    expect(sent[0]!.body).not.toHaveProperty("removed");
    expect(ownCards).toEqual([]);
  });
}

/*
 * Two rankings went out so before 26.12.2026: the list's cards counted as the
 * person's own. Nothing on the server is changed; they are told, and send it again.
 */
test("a ranking sent with the list's cards as one's own offers to be put right", async ({
  page,
}) => {
  await signIn(page);
  await page.route(/img\/|firebasestorage/, (route) => route.abort());
  await page.route(`**/lists/${LIST_ID}`, (route) =>
    route.fulfill({
      json: {
        ...list,
        items: list.items.map((item, at) => ({
          ...item,
          imageUrl: apiPicture(LIST_ID, `w-${at}`),
        })),
      },
    }),
  );
  const mine = {
    uid: "me",
    authorName: "Danylo",
    authorPhotoUrl: null,
    arrangement: [null, null, null],
    rows: [[], []],
    allRows: [[3], []],
    addedCards: [
      {
        title: "Відьма",
        imageUrl: apiPicture(`ranking-${LIST_ID}_me`, `${LIST_ID}-w-1`),
        tierIndex: null,
        credit: null,
      },
    ],
    tierLabels: ["S", "A"],
    updatedAtMs: 1,
    mine: true,
  };
  await page.route(`**/lists/${LIST_ID}/rankings*`, (route) =>
    route.fulfill({ json: { rankings: [mine], nextCursor: null } }),
  );
  const sent: { rows: number[][]; addedCards?: unknown[] }[] = [];
  await page.route(`**/lists/${LIST_ID}/rankings/mine`, (route) => {
    sent.push(route.request().postDataJSON());
    return route.fulfill({ json: { ...mine, addedCards: [], rows: [[0, 1], []] } });
  });
  await page.goto(`/l/${LIST_ID}`);
  await place(page, "The Witch", "1");
  const notice = page.locator(".snackbar");
  await expect(notice).toContainText("saved with a mistake");
  await shot(page, `misfiled-${test.info().project.name}`);
  await notice.getByRole("button", { name: "Update in Rankings" }).click();
  await expect(notice).toContainText("Your ranking is in the list’s rankings");
  expect(sent).toHaveLength(1);
  expect(sent[0]!.rows).toEqual([[0, 1], []]);
  expect(sent[0]!.addedCards ?? []).toEqual([]);
});

/*
 * As it was with one of the two: 31 cards went as the person's own, 27 of them
 * the list's, and the board did not change since, so its head has no button.
 */
test("a ranking sent so is offered to be put right on its board, which did not change since", async ({
  page,
}) => {
  // Sent before the fix, as the board has it: from 28.12.2026 on the site
  // rightly asks no more (FIXED_AT, MisfiledRanking.tsx).
  await page.clock.setFixedTime(Date.UTC(2026, 11, 27, 12));
  const listed = Array.from({ length: 27 }, (_, at) => ({
    title: `Film ${at + 1}`,
    tierIndex: null,
    imageUrl: apiPicture(LIST_ID, `w-${at}`),
  }));
  const own = ["a", "b", "c", "d"].map((name) => ({
    title: `My own ${name}`,
    imageUrl: `https://pics.test/${name}.webp`,
  }));
  const account = await signIn(page);
  const card = (uid: string, title: string, imageUrl: string, position: number) => ({
    uid,
    title,
    imageUrl,
    deletedAt: null,
    tierUid: position % 2 === 0 ? "t0" : "t1",
    position,
  });
  account.boards.set("copy1", {
    uid: "copy1",
    revision: 1,
    title: copy.title,
    deleted: false,
    body: {
      ...copy,
      // Begun from the page's own data: its pictures are under their other address.
      items: [
        ...listed.map(({ title }, at) => ({
          ...card(`c${at}`, title, pagePicture(LIST_ID, `w-${at}`), at),
          sourceIndex: at,
        })),
        ...own.map(({ title, imageUrl }, at) => card(`tmdb:${at}`, title, imageUrl, 27 + at)),
      ],
      origin: { listId: LIST_ID, version: list.updatedAt },
      rankingChoice: "ranking",
    },
  });
  await page.route(/img\/|firebasestorage|pics\.test/, (route) => route.abort());
  await page.route(`**/lists/${LIST_ID}`, (route) =>
    route.fulfill({ json: { ...list, items: listed } }),
  );
  const every = Array.from({ length: 31 }, (_, at) => at);
  const rowsOf = (first: number) =>
    [0, 1].map((odd) => every.filter((at) => at % 2 === odd).map((at) => first + at));
  const theirs = {
    uid: "me",
    authorName: "Danylo",
    authorPhotoUrl: null,
    arrangement: listed.map(() => null),
    tierLabels: ["S", "A"],
    updatedAtMs: 1,
    mine: true,
  };
  const kept = (name: string) => apiPicture(`ranking-${LIST_ID}_me`, name);
  let mine: object = {
    ...theirs,
    rows: [[], []],
    allRows: rowsOf(27),
    addedCards: [
      ...listed.map((_, at) => ({
        title: `Фільм ${at + 1}`,
        imageUrl: kept(`${LIST_ID}-w-${at}`),
        tierIndex: at % 2,
        credit: null,
      })),
      ...own.map(({ title }, at) => ({
        title,
        imageUrl: kept(`w-own-${at}`),
        tierIndex: (27 + at) % 2,
        credit: null,
      })),
    ],
  };
  await page.route(`**/lists/${LIST_ID}/rankings*`, (route) =>
    route.fulfill({ json: { rankings: [mine], nextCursor: null } }),
  );
  const sent: { rows: number[][]; addedCards?: { title: string; imageUrl?: string }[] }[] = [];
  await page.route(`**/lists/${LIST_ID}/rankings/mine`, (route) => {
    const body = route.request().postDataJSON() as (typeof sent)[number];
    sent.push(body);
    mine = {
      ...theirs,
      rows: body.rows.map((row) => row.filter((at) => at < 27)),
      allRows: body.rows,
      addedCards: (body.addedCards ?? []).map(({ title }, at) => ({
        title,
        imageUrl: kept(`w-own-${at}`),
        tierIndex: (27 + at) % 2,
        credit: null,
      })),
    };
    return route.fulfill({ json: mine });
  });
  await page.goto("/b/copy1");
  const notice = page.locator(".snackbar");
  // Sent from another device: the account knows that it was, and this one says it too.
  await expect(notice).toContainText("saved with a mistake", { timeout: 20_000 });
  // Where it was sent from, and nothing changed since: the head has nothing to send.
  const marked = await page.evaluate((listId) => {
    const keys = Object.keys(localStorage).filter((key) => {
      const text = localStorage.getItem(key)!;
      return text.startsWith("{") && (JSON.parse(text) as { uid?: string }).uid === "copy1";
    });
    for (const key of keys) {
      const board = JSON.parse(localStorage.getItem(key)!) as { editedAt: number };
      const receipt = { rankingOf: listId, publishedEditedAt: board.editedAt };
      localStorage.setItem(key, JSON.stringify({ ...board, ...receipt }));
    }
    return keys.length;
  }, LIST_ID);
  expect(marked).toBe(1);
  await page.reload();
  await expect(notice).toContainText("saved with a mistake", { timeout: 20_000 });
  await expect(page.locator(".list-head .publish-button")).toHaveCount(0);
  expect(sent).toEqual([]);
  await shot(page, `misfiled-board-${test.info().project.name}`);
  await notice.getByRole("button", { name: "Update in Rankings" }).click();
  await expect.poll(() => sent.length).toBe(1);
  // The list's cards are at their own numbers, and the person's four alone are their own.
  const { rows, addedCards = [] } = sent[0]!;
  expect(addedCards).toHaveLength(4);
  expect(addedCards).toEqual(
    expect.arrayContaining(own.map((one) => expect.objectContaining(one))),
  );
  const names = [...listed, ...own].map(({ title }) => title);
  const called = [...listed, ...addedCards].map(({ title }) => title);
  expect(rows.map((row) => row.map((at) => called[at]))).toEqual(
    rowsOf(0).map((row) => row.map((at) => names[at])),
  );
  await expect(notice.getByText("saved with a mistake")).toHaveCount(0);

  // Put right, it is not said again.
  const asked = page.waitForResponse((answer) => /\/rankings\?/.test(answer.url()));
  await page.reload();
  await asked;
  await expect(page.locator(".list-head__title")).toBeVisible();
  await page.waitForTimeout(500);
  await expect(page.getByText("saved with a mistake")).toHaveCount(0);
  expect(sent).toHaveLength(1);
});

/** The page put away, as with another tab or app: what waits to be sent goes at once. */
async function putAway(page: Page) {
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { get: () => "hidden", configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await page.waitForTimeout(500);
}

for (const before of [false, true]) {
  test(`an old draft on the list's page does not touch the link made from the copy${before ? ", one from before 27.12 too" : ""}`, async ({
    page,
  }) => {
    await mockBackend(page);
    const sent = await rankings(page);
    await page.addInitScript((copy) => {
      if (localStorage.getItem(`tyl:board:${copy.uid}`) === null)
        localStorage.setItem(`tyl:board:${copy.uid}`, JSON.stringify(copy));
    }, copy);
    await page.route(`**/lists/${LIST_ID}`, (route) => route.fulfill({ json: list }));
    // The draft, begun over the copy and left.
    await page.goto(`/l/${LIST_ID}`);
    await place(page, "The Witch", "2");
    await expect(page.getByRole("tab", { name: /Unsaved/ })).toBeVisible();
    // The link, from the copy.
    await page.goto(`/b/${copy.uid}`);
    await shareButton(page).click();
    await expect(window_(page)).not.toContainText("another version");
    await copied(page);
    await page.keyboard.press("Escape");
    await expect.poll(() => path(page)).toBe(`/r/${CODE}`);
    expect(sent).toHaveLength(1);
    if (before)
      await page.evaluate((id) => {
        const kept = JSON.parse(localStorage.getItem(`tyl:ranking:${id}`)!) as { from?: string };
        delete kept.from;
        localStorage.setItem(`tyl:ranking:${id}`, JSON.stringify({ ...kept, unsent: true }));
      }, LIST_ID);

    // Back to the draft: the bar has the list's address, and a move in it stays in it.
    await page.goto(`/l/${LIST_ID}`);
    await expect(page.getByRole("tab", { name: /Unsaved/ })).toBeVisible();
    await place(page, "The Witch", "1");
    await place(page, "The Witch", "2");
    await putAway(page);
    expect(sent).toHaveLength(1);
    expect(await path(page)).toBe(`/l/${LIST_ID}`);

    // Copied from here it is the same link, said before the press, and follows the draft.
    await shareButton(page).click();
    await expect(window_(page)).toContainText("shows another version of your ranking");
    await shot(page, "another-version");
    await copied(page);
    await expect(window_(page)).not.toContainText("another version");
    await page.keyboard.press("Escape");
    expect(sent.map((one) => one.method)).toEqual(["POST", "PUT"]);
    await expect.poll(() => path(page)).toBe(`/r/${CODE}`);
    await place(page, "The Witch", "1");
    await putAway(page);
    expect(sent).toHaveLength(3);
    await page.goto(`/b/${copy.uid}`);
    await expect(page.locator(".board-page")).toBeVisible();
    await page.waitForTimeout(300);
    expect(await path(page)).toBe(`/b/${copy.uid}`);
  });
}

test("Edit on one's own link opens the copy from the account, and the link follows it", async ({
  page,
}) => {
  const account = await signIn(page);
  const sent = await rankings(page, true);
  account.boards.set(copy.uid, {
    uid: copy.uid,
    revision: 1,
    title: copy.title,
    deleted: false,
    body: { ...copy, items: copy.items.filter(({ uid }) => uid !== "wikidata:123") },
  });
  await page.route(`**/lists/${LIST_ID}`, (route) => route.fulfill({ json: list }));
  await page.route(`**/api/rank/${CODE}`, (route) =>
    route.request().method() === "GET"
      ? route.fulfill({
          json: {
            code: CODE,
            listId: LIST_ID,
            listAvailable: true,
            createdAt: 0,
            rows: [[1], []],
            snapshot: list,
            yours: true,
          },
        })
      : route.fallback(),
  );
  // Made on another device: this one knows nothing of it.
  await page.goto(`/r/${CODE}`);
  // Known late to be one's own: on a phone Edit then stands under the board, not over it.
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(page.locator(".board-page")).toBeVisible();
  await expect.poll(() => path(page)).toBe(`/r/${CODE}`);
  expect(sent).toEqual([]);
  await place(page, "The Witch", "2");
  await putAway(page);
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({ method: "PUT", body: { rows: [[], [1]] } });
});

test("a browser the server could not check is told to reload, and Share opens again after it", async ({
  page,
}) => {
  await mockBackend(page);
  let refused = true;
  const sent = await rankings(page);
  await page.route("**/api/rank", (route) =>
    refused ? route.fulfill({ status: 401, json: { code: "APP_UNVERIFIED" } }) : route.fallback(),
  );
  await page.goto(`/l/${LIST_ID}`);
  await place(page, "The Witch", "1");
  await shareButton(page).click();
  await copyLink(page).click();
  await expect(window_(page)).toContainText("Reload the page");
  const reload = window_(page).getByRole("button", { name: "Reload", exact: true });
  await expect(reload).toBeVisible();
  await shot(page, `unchecked-${test.info().project.name}`);
  refused = false;
  await reloaded(page, reload);
  // The arrangement is as it was, the window is open again, and the link is made now.
  await expect(copyLink(page)).toBeVisible();
  await expect(page.getByRole("tab", { name: /Unsaved/ })).toBeVisible();
  await copied(page);
  expect(sent[0]!.body!.rows[0]).toContain(1);
  // Once: the next visit does not open it by itself.
  await page.keyboard.press("Escape");
  await page.reload();
  await expect(page.getByRole("tab", { name: /Unsaved/ })).toBeVisible();
  await page.waitForTimeout(500);
  await expect(window_(page)).toHaveCount(0);
});

test("refused again after the reload, Share says what can be done and offers no more reloads", async ({
  page,
}) => {
  await mockBackend(page);
  await rankings(page);
  await page.route("**/api/rank", (route) =>
    route.fulfill({ status: 401, json: { code: "APP_UNVERIFIED" } }),
  );
  await page.goto(`/l/${LIST_ID}`);
  await place(page, "The Witch", "1");
  await shareButton(page).click();
  await copyLink(page).click();
  const reload = window_(page).getByRole("button", { name: "Reload", exact: true });
  await reloaded(page, reload);
  await expect(reload).toHaveCount(0);
  await expect(page.getByRole("tab", { name: /Unsaved/ })).toBeVisible();
  await copyLink(page).click();
  await expect(window_(page)).toContainText("you can save the picture and send it");
  await expect(reload).toHaveCount(0);
  await expect(window_(page).locator(".share-window__save")).toBeVisible();
});

test("one's own link, refused at its address: Share opens again after the reload, and the next refusal ends it", async ({
  page,
}) => {
  await mockBackend(page);
  await rankings(page);
  let refused = false;
  await page.route("**/api/rank**", (route) =>
    refused ? route.fulfill({ status: 401, json: { code: "APP_UNVERIFIED" } }) : route.fallback(),
  );
  await page.route("**/api/rank/**", (route) =>
    refused && route.request().method() !== "GET"
      ? route.fulfill({ status: 401, json: { code: "APP_UNVERIFIED" } })
      : route.fallback(),
  );
  await page.goto(`/l/${LIST_ID}`);
  await place(page, "The Witch", "1");
  await shareButton(page).click();
  await copied(page);
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(new RegExp(`/r/${CODE}$`));
  refused = true;
  await place(page, "The Witch", "2");
  await shareButton(page).click();
  await copyLink(page).click();
  const reload = window_(page).getByRole("button", { name: "Reload", exact: true });
  await reloaded(page, reload);
  await expect(reload).toHaveCount(0);
  await expect(copyLink(page)).toBeVisible();
  await copyLink(page).click();
  await expect(window_(page)).toContainText("you can save the picture and send it");
  await expect(reload).toHaveCount(0);
});

import { expect, test, type Locator, type Page, type Route } from "@playwright/test";
import { sameAccountIn, signIn, type Account } from "./signedIn";

/*
 * Updates of one's own published list (Danylo 14.12: Update conflicts; QA's
 * scenarios 1/2, 3, 5–11), against a list served on this machine the way the
 * Proxy's contract says since 14.12.2026 (CONTRACT, An Update's outcome): the
 * server compares by meaning and answers updated, unchanged, or 409 conflict /
 * baseUnknown with the list as it is now; the same updateKey is never written
 * twice. Nothing leaves the machine: every other call outside the site is
 * answered 404 here.
 */

const press = (target: Locator, touch: boolean) => (touch ? target.tap() : target.click());

const TIERS = ["S", "A", "B"].map((label, at) => ({
  uid: `t${at}`,
  position: at,
  label,
  caption: null,
  colorLight: ["#B03A32", "#C06A25", "#B88A00"][at]!,
  colorDark: ["#F1948C", "#E9A867", "#D8C05A"][at]!,
  isPool: false,
}));
const POOL = {
  uid: "tp",
  position: 3,
  label: "Unranked",
  caption: null,
  colorLight: "#000000",
  colorDark: "#FFFFFF",
  isPool: true,
};

interface Card {
  title: string;
  tier: number;
}

/** A board as the account keeps it, as another device wrote it. */
const boardBody = (title: string, cards: Card[], revision: number | undefined) => ({
  title,
  displayMode: "WRAP",
  category: "film_tv",
  coverImageUrl: null,
  coverImageUrls: [],
  authorName: "Danylo",
  publishedId: "L1",
  ...(revision === undefined ? {} : { publishedRevision: revision, topicId: null }),
  deletedAt: null,
  tiers: [...TIERS, POOL],
  items: cards.map((card, at) => ({
    uid: `i${at}`,
    pictureId: null,
    tierUid: `t${card.tier}`,
    position: at,
    title: card.title,
    imageUrl: `https://img.example.test/${at}.jpg`,
    pictureFocus: null,
    source: "MANUAL",
    deletedAt: null,
  })),
});

interface Sent {
  title: string;
  category: string;
  tiers: { label: string; caption: string | null; colorLight: string; colorDark: string }[];
  items: {
    title: string;
    imageUrl: string | null;
    pictureId?: string | null;
    tierIndex: number | null;
  }[];
  baseRevision?: number | null;
  updateKey?: string;
}

/** The list as the Update of that board would make it. */
const listBody = (title: string, cards: Card[]): Sent => ({
  title,
  category: "film_tv",
  tiers: TIERS.map(({ label, caption, colorLight, colorDark }) => ({
    label,
    caption,
    colorLight,
    colorDark,
  })),
  items: [0, 1, 2].flatMap((tier) =>
    cards
      .map((card, at) => ({ card, at }))
      .filter(({ card }) => card.tier === tier)
      .map(({ card, at }) => ({
        title: card.title,
        imageUrl: `https://img.example.test/${at}.jpg`,
        tierIndex: tier,
      })),
  ),
});

/** What the server compares (CONTRACT, The same by meaning), roughly: names, tiers, cards in order. */
const meaning = (body: Sent) =>
  JSON.stringify([
    body.title,
    body.category,
    body.tiers.map((tier) => [
      tier.label,
      tier.caption,
      tier.colorLight.toLowerCase(),
      tier.colorDark.toLowerCase(),
    ]),
    body.items.map((item) => [
      item.title,
      // A picture is what it is, not its address: the server's own copies are the same picture.
      (item.imageUrl ?? "").replace("https://copies.example.test/", "https://img.example.test/"),
      item.tierIndex,
    ]),
  ]);

/** List L1 as the Proxy keeps it, and the Updates it was sent. */
interface ListServer {
  body: Sent;
  revision: number;
  /** The revision its content was last written at; picture moves leave it. */
  contentRevision: number;
  keys: string[];
  updateUnderReview: boolean;
  posts: Sent[];
  writes: number;
  /** Called with each Update before it is answered; returns true when it handled the route. */
  before?: (route: Route, sent: Sent) => Promise<boolean>;
  /** Another device writes the list. */
  writeElsewhere: (body: Sent) => void;
}

const published = (server: ListServer) => ({
  id: "L1",
  title: server.body.title,
  category: server.body.category,
  tiers: server.body.tiers,
  items: server.body.items,
  authorUid: "me",
  authorName: "Danylo",
  authorPhotoUrl: null,
  itemCount: server.body.items.length,
  coverImageUrl: null,
  previewImages: [],
  tierColors: [],
  updatedAt: 1_700_000_000_000,
  takeCount: 0,
  revision: server.revision,
  ...(server.updateUnderReview ? { updateUnderReview: true } : {}),
});

async function serveList(page: Page, account: Account, body: Sent, revision: number) {
  const server: ListServer = {
    body,
    revision,
    contentRevision: revision,
    keys: [],
    updateUnderReview: false,
    posts: [],
    writes: 0,
    writeElsewhere(next) {
      server.body = next;
      server.revision += 1;
      server.contentRevision = server.revision;
      account.published.set("L1", next as unknown as Record<string, unknown>);
    },
  };
  account.published.set("L1", body as unknown as Record<string, unknown>);
  /** The Update, as the server answers it; `null` when the route was left to the test. */
  const answer = (sent: Sent) => {
    const { baseRevision, updateKey } = sent;
    const said = { id: "L1", topicId: null, underReview: false };
    if (updateKey !== undefined && server.keys.includes(updateKey)) {
      return { status: 200, json: { ...said, revision: server.revision, outcome: "updated" } };
    }
    if (meaning(sent) === meaning(server.body)) {
      return {
        status: 200,
        json: {
          ...said,
          revision: server.revision,
          outcome: "unchanged",
          ...(server.updateUnderReview ? { updateUnderReview: true } : {}),
        },
      };
    }
    const stale =
      baseRevision === null ||
      baseRevision === undefined ||
      baseRevision < server.contentRevision ||
      baseRevision > server.revision;
    if (stale) {
      return {
        status: 409,
        json: {
          error: "The list changed",
          code: "LIST_CHANGED",
          outcome: baseRevision === null || baseRevision === undefined ? "baseUnknown" : "conflict",
          revision: server.revision,
          published: published(server),
        },
      };
    }
    server.body = sent;
    server.revision += 1;
    server.contentRevision = server.revision;
    server.writes += 1;
    if (updateKey !== undefined) server.keys = [...server.keys, updateKey].slice(-10);
    account.published.set("L1", sent as unknown as Record<string, unknown>);
    return {
      status: 200,
      json: {
        ...said,
        revision: server.revision,
        outcome: "updated",
        ...(server.updateUnderReview ? { updateUnderReview: true } : {}),
      },
    };
  };
  /** The list's routes in a tab: each tab of the browser has its own. */
  const routeTab = async (tab: Page) => {
    await tab.route("**/lists/L1", async (route) => {
      const request = route.request();
      if (request.method() === "GET") return route.fulfill({ json: published(server) });
      if (request.method() !== "POST") return route.fallback();
      const sent = request.postDataJSON() as Sent;
      server.posts.push(sent);
      if (server.before !== undefined && (await server.before(route, sent))) return;
      const { status, json } = answer(sent);
      return route.fulfill({ status, json });
    });
    // One's own lists, as the author reads them: an Update waiting for staff says so.
    await tab.route("**/lists/mine", (route) => {
      const { tiers: _tiers, items: _items, ...summary } = published(server);
      return route.fulfill({
        json: { lists: [{ ...summary, boardUid: "k1", underReview: false }] },
      });
    });
  };
  await routeTab(page);
  return { server, answer, routeTab };
}

/**
 * Nothing goes out: every call not answered by the routes added after this
 * one is a 404 here, and nothing but the site itself is loaded.
 */
const stubEverything = (tab: Page) =>
  tab.route(
    () => true,
    (route) => {
      const request = route.request();
      const local = ["localhost", "127.0.0.1"].includes(new URL(request.url()).hostname);
      if (["fetch", "xhr"].includes(request.resourceType())) {
        return route.fulfill({ status: 404, json: { error: "not here", code: "NOT_FOUND" } });
      }
      return local ? route.fallback() : route.abort();
    },
  );

/** Opens the board another device published as L1, the list as it went out. */
async function openBoard(
  page: Page,
  cards: Card[],
  { known = true, listRevision = 3, title = "Films of two devices", openingMs = 5_000 } = {},
) {
  await stubEverything(page);
  const account = await signIn(page, {
    boards: new Map([
      [
        "k1",
        {
          uid: "k1",
          revision: 1,
          title,
          deleted: false,
          body: boardBody(title, cards, known ? 3 : undefined),
        },
      ],
    ]),
  });
  const served = await serveList(page, account, listBody(title, cards), listRevision);
  await page.goto("/b/k1");
  // While the board comes from the account the page says it is opening, under no heading.
  const heading = page.getByRole("heading", { level: 1 });
  await expect(heading).toBeVisible({ timeout: openingMs });
  await expect(heading).toHaveText(title);
  return { account, ...served };
}

const header = (page: Page) => page.locator(".list-head .publish-button");
const word = (page: Page) => header(page).locator(".publish-button__word");

/** An edit on the board: its first tier one place down, as a keyboard moves it. */
async function edit(page: Page) {
  await page.locator(".board > .tier .tier__edit").first().press("Alt+ArrowDown");
  await expect(word(page)).toHaveText("Update");
}

/**
 * Side by side: as many tier rows in each column, each at the same height and
 * place (a tier by its place: one moved or renamed has its new name in Yours).
 */
async function expectRowsLevel(window: Locator) {
  const rowsOf = (name: string) =>
    window.getByRole("region", { name }).locator(".compare__rows > .compare__row");
  const theirs = rowsOf("Published");
  const yours = rowsOf("Yours");
  const count = await theirs.count();
  expect(count).toBeGreaterThan(0);
  await expect(yours).toHaveCount(count);
  for (let at = 0; at < count; at++) {
    const [left, right] = await Promise.all([
      theirs.nth(at).boundingBox(),
      yours.nth(at).boundingBox(),
    ]);
    expect(left).not.toBeNull();
    expect(right).not.toBeNull();
    expect(Math.abs(left!.y - right!.y)).toBeLessThan(1);
    expect(Math.abs(left!.height - right!.height)).toBeLessThan(1);
  }
}

const CARDS: Card[] = [
  { title: "Dune", tier: 0 },
  { title: "Arrival", tier: 0 },
  { title: "Moon", tier: 1 },
  { title: "Her", tier: 2 },
];

// Scenarios 1 and 2: published on one device, edited on the other, sent at one press.
test("updates a board from another device at one press, on the version it was sent at", async ({
  page,
  hasTouch,
}) => {
  const { account, server } = await openBoard(page, CARDS);
  await edit(page);
  // The edit goes to the account first, on the version it was made from
  // (review 14.12, 1: then only the version is new when Update answers).
  await expect
    .poll(() => account.boards.get("k1")?.revision, { timeout: 10_000 })
    .toBeGreaterThan(1);
  expect(account.boards.get("k1")?.body.publishedRevision).toBe(3);
  await press(header(page), hasTouch);
  await expect(word(page)).toHaveText("Updated");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(server.posts).toHaveLength(1);
  expect(server.posts[0]).toMatchObject({ baseRevision: 3 });
  expect(server.posts[0]!.updateKey).toMatch(/^[A-Za-z0-9_-]{8,100}$/);
  expect(server.revision).toBe(4);
  // The version goes to the account with the board, for the other device.
  await expect
    .poll(() => account.boards.get("k1")?.body.publishedRevision, { timeout: 10_000 })
    .toBe(4);
});

// Scenario 1 from a phone that kept no version: asked once, quietly, then one press.
test("asks once, quietly, which version a board with none says, and then updates at one press", async ({
  page,
  hasTouch,
}) => {
  const { account, server } = await openBoard(page, CARDS, { known: false });
  await expect.poll(() => server.posts.length).toBe(1);
  expect(server.posts[0]).toMatchObject({ baseRevision: null });
  expect(server.writes).toBe(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator(".snackbar")).toHaveCount(0);
  // The version learnt goes to the account, its content unchanged (review 14.12, 1).
  await expect
    .poll(() => account.boards.get("k1")?.body.publishedRevision, { timeout: 10_000 })
    .toBe(3);

  await edit(page);
  await press(header(page), hasTouch);
  await expect(word(page)).toHaveText("Updated");
  expect(server.posts[1]).toMatchObject({ baseRevision: 3 });
  expect(server.writes).toBe(1);
  await expect
    .poll(() => account.boards.get("k1")?.body.publishedRevision, { timeout: 10_000 })
    .toBe(4);
});

// Scenario 3: the server moved the posters to its own copies since; nothing the author did.
test("updates without a word after the list's pictures moved to other addresses", async ({
  page,
  hasTouch,
}) => {
  const { server } = await openBoard(page, CARDS);
  server.body = {
    ...server.body,
    items: server.body.items.map((item) => ({
      ...item,
      imageUrl: item.imageUrl!.replace("https://img.example.test/", "https://copies.example.test/"),
    })),
  };
  server.revision = 5;
  await edit(page);
  await press(header(page), hasTouch);
  await expect(word(page)).toHaveText("Updated");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(server.posts[0]).toMatchObject({ baseRevision: 3 });
  expect(server.writes).toBe(1);
});

// Scenarios 5 and 9: changed on another device; changed again between the comparison and Replace.
test("compares with another device's version, and replaces it only by choice, over the version shown", async ({
  page,
  hasTouch,
}) => {
  const { server } = await openBoard(page, CARDS);
  server.writeElsewhere(
    listBody("Films, from the phone", [...CARDS.slice(0, 3), { title: "Solaris", tier: 2 }]),
  );
  await edit(page);
  await press(header(page), hasTouch);
  const window = page.getByRole("dialog", { name: "This list was changed somewhere else" });
  await expect(window).toBeVisible();
  await expect(window.getByText("1 added")).toBeVisible();
  await expect(window.getByText("1 removed")).toBeVisible();
  await expect(window.getByText("Title changed")).toBeVisible();
  await expect(window.getByText("Tiers changed")).toBeVisible();
  // Differences shows the tiers that differ alone, and no tier without cards
  // (Designer's BRIEF 2 after QA 14.12, H7).
  await expect(window.getByText(/no differences/)).toHaveCount(0);
  await expect(
    window.locator(".compare__row").filter({ hasNot: page.locator(".compare__card") }),
  ).toHaveCount(0);
  if (hasTouch) {
    // One column at a time on a phone, Published first.
    await expect(window.getByRole("region", { name: "Published" })).toBeVisible();
    await expect(window.getByRole("region", { name: "Yours" })).toHaveCount(0);
    await press(window.getByRole("button", { name: "Yours" }), hasTouch);
    await expect(window.getByRole("region", { name: "Yours" })).toBeVisible();
  } else {
    await expect(window.getByRole("region", { name: "Published" })).toBeVisible();
    await expect(window.getByRole("region", { name: "Yours" })).toBeVisible();
    // Filter chips (Designer, 14.12): Differences on, with its check; Whole list moves both.
    const differences = window.getByRole("button", { name: "Differences" });
    const wholeList = window.getByRole("button", { name: "Whole list" });
    await expect(differences).toHaveAttribute("aria-pressed", "true");
    await expect(differences.locator(".chip__icon")).toHaveCount(1);
    await expect(wholeList.locator(".chip__icon")).toHaveCount(0);
    await wholeList.click();
    await expect(wholeList).toHaveAttribute("aria-pressed", "true");
    await expect(wholeList.locator(".chip__icon")).toHaveCount(1);
    await expect(differences.locator(".chip__icon")).toHaveCount(0);
    await differences.click();
    // Side by side, each tier level with itself (Designer's BRIEF 2, 14.12 after QA Web #383).
    await expectRowsLevel(window);
    await wholeList.click();
    await expectRowsLevel(window);
    await differences.click();
  }
  expect(server.writes).toBe(0);

  // Another change lands while the person looks: Replace writes nothing and shows it.
  server.writeElsewhere(listBody("Films, from the phone again", CARDS.slice(0, 2)));
  await press(window.getByRole("button", { name: "Replace published version" }), hasTouch);
  const again = page.getByRole("dialog", { name: "This list was changed somewhere else" });
  await expect(again.getByText("It changed again just now. Have another look.")).toBeVisible();
  expect(server.writes).toBe(0);
  expect(server.posts.at(-1)).toMatchObject({ baseRevision: 4 });

  await press(again.getByRole("button", { name: "Replace published version" }), hasTouch);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(word(page)).toHaveText("Updated");
  expect(server.writes).toBe(1);
  expect(server.posts.at(-1)).toMatchObject({ baseRevision: 5, title: "Films of two devices" });
  // Each press its own key.
  const keys = server.posts.map((post) => post.updateKey);
  expect(new Set(keys).size).toBe(keys.length);
});

// Scenario 8: closed, reloaded, opened again.
test("lets the comparison go with nothing allowed, and asks again on the next Update", async ({
  page,
  hasTouch,
}) => {
  const { server } = await openBoard(page, CARDS);
  server.writeElsewhere(listBody("Films, from the phone", CARDS));
  await edit(page);
  await press(header(page), hasTouch);
  const window = page.getByRole("dialog", { name: "This list was changed somewhere else" });
  await press(window.getByRole("button", { name: "Keep editing" }), hasTouch);
  await expect(window).toHaveCount(0);
  await expect(header(page)).toHaveAttribute("title", "This list was changed somewhere else");
  await expect(header(page).locator(".publish-button__dot--elsewhere")).toHaveCount(1);

  await page.reload();
  await expect(word(page)).toHaveText("Update");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  // The dot and its words stay after a reload (QA 14.12, H6); nothing is allowed by them.
  await expect(header(page)).toHaveAttribute("title", "This list was changed somewhere else");
  await expect(header(page).locator(".publish-button__dot--elsewhere")).toHaveCount(1);
  await press(header(page), hasTouch);
  await expect(window).toBeVisible();
  expect(server.posts.map((post) => post.baseRevision)).toEqual([3, 3]);
  expect(server.writes).toBe(0);
});

// Scenario 6: two tabs of the same board.
test("lets a second tab stand on the version the first one sent", async ({ page, hasTouch }) => {
  const { server, account, routeTab } = await openBoard(page, CARDS);
  const second = await page.context().newPage();
  await stubEverything(second);
  await sameAccountIn(second, account);
  await routeTab(second);
  await second.goto("/b/k1");
  await expect(second.getByRole("heading", { level: 1 })).toHaveText("Films of two devices");

  await edit(page);
  await press(header(page), hasTouch);
  await expect(word(page)).toHaveText("Updated");
  expect(server.revision).toBe(4);

  // The second tab hears of it: its board stands on revision 4 now, and goes over nothing unseen.
  await second.bringToFront();
  await second.locator(".board > .tier .tier__edit").nth(1).press("Alt+ArrowDown");
  await expect(word(second)).toHaveText("Update");
  await press(header(second), hasTouch);
  await expect(word(second)).toHaveText("Updated");
  await expect(second.getByRole("dialog")).toHaveCount(0);
  expect(server.posts.at(-1)).toMatchObject({ baseRevision: 4 });
  expect(server.writes).toBe(2);
});

// QA 14.12, H8: both tabs pressed at once; the first one's button said Publishing… for a moment.
test("says Updating… all the way while another tab's Update of the same board lands first", async ({
  page,
  hasTouch,
}) => {
  const { server, account, routeTab } = await openBoard(page, CARDS);
  const second = await page.context().newPage();
  await stubEverything(second);
  await sameAccountIn(second, account);
  await routeTab(second);
  await second.goto("/b/k1");
  await expect(second.getByRole("heading", { level: 1 })).toHaveText("Films of two devices");
  await edit(page);
  await expect(word(second)).toHaveText("Update");

  // The first tab's Update is held at the server until the second one's is answered.
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  let first = true;
  server.before = async () => {
    if (!first) return false;
    first = false;
    await held;
    return false;
  };
  await page.bringToFront();
  await press(header(page), hasTouch);
  await expect(word(page)).toHaveText("Updating…");
  await second.bringToFront();
  await press(header(second), hasTouch);
  await expect(word(second)).toHaveText("Updated");
  expect(server.writes).toBe(1);
  // The board here looks published now; the button still says what it does.
  await page.bringToFront();
  await page.waitForTimeout(1000);
  await expect(word(page)).toHaveText("Updating…");
  release();
  await expect(word(page)).not.toHaveText("Updating…");
  await expect(word(page)).not.toHaveText("Publishing…");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(server.writes).toBe(1);
});

// Scenario 7: the answer is lost; the same press goes again and is not written twice.
test("sends the same press again after a lost answer, and the list takes it once", async ({
  page,
  hasTouch,
}) => {
  const { server, answer } = await openBoard(page, CARDS);
  let lost = false;
  server.before = async (route, sent) => {
    if (lost) return false;
    lost = true;
    answer(sent);
    await route.abort("connectionreset");
    return true;
  };
  await edit(page);
  await press(header(page), hasTouch);
  await expect(word(page)).toHaveText("Updated", { timeout: 15_000 });
  expect(server.posts).toHaveLength(2);
  expect(server.posts[1]).toEqual(server.posts[0]);
  expect(server.writes).toBe(1);
  expect(server.revision).toBe(4);
});

// Scenario 10: an Update waiting for staff.
test("updates a list under review the usual way, and compares with the version waiting", async ({
  page,
  hasTouch,
}) => {
  const { server } = await openBoard(page, CARDS);
  server.updateUnderReview = true;
  await edit(page);
  await press(header(page), hasTouch);
  await expect(word(page)).toHaveText("Updated");
  await expect(page.locator(".list-head__review")).toContainText(
    "Your update is waiting for a moderator.",
  );

  server.writeElsewhere(listBody("Films, from the phone", CARDS));
  await edit(page);
  await press(header(page), hasTouch);
  const window = page.getByRole("dialog", { name: "This list was changed somewhere else" });
  await expect(window.getByRole("region", { name: "Under review" })).toBeVisible();
});

// Scenario 11: a list of 2000 cards.
test("compares and replaces a list of 2000 cards", async ({ page, hasTouch }) => {
  test.slow();
  const many = Array.from({ length: 2000 }, (_, at) => ({ title: `Card ${at}`, tier: at % 3 }));
  // Drawing 2000 cards is one long task here: the dev server's React held a processor four
  // times slower for 7 to 11 s and one six times slower for 11 to 20 s (2.7 and 6.9 s as built,
  // 23.12), and the smokes' own machine is shared. This test is about the comparison, timed below.
  const { server } = await openBoard(page, many, {
    title: "Two thousand",
    openingMs: 30_000,
  });
  // The other device moved every fiftieth card one tier down.
  server.writeElsewhere(
    listBody(
      "Two thousand",
      many.map((card, at) => (at % 50 === 0 ? { ...card, tier: (card.tier + 1) % 3 } : card)),
    ),
  );
  await edit(page);
  const pressed = Date.now();
  await press(header(page), hasTouch);
  const window = page.getByRole("dialog", { name: "This list was changed somewhere else" });
  await expect(window).toBeVisible();
  const opened = Date.now() - pressed;
  await expect(window.getByText("Tiers changed")).toBeVisible();
  await expect(window.getByRole("button", { name: "Show all" }).first()).toBeVisible();
  await press(window.getByRole("button", { name: "Replace published version" }), hasTouch);
  await expect(word(page)).toHaveText("Updated", { timeout: 15_000 });
  expect(server.writes).toBe(1);
  expect(server.body.items).toHaveLength(2000);
  test.info().annotations.push({ type: "comparison opened (ms)", description: String(opened) });
  expect(opened).toBeLessThan(5_000);
});

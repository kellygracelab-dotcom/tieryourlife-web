import { expect, test, type Page } from "@playwright/test";
import { mockBackend } from "./fixtures";
import { signIn } from "./signedIn";

const LIST_ID = "a24";
const DRAFT = `tyl:draft:${LIST_ID}`;
const GAME = `play:list:${LIST_ID}`;

/** Somebody else's list begun on this device, a game saved over it; then Your lists. */
async function begin(page: Page) {
  await mockBackend(page);
  await page.addInitScript(
    ({ draft, game, id }) => {
      if (sessionStorage.getItem("begun") !== null) return;
      sessionStorage.setItem("begun", "1");
      const now = Date.now();
      localStorage.setItem(
        draft,
        JSON.stringify({
          listId: id,
          updatedAt: 1,
          itemCount: 10,
          title: "Every A24 film",
          picture: null,
          savedAt: now,
          rows: [[0, 1, 2]],
        }),
      );
      localStorage.setItem(
        game,
        JSON.stringify({
          version: 1,
          savedAt: now,
          game: {
            spec: { kind: "hill", count: 3, seed: 1, refine: false },
            ids: ["0", "1", "2"],
            history: [],
            startedAt: now,
            chosen: { kind: "all" },
          },
        }),
      );
    },
    { draft: DRAFT, game: GAME, id: LIST_ID },
  );
  await page.goto("/b");
  const block = page.getByRole("region", { name: "In progress" });
  await expect(block.getByRole("link", { name: "Resume game" })).toBeVisible();
  return block;
}

const stored = (page: Page) =>
  page.evaluate(
    ([draft, game]) => [localStorage.getItem(draft) !== null, localStorage.getItem(game) !== null],
    [DRAFT, GAME] as const,
  );

/** A finger on the row from its middle to `to` (a share of its width from its start), as a phone sends it. */
async function swipe(page: Page, browserName: string, share: number) {
  const row = page.locator("li[data-started]");
  const box = (await row.boundingBox())!;
  const y = box.y + box.height / 2;
  const from = box.x + box.width / 2;
  const to = box.x + box.width * share;
  if (browserName === "chromium") {
    // A real finger: the page's touch-action decides, as on a phone.
    const cdp = await page.context().newCDPSession(page);
    const touch = (type: "touchStart" | "touchMove" | "touchEnd", x?: number) =>
      cdp.send("Input.dispatchTouchEvent", {
        type,
        touchPoints: x === undefined ? [] : [{ x, y }],
      });
    await touch("touchStart", from);
    for (let i = 1; i <= 8; i++) await touch("touchMove", from + ((to - from) * i) / 8);
    await expect(row.locator(".started__under")).toContainText("Discard");
    await touch("touchEnd");
    return;
  }
  // WebKit here cannot hold a finger and move it; the pointer events a finger sends.
  await row.evaluate(
    (element, { from, to, y }) => {
      const send = (type: string, x: number) =>
        element.dispatchEvent(
          new PointerEvent(type, {
            bubbles: true,
            cancelable: true,
            clientX: x,
            clientY: y,
            pointerId: 7,
            pointerType: "touch",
            isPrimary: true,
          }),
        );
      send("pointerdown", from);
      for (let i = 1; i <= 8; i++) send("pointermove", from + ((to - from) * i) / 8);
      send("pointerup", to);
    },
    { from, to, y },
  );
}

test("Discard your version from the menu takes the list out of Continue; Undo brings it back with its game (#224)", async ({
  page,
  hasTouch,
}) => {
  const block = await begin(page);
  if (hasTouch) await page.getByRole("button", { name: "More for Every A24 film" }).tap();
  else await block.getByText("Every A24 film").click({ button: "right" });
  await page.getByRole("menuitem", { name: /Discard your version/ }).click();
  await expect(block).toHaveCount(0);
  expect(await stored(page)).toEqual([false, false]);
  await expect(page.locator(".snackbar")).toContainText("Your version discarded");
  await page.locator(".snackbar").getByRole("button", { name: "Undo" }).click();
  await expect(block.getByRole("link", { name: "Resume game" })).toBeVisible();
  expect(await stored(page)).toEqual([true, true]);
});

test("a begun list swipes aside on a touch screen: back before a third, away past it, with Undo (artboard 45)", async ({
  page,
  hasTouch,
  browserName,
}) => {
  test.skip(!hasTouch, "a finger's gesture; a mouse has the menu");
  const block = await begin(page);
  // A short swipe: the row comes back and nothing is lost.
  await swipe(page, browserName, 0.7);
  await expect(page.locator(".started__under")).toHaveCount(0);
  expect(await stored(page)).toEqual([true, true]);
  // Past a third, towards the start: away.
  await swipe(page, browserName, 0.05);
  await expect(block).toHaveCount(0);
  expect(await stored(page)).toEqual([false, false]);
  await expect(page.locator(".snackbar")).toContainText("Your version discarded");
  // A click: after a finger moved by CDP, Chromium makes no click of a later tap anywhere on the page.
  await page.locator(".snackbar").getByRole("button", { name: "Undo" }).click();
  await expect(block.getByRole("link", { name: "Resume game" })).toBeVisible();
  expect(await stored(page)).toEqual([true, true]);
  // Nothing was opened by the finger.
  await expect(page).toHaveURL(/\/b$/);
});

// Shared Continue (18.11.2026): signed in, a list begun on the phone is here,
// its game too; Discard takes it away on the account, Undo puts it back there.
test("a list begun on the phone continues here, and Discard and Undo reach the account", async ({
  page,
}) => {
  const now = Date.now();
  const account = await signIn(page, {
    started: new Map([
      [
        "got",
        {
          listId: "got",
          updatedAt: 5,
          changedAt: now - 60_000,
          listVersion: 7,
          itemCount: 45,
          tierCount: 5,
          title: "Game of Thrones characters",
          picture: null,
          pictures: [],
          category: "film_tv",
          rows: [[3, 7], [1], [], [12], []],
          placed: 4,
          play: {
            kind: "hill",
            count: 3,
            seed: 1,
            refine: false,
            ids: ["0", "2", "4"],
            history: [],
            round: 0,
            startedAt: now - 60_000,
          },
        },
      ],
    ]),
  });
  await page.goto("/b");
  const block = page.getByRole("region", { name: "In progress" });
  // Alone on a wide window it is one row, which has no room for the section (Designer, 27.12).
  const row = (page.viewportSize()?.width ?? 0) >= 720;
  await expect(
    block.getByText(row ? "4 of 45 placed" : "Film & TV · 4 of 45 placed", { exact: true }),
  ).toBeVisible();
  await expect(block.getByRole("link", { name: "Resume game" })).toBeVisible();
  await block.getByRole("button", { name: "More for Game of Thrones characters" }).click();
  await page.getByRole("menuitem", { name: /Discard your version/ }).click();
  await expect(block).toHaveCount(0);
  await expect.poll(() => account.started.get("got")?.removed).toBe("discard");
  const gone = account.started.get("got")!.updatedAt;
  await page.locator(".snackbar").getByRole("button", { name: "Undo" }).click();
  await expect(block.getByRole("link", { name: "Resume game" })).toBeVisible();
  await expect.poll(() => account.started.get("got")?.removed).toBeUndefined();
  expect(account.started.get("got")).toMatchObject({ placed: 4, play: { ids: ["0", "2", "4"] } });
  expect(Number(account.started.get("got")!.updatedAt)).toBeGreaterThan(Number(gone));
  expect(account.calls.filter((call) => call.includes("/boards/started/"))).toEqual([
    "DELETE /boards/started/got",
    "PUT /boards/started/got",
  ]);
});

// Side by side the rows keep one height, Continue level across them: a long
// name and its count stay on one line each, the whole in their title (artboard 46).
for (const width of [1351, 375]) {
  test(`rows of one height at ${width} px, whatever their names and games`, async ({ page }) => {
    test.skip(test.info().project.name !== "desktop", "a window's width, not a device");
    await page.setViewportSize({ width, height: 900 });
    await mockBackend(page);
    await page.addInitScript(() => {
      if (sessionStorage.getItem("begun") !== null) return;
      sessionStorage.setItem("begun", "1");
      const now = Date.now();
      const draft = (id: string, title: string, itemCount: number, placed: number, at: number) =>
        localStorage.setItem(
          `tyl:draft:${id}`,
          JSON.stringify({
            listId: id,
            updatedAt: 1,
            itemCount,
            title,
            picture: null,
            // Three pictures, as a list begun with its first cards: the text has what is left.
            pictures: [1, 2, 3].map((n) => `https://example.com/${id}-${n}.jpg`),
            category: "film_tv",
            savedAt: at,
            rows: [Array.from({ length: placed }, (_, i) => i)],
          }),
        );
      draft("sea", "Sea creatures", 40, 3, now);
      draft(
        "tv",
        "Best TV Series of All Time, from every decade and every country",
        117,
        7,
        now - 1,
      );
    });
    await page.goto("/b");
    const rows = page.locator("li[data-started]");
    await expect(rows).toHaveCount(2);
    const name = rows.nth(1).locator(".started__name");
    await expect(name).toHaveAttribute(
      "title",
      "Best TV Series of All Time, from every decade and every country",
    );
    // Each line one line high, however narrow.
    for (const line of [name, rows.nth(1).locator(".started__meta")]) {
      const lineHeight = await line.evaluate((el) => parseFloat(getComputedStyle(el).lineHeight));
      expect((await line.boundingBox())!.height).toBeLessThanOrEqual(lineHeight + 1);
    }
    // The count whole: short of room, only the section gives way.
    const meta = rows.nth(1).locator(".started__meta");
    await expect(meta).toHaveText("Film & TV · 7 of 117 placed");
    expect(await meta.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    if (width < 700) return;
    const [a, b] = [(await rows.nth(0).boundingBox())!, (await rows.nth(1).boundingBox())!];
    expect(a.y).toBe(b.y);
    expect(a.height).toBe(b.height);
    const go = page.getByRole("link", { name: /^Continue “/ });
    const [ga, gb] = [(await go.nth(0).boundingBox())!, (await go.nth(1).boundingBox())!];
    expect(ga.y).toBe(gb.y);
  });
}

// Codex review 22.12, 1, and the Designer's ruling: a list begun here on an
// older version of it is told over the board, View updated list the main
// action; the draft stays as it was, and Continue becomes Review changes.
test("a list changed since it was begun says so, keeps the draft, and Continue becomes Review changes", async ({
  page,
}) => {
  const draftKey = "tyl:draft:abc";
  // Every call this spec does not answer is refused here, as in CI.
  await page.addInitScript(() => localStorage.setItem("tyl:usageOff", "1"));
  await page.route(
    (url) => /\/(lists|boards)(\/|$)/.test(url.pathname) || /^\/api\//.test(url.pathname),
    (route) => {
      const request = route.request();
      if (["script", "stylesheet", "document", "font"].includes(request.resourceType()))
        return route.fallback();
      return route.fulfill({ status: 404, json: { error: "not in this spec", code: "NOT_FOUND" } });
    },
  );
  await mockBackend(page);
  await page.addInitScript((key) => {
    if (sessionStorage.getItem("begun") !== null) return;
    sessionStorage.setItem("begun", "1");
    // Placed on the list when it had two cards; it has three now.
    localStorage.setItem(
      key,
      JSON.stringify({
        listId: "abc",
        updatedAt: 1,
        itemCount: 2,
        title: "Every A24 film, ranked",
        picture: null,
        savedAt: Date.now(),
        rows: [[1], []],
      }),
    );
  }, draftKey);
  await page.goto("/b");
  const block = page.getByRole("region", { name: "In progress" });
  await expect(block.getByText("1 of 2 placed")).toBeVisible();
  const draft = await page.evaluate((key) => localStorage.getItem(key), draftKey);
  await block.getByRole("link", { name: "Continue “Every A24 film, ranked”" }).click();

  const notice = page.getByRole("region", { name: "This list has changed" });
  await expect(notice).toBeVisible();
  await expect(notice).toContainText(
    "You placed 1 of 2 cards. The author’s list now has 3, so we couldn’t apply your earlier placement.",
  );
  await expect(notice).toContainText("You’re viewing the author’s ranking.");
  const board = page.getByRole("region", { name: "Their ranking" });
  await expect(board).toBeVisible();
  // Both actions in sight and inside the window, the main one filled.
  const view = notice.getByRole("button", { name: "View updated list" });
  const back = notice.getByRole("link", { name: "Back to my lists" });
  await expect(view).toHaveClass(/btn--filled/);
  const width = page.viewportSize()!.width;
  for (const action of [view, back]) {
    const box = (await action.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
  }
  await view.click();
  await expect(notice).toHaveCount(0);
  await expect(board).toBeFocused();
  expect(await page.evaluate((key) => localStorage.getItem(key), draftKey)).toBe(draft);

  // Back in Your lists: no promise of the old arrangement, the draft still there.
  await page.goto("/b");
  const review = block.getByRole("link", { name: "Review changes to “Every A24 film, ranked”" });
  await expect(review).toBeVisible();
  await expect(block.getByRole("link", { name: /^Continue “/ })).toHaveCount(0);
  await review.click();
  await expect(notice).toBeVisible();
  await notice.getByRole("link", { name: "Back to my lists" }).click();
  await expect(page).toHaveURL(/\/b$/);
  await expect(review).toBeVisible();
  expect(await page.evaluate((key) => localStorage.getItem(key), draftKey)).toBe(draft);
});

// The Designer, 22.12: View updated list and Review changes wear Play's
// lavender in the dark theme; in the light one, the filled blue as before.
for (const scheme of ["light", "dark"] as const) {
  test(`the changed list's main buttons wear Play's colours, ${scheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await page.addInitScript(() => localStorage.setItem("tyl:usageOff", "1"));
    await page.route(
      (url) => /\/(lists|boards)(\/|$)/.test(url.pathname) || /^\/api\//.test(url.pathname),
      (route) => {
        const request = route.request();
        if (["script", "stylesheet", "document", "font"].includes(request.resourceType()))
          return route.fallback();
        return route.fulfill({
          status: 404,
          json: { error: "not in this spec", code: "NOT_FOUND" },
        });
      },
    );
    await mockBackend(page);
    await page.addInitScript(() => {
      localStorage.setItem(
        "tyl:draft:abc",
        JSON.stringify({
          listId: "abc",
          updatedAt: 1,
          itemCount: 2,
          title: "Every A24 film, ranked",
          picture: null,
          savedAt: Date.now(),
          rows: [[1], []],
        }),
      );
      localStorage.setItem(
        "tyl:started-changed:abc",
        JSON.stringify({ updatedAt: 1, itemCount: 2 }),
      );
    });
    const colours = (target: import("@playwright/test").Locator) =>
      target.evaluate((el) => {
        const style = getComputedStyle(el);
        return [style.backgroundColor, style.color];
      });
    await page.goto("/b");
    const review = page.getByRole("link", { name: "Review changes to “Every A24 film, ranked”" });
    await expect(review).toBeVisible();
    const reviewed = await colours(review);
    await review.click();
    const view = page.getByRole("button", { name: "View updated list" });
    await expect(view).toBeVisible();
    const play = page.getByRole("button", { name: "Play", exact: true });
    const played = await colours(play);
    expect(await colours(view)).toEqual(played);
    expect(reviewed).toEqual(played);
    // Light: the filled button's own blue and white, as before.
    if (scheme === "light") expect(played).toEqual(["rgb(74, 91, 170)", "rgb(255, 255, 255)"]);
    else expect(played[0]).toBe("rgb(186, 195, 255)");
    // Every other filled button keeps its own colours (Continue wears Play's: board-review.spec).
    const filled = await page.evaluate(() => {
      const probe = document.createElement("button");
      probe.className = "btn btn--filled";
      document.body.append(probe);
      const colour = getComputedStyle(probe).backgroundColor;
      probe.remove();
      return colour;
    });
    expect(filled).toBe(scheme === "light" ? "rgb(74, 91, 170)" : "rgb(228, 225, 233)");
  });
}

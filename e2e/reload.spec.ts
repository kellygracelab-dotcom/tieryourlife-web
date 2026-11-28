import { expect, test, type Page } from "@playwright/test";
import { list, mockBackend, nameNewList } from "./fixtures";
import { signIn } from "./signedIn";

/*
 * A reload goes from the board to the board. The browser keeps showing the
 * old page until the new one draws something, so a skeleton drawn first reads
 * as the board vanishing and coming back (Danylo, 15.11.2026). One's own board
 * is on this device, a published list is in the page's own HTML: neither has
 * anything to wait for.
 */

// Every frame from the first, as what it shows: the board, a skeleton, nothing yet.
const WATCH = () => {
  const seen: string[] = [];
  (window as unknown as { __seen: string[] }).__seen = seen;
  const look = () => {
    const board = document.querySelector(".tier, .board") !== null;
    const busy = document.querySelector("[aria-busy='true']") !== null;
    const now = board ? "board" : busy ? "skeleton" : "nothing";
    if (seen[seen.length - 1] !== now) seen.push(now);
  };
  new MutationObserver(look).observe(document, {
    subtree: true,
    childList: true,
    attributes: true,
  });
  const frame = () => {
    look();
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
};

async function reloadSeen(page: Page): Promise<string[]> {
  await page.addInitScript(WATCH);
  await page.reload();
  await expect(page.locator(".tier").first()).toBeVisible();
  // A late answer or the account arriving must not take it away either.
  await page.waitForTimeout(1500);
  return page.evaluate(() => (window as unknown as { __seen: string[] }).__seen);
}

async function ownBoard(page: Page) {
  await page.goto("/b/new");
  await nameNewList(page, "Reloaded board");
  await expect(page.locator(".tier").first()).toBeVisible();
  // At its own address, as a reload finds it.
  await page.goto(new URL(page.url()).pathname);
  await expect(page.locator(".tier").first()).toBeVisible();
}

// The page function's copy of the list, as production serves /l/.
async function servedWithList(page: Page) {
  await page.route(`**/l/${list.id}`, async (route) => {
    if (route.request().resourceType() !== "document") return route.fallback();
    const response = await route.fetch();
    const preload = JSON.stringify({ kind: "list", list }).replace(/</g, "\\u003c");
    const html = (await response.text()).replace(
      "</head>",
      `<script id="tyl-preload" type="application/json">${preload}</script></head>`,
    );
    await route.fulfill({ response, body: html });
  });
}

test.describe("a reload keeps the board", () => {
  test("one's own board, as a guest", async ({ page }) => {
    await mockBackend(page);
    await ownBoard(page);
    expect(await reloadSeen(page)).toEqual(["nothing", "board"]);
  });

  test("one's own board, signed in", async ({ page }) => {
    await signIn(page);
    await ownBoard(page);
    expect(await reloadSeen(page)).toEqual(["nothing", "board"]);
  });

  test("a published list, as a guest", async ({ page }) => {
    await mockBackend(page);
    await servedWithList(page);
    await page.goto(`/l/${list.id}`);
    await expect(page.locator(".tier").first()).toBeVisible();
    expect(await reloadSeen(page)).toEqual(["nothing", "board"]);
  });

  // Its address bar shows the list's public address, copied from there to the
  // Community (Danylo, 28.11.2026). Opened there, it is the board at once:
  // no Community view first, no move to /b/, on a reload as on a paste.
  test("one's own published board, at the list's public address", async ({ page }) => {
    const account = await signIn(page);
    // The account's own list, as /lists/mine names it: else the board lets the id go.
    account.published.set(list.id, { title: list.title, category: list.category });
    await servedWithList(page);
    await ownBoard(page);
    const uid = new URL(page.url()).pathname.split("/").pop()!;
    await page.evaluate(
      ({ key, id }) => {
        const board = JSON.parse(localStorage.getItem(key)!);
        localStorage.setItem(key, JSON.stringify({ ...board, publishedId: id }));
      },
      { key: `tyl:board@me:${uid}`, id: list.id },
    );
    await page.goto(`/b/${uid}`);
    await expect(page.getByRole("button", { name: "Edit list name" })).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/l/${list.id}$`));
    expect(await reloadSeen(page)).toEqual(["nothing", "board"]);
    await expect(page.getByRole("button", { name: "Edit list name" })).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/l/${list.id}$`));

    // The address pasted and opened: the board, and never the list's
    // own heading, the Community's view of it, in any frame.
    await page.goto("about:blank");
    const pasted = page;
    await pasted.addInitScript(() => {
      const titles: string[] = [];
      (window as unknown as { __titles: string[] }).__titles = titles;
      new MutationObserver(() => {
        const heading = document.querySelector("main h1")?.textContent ?? "";
        const editing = document.querySelector("[aria-label='Edit list name']") !== null;
        const now = editing ? "board" : heading === "" ? "nothing" : "list";
        if (titles[titles.length - 1] !== now) titles.push(now);
      }).observe(document, { subtree: true, childList: true, attributes: true });
    });
    await pasted.goto(`/l/${list.id}`);
    await expect(pasted.getByRole("button", { name: "Edit list name" })).toBeVisible();
    await pasted.waitForTimeout(1500);
    const seen = await pasted.evaluate(
      () => (window as unknown as { __titles: string[] }).__titles,
    );
    expect(seen).not.toContain("list");
    await expect(pasted).toHaveURL(new RegExp(`/l/${list.id}$`));
  });

  test("a published list, signed in", async ({ page }) => {
    await signIn(page);
    await servedWithList(page);
    await page.goto(`/l/${list.id}`);
    await expect(page.locator(".tier").first()).toBeVisible();
    expect(await reloadSeen(page)).toEqual(["nothing", "board"]);
  });
});

import { expect, test, type Locator, type Page } from "@playwright/test";
import { list, mockBackend } from "./fixtures";
import { shot } from "./signedIn";

/*
 * Codex's review of 22.12, as the Designer ruled it: the count's bar on a
 * long board (2), Your lists for a guest (3) and Add cards (6). Every answer
 * is a fixture.
 */

const BIG = "big";
const TIER_SIZES = [12, 140, 60, 40, 13];
const TOTAL = TIER_SIZES.reduce((sum, n) => sum + n, 0);

/** Somebody's list of 265 cards in five tiers, every one placed in the visitor's own version. */
async function openLongVersion(page: Page) {
  await mockBackend(page);
  await page.route("**/lists/sections", (r) => r.fulfill({ json: { sections: [] } }));
  const tiers = [
    { label: "S", caption: null, colorLight: "#b03a32", colorDark: "#f1948c" },
    { label: "B", caption: null, colorLight: "#f6e27a", colorDark: "#f6e27a" },
    { label: "C", caption: null, colorLight: "#3d8b5a", colorDark: "#86d0a0" },
    { label: "D", caption: null, colorLight: "#3a64b0", colorDark: "#9bb8f0" },
    { label: "F", caption: null, colorLight: "#6b4fa0", colorDark: "#c3a8f0" },
  ];
  const items: { title: string; imageUrl: string; tierIndex: number }[] = [];
  const rows: number[][] = [];
  TIER_SIZES.forEach((size, tier) => {
    rows.push([]);
    for (let n = 0; n < size; n++) {
      rows[tier]!.push(items.length);
      items.push({ title: `Film ${items.length + 1}`, imageUrl: "/favicon.svg", tierIndex: tier });
    }
  });
  const big = { ...list, id: BIG, title: "Movies I’ve watched", itemCount: TOTAL, tiers, items };
  await page.route(`**/lists/${BIG}`, (r) => r.fulfill({ json: big }));
  await page.route(`**/lists/${BIG}/**`, (r) => r.fulfill({ json: {} }));
  await page.addInitScript(
    ({ id, updatedAt, itemCount, rows }) => {
      if (sessionStorage.getItem("seeded") !== null) return;
      sessionStorage.setItem("seeded", "1");
      localStorage.setItem(
        `tyl:draft:${id}`,
        JSON.stringify({
          listId: id,
          updatedAt,
          itemCount,
          title: "Movies I’ve watched",
          picture: null,
          savedAt: Date.now(),
          rows,
        }),
      );
    },
    { id: BIG, updatedAt: big.updatedAt, itemCount: TOTAL, rows },
  );
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`/l/${BIG}`);
  await expect(page.locator(".ranking__bar")).toContainText(`${TOTAL} of ${TOTAL} placed`);
}

const top = (box: { y: number } | null) => Math.round(box?.y ?? Number.NaN);
const bottom = (box: { y: number; height: number } | null) =>
  Math.round((box?.y ?? Number.NaN) + (box?.height ?? 0));

/** The site bar's lower edge as the window shows it, 0 once it is up out of the way. */
const headerFoot = async (page: Page) =>
  Math.max(0, bottom(await page.locator("header.top").boundingBox()));

async function scrollTo(page: Page, y: number) {
  await page.evaluate((to) => window.scrollTo(0, to), y);
  // The bar and the count move in 200 ms; reduced motion here makes it at once.
  await page.waitForTimeout(250);
}

/** Down into B, the longest tier, till its letter is far above: from a little higher, so the page goes down. */
async function deepIntoB(page: Page) {
  const target = await page.evaluate(() => {
    const b = document
      .querySelector<HTMLElement>(".board > [data-drop='tier:1']")!
      .getBoundingClientRect();
    return Math.round(window.scrollY + b.top + b.height * 0.6);
  });
  await scrollTo(page, target - 300);
  await scrollTo(page, target);
  return target;
}

test.describe("the count on a long board (Codex review 22.12, 2)", () => {
  test("sticks at the site bar's lower edge, or the window's top when it is away", async ({
    page,
  }) => {
    await openLongVersion(page);
    const bar = page.locator(".ranking__bar");
    const narrow = await page.evaluate(() => window.innerWidth < 840);
    const deep = await deepIntoB(page);
    if (narrow) {
      // Down: the site bar is away, and the count is at the window's top, no gap above it.
      await expect.poll(() => headerFoot(page)).toBe(0);
      await expect.poll(async () => top(await bar.boundingBox())).toBe(0);
      // Up a little: the bar comes back, and the count stands right under it.
      await scrollTo(page, deep - 150);
      await expect.poll(() => headerFoot(page)).toBeGreaterThan(40);
      const foot = await headerFoot(page);
      await expect.poll(async () => top(await bar.boundingBox())).toBe(foot);
    } else {
      // A wide window keeps its bar: the count is in the list's sticky head under it.
      const head = page.locator(".list-head");
      expect(top(await head.boundingBox())).toBe(await headerFoot(page));
      await expect(bar.locator(".ranking__progress")).toBeInViewport();
    }
  });

  // A letter of the tier read came beside the count as the page scrolled, and
  // only flickered there (Danylo, 28.12).
  for (const width of [412, 1366])
    test(`says the count alone at ${width} px, with a tier's letter above the window, and the count keeps its place`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 844 });
      await openLongVersion(page);
      const progress = page.locator(".ranking__bar .ranking__progress");
      const whole = `${TOTAL} of ${TOTAL} placed`;
      // What the eye sees there, and where its first word begins in the bar.
      const read = () =>
        progress.evaluate((element) => {
          const seen = [...element.children].filter((child) => {
            const box = child.getBoundingClientRect();
            return box.width > 1 && box.height > 1;
          });
          const bar = element.closest(".ranking__bar")!.getBoundingClientRect();
          return {
            words: seen.map((child) => child.textContent),
            left: Math.round((seen[0]?.getBoundingClientRect().left ?? Number.NaN) - bar.left),
          };
        });
      const atTop = await read();
      expect(atTop.words).toHaveLength(1);
      await deepIntoB(page);
      const letter = page.locator(".board > [data-drop='tier:1'] .tier__label");
      expect(bottom(await letter.boundingBox())).toBeLessThan(0);
      await expect(progress).toBeInViewport();
      const deep = await read();
      expect(deep.words).toHaveLength(1);
      expect([whole, `${TOTAL}/${TOTAL}`]).toContain(deep.words[0]);
      expect(deep.left).toBe(atTop.left);
      await shot(page, `bar-count-${width}-${test.info().project.name}`);
    });

  test("offers + Add beside Undo in a window too low for the tray, and the page stays where it was after Add", async ({
    page,
    hasTouch,
  }) => {
    test.skip(
      hasTouch,
      "a phone's tray at the window's foot has its own Add: the bar never repeats it",
    );
    await page.setViewportSize({ width: 700, height: 400 });
    await openLongVersion(page);
    const bar = page.locator(".ranking__bar");
    const add = bar.getByRole("button", { name: "Add", exact: true });
    // Deep into the board the pool and its Add are far below.
    await deepIntoB(page);
    await expect(add).toBeVisible();
    // Undo keeps its place and its action.
    await expect(bar.getByRole("button", { name: "Undo" })).toBeVisible();
    const before = await page.evaluate(() => window.scrollY);
    await add.click();
    const sheet = page.getByRole("dialog", { name: "Add cards" });
    await expect(sheet).toBeVisible();
    await expect(sheet.getByRole("textbox", { name: "Add a card" })).toBeFocused();
    await sheet.getByRole("button", { name: /^Done/ }).click();
    await expect(sheet).toBeHidden();
    expect(await page.evaluate(() => window.scrollY)).toBe(before);
    await expect(add).toBeFocused();
    // At the foot the pool's own Add is in sight: the bar's goes.
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect(page.locator(".pool__add").first()).toBeInViewport();
    await expect(add).toHaveCount(0);
  });

  test("never repeats a phone's docked tray's Add", async ({ page, hasTouch }) => {
    test.skip(!hasTouch, "a phone");
    await openLongVersion(page);
    await deepIntoB(page);
    await expect(page.locator(".pool__add").first()).toBeInViewport();
    await expect(page.locator(".ranking__bar .ranking__add")).toHaveCount(0);
  });
});

/** Own lists and lists begun from Community, as this browser keeps them. */
async function seedLibrary(
  page: Page,
  { own, started, long = false }: { own: number; started: number; long?: boolean },
) {
  await mockBackend(page);
  await page.route("**/lists/sections", (r) => r.fulfill({ json: { sections: [] } }));
  await page.route("**/lists?**", (r) => r.fulfill({ json: { lists: [], nextCursor: null } }));
  await page.addInitScript(
    ({ own, started, long }) => {
      if (sessionStorage.getItem("seeded") !== null) return;
      sessionStorage.setItem("seeded", "1");
      const names = ["Pizza styles", "Untitled list", "Eurovision winners since 2000"];
      for (let n = 0; n < own; n++) {
        const uid = `own${n}`;
        localStorage.setItem(
          `tyl:board:${uid}`,
          JSON.stringify({
            uid,
            title: names[n] ?? `List ${n + 1}`,
            // The first and the third are copies of somebody's list in Community.
            ...(n === 0 || n === 2 ? { takenFrom: `L${n}`, authorName: "someone" } : {}),
            editedAt: 1_000 + n,
            tiers: [
              { uid: "s", label: "S", position: 0 },
              { uid: "p", label: "Pool", position: 1, isPool: true },
            ],
            items: [0, 1, 2].map((i) => ({
              uid: `c${i}`,
              title: `Card ${i}`,
              imageUrl: "/favicon.svg",
              tierUid: i === 0 ? "s" : "p",
              position: i,
              deletedAt: null,
            })),
          }),
        );
      }
      const titles = [
        long
          ? "Movies I’ve watched over the years: my tier list of every film, from the old to the new"
          : "Movies I’ve watched: my tier list",
        "Best TV series of all time",
        "Sea creatures",
      ];
      for (let n = 0; n < started; n++) {
        const id = `begun${n}`;
        localStorage.setItem(
          `tyl:draft:${id}`,
          JSON.stringify({
            listId: id,
            updatedAt: 1,
            itemCount: 229,
            title: titles[n],
            picture: null,
            pictures: [1, 2, 3].map(() => "/favicon.svg"),
            category: "film_tv",
            savedAt: Date.now() - n,
            rows: [[0]],
          }),
        );
      }
    },
    { own, started, long },
  );
  await page.goto("/b");
  await expect(page.getByRole("heading", { level: 1, name: "Your lists" })).toBeVisible();
}

const box = async (locator: Locator) => (await locator.boundingBox())!;

test.describe("Your lists for a guest (Codex review 22.12, 3)", () => {
  test("one list begun and three of one's own: In progress apart, where the lists live, From Community", async ({
    page,
  }) => {
    await seedLibrary(page, { own: 3, started: 1 });
    const progress = page.getByRole("region", { name: "In progress" });
    const row = progress.locator("li[data-started]");
    await expect(row).toHaveCount(1);
    const wide = (await page.evaluate(() => window.innerWidth)) >= 720;
    // Alone on a narrow window it has no room for its section (Designer, 27.12).
    await expect(row.locator(".started__meta")).toHaveText(
      wide ? "Film & TV · 1 of 229 placed" : "1 of 229 placed",
    );
    const go = row.getByRole("link", { name: /^Continue/ });
    const name = row.locator(".started__name");
    if (wide) {
      // A compact row of its own: the name and Continue side by side, the row the list's width.
      const [g, n, r] = [await box(go), await box(name), await box(row)];
      expect(Math.abs(g.y + g.height / 2 - (n.y + n.height / 2))).toBeLessThan(24);
      expect(r.width).toBeGreaterThan((await box(page.locator(".started"))).width - 2);
      // Its ⋮ at the row's end, shown under the pointer as a tile's.
      await row.hover();
      await expect(row.locator(".started__more")).toHaveCSS("opacity", "1");
    } else {
      // Narrow: Continue the card's width.
      const [g, r] = [await box(go), await box(row)];
      expect(g.width).toBeGreaterThan(r.width - 40);
    }
    // One's own lists under their own heading, the copies said to be from Community.
    await expect(page.getByRole("heading", { name: "Your lists", level: 2 })).toBeVisible();
    const tile = page.getByRole("link", { name: "Open Pizza styles" });
    await expect(tile.locator(".list-label")).toHaveText("From Community");
    await expect(
      page.getByRole("link", { name: "Open Untitled list" }).locator(".list-label"),
    ).toHaveCount(0);
    // Where they live, at the top, and the way to keep them everywhere.
    await expect(page.locator(".boards__count")).toHaveText("3 lists · Only in this browser");
    await expect(
      page.locator(".boards__head").getByRole("button", { name: "Sign in to sync across devices" }),
    ).toBeVisible();
    await expect(page.getByText(/appear here when you have more than six lists/)).toHaveCount(0);
    // The short warning at the foot, clear of the round button on a phone.
    const warning = page.locator(".boards__local-only");
    await expect(warning.locator("span:not(.ms)")).toHaveText(
      "Clearing this browser’s data removes local lists.",
    );
    const fab = page.locator(".fab");
    if (await fab.isVisible()) {
      await warning.scrollIntoViewIfNeeded();
      const [w, f] = [await box(warning.locator("span:not(.ms)")), await box(fab)];
      const apart = w.x + w.width <= f.x || w.y + w.height <= f.y || f.y + f.height <= w.y;
      expect(apart).toBe(true);
    }
    // The keyboard reaches Continue and opens the list from it.
    await go.focus();
    await expect(go).toBeFocused();
  });

  test("several begun lists keep the grid of cards, each with its bar", async ({ page }) => {
    await seedLibrary(page, { own: 1, started: 3, long: true });
    const rows = page.locator("li[data-started]");
    await expect(rows).toHaveCount(3);
    await expect(page.locator(".started")).not.toHaveClass(/started--one/);
    await expect(page.locator(".started__bar").first()).toBeVisible();
  });

  test("a long name of the one begun list takes two lines, not one cut short", async ({ page }) => {
    await seedLibrary(page, { own: 0, started: 1, long: true });
    const name = page.locator(".started__name");
    const line = await name.evaluate((element) => parseFloat(getComputedStyle(element).lineHeight));
    const height = (await box(name)).height;
    if ((await page.evaluate(() => window.innerWidth)) < 720)
      expect(height).toBeGreaterThan(line * 1.5);
    // No lists of one's own: no count, no warning, no sign-in line.
    await expect(page.locator(".boards__count")).toHaveCount(0);
    await expect(page.locator(".boards__local-only")).toHaveCount(0);
  });

  // The Designer, 22.12: Continue wears Play's lavender in the dark theme, as
  // Review changes does, the filled blue in the light one; sign-in reads as a link.
  for (const scheme of ["light", "dark"] as const) {
    test(`Continue wears Play's colours and sign-in the link's, ${scheme}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await seedLibrary(page, { own: 1, started: 1 });
      const go = page.locator("li[data-started]").getByRole("link", { name: /^Continue/ });
      const colours = await go.evaluate((element) => {
        const style = getComputedStyle(element);
        return [style.backgroundColor, style.color];
      });
      expect(colours).toEqual(
        scheme === "light"
          ? ["rgb(74, 91, 170)", "rgb(255, 255, 255)"]
          : [
              "rgb(186, 195, 255)",
              await go.evaluate(() => {
                const probe = document.createElement("span");
                probe.style.color = "var(--on-link)";
                document.body.append(probe);
                const colour = getComputedStyle(probe).color;
                probe.remove();
                return colour;
              }),
            ],
      );
      const signIn = page
        .locator(".boards__head")
        .getByRole("button", { name: "Sign in to sync across devices" });
      await expect(signIn).toHaveCSS(
        "color",
        scheme === "light" ? "rgb(74, 91, 170)" : "rgb(186, 195, 255)",
      );
    });
  }

  for (const own of [6, 7]) {
    test(`${own} lists: the tools ${own > 6 ? "come" : "wait"}, and no line about them`, async ({
      page,
    }) => {
      await seedLibrary(page, { own, started: 0 });
      await expect(page.getByRole("searchbox", { name: "Search your lists" })).toHaveCount(
        own > 6 ? 1 : 0,
      );
      await expect(page.getByText(/appear here when you have more than six lists/)).toHaveCount(0);
      // Nothing begun: no In progress, and the lists without a heading of their own.
      await expect(page.getByRole("region", { name: "In progress" })).toHaveCount(0);
    });
  }
});

/** One's own board with three cards waiting, the pool docked under it on a wide window. */
async function openOwnBoard(page: Page) {
  await mockBackend(page);
  await page.route("**/lists/sections", (r) => r.fulfill({ json: { sections: [] } }));
  await page.addInitScript(() => {
    if (sessionStorage.getItem("seeded") !== null) return;
    sessionStorage.setItem("seeded", "1");
    localStorage.setItem(
      "tyl:pool-dock",
      JSON.stringify({ narrow: { dock: "under" }, wide: { dock: "under" } }),
    );
    localStorage.setItem(
      "tyl:board:mine",
      JSON.stringify({
        uid: "mine",
        title: "Energy drinks",
        category: "food",
        tiers: [
          { uid: "s", label: "S", position: 0 },
          { uid: "c", label: "C", position: 1 },
          { uid: "p", label: "Pool", position: 2, isPool: true },
        ],
        items: [0, 1, 2].map((i) => ({
          uid: `c${i}`,
          title: `Can ${i}`,
          imageUrl: "/favicon.svg",
          tierUid: i === 0 ? "c" : "p",
          position: i,
          deletedAt: null,
        })),
      }),
    );
  });
  await page.goto("/b/mine");
  await expect(page.getByRole("heading", { name: "Energy drinks" })).toBeVisible();
}

test.describe("Add cards (Codex review 22.12, 6)", () => {
  test("a phone's sheet: the name first, the link in the same field, two rows; icons once typing", async ({
    page,
    hasTouch,
  }) => {
    test.skip(!hasTouch, "the sheet of a narrow window");
    await openOwnBoard(page);
    const open = page.locator(".pool__add").first();
    await open.click();
    const sheet = page.getByRole("dialog", { name: "Add cards" });
    const field = sheet.getByRole("textbox", { name: "Add a card" });
    await expect(field).toBeFocused();
    await expect(field).toHaveAttribute("placeholder", "Search or type a name");
    await expect(sheet.getByText("You can also paste an image link here.")).toBeVisible();
    const upload = sheet.getByRole("button", { name: "Upload images" });
    const paste = sheet.getByRole("button", { name: "Paste a list of names" });
    await expect(upload).toContainText("Choose one or more files");
    await expect(paste).toContainText("One name per line");
    // Whole rows: each nearly the sheet's width.
    const width = (await box(sheet)).width;
    expect((await box(upload)).width).toBeGreaterThan(width - 48);
    await expect(sheet.getByText(/without a picture|text only/i)).toHaveCount(0);
    // The line between the rows runs from the words to the row's end, past the arrow.
    const line = await paste.evaluate((element) => {
      const before = getComputedStyle(element, "::before");
      return [before.insetInlineEnd, before.borderTopWidth];
    });
    expect(line).toEqual(["0px", "1px"]);

    // Typing frees the room for the answers: the two ways are icons beside the field.
    await field.fill("Monster");
    await expect(sheet.getByText("You can also paste an image link here.")).toBeHidden();
    expect((await box(upload)).width).toBeLessThan(60);
    const f = await box(field);
    expect(Math.abs((await box(upload)).y - f.y)).toBeLessThan(f.height);
    // The name alone has its own row, over the answers.
    await expect(sheet.getByRole("button", { name: "Add “Monster” as text" })).toBeVisible();

    // Escape empties the field, a second closes the sheet, and the focus goes back to Add.
    await field.press("Escape");
    await expect(field).toHaveValue("");
    await expect(upload).toContainText("Choose one or more files");
    await field.press("Escape");
    await expect(sheet).toBeHidden();
    await expect(open).toBeFocused();
    // Done closes it too.
    await open.click();
    await sheet.getByRole("button", { name: /^Done/ }).click();
    await expect(sheet).toBeHidden();
    await expect(open).toBeFocused();
  });

  test("a wide dock names Upload images and Paste a list of names beside the field, without the repeated line", async ({
    page,
    hasTouch,
  }) => {
    test.skip(hasTouch, "a computer's dock");
    await page.setViewportSize({ width: 1280, height: 800 });
    await openOwnBoard(page);
    const tools = page.locator(".pool .pool__tools");
    const upload = tools.getByRole("button", { name: "Upload images" });
    const paste = tools.getByRole("button", { name: "Paste a list of names" });
    await expect(upload).toHaveText(/Upload images/);
    await expect(upload.locator("span:not(.ms)")).toBeVisible();
    await expect(paste.locator("span:not(.ms)")).toBeVisible();
    const field = tools.locator(".editor__field");
    expect(Math.abs((await box(upload)).y - (await box(field)).y)).toBeLessThan(12);
    // Narrower, the dock has no room: icons, their names in the tooltip.
    await page.setViewportSize({ width: 960, height: 800 });
    await expect
      .poll(async () => (await box(upload.locator("span:not(.ms)"))).width)
      .toBeLessThan(2);
    await expect(tools.locator(".cards__upload")).toHaveAttribute("title", "Upload images");
  });
});

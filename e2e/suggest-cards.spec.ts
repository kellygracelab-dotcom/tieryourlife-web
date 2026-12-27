import { expect, test, type Locator, type Page } from "@playwright/test";
import { gate, openPoolSearch } from "./fixtures";
import { OFFERED, POPULAR, popularBackend, popularList } from "./suggestedLists";

/*
 * The first list is not empty (UX review of 23.12, item 6): a list begun at
 * "Start with" with Films, Games or Books offers twelve popular cards in the
 * pool, until the person goes on by themselves.
 */

const row = (page: Page) => page.getByRole("list", { name: /^Popular / });
const offered = (page: Page, name: string) =>
  page.getByRole("button", { name: `Add ${name}`, exact: true });
/** The person's own card of that name in the pool. */
const inPool = (page: Page, name: string) =>
  page.locator(".pool").getByRole("button", { name, exact: true });
/**
 * A chosen card is one of the board: a computer shows it in the pool too, a
 * phone in the row alone, with its check (Designer, 23.12).
 */
async function expectChosen(page: Page, name: string, phone: boolean) {
  await expect(offered(page, name)).toHaveAttribute("aria-pressed", "true");
  await expect(inPool(page, name)).toHaveCount(phone ? 0 : 1);
}
const oneByOne = (page: Page) => page.locator(".pool .one-toggle");
const waiting = (page: Page) => page.locator(".suggested--waiting");
/** A new list with no card as it is without the row: the phone's first cards, the wider pool's own head. */
const emptyAsEver = (page: Page) => page.locator(".first-cards, .pool__head--empty");
const pool = (page: Page) => page.locator(".pool");
const height = async (of: Locator) => (await of.boundingBox())!.height;

async function start(page: Page, chip: string) {
  await page.goto("/b");
  await page.getByRole("link", { name: chip, exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: chip })).toBeVisible();
}

async function press(of: Locator, touch: boolean) {
  await of.scrollIntoViewIfNeeded();
  if (touch) await of.tap();
  else await of.click();
}

/** A card added the person's own way, by its name; on a phone in the sheet, closed after. */
async function addOwn(page: Page, name: string) {
  const field = await openPoolSearch(page);
  await field.fill(name);
  await field.press("Enter");
  const done = page.locator(".add-sheet__done");
  if (await done.isVisible()) await done.click();
  await expect(inPool(page, name)).toBeVisible();
}

/** Everything this browser holds of the person's lists: all but the kept answer itself. */
const heldHere = (page: Page) =>
  page.evaluate(() =>
    Object.entries(localStorage)
      .filter(([key]) => !key.startsWith("tyl:starter:"))
      .map(([key, value]) => key + value)
      .join("\n"),
  );

test("Films offers twelve popular cards in the pool, read as the site's own and counted by nobody", async ({
  page,
  hasTouch,
}) => {
  const popular = await popularBackend(page);
  await start(page, "Films");
  await expect(row(page)).toHaveAccessibleName(
    hasTouch ? "Popular films · tap to add" : "Popular films · click to add",
  );
  await expect(page.getByText(/^Popular films\s· /)).toBeVisible();
  const names = await row(page)
    .getByRole("button")
    .evaluateAll((all) => all.map((one) => one.getAttribute("aria-label")));
  expect(names).toEqual(OFFERED.map((name) => `Add ${name}`));
  await expect(row(page).locator("[aria-pressed='true']")).toHaveCount(0);

  // The one thing to do: no block of first cards over the board, no tip, no words of an empty pool.
  await expect(page.locator(".first-cards, .tip, .pool__empty")).toHaveCount(0);
  await expect(page.locator(".pool__title")).toHaveText(/^(Cards left · 0|0 cards left)$/);

  expect(popular.reads).toHaveLength(1);
  const [read] = popular.reads;
  expect(new URL(read!.url()).pathname).toMatch(new RegExp(`/lists/${POPULAR.Films.id}$`));
  expect(new URL(read!.url()).search).toBe("");
  expect(await read!.headerValue("X-TYL-Service")).toBe("starter");

  // Chosen, it is a card of the person's: its name and picture, no other card's and no list's.
  await press(offered(page, "Heat"), hasTouch);
  await expectChosen(page, "Heat", hasTouch);
  const held = await heldHere(page);
  expect(held).toContain("https://pictures.example.test/Heat.svg");
  expect(held).toContain("https://commons.example.test/3");
  expect(held).not.toContain("Jaws");
  expect(held).not.toContain(POPULAR.Films.id);

  // The site's own figures go as the page is hidden: the list is in none of them.
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect.poll(() => popular.stats.length).toBeGreaterThan(0);
  expect(popular.stats.join()).not.toContain(POPULAR.Films.id);
  expect(popular.counted).toEqual([]);
});

test("Games and Books offer their own; Albums, Restaurants and any other new list offer nothing", async ({
  page,
}) => {
  const popular = await popularBackend(page);
  for (const [chip, title] of [
    ["Games", /^Popular games · /],
    ["Books", /^Popular books · /],
  ] as const) {
    await start(page, chip);
    await expect(row(page)).toHaveAccessibleName(title);
    expect(popular.reads.at(-1)!.url()).toContain(POPULAR[chip].id);
  }
  const asked = popular.reads.length;
  for (const chip of ["Albums", "Restaurants"]) {
    await start(page, chip);
    await expect(emptyAsEver(page)).toBeVisible();
    await expect(page.locator(".suggested")).toHaveCount(0);
  }
  // The same name and section from elsewhere, a search that found nothing.
  await page.goto("/b/new?title=Films&category=film_tv");
  await expect(page.getByRole("heading", { level: 1, name: "Films" })).toBeVisible();
  await expect(emptyAsEver(page)).toBeVisible();
  await expect(page.locator(".suggested")).toHaveCount(0);
  expect(popular.reads).toHaveLength(asked);
});

test("a press adds a card and the next takes it off; the others and the pool stay where they are", async ({
  page,
  hasTouch,
}) => {
  await popularBackend(page);
  await start(page, "Films");
  await expect(row(page)).toBeVisible();
  const places = () =>
    row(page)
      .getByRole("button")
      .evaluateAll((all) => all.map((one) => Math.round(one.getBoundingClientRect().x)));
  const before = await places();
  const tall = await height(pool(page));

  await press(offered(page, "Alien"), hasTouch);
  await press(offered(page, "Casablanca"), hasTouch);
  await expect(page.locator(".pool__title")).toHaveText(/^(Cards left · 2|2 cards left)$/);
  await expect(row(page).locator("[aria-pressed='true']")).toHaveCount(2);
  await expectChosen(page, "Alien", hasTouch);
  await expectChosen(page, "Casablanca", hasTouch);
  expect(await places()).toEqual(before);
  expect(await height(pool(page))).toBeCloseTo(tall, 0);
  await expect(page.getByText("0 of 2 placed")).toBeVisible();

  await press(offered(page, "Alien"), hasTouch);
  await expect(offered(page, "Alien")).toHaveAttribute("aria-pressed", "false");
  await expect(inPool(page, "Alien")).toHaveCount(0);
  await expectChosen(page, "Casablanca", hasTouch);
  await expect(page.locator(".snackbar")).toHaveCount(0);
  expect(await places()).toEqual(before);

  // A list with anything on it, opened again, is an ordinary list with its card.
  await page.reload();
  await expect(inPool(page, "Casablanca")).toBeVisible();
  await expect(page.locator(".suggested")).toHaveCount(0);
  expect(await height(pool(page))).toBeCloseTo(tall, 0);
});

test("a list left untouched offers them again on a reload, from this device's copy", async ({
  page,
}) => {
  const popular = await popularBackend(page);
  await start(page, "Films");
  await expect(row(page)).toBeVisible();
  await page.reload();
  await expect(row(page)).toBeVisible();
  // Another list of the kind the same day: nothing is asked either.
  await start(page, "Films");
  await expect(row(page)).toBeVisible();
  expect(popular.reads).toHaveLength(1);

  // A day later it is asked for, and a list gone by then takes the copy with it.
  const key = `tyl:starter:${POPULAR.Films.id}`;
  await page.evaluate((at) => {
    const kept = JSON.parse(localStorage.getItem(at)!) as { at: number };
    localStorage.setItem(at, JSON.stringify({ ...kept, at: kept.at - 25 * 60 * 60 * 1000 }));
  }, key);
  await page.route(`**/lists/${POPULAR.Films.id}`, (route) =>
    route.fulfill({ status: 404, json: { error: "not found" } }),
  );
  await start(page, "Films");
  await expect(emptyAsEver(page)).toBeVisible();
  await expect(page.locator(".suggested")).toHaveCount(0);
  expect(await page.evaluate((at) => localStorage.getItem(at), key)).toBeNull();
});

test("no answer, an error or an empty one: a new list as it always was, without a word", async ({
  page,
}) => {
  let answer = 0;
  await popularBackend(page, async (route) => {
    answer += 1;
    if (answer === 1) await route.abort();
    else if (answer === 2) await route.fulfill({ status: 500, body: "" });
    else await route.fulfill({ json: { id: "x", title: "x", tiers: [], items: [] } });
  });
  for (let time = 1; time <= 3; time++) {
    await start(page, "Films");
    await expect(emptyAsEver(page)).toBeVisible();
    await expect(page.locator(".suggested, .snackbar, .pool [role='alert']")).toHaveCount(0);
    expect(answer).toBe(time);
  }
});

test("a slow answer finds its place kept, and is not shown once the person has gone on", async ({
  page,
}) => {
  let held = gate();
  await popularBackend(page, async (route, id, category) => {
    await held.promise;
    await route.fulfill({ json: popularList(id, category) });
  });
  await start(page, "Films");
  await expect(waiting(page)).toHaveCount(1);
  // Nothing says it is coming, and nothing else asks for the first card in the meantime.
  await expect(page.getByText(/^Popular/)).toHaveCount(0);
  await expect(page.locator(".first-cards, .pool [role='progressbar']")).toHaveCount(0);
  const tall = await height(pool(page));
  held.resolve();
  await expect(row(page)).toBeVisible();
  // Beside the board the pool has no height of its own to keep: these windows have a tray or a dock.
  expect(await height(pool(page))).toBeCloseTo(tall, 0);

  await page.evaluate(() => localStorage.clear());
  held = gate();
  await start(page, "Films");
  await expect(waiting(page)).toHaveCount(1);
  await addOwn(page, "My film");
  await expect(waiting(page)).toHaveCount(0);
  const came = page.waitForResponse((answer) => answer.url().includes(POPULAR.Films.id));
  held.resolve();
  await came;
  await page.waitForTimeout(300);
  await expect(page.locator(".suggested")).toHaveCount(0);
  await expect(inPool(page, "My film")).toBeVisible();
});

test("the row goes for good with a card of the person's own, and the chosen ones stay", async ({
  page,
  hasTouch,
}) => {
  await popularBackend(page);
  await start(page, "Films");
  await press(offered(page, "Heat"), hasTouch);
  const tall = await height(pool(page));
  await addOwn(page, "My film");
  await expect(page.locator(".suggested")).toHaveCount(0);
  await expect(inPool(page, "Heat")).toHaveCount(1);
  expect(await height(pool(page))).toBeCloseTo(tall, 0);
});

test("a chosen card is picked in the pool and put in a tier with a press; the row goes", async ({
  page,
  hasTouch,
}) => {
  test.skip(hasTouch, "on a phone a chosen card is in the row alone, where a press takes it off");
  await popularBackend(page);
  await start(page, "Films");
  await press(offered(page, "Heat"), hasTouch);
  // Picked, the pool's line says where it goes; only offered, a card is not picked.
  await press(inPool(page, "Heat"), hasTouch);
  const tier = page.locator('.tier[data-drop="tier:0"]');
  await press(tier.locator(".tier__items"), hasTouch);
  await expect(tier.getByRole("button", { name: "Heat", exact: true })).toBeVisible();
  await expect(page.locator(".suggested")).toHaveCount(0);
});

test("a chosen card is carried to a tier from the row; the row goes, and Undo does not bring it back", async ({
  page,
  hasTouch,
  browserName,
}) => {
  test.skip(hasTouch && browserName !== "chromium", "This driver cannot hold a real touch.");
  await popularBackend(page);
  await start(page, "Films");
  await press(offered(page, "The Godfather"), hasTouch);
  await press(offered(page, "Heat"), hasTouch);
  const tier = page.locator('.tier[data-drop="tier:0"]');
  const middle = async (of: Locator) => {
    const box = (await of.boundingBox())!;
    return { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) };
  };
  const cdp = hasTouch ? await page.context().newCDPSession(page) : null;
  const carry = async (of: Locator, over: Locator) => {
    const from = await middle(of);
    const to = await middle(over);
    if (cdp === null) {
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      await page.mouse.move(from.x, from.y - 12, { steps: 3 });
      await page.mouse.move(to.x, to.y, { steps: 8 });
      await page.mouse.up();
      return;
    }
    const touch = (type: "touchStart" | "touchMove" | "touchEnd", at?: { x: number; y: number }) =>
      cdp.send("Input.dispatchTouchEvent", { type, touchPoints: at === undefined ? [] : [at] });
    await touch("touchStart", from);
    await page.waitForTimeout(700);
    for (let step = 1; step <= 8; step++) {
      await touch("touchMove", {
        x: Math.round(from.x + ((to.x - from.x) * step) / 8),
        y: Math.round(from.y + ((to.y - from.y) * step) / 8),
      });
    }
    await touch("touchEnd");
  };

  // A card only offered cannot be carried.
  await carry(offered(page, "Alien"), tier);
  await expect(tier.getByRole("button", { name: "Alien", exact: true })).toHaveCount(0);
  await expect(row(page)).toBeVisible();

  // Let go over the pool, a chosen one is where it was: in the row, and the list has no step to undo.
  if (hasTouch) {
    await carry(offered(page, "Heat"), page.locator(".pool__title"));
    await expectChosen(page, "Heat", hasTouch);
    await expect(page.getByRole("button", { name: "Undo", exact: true })).toBeDisabled();
  }

  await carry(offered(page, "Heat"), tier);
  await expect(tier.getByRole("button", { name: "Heat", exact: true })).toBeVisible();
  await expect(page.locator(".suggested")).toHaveCount(0);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(inPool(page, "Heat")).toBeVisible();
  await expect(inPool(page, "The Godfather")).toBeVisible();
  await expect(page.locator(".suggested")).toHaveCount(0);
});

test("on a phone One by one comes with the first card chosen, and starts the placing", async ({
  page,
  hasTouch,
}) => {
  await popularBackend(page);
  await start(page, "Films");
  await expect(row(page)).toBeVisible();
  await expect(oneByOne(page)).toHaveCount(0);
  const tall = await height(pool(page));
  const add = async () => (await page.locator(".pool__add").boundingBox())!.x;
  const addAt = hasTouch ? await add() : 0;
  await press(offered(page, "Heat"), hasTouch);
  if (!hasTouch) {
    // A computer's switch waits for the row to go, as before.
    await expect(offered(page, "Heat")).toHaveAttribute("aria-pressed", "true");
    await expect(oneByOne(page)).toHaveCount(0);
    return;
  }
  await expect(oneByOne(page)).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator(".pool__expand")).toHaveCount(0);
  expect(await height(pool(page))).toBe(tall);
  // + Add stays under the finger, a digit's width aside: the switch does not come where it was.
  expect(Math.abs((await add()) - addAt)).toBeLessThan(4);
  // Gone with the last check, and back.
  await press(offered(page, "Heat"), hasTouch);
  await expect(oneByOne(page)).toHaveCount(0);
  expect(await height(pool(page))).toBe(tall);
  await press(offered(page, "Heat"), hasTouch);
  await press(offered(page, "Alien"), hasTouch);

  await press(oneByOne(page), hasTouch);
  await expect(page.locator(".suggested")).toHaveCount(0);
  await expect(oneByOne(page)).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".one__name")).toHaveText(/^(Alien|Heat)$/);
  // Every card at once again: the chosen ones are ordinary cards, and the row stays away.
  await press(oneByOne(page), hasTouch);
  await expect(inPool(page, "Alien")).toHaveCount(1);
  await expect(inPool(page, "Heat")).toHaveCount(1);
  await expect(page.locator(".suggested")).toHaveCount(0);
});

test("a device that keeps One by one is offered the cards first", async ({ page, hasTouch }) => {
  await popularBackend(page);
  await page.addInitScript(() => localStorage.setItem("tyl.board.oneByOne", "1"));
  await start(page, "Films");
  await expect(row(page)).toBeVisible();
  await expect(oneByOne(page)).toHaveCount(0);
  await press(offered(page, "Heat"), hasTouch);
  await expect(row(page)).toBeVisible();
  if (hasTouch) await expect(oneByOne(page)).toHaveAttribute("aria-pressed", "false");
  // Gone on by themselves, they have the pool as they keep it.
  const field = await openPoolSearch(page);
  await field.fill("My film");
  await field.press("Enter");
  const done = page.locator(".add-sheet__done");
  if (await done.isVisible()) await done.click();
  await expect(page.locator(".one__name")).toBeVisible();
  await expect(oneByOne(page)).toHaveAttribute("aria-pressed", "true");
});

test("the tray's head holds its count, Add and One by one in every language at 320", async ({
  page,
  hasTouch,
}) => {
  test.skip(!hasTouch, "the phone's tray");
  test.slow();
  await page.setViewportSize({ width: 320, height: 640 });
  await popularBackend(page);
  await page.goto("/b");
  // Drawn first: WebKit is still arriving when goto returns, and would drop the next address.
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  for (const locale of ["en", "ru", "uk", "de", "es", "fr", "ja", "pl", "pt-BR", "tr", "ar"]) {
    await page.evaluate((to) => localStorage.setItem("tyl:locale", to), locale);
    // Your lists has one by now, and no Start with: the address it leads to.
    await page.goto("/b/new?title=Films&category=film_tv&start=1");
    await expect(page.locator(".suggested__card")).toHaveCount(12);
    const tall = await height(pool(page));
    // The longest count there is: all twelve.
    for (const card of await page.locator(".suggested__card").all()) await press(card, hasTouch);
    await expect(page.locator(".suggested__card[aria-pressed='true']")).toHaveCount(12);
    expect(await height(pool(page)), locale).toBe(tall);
    const fits = await page.evaluate(() => {
      const tray = document.querySelector(".pool")!.getBoundingClientRect();
      const parts = [".pool__title", ".pool__add", ".one-toggle"].map((part) => {
        const element = document.querySelector<HTMLElement>(`.pool ${part}`)!;
        const { left, right, top, bottom, height } = element.getBoundingClientRect();
        return { part, left, right, middle: (top + bottom) / 2, height, element };
      });
      parts.sort((a, b) => a.left - b.left);
      return {
        cut: parts.flatMap(({ part, element, height }) =>
          (part !== ".one-toggle" && element.scrollWidth > element.clientWidth) || height > 40
            ? [part]
            : [],
        ),
        inside: parts[0]!.left >= tray.left + 14 && parts[2]!.right <= tray.right - 14,
        apart: Math.min(parts[1]!.left - parts[0]!.right, parts[2]!.left - parts[1]!.right) >= 6,
        oneLine: parts.every(({ middle }) => Math.abs(middle - parts[0]!.middle) < 10),
        sideways: document.documentElement.scrollWidth <= window.innerWidth,
      };
    });
    expect(fits, locale).toEqual({
      cut: [],
      inside: true,
      apart: true,
      oneLine: true,
      sideways: true,
    });
  }
});

test("Play has the chosen cards alone, and the row is gone after it", async ({
  page,
  hasTouch,
}) => {
  await popularBackend(page);
  await start(page, "Films");
  for (const name of ["Alien", "Heat", "Jaws"]) await press(offered(page, name), hasTouch);
  await page.locator(".play-button").click();
  const dialog = page.getByRole("dialog").first();
  await expect(dialog).toBeVisible();
  await expect(dialog).not.toContainText("Vertigo");
  await expect(page.locator(".suggested")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator(".suggested")).toHaveCount(0);
  for (const name of ["Alien", "Heat", "Jaws"]) await expect(inPool(page, name)).toHaveCount(1);
});

test("the keyboard goes from the field to the row; the pool's keys pass the offered cards by", async ({
  page,
  hasTouch,
  browserName,
}) => {
  test.skip(hasTouch, "the keys are a computer's");
  await popularBackend(page);
  await start(page, "Films");
  await expect(row(page)).toBeVisible();
  // The cursor waits in the field, as on any new list.
  await expect(page.getByRole("textbox", { name: "Add a card" })).toBeFocused();
  // Safari's Tab goes to buttons only with Option.
  const tab = browserName === "webkit" ? "Alt+Tab" : "Tab";
  const first = offered(page, "Alien");
  for (let step = 0; step < 8; step++) {
    if (await first.evaluate((button) => button === document.activeElement)) break;
    await page.keyboard.press(tab);
  }
  await expect(first).toBeFocused();
  expect(
    await first.evaluate((button) => {
      const style = getComputedStyle(button);
      return [style.outlineStyle, style.outlineWidth];
    }),
  ).toEqual(["solid", "2px"]);
  // A tier's number, the menu's key: nothing for a card that is only offered.
  await page.keyboard.press("1");
  // The site leaves the menu's key to the browser, whose own menu would then take
  // the Space below for itself, now and then: it is heard of here, and not opened.
  await page.evaluate(() => {
    const asked: boolean[] = [];
    Object.assign(window, { __menus: asked });
    window.addEventListener("contextmenu", (event) => {
      asked.push(event.defaultPrevented);
      event.preventDefault();
    });
  });
  await page.keyboard.press("Shift+F10");
  // Safari has no such key.
  expect(await page.evaluate(() => (window as unknown as { __menus: boolean[] }).__menus)).toEqual(
    browserName === "webkit" ? [] : [false],
  );
  await expect(page.locator(".tier__items [data-item]")).toHaveCount(0);
  await expect(page.getByRole("menu")).toHaveCount(0);
  await expect(first).toHaveAttribute("aria-pressed", "false");

  await page.keyboard.press("Space");
  await expect(first).toHaveAttribute("aria-pressed", "true");
  await expect(first).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(first).toHaveAttribute("aria-pressed", "false");
  await page.keyboard.press("Enter");
  await expect(first).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press(tab);
  await expect(offered(page, "The Godfather")).toBeFocused();
  // The chosen card is the pool's: picked there, its number places it.
  await inPool(page, "Alien").focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("2");
  await expect(page.locator('.tier[data-drop="tier:1"] [data-item]')).toHaveCount(1);
  await expect(page.locator(".suggested")).toHaveCount(0);
});

test.describe("in Russian", () => {
  test("the cards are named in the reader's language, and added by that name", async ({
    page,
    hasTouch,
  }) => {
    await page.addInitScript(() => localStorage.setItem("tyl:locale", "ru"));
    await popularBackend(page);
    await page.goto("/b");
    await page.locator('a[href*="category=film_tv"]').click();
    const alien = page.locator(".suggested__card").first();
    await expect(alien).toHaveAccessibleName("Добавить «Чужой»");
    // One the list has no Russian name for keeps its own.
    await expect(page.locator(".suggested__card").nth(3)).toHaveAccessibleName("Добавить «Heat»");
    await press(alien, hasTouch);
    await expect(alien).toHaveAttribute("aria-pressed", "true");
    if (hasTouch) {
      // One by one ends the row; off again, the chosen card is an ordinary one.
      await press(oneByOne(page), hasTouch);
      await press(oneByOne(page), hasTouch);
    }
    await expect(inPool(page, "Чужой")).toHaveCount(1);
  });
});

test.describe("a newcomer", () => {
  // A browser that has never been here: the tips the other smokes keep away.
  test.use({ storageState: { cookies: [], origins: [] } });

  test("is told one thing at a time: the tips wait for the row to go", async ({
    page,
    hasTouch,
  }) => {
    await popularBackend(page);
    await start(page, "Films");
    await press(offered(page, "Heat"), hasTouch);
    // Longer than a tip takes to come.
    await page.waitForTimeout(1500);
    await expect(page.locator(".tip")).toHaveCount(0);
    await addOwn(page, "My film");
    await expect(page.locator(".tip")).toContainText("Start here:", { timeout: 15_000 });
    await expect(page.locator(".tip-ring")).toHaveCount(1);
  });
});

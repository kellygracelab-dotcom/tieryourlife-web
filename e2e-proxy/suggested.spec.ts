import { createHash } from "node:crypto";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { emulatorPort } from "../config/emulator-ports";
import { device, person, PROJECT, put, signIn, stored, text, type StoredDoc } from "./emulated";

/*
 * Popular cards of a list begun at "Start with" (UX review of 23.12, item 6)
 * against the real proxy: a card added from one is the person's own on every
 * device, with its picture and whose it is; the list goes out as a new list of
 * theirs, not a ranking of the list the card was offered from; and reading
 * that list for its cards counts nobody.
 */

const FILMS = "U2agP2mKlTwD2H1srEMI";
const STORAGE = "https://firebasestorage.googleapis.com/v0/b/tieryourlife.firebasestorage.app/o/";

/*
 * The house's cards as its publishing leaves them: a catalogue's picture is a
 * copy in the list's folder, called by the hash of the address it was made
 * from, which the attribution keeps. The proxy believes that address, and so
 * the source of a card sent back, only when the two agree (`isCopyOf`).
 */
const CARDS: {
  title: string;
  original: string;
  credit: string | null;
  attribution: { source: string; link: string } & Record<string, string>;
}[] = [
  {
    title: "Alien",
    original: "https://upload.wikimedia.org/wikipedia/commons/a/a1/Alien_test_poster.png",
    credit: "Ann Poster, CC BY 4.0, via Wikimedia Commons",
    attribution: {
      source: "wikimedia",
      link: "https://commons.wikimedia.org/wiki/File:Alien_test_poster.png",
      author: "Ann Poster",
      license: "CC BY 4.0",
    },
  },
  {
    title: "Heat",
    original: "https://image.tmdb.org/t/p/w500/heattestposter.jpg",
    credit: null,
    attribution: { source: "tmdb", link: "https://www.themoviedb.org/movie/949" },
  },
  {
    title: "Jaws",
    original: "https://image.tmdb.org/t/p/w500/jawstestposter.jpg",
    credit: null,
    attribution: { source: "tmdb", link: "https://www.themoviedb.org/movie/578" },
  },
];
const cardOf = (title: string) => CARDS.find((one) => one.title === title)!;
const copyName = (original: string) =>
  `w-${createHash("sha256").update(original).digest("hex").slice(0, 32)}`;

/** One pixel: what the list's copies are in Storage, for the proxy to copy. */
const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

/** What a page draws, of a poster's size: one pixel over a sharp screen's density counts as none. */
const DRAWING = `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="600"><rect width="400" height="600" fill="teal"/></svg>`;

/** The house's list as its publishing left it: the document, and its pictures' copies. */
async function seedFilms() {
  const bucket = `http://127.0.0.1:${emulatorPort("storage")}/v0/b/${PROJECT}.appspot.com/o`;
  for (const { original } of CARDS) {
    const kept = await fetch(
      `${bucket}?uploadType=media&name=${encodeURIComponent(`published/${FILMS}/${copyName(original)}`)}`,
      {
        method: "POST",
        headers: { Authorization: "Bearer owner", "Content-Type": "image/png" },
        body: new Uint8Array(PIXEL),
      },
    );
    if (!kept.ok) throw new Error(`Storage emulator: ${kept.status}`);
  }
  await put("publishedLists", FILMS, {
    title: "Popular films",
    authorUid: "tyl-editorial",
    authorName: "TierYourLife",
    authorPhotoUrl: null,
    category: "film_tv",
    itemCount: CARDS.length,
    coverImageUrl: null,
    previewImages: [],
    tierColors: ["#e53935"],
    tiers: [{ label: "S", caption: null, colorLight: "#e53935", colorDark: "#ef9a9a" }],
    items: CARDS.map(({ title, original, credit, attribution }) => ({
      title,
      imageUrl: `${STORAGE}${encodeURIComponent(`published/${FILMS}/${copyName(original)}`)}?alt=media`,
      ...(credit === null ? {} : { credit }),
      attribution: { ...attribution, originalUrl: original },
      tierIndex: 0,
    })),
    takeCount: 0,
    rankingCount: 0,
    updatedAt: new Date(),
    publishedAt: new Date(),
  });
}

/** Pictures, the site's own copies in any size, are answered here: nothing leaves the machine. */
async function drawPictures(page: Page) {
  await page
    .context()
    .route(/\/img\/|^https:\/\/firebasestorage\.googleapis\.com\//, (route) =>
      route.fulfill({ contentType: "image/svg+xml", body: DRAWING }),
    );
}

const pool = (page: Page) => page.locator(".pool");
const offered = (page: Page, name: string) =>
  page.getByRole("button", { name: `Add: ${name}`, exact: true });
const card = (page: Page, name: string) => pool(page).getByRole("button", { name, exact: true });

/** A list begun at Films with these offered cards on it, called `title`, its last state in the account. */
async function begin(page: Page, title: string, names: string[]): Promise<string> {
  await page.goto("/b");
  const read = page.waitForRequest((request) => request.url().endsWith(`/lists/${FILMS}`));
  await page.getByRole("link", { name: "Films", exact: true }).click();
  expect(await (await read).headerValue("X-TYL-Service")).toBe("starter");
  for (const name of names) {
    await offered(page, name).click();
    await expect(offered(page, name)).toHaveAttribute("aria-pressed", "true");
  }
  const kept = page.waitForResponse(
    (answer) =>
      answer.request().method() === "PUT" &&
      /^\/boards\/[^/]+$/.test(new URL(answer.url()).pathname) &&
      answer.ok() &&
      (answer.request().postData() ?? "").includes(title),
    { timeout: 30_000 },
  );
  await page.getByRole("button", { name: "Edit list name" }).click();
  const field = page.getByRole("textbox", { name: "Title" });
  await field.fill(title);
  await field.press("Enter");
  await kept;
  return new URL(page.url()).pathname;
}

/** About the picture, opened from the card's menu: what it says and where it leads. */
async function aboutPicture(page: Page, name: string) {
  await card(page, name).click({ button: "right" });
  await page.getByRole("menuitem", { name: "About the picture" }).click();
  const about = page.locator(".about-picture");
  await expect(about.locator(`a[href="${cardOf(name).attribution.link}"]`)).toHaveCount(1);
  if (name === "Alien") await expect(about).toContainText("Ann Poster");
  await page.keyboard.press("Escape");
  await expect(about).toHaveCount(0);
}

async function secondDevice(browser: Browser, who: ReturnType<typeof person>, path: string) {
  const other = await device(browser);
  await drawPictures(other);
  await signIn(other, who);
  await expect(async () => {
    await other.goto(path);
    await expect(card(other, "Heat")).toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: 30_000 });
  return other;
}

const itemsOf = (doc: StoredDoc) =>
  (
    doc.fields.items as unknown as {
      arrayValue: { values: { mapValue: { fields: Record<string, unknown> } }[] };
    }
  ).arrayValue.values.map((value) => value.mapValue.fields);

test("a card added from an offered one is on the account's other device with its picture and its source", async ({
  page,
  browser,
}) => {
  await seedFilms();
  await drawPictures(page);
  const who = person("Sam");
  await signIn(page, who);
  const path = await begin(page, `Chosen films ${Date.now()}`, ["Alien", "Heat"]);

  const other = await secondDevice(browser, who, path);
  // An ordinary list there: no cards offered, and only the two chosen.
  await expect(other.locator(".suggested")).toHaveCount(0);
  await expect(pool(other).locator("button[data-item]")).toHaveCount(2);
  for (const name of ["Alien", "Heat"]) {
    const drawn = card(other, name).locator("img");
    await expect(drawn).toHaveAttribute("src", new RegExp(copyName(cardOf(name).original)));
    await expect
      .poll(() => drawn.evaluate((image: HTMLImageElement) => image.naturalWidth))
      .toBeGreaterThan(0);
    await aboutPicture(other, name);
  }
  await other.context().close();
});

test("a list with offered cards goes out as a new list, not a ranking of theirs, its pictures credited", async ({
  page,
}) => {
  await seedFilms();
  await drawPictures(page);
  const title = `My own films ${Date.now()}`;
  await signIn(page, person("Uma"));
  const taken: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/taken") || request.url().includes("/rank")) {
      taken.push(request.url());
    }
  });
  await begin(page, title, ["Alien", "Heat"]);

  const publish = page.locator(".list-head .publish-button");
  // Show in Rankings is what a list made from somebody's says here.
  await expect(publish).toHaveText(/Publish/);
  await publish.click();
  const sent = page.waitForRequest(
    (request) => request.method() === "POST" && new URL(request.url()).pathname === "/lists",
  );
  await page.getByRole("dialog").getByRole("button", { name: "Publish", exact: true }).click();
  await page
    .getByRole("dialog", { name: "Rules for what you post on TierYourLife" })
    .getByRole("button", { name: "I accept" })
    .click();
  const body = (await sent).postDataJSON() as Record<string, unknown>;
  expect(body).not.toHaveProperty("takenFrom");
  expect(body).not.toHaveProperty("sourceVersion");
  await expect(page.locator(".list-head .share-button")).toBeVisible({ timeout: 60_000 });

  const [out, ...more] = (await stored("publishedLists")).filter(
    (doc) => text(doc, "title") === title,
  );
  expect(more).toHaveLength(0);
  const id = out!.name.split("/").at(-1)!;
  expect(id).not.toBe(FILMS);
  expect(out!.fields.basedOn ?? { nullValue: null }).toEqual({ nullValue: null });
  const items = itemsOf(out!);
  expect(items.map((item) => (item.title as { stringValue: string }).stringValue).sort()).toEqual([
    "Alien",
    "Heat",
  ]);
  for (const item of items) {
    const name = (item.title as { stringValue: string }).stringValue;
    // The list's own copy of the picture, and the source and author it came with.
    const url = decodeURIComponent((item.imageUrl as { stringValue: string }).stringValue);
    expect(url).toContain(`published/${id}/`);
    const { attribution, credit, original } = cardOf(name);
    // Commons itself, which knows the author and the licence, is not asked in the emulator.
    expect(item.attribution).toMatchObject({
      mapValue: {
        fields: {
          source: { stringValue: attribution.source },
          link: { stringValue: attribution.link },
          originalUrl: { stringValue: original },
        },
      },
    });
    if (credit !== null) expect(item.credit).toEqual({ stringValue: credit });
  }

  // The source list: nobody took it, ranked it or opened it.
  expect(taken).toEqual([]);
  const films = (await stored("publishedLists")).find((doc) => doc.name.endsWith(`/${FILMS}`))!;
  expect(films.fields.takeCount).toEqual({ integerValue: "0" });
  expect(films.fields.rankingCount).toEqual({ integerValue: "0" });
  const opened = async () =>
    (await stored("listStats")).filter((doc) => doc.name.endsWith(`/${FILMS}`)).length;
  expect(await opened()).toBe(0);
  // The same person reading it as a list is counted: the nought above says something.
  await page.goto(`/l/${FILMS}`);
  await expect(page.getByRole("heading", { level: 1, name: "Popular films" })).toBeVisible();
  await expect.poll(opened).toBe(1);
});

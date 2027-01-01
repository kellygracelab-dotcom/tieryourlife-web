import { saveVisit } from "./fixtures";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { gate, mockBackend, nameNewList, openPoolSearch } from "./fixtures";
import { signIn } from "./signedIn";

const greenPng =
  "iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAE0lEQVR4nGNk+M+AFTBhFx6sEgDMQgEPMsBb2QAAAABJRU5ErkJggg==";
const title = "Handoff photo";
const card = 'button[data-item][aria-label="Handoff photo"]';
const commons = "https://commons.wikimedia.org/wiki/Special:FilePath/Handoff.jpg?width=";
const svg = (colour: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120"><rect width="120" height="120" fill="${colour}"/></svg>`;

// Start before the interaction. Record every rendering opportunity, including the
// first one that contains a new tile/ghost. A later good frame cannot erase a gap.
async function observeFrames(page: Page) {
  return page.evaluateHandle((selector) => {
    const log: { stage: string; painted: boolean }[] = [];
    let active = true;
    const sample = () => {
      if (!active) return;
      for (const node of document.querySelectorAll(selector + ", .ghost")) {
        const pictures = [...node.querySelectorAll("img")];
        const preview = node.querySelector("canvas");
        const stage = node.matches(".ghost") ? "ghost" : node.closest(".tier") ? "tier" : "pool";
        const painted = Boolean(
          (preview && preview.width && preview.height && preview.getBoundingClientRect().width) ||
          pictures.some(
            (picture) =>
              picture.complete &&
              picture.naturalWidth &&
              Number(getComputedStyle(picture).opacity) > 0,
          ),
        );
        log.push({ stage, painted });
      }
      requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
    return {
      log,
      stop: () => {
        active = false;
      },
    };
  }, card);
}

// Read the composited screenshot (also works for cross-origin, non-CORS pictures).
async function screenshotColour(page: Page, node: Locator, name: string) {
  const bytes = await node.screenshot({ path: test.info().outputPath(name + ".png") });
  return page.evaluate(async (encoded) => {
    const img = new Image();
    img.src = "data:image/png;base64," + encoded;
    await img.decode();
    const ctx = document.createElement("canvas").getContext("2d")!;
    ctx.drawImage(img, Math.floor(img.width / 2), Math.floor(img.height / 2), 1, 1, 0, 0, 1, 1);
    const [red, green] = ctx.getImageData(0, 0, 1, 1).data;
    return red! > green! + 70 ? "thumbnail" : green! > red! + 70 ? "original" : "empty";
  }, bytes.toString("base64"));
}

async function liftToFirstTier(page: Page, tile: Locator) {
  await tile.hover();
  const box = (await tile.boundingBox())!;
  const tier = page.locator('.tier[data-drop="tier:0"]');
  const target = (await tier.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2, {
    steps: 8,
  });
  return tier;
}

test.beforeEach(({ browserName }, info) => {
  test.skip(
    browserName !== "chromium" || info.project.name !== "desktop",
    "Desktop pointer and 1x responsive sizes.",
  );
});

test.use({
  viewport: { width: 1360, height: 900 },
  hasTouch: false,
  isMobile: false,
  deviceScaleFactor: 1,
});
for (const community of [false, true]) {
  for (const web of [true, false]) {
    test(`${community ? "Community first edit" : "own board"} keeps ${web ? "external/private" : "catalogue"} pixels through add, lift and drop`, async ({
      page,
    }) => {
      if (web) await signIn(page);
      else await mockBackend(page);
      const full = gate();
      const keep = gate();
      const thumbUrl = commons + "480";
      const imageUrl = "https://img.test/handoff-original.svg";
      const source = web ? "web" : "igdb";
      const heldImage = async (route: import("@playwright/test").Route) => {
        await full.promise;
        await route.fulfill({ contentType: "image/svg+xml", body: svg("lime") });
      };
      await page.route(commons + "*", (route) =>
        route.request().url() === commons + "240"
          ? route.fulfill({ contentType: "image/svg+xml", body: svg("red") })
          : heldImage(route),
      );
      await page.route(imageUrl, heldImage);
      await page.route("**/lists/pictures?*", (r) =>
        r.fulfill({
          json: {
            items: [
              { id: source + ":x", title, source, kind: web ? "web" : "game", imageUrl, thumbUrl },
            ],
            hasMore: false,
            notices: [],
          },
        }),
      );
      await page.route("**/lists/pictures/keep", async (route) => {
        await keep.promise;
        await route.fulfill({ json: { pictureId: "handoff-private" } });
      });
      if (web)
        await page.route("**/*handoff-private*alt=media*", (r) =>
          r.fulfill({
            contentType: "image/png",
            body: Buffer.from(greenPng, "base64"),
          }),
        );
      try {
        if (community) await page.goto("/l/abc");
        else {
          await page.goto("/b");
          await page.getByRole("link", { name: "New list" }).first().click();
          await nameNewList(page, "Handoff board");
        }
        const field = await openPoolSearch(page);
        await field.fill(title);
        const pick = page.locator(".cards__pick").first();
        await pick.locator("img").evaluate((img: HTMLImageElement) => img.decode());
        await expect
          .poll(() => screenshotColour(page, pick.locator("img"), "search"))
          .toBe("thumbnail");
        const frames = await observeFrames(page);
        await pick.click();
        const tile = page.locator(card);
        await expect(tile).toBeVisible();
        await field.fill("");
        const snapshots: string[] = [];
        snapshots.push(await screenshotColour(page, tile, "pool"));
        const tier = await liftToFirstTier(page, tile);
        snapshots.push(await screenshotColour(page, page.locator(".ghost"), "lift"));
        await page.mouse.up();
        const dropped = tier.locator(card);
        snapshots.push(await screenshotColour(page, dropped, "drop"));
        keep.resolve();
        if (web) await expect(dropped.locator("img")).toHaveAttribute("src", /^blob:/);
        full.resolve();
        await dropped.locator("img").evaluate((img: HTMLImageElement) => img.decode());
        await expect.poll(() => screenshotColour(page, dropped, "resolved")).toBe("original");
        const log = await frames.evaluate((record) => {
          record.stop();
          return record.log;
        });
        await test
          .info()
          .attach("render-frames", { body: JSON.stringify(log), contentType: "application/json" });
        expect.soft(snapshots).toEqual(["thumbnail", "thumbnail", "thumbnail"]);
        expect
          .soft([...new Set(log.map((f) => f.stage))].sort())
          .toEqual(["ghost", "pool", "tier"]);
        expect(log.filter((f) => !f.painted)).toEqual([]);
        if (community) await saveVisit(page);
        await page.reload();
        const restored = page.locator('.tier[data-drop="tier:0"]').locator(card);
        await expect(restored).toBeVisible();
        if (web) await expect(restored.locator("img")).toHaveAttribute("src", /^blob:/);
        await expect.poll(() => screenshotColour(page, restored, "restored")).toBe("original");
      } finally {
        keep.resolve();
        full.resolve();
      }
    });
  }
}

// A native HTML drop enters RankingBoard through DataTransfer, independently of
// the internal pointer drag. Exercise both the board draft and in-place replacement.
test("a dropped link and a local file keep their pixels in the draft, on the board and on replacement", async ({
  page,
}) => {
  await signIn(page);
  await page.route("**/lists/pictures/uploads*", (route) =>
    route.fulfill({ json: { uploads: { left: 50, limit: 50 } } }),
  );
  const url = commons + "480";
  const larger = gate();
  await page.route("**/lists/pictures/link", (route) =>
    route.fulfill({
      json: {
        imageUrl: url,
        attribution: { source: "wikidata", id: "Q7", link: "https://www.wikidata.org/wiki/Q7" },
        quota: { left: 50, limit: 50, resetsAt: Date.now() + 60_000 },
      },
    }),
  );
  await page.route(commons + "*", async (route) => {
    if (route.request().url() !== url) await larger.promise;
    await route.fulfill({ contentType: "image/svg+xml", body: svg("red") });
  });
  // Real PNG bytes go through the application's bitmap resize and Firebase upload.
  const file = greenPng;
  await page.route("**/*users%2Fme%2Fpictures%2F*alt=media*", (r) =>
    r.fulfill({ contentType: "image/png", body: Buffer.from(file, "base64") }),
  );
  const drop = async (target: Locator, kind: "file" | "link") => {
    const dataTransfer = await page.evaluateHandle(
      (payload) => {
        const data = new DataTransfer();
        if (payload.kind === "link") data.setData("text/uri-list", payload.url);
        else
          data.items.add(
            new File([Uint8Array.from(atob(payload.file), (c) => c.charCodeAt(0))], "photo.png", {
              type: "image/png",
            }),
          );
        return data;
      },
      { file, url, kind },
    );
    await target.dispatchEvent("dragover", { dataTransfer });
    await target.dispatchEvent("drop", { dataTransfer });
    await dataTransfer.dispose();
  };
  try {
    await page.goto("/new?title=QA%20pictures");
    const board = page.locator("section.ranking");
    const draft = page.locator(".draft");
    for (const kind of ["link", "file"] as const) {
      await drop(board, kind);
      const image = draft.locator("img");
      await image.evaluate((img: HTMLImageElement) => img.decode());
      const colour = kind === "file" ? "original" : "thumbnail";
      expect(await screenshotColour(page, image, "draft-" + kind)).toBe(colour);
      await draft.getByRole("textbox", { name: "Name", exact: true }).fill(kind);
      await draft.getByRole("button", { name: "Add card", exact: true }).click();
      const tile = page.getByRole("button", { name: kind, exact: true });
      expect(await screenshotColour(page, tile, "added-" + kind)).toBe(colour);
    }
    const tile = page.getByRole("button", { name: "file", exact: true });
    await drop(tile, "link");
    await expect(tile.locator("img")).toHaveAttribute("src", /Handoff.jpg/);
    expect(await screenshotColour(page, tile, "replaced-link")).toBe("thumbnail");
    await drop(tile, "file");
    await expect(tile.locator("img")).toHaveAttribute("src", /^blob:/);
    expect(await screenshotColour(page, tile, "replaced-file")).toBe("original");
    larger.resolve();
    await page.reload();
    const restored = page.getByRole("button", { name: "file", exact: true });
    await expect.poll(() => screenshotColour(page, restored, "restored-file")).toBe("original");
    await expect(page.getByRole("button", { name: "link", exact: true })).toBeVisible();
  } finally {
    larger.resolve();
  }
});

test("a paste with 36 reviewed pictures keeps both ends of the batch while board copies load", async ({
  page,
}) => {
  await mockBackend(page);
  const names = Array.from({ length: 36 }, (_, i) => "Film " + (i + 1));
  await page.route("**/lists/pictures/batch", (route) => {
    const { names: asked } = route.request().postDataJSON() as { names: string[] };
    return route.fulfill({
      json: {
        results: asked.map((q) => ({
          q,
          status: "found",
          item: {
            id: "tmdb:" + names.indexOf(q),
            title: q,
            kind: "movie",
            source: "tmdb",
            imageUrl: "https://image.tmdb.org/t/p/w500/poster" + names.indexOf(q) + ".jpg",
            confidence: "high",
          },
        })),
      },
    });
  });
  const larger = gate();
  await page.route("https://image.tmdb.org/**", async (route) => {
    const review = route.request().url().includes("/w92/");
    if (!review) await larger.promise;
    await route.fulfill({
      contentType: "image/svg+xml",
      // TMDB lets any page read its posters, and the page asks for them so.
      headers: { "access-control-allow-origin": "*" },
      body: svg(review ? "red" : "lime"),
    });
  });
  try {
    await page.goto("/new?title=QA%20batch&category=film_tv");
    await page.getByRole("button", { name: "Paste a list of names" }).click();
    await page.getByRole("textbox", { name: "Paste a list" }).fill(names.join("\n"));
    await page.getByRole("button", { name: "Find pictures for 36 names" }).click();
    const images = page.locator(".paste-row__picture img");
    await expect(images).toHaveCount(36);
    for (const image of await images.all()) {
      await image.scrollIntoViewIfNeeded();
      await image.evaluate((img: HTMLImageElement) => img.decode());
    }
    await page.getByRole("button", { name: "Add 36 cards" }).click();
    for (const name of [names[0]!, names[35]!]) {
      const tile = page.getByRole("button", { name, exact: true });
      expect(await screenshotColour(page, tile, name.replace(" ", "-"))).toBe("thumbnail");
    }
  } finally {
    larger.resolve();
  }
});

for (const community of [false, true]) {
  test(
    "Upload images on " + (community ? "Community first edit" : "own board"),
    async ({ page }) => {
      await signIn(page);
      await page.route("**/lists/pictures/uploads*", (r) =>
        r.fulfill({ json: { uploads: { left: 50, limit: 50 } } }),
      );
      await page.route("**/lists/pictures?*", (r) =>
        r.fulfill({ json: { items: [], hasMore: false, notices: [] } }),
      );
      const file = Buffer.from(greenPng, "base64");
      await page.route("**/*users%2Fme%2Fpictures%2F*alt=media*", (r) =>
        r.fulfill({ contentType: "image/png", body: file }),
      );
      await page.goto(community ? "/l/abc" : "/new?title=QA%20File");
      const field = await openPoolSearch(page);
      await field.fill(title);
      const frames = await observeFrames(page);

      const chooser = page.waitForEvent("filechooser");
      await page
        .getByRole("button", { name: "Upload images", exact: true })
        .filter({ visible: true })
        .first()
        .click();
      await (await chooser).setFiles({ name: "local.png", mimeType: "image/png", buffer: file });
      const tile = page.locator(card);
      await expect(tile.locator("img")).toHaveAttribute("src", /^blob:/);
      await tile.locator("img").evaluate((img: HTMLImageElement) => img.decode());
      expect(await screenshotColour(page, tile, "file-pool")).toBe("original");
      const tier = await liftToFirstTier(page, tile);
      expect(await screenshotColour(page, page.locator(".ghost"), "file-lift")).toBe("original");
      await page.mouse.up();
      const dropped = tier.locator(card);
      expect(await screenshotColour(page, dropped, "file-drop")).toBe("original");
      const observed = await frames.evaluate((r) => {
        r.stop();
        return r.log;
      });

      expect(observed.filter((row) => !row.painted)).toEqual([]);
      if (community) await saveVisit(page);
      await page.reload();
      await expect(dropped.locator("img")).toHaveAttribute("src", /^blob:/);
      await expect.poll(() => screenshotColour(page, dropped, "file-reopened")).toBe("original");
    },
  );
}

/*
 * Danylo, live, 24.12.2026: a card just added, taken up, went black for a
 * second. The account answers the board's write that it shows a catalogue's
 * picture from our shared copy, and the card changes to that address while the
 * person has it in hand; the copy's first read may take seconds.
 */
for (const when of ["before", "during", "after"] as const) {
  test(`a card keeps its picture when the account's copy of it comes ${when} it is carried`, async ({
    page,
  }) => {
    await signIn(page);
    const poster = "https://images.igdb.com/igdb/image/upload/t_cover_big/handoff.jpg";
    const copy = "https://tieryourlife.com/img/original/published/shared/handoff";
    const answer = gate();
    const slow = gate();
    await page.route("**/lists/pictures?*", (route) =>
      route.fulfill({
        json: {
          items: [{ id: "igdb:1", title, source: "igdb", kind: "game", imageUrl: poster }],
          hasMore: false,
          notices: [],
        },
      }),
    );
    await page.route(poster, (route) =>
      route.fulfill({ contentType: "image/svg+xml", body: svg("red") }),
    );
    await page.route("**/img/*/published/shared/handoff*", async (route) => {
      await slow.promise;
      await route.fulfill({ contentType: "image/svg+xml", body: svg("lime") });
    });
    let named = 0;
    await page.route(/\/boards\/(?!started)[^/?]+$/, async (route) => {
      if (route.request().method() !== "PUT") return route.fallback();
      if (!(route.request().postData() ?? "").includes(poster)) return route.fallback();
      await answer.promise;
      named++;
      await route.fulfill({
        json: {
          uid: route.request().url().split("/").pop(),
          revision: named,
          copies: { [poster]: copy },
        },
      });
    });
    try {
      await page.goto("/b");
      await page.getByRole("link", { name: "New list" }).first().click();
      await nameNewList(page, "Handoff board");
      const field = await openPoolSearch(page);
      await field.fill(title);
      const pick = page.locator(".cards__pick").first();
      await pick.locator("img").evaluate((img: HTMLImageElement) => img.decode());
      const frames = await observeFrames(page);
      await pick.click();
      const tile = page.locator(card);
      await expect(tile).toBeVisible();
      await field.fill("");
      const moved = () =>
        expect(page.locator(`${card} img[src*="shared/handoff"]`)).toHaveCount(1, {
          timeout: 15_000,
        });
      const snapshots: string[] = [];
      if (when === "before") {
        answer.resolve();
        await moved();
        snapshots.push(await screenshotColour(page, tile, "pool"));
      }
      const tier = await liftToFirstTier(page, tile);
      if (when === "during") {
        answer.resolve();
        await moved();
      }
      snapshots.push(await screenshotColour(page, page.locator(".ghost"), "lift"));
      await page.mouse.up();
      const dropped = tier.locator(card);
      if (when === "after") {
        answer.resolve();
        await moved();
      }
      snapshots.push(await screenshotColour(page, dropped, "drop"));
      // And back to the pool, the copy still on its way.
      const from = (await dropped.boundingBox())!;
      const pool = (await page.locator('[data-drop="pool"]').boundingBox())!;
      await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
      await page.mouse.down();
      await page.mouse.move(pool.x + pool.width / 2, pool.y + pool.height / 2, { steps: 8 });
      snapshots.push(await screenshotColour(page, page.locator(".ghost"), "lift-back"));
      await page.mouse.up();
      const back = page.locator('[data-drop="pool"]').locator(card);
      snapshots.push(await screenshotColour(page, back, "back"));
      slow.resolve();
      await expect.poll(() => screenshotColour(page, back, "resolved")).toBe("original");
      const log = await frames.evaluate((record) => {
        record.stop();
        return record.log;
      });
      expect.soft([...new Set(snapshots)]).toEqual(["thumbnail"]);
      expect(log.filter((frame) => !frame.painted)).toEqual([]);
    } finally {
      answer.resolve();
      slow.resolve();
    }
  });
}

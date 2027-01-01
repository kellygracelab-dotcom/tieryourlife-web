import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, test } from "@playwright/test";

/*
 * TMDB answers with Access-Control-Allow-Origin only when asked with an
 * origin, and does not say that its answers differ by it. A browser that took
 * a poster plainly keeps, for a year, a copy a page may not read, and hands it
 * to the page that asks to read it: the poster is not shown (Coordinator,
 * 01.01.2027). Its own server here, which answers so, and the site as it is
 * built with TMDB's address changed for the server's: a route of the test's
 * would turn the browser's cache off.
 */

const COLOUR = "#ff00ff";
const CARDS = 12;

const listen = (server: Server) =>
  new Promise<string>((ready) =>
    server.listen(0, "127.0.0.1", () =>
      // Another origin than the page's.
      ready(`http://localhost:${(server.address() as AddressInfo).port}`),
    ),
  );

test("posters kept from before the site asked to read them are shown, and Share takes them from the screen", async ({
  page,
  baseURL,
}) => {
  const asked: string[] = [];
  const posters = createServer((request, response) => {
    asked.push(request.url!);
    if (request.headers.origin !== undefined)
      response.setHeader("access-control-allow-origin", "*");
    response.writeHead(200, {
      "content-type": "image/svg+xml",
      "cache-control": "public, max-age=31919000",
    });
    response.end(
      `<svg xmlns="http://www.w3.org/2000/svg" width="500" height="750"><rect width="100%" height="100%" fill="${COLOUR}"/></svg>`,
    );
  });
  const at = await listen(posters);
  const poster = (card: number, width: number) => `/t/p/w${width}/poster${card}.jpg`;
  const site = createServer((request, response) => {
    const url = request.url!;
    if (url === "/before") {
      response.writeHead(200, { "content-type": "text/html" });
      response.end(
        [154, 342, 500, 780]
          .flatMap((width) =>
            Array.from({ length: CARDS }, (_, card) => `<img src="${at}${poster(card, width)}">`),
          )
          .join(""),
      );
      return;
    }
    if (/^\/(api|lists|boards)\b/.test(url)) {
      response.writeHead(503).end();
      return;
    }
    void fetch(new URL(url, baseURL), { headers: { accept: request.headers.accept ?? "*/*" } })
      .then(async (built) => {
        const type = built.headers.get("content-type") ?? "";
        const body = /javascript|html/.test(type)
          ? (await built.text())
              .replaceAll("https://image.tmdb.org", at)
              // As a pattern has it.
              .replaceAll("https:\\/\\/image\\.tmdb\\.org", at.replaceAll("/", "\\/"))
          : Buffer.from(await built.arrayBuffer());
        response.writeHead(built.status, { "content-type": type });
        response.end(body);
      })
      .catch(() => response.writeHead(502).end());
  });
  await listen(site);
  const home = `http://127.0.0.1:${(site.address() as AddressInfo).port}`;
  try {
    const board = {
      uid: "mine",
      title: "Films",
      category: "film_tv",
      editedAt: 2_000_000,
      publishedId: null,
      tiers: [
        { uid: "t0", label: "S", position: 0, colorLight: "#b03a32", colorDark: "#f2938c" },
        { uid: "pool", label: "Pool", isPool: true, position: 1 },
      ],
      items: Array.from({ length: CARDS }, (_, card) => ({
        uid: `c${card}`,
        title: `Film ${card}`,
        tierUid: "t0",
        position: card,
        imageUrl: `${at}${poster(card, 500)}`,
        deletedAt: null,
      })),
    };
    await page.addInitScript(
      (board) => localStorage.setItem("tyl:board:mine", JSON.stringify(board)),
      board,
    );
    const shown = () =>
      page.evaluate(
        () =>
          [...document.images].filter(
            (image) => image.src.includes("/t/p/") && image.complete && image.naturalWidth > 0,
          ).length,
      );
    // The visit from before: every poster kept as it came to a page that did not ask to read it.
    await page.goto(`${home}/before`);
    await expect.poll(shown).toBe(CARDS * 4);

    await page.goto(`${home}/b/mine`);
    await expect.poll(shown).toBe(CARDS);
    // None had to be asked for plainly after all.
    await expect(page.locator('img[src*="/t/p/"]:not([crossorigin])')).toHaveCount(0);

    asked.length = 0;
    await page.locator(".list-head [data-share]").click();
    await expect(page.locator(".share-window__full:not([aria-disabled])")).toBeVisible();
    expect(asked).toEqual([]);
    // And they are on the picture: most of a tile is the poster's colour.
    const covered = await page.locator(".share-window__canvas canvas").evaluate((element) => {
      const canvas = element as HTMLCanvasElement;
      const { data } = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);
      let pink = 0;
      for (let i = 0; i < data.length; i += 4)
        if (data[i]! > 240 && data[i + 1]! < 20 && data[i + 2]! > 240) pink++;
      return pink;
    });
    expect(covered).toBeGreaterThan(CARDS * 100 * 145 * 0.8);
  } finally {
    site.closeAllConnections();
    site.close();
    posters.closeAllConnections();
    posters.close();
  }
});

import assert from "node:assert/strict";
import { request as httpRequest, type IncomingHttpHeaders, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, describe, it } from "node:test";
import { brotliDecompressSync, gunzipSync } from "node:zlib";
import express from "express";
import type { Firestore } from "firebase-admin/firestore";
import type { Request } from "firebase-functions/https";
import type { Response } from "express";
import { codingFor, COMPRESS_FROM_BYTES, compressReplies, isText, varyOn } from "../src/compress";
import { forgetHomeFirstForTests, type HomeFirst } from "../src/homeFirst";
import { renderPage } from "../src/og";
import { cardPreloads, listPayload, resetShellForTests } from "../src/pages";
import { route, type WebDeps } from "../src/web";

describe("which coding a reader asks for", () => {
  const cases: [string | undefined, string][] = [
    [undefined, "identity"],
    ["", "identity"],
    ["br", "br"],
    ["gzip", "gzip"],
    ["br, gzip", "br"],
    ["gzip, deflate, br, zstd", "br"],
    ["gzip, deflate", "gzip"],
    ["gzip;q=1.0, br;q=0.8", "gzip"],
    ["gzip;q=0, br;q=0", "identity"],
    ["br;q=0, gzip", "gzip"],
    ["identity", "identity"],
    ["identity;q=1, gzip;q=0.5", "identity"],
    ["*", "br"],
    ["*;q=0.5, br;q=0", "gzip"],
    ["*;q=0", "identity"],
    ["deflate", "identity"],
    ["BR;Q=0.9, GZIP;q=0.3", "br"],
    // A weight that is no weight leaves its coding out.
    ["br;q=2, gzip", "gzip"],
    ["br;q=abc", "identity"],
    ["x-gzip", "gzip"],
  ];
  for (const [header, coding] of cases) {
    it(`${JSON.stringify(header)} → ${coding}`, () => assert.equal(codingFor(header), coding));
  }
});

describe("what counts as text", () => {
  it("compresses words, never pictures", () => {
    for (const type of [
      "text/html; charset=utf-8",
      "application/json",
      "application/json; charset=utf-8",
      "application/manifest+json",
      "application/xml",
      "image/svg+xml",
      "text/plain",
    ]) {
      assert.equal(isText(type), true, type);
    }
    for (const type of ["image/webp", "image/png", "application/octet-stream", "font/woff2", ""]) {
      assert.equal(isText(type), false, type);
    }
  });
});

describe("Vary", () => {
  const headers = (vary?: string) => {
    const kept: Record<string, string> = vary === undefined ? {} : { Vary: vary };
    const response = {
      getHeader: (name: string) => kept[name],
      setHeader: (name: string, value: string) => void (kept[name] = value),
    } as unknown as Response;
    return { kept, response };
  };

  it("adds Accept-Encoding to what an answer varies by already", () => {
    const { kept, response } = headers("Accept-Language");
    varyOn(response, "Accept-Encoding");
    assert.equal(kept.Vary, "Accept-Language, Accept-Encoding");
  });

  it("names it once, and leaves * alone", () => {
    const { kept, response } = headers("accept-encoding");
    varyOn(response, "Accept-Encoding");
    assert.equal(kept.Vary, "accept-encoding");
    const star = headers("*");
    varyOn(star.response, "Accept-Encoding");
    assert.equal(star.kept.Vary, "*");
    const none = headers();
    varyOn(none.response, "Accept-Encoding");
    assert.equal(none.kept.Vary, "Accept-Encoding");
  });
});

/* -------------------------------------------------------------------------- */
/* Through Express itself, as the function runs: real send(), json(), HEAD,  */
/* Content-Length and ETag, the bytes read raw off the socket.               */
/* -------------------------------------------------------------------------- */

const SHELL_HEAD = `<!doctype html>
<html lang="en" dir="ltr">
  <head>
    <meta charset="utf-8" />
    <title>TierYourLife</title>
    <meta name="description" content="Rank anything" />
  </head>
  <body><div id="root"></div></body>
</html>`;

/** A 178-card list drawn by the same renderer as /l/{id}: the audit's big list. */
function bigListPage(): string {
  const items = Array.from({ length: 178 }, (_, n) => ({
    id: `card-${n}`,
    title: `Card number ${n} — ${["Ангел", "Zeppelin", "Ōkami", "Wolf 359", "Café"][n % 5]} ${n * 7919}`,
    imageUrl: `https://firebasestorage.googleapis.com/v0/b/tieryourlife.appspot.com/o/published%2Flist-0001%2F${n}.webp?alt=media`,
    tierIndex: n % 6,
  }));
  const data = {
    title: "Every film of the century, ranked",
    authorUid: "author",
    authorName: "Author",
    category: "movies",
    itemCount: items.length,
    tiers: ["S", "A", "B", "C", "D", "F"].map((label) => ({ label, colorLight: "#ff7f7f" })),
    items,
  };
  const list = listPayload("list-0001", data as Parameters<typeof listPayload>[1]);
  return renderPage(
    SHELL_HEAD,
    {
      title: data.title,
      description: "178 cards",
      image: null,
      url: "https://tieryourlife.com/l/list-0001",
    },
    { kind: "list", list },
    cardPreloads(list.items),
  );
}

const BIG_PAGE = bigListPage();

const homeAnswer = (): HomeFirst =>
  ({
    sections: Array.from({ length: 12 }, (_, n) => ({ id: `section-${n}`, name: `Section ${n}` })),
    fresh: [],
    popular: {
      lists: Array.from({ length: 20 }, (_, n) => ({
        id: `list-${n}`,
        title: `Popular list ${n}`,
        previewImages: [`https://tieryourlife.com/img/400/published/list-${n}/a.webp`],
      })),
      nextCursor: null,
    },
    at: 1,
  }) as unknown as HomeFirst;

const refuse = async () => {
  throw new Error("no token or account is asked for here");
};

const deps: WebDeps = {
  db: () => ({}) as Firestore,
  appCheck: refuse,
  freshAppCheck: refuse,
  user: refuse,
  account: refuse,
  viewer: refuse,
  random: () => 0,
  forgetPictures: async () => undefined,
  homeFirst: async () => homeAnswer(),
  // A picture's answer: bytes that must go out untouched.
  pictures: {
    read: async () => Buffer.alloc(8000, 7),
    shrink: async (bytes: Buffer) => bytes,
  },
};

interface Raw {
  status: number;
  headers: IncomingHttpHeaders;
  body: Buffer;
}

let server: Server;
let port = 0;
let hostingUp = true;
let shell = BIG_PAGE;

before(async () => {
  const app = express();
  app.use((request, response) => void route(request as unknown as Request, response, deps));
  server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", () => resolve()));
  port = (server.address() as AddressInfo).port;
});

after(() => new Promise<void>((resolve) => server.close(() => resolve())));

/** Raw bytes, as a browser receives them before it decodes anything. */
function askAt(
  at: number,
  path: string,
  headers: Record<string, string> = {},
  method = "GET",
): Promise<Raw> {
  return new Promise((resolve, reject) => {
    const outgoing = httpRequest(
      { host: "127.0.0.1", port: at, path, method, headers },
      (incoming) => {
        const chunks: Buffer[] = [];
        incoming.on("data", (chunk: Buffer) => chunks.push(chunk));
        incoming.on("end", () =>
          resolve({
            status: incoming.statusCode ?? 0,
            headers: incoming.headers,
            body: Buffer.concat(chunks),
          }),
        );
      },
    );
    outgoing.on("error", reject);
    outgoing.end();
  });
}

const ask = (path: string, headers: Record<string, string> = {}, method = "GET") =>
  askAt(port, path, headers, method);

const decoded = (raw: Raw): string => {
  const coding = raw.headers["content-encoding"];
  if (coding === "br") return brotliDecompressSync(raw.body).toString("utf8");
  if (coding === "gzip") return gunzipSync(raw.body).toString("utf8");
  assert.equal(coding, undefined);
  return raw.body.toString("utf8");
};

const varyList = (raw: Raw): string[] =>
  String(raw.headers.vary ?? "")
    .split(",")
    .map((one) => one.trim().toLowerCase())
    .filter((one) => one.length > 0);

describe("answers through Express", () => {
  const fetched = globalThis.fetch;
  const [logged, warned] = [console.error, console.warn];
  before(() => {
    // Hosting answering with the shell: here, the big list's page itself.
    globalThis.fetch = (async () => {
      if (!hostingUp) throw new Error("hosting went away");
      return new Response(shell, { status: 200 });
    }) as typeof fetch;
    console.error = () => undefined;
    console.warn = () => undefined;
  });
  after(() => {
    globalThis.fetch = fetched;
    [console.error, console.warn] = [logged, warned];
    resetShellForTests();
  });
  beforeEach(() => {
    hostingUp = true;
    shell = BIG_PAGE;
    resetShellForTests();
    forgetHomeFirstForTests();
  });

  const PAGE = "/l/list-0001/extra";
  const HOME_JSON = JSON.stringify(homeAnswer());

  for (const [path, label, expected] of [
    [PAGE, "a big list page", () => BIG_PAGE],
    ["/api/home", "/api/home", () => HOME_JSON],
  ] as const) {
    describe(label, () => {
      const cases: [string | undefined, string | undefined][] = [
        ["br, gzip", "br"],
        ["br", "br"],
        ["gzip", "gzip"],
        ["gzip, deflate", "gzip"],
        ["*", "br"],
        ["gzip;q=0, br;q=0", undefined],
        ["identity", undefined],
        [undefined, undefined],
      ];
      for (const [accept, coding] of cases) {
        it(`Accept-Encoding ${JSON.stringify(accept)} → ${coding ?? "identity"}`, async () => {
          const raw = await ask(path, accept === undefined ? {} : { "Accept-Encoding": accept });
          assert.equal(raw.status, 200);
          assert.equal(raw.headers["content-encoding"], coding);
          assert.equal(decoded(raw), expected());
          assert.equal(Number(raw.headers["content-length"]), raw.body.length);
          assert.ok(varyList(raw).includes("accept-encoding"), String(raw.headers.vary));
          if (coding !== undefined) assert.ok(raw.body.length < expected().length / 3);
        });
      }

      it("HEAD tells the same length, type and coding as GET, with no body", async () => {
        const got = await ask(path, { "Accept-Encoding": "br" });
        const head = await ask(path, { "Accept-Encoding": "br" }, "HEAD");
        assert.equal(head.status, 200);
        assert.equal(head.body.length, 0);
        for (const name of ["content-encoding", "content-length", "content-type", "etag", "vary"]) {
          assert.equal(head.headers[name], got.headers[name], name);
        }
      });

      it("has an ETag of its own per coding, and answers 304 to it", async () => {
        const br = await ask(path, { "Accept-Encoding": "br" });
        const gzip = await ask(path, { "Accept-Encoding": "gzip" });
        const plain = await ask(path);
        const tags = [br, gzip, plain].map((raw) => raw.headers.etag);
        assert.ok(tags.every((tag) => typeof tag === "string"));
        assert.equal(new Set(tags).size, 3);
        const again = await ask(path, {
          "Accept-Encoding": "br",
          "If-None-Match": String(br.headers.etag),
        });
        assert.equal(again.status, 304);
        assert.equal(again.body.length, 0);
      });

      it("keeps its Cache-Control", async () => {
        const plain = await ask(path);
        const br = await ask(path, { "Accept-Encoding": "br" });
        assert.equal(br.headers["cache-control"], plain.headers["cache-control"]);
      });
    });
  }

  it("says the page's type with its charset, compressed or not", async () => {
    const br = await ask(PAGE, { "Accept-Encoding": "br" });
    assert.equal(br.headers["content-type"], "text/html; charset=utf-8");
    const home = await ask("/api/home", { "Accept-Encoding": "br" });
    assert.equal(home.headers["content-type"], "application/json; charset=utf-8");
    const plainHome = await ask("/api/home");
    assert.equal(plainHome.headers["content-type"], "application/json; charset=utf-8");
  });

  it("leaves a small answer as it is, still varying by the coding", async () => {
    shell = SHELL_HEAD;
    assert.ok(Buffer.byteLength(SHELL_HEAD) < COMPRESS_FROM_BYTES);
    const small = await ask(PAGE, { "Accept-Encoding": "br, gzip" });
    assert.equal(small.status, 200);
    assert.equal(small.headers["content-encoding"], undefined);
    assert.equal(small.body.toString("utf8"), SHELL_HEAD);
    assert.ok(varyList(small).includes("accept-encoding"));
    // The API's errors too: short JSON, no coding.
    const missing = await ask("/api/nothing", { "Accept-Encoding": "br" });
    assert.equal(missing.status, 404);
    assert.equal(missing.headers["content-encoding"], undefined);
    assert.equal(JSON.parse(missing.body.toString("utf8")).code, "NOT_FOUND");
    assert.equal(missing.headers["cache-control"], "no-store");
  });

  it("sends the unavailable page whole, as a 503 with its Retry-After", async () => {
    hostingUp = false;
    const down = await ask(PAGE, { "Accept-Encoding": "br" });
    assert.equal(down.status, 503);
    assert.equal(down.headers["retry-after"], "30");
    assert.match(decoded(down), /<html/);
    assert.ok(varyList(down).includes("accept-encoding"));
  });

  it("never codes a picture", async () => {
    const picture = await ask("/img/480/sections/movies/cover", {
      "Accept-Encoding": "br, gzip",
    });
    assert.equal(picture.status, 200);
    assert.equal(picture.headers["content-type"], "image/webp");
    assert.equal(picture.body.length, 8000);
    assert.equal(picture.headers["content-encoding"], undefined);
    assert.ok(!varyList(picture).includes("accept-encoding"), String(picture.headers.vary));
  });
});

describe("a body already coded", () => {
  it("is not coded twice", async () => {
    const app = express();
    app.use((request, response) => {
      // Any route that compressed on its own says so with Content-Encoding.
      compressReplies(request as unknown as Request, response);
      response.setHeader("Content-Type", "application/json");
      response.setHeader("Content-Encoding", "gzip");
      response.send(Buffer.from("x".repeat(5000)));
    });
    const own = app.listen(0, "127.0.0.1");
    await new Promise<void>((resolve) => own.once("listening", () => resolve()));
    try {
      const raw = await askAt((own.address() as AddressInfo).port, "/", {
        "Accept-Encoding": "br",
      });
      assert.equal(raw.headers["content-encoding"], "gzip");
      assert.equal(raw.body.toString("utf8"), "x".repeat(5000));
    } finally {
      await new Promise<void>((resolve) => own.close(() => resolve()));
    }
  });
});

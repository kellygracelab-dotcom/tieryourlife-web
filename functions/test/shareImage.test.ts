import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Response as ExpressResponse } from "express";
import sharp from "sharp";
import {
  SHARE_HEIGHT,
  SHARE_WIDTH,
  type Pictures,
  type ShareList,
  type ShareRanking,
} from "../src/share";
import { smallestRead } from "../src/pictures";
import { cutFor, DARK_PLATE, logoPlate, lookAt } from "../src/linkPicture";
import { resetAssetsForTests } from "../src/shareFonts";
import {
  discardOlderCopies,
  fetchPictureBytes,
  fetchPictures,
  isPublicAddress,
  pictureForTile,
  pinnedFetch,
  PICTURE_MAX_BYTES,
  publicOnlyLookup,
  renderShareImage,
  renderShareSvg,
  sendShareImage,
  shareImageFor,
  type CopyShelf,
  type Fetcher,
  type Resolver,
  type ShareShelf,
} from "../src/shareImage";

const answering =
  (status: number, type: string, bytes: number): Fetcher =>
  async () =>
    new Response(new Uint8Array(bytes), {
      status,
      headers: { "content-type": type },
    });

/** Every name stands for one public address unless the test says otherwise. */
const publicDns: Resolver = async () => ["93.184.216.34"];

const list: ShareList = {
  kind: "list",
  title: "Кириллица и latin: a card",
  authorName: "Danylo",
  category: "anime",
  itemCount: 2,
  tiers: [{ label: "S", caption: "Masterpiece", colorLight: "#b03a32" }],
  items: [
    { title: "With picture", imageUrl: "https://image.tmdb.org/t/p/w500/a.jpg" },
    { title: "Without", imageUrl: null },
  ],
};

/** The same list placed by its author: a card in PNG. */
const placed: ShareList = {
  ...list,
  items: list.items.map((item) => ({ ...item, tierIndex: 0 })),
};

/** A PNG starts with its signature and then the IHDR chunk with the size. */
function sizeOf(png: Buffer): { width: number; height: number } {
  assert.deepEqual([...png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  assert.equal(png.subarray(12, 16).toString("ascii"), "IHDR");
  return { width: png.readUInt32BE(16), height: png.readUInt32BE(20) };
}

const fetchPicture = async (...asked: Parameters<typeof fetchPictureBytes>) => {
  const found = await fetchPictureBytes(...asked);
  return found && `data:${found.type};base64,${found.bytes.toString("base64")}`;
};

describe("fetchPictureBytes", () => {
  it("draws a published upload directly from the public bucket path for a social crawler", async () => {
    const root = "https://firebasestorage.googleapis.com/v0/b/tieryourlife.firebasestorage.app/o/";
    const read: string[] = [];
    const network: string[] = [];
    const fetcher: Fetcher = async (url) => {
      network.push(url);
      return new Response(null, { status: 403 });
    };
    const picture = (url: string) =>
      fetchPicture(url, fetcher, publicDns, async (path, limit) => {
        read.push(path);
        assert.equal(limit, PICTURE_MAX_BYTES);
        return Buffer.from([255, 216, 255, 219]);
      });
    assert.equal(
      await picture(root + "published%2Flist%2Fpic?alt=media"),
      "data:image/jpeg;base64,/9j/2w==",
    );
    assert.equal(network.length, 0);
    assert.equal(await picture(root + "users%2Fowner%2Fpictures%2Fx?alt=media"), null);
    assert.deepEqual(read, ["published/list/pic"]);
  });

  it("brings a picture back as a data URI at the tile size", async () => {
    const seen: string[] = [];
    const fetchImpl: Fetcher = async (url, init) => {
      seen.push(url);
      assert.ok(init?.signal instanceof AbortSignal);
      return answering(200, "image/jpeg; charset=binary", 3)(url, init);
    };
    const data = await fetchPicture("https://image.tmdb.org/t/p/w500/a.jpg", fetchImpl);
    assert.equal(data, "data:image/jpeg;base64,AAAA");
    assert.deepEqual(seen, ["https://image.tmdb.org/t/p/w185/a.jpg"]);
  });

  it("gives nothing for a refusal, a page that is not a picture, an empty or an oversized one", async () => {
    const at = (fetchImpl: Fetcher) => fetchPicture("https://a.test/x", fetchImpl, publicDns);
    assert.equal(await at(answering(200, "image/png", 3)), "data:image/png;base64,AAAA");
    assert.equal(await at(answering(404, "image/jpeg", 3)), null);
    assert.equal(await at(answering(200, "text/html", 3)), null);
    assert.equal(await at(answering(200, "image/png", 0)), null);
    assert.equal(await at(answering(200, "image/png", 3 * 1024 * 1024)), null);
    const failing: Fetcher = async () => {
      throw new Error("offline");
    };
    assert.equal(await at(failing), null);
  });

  // One picture of 600 MB with no length was read whole before its size was
  // looked at, and took the instance past its memory.
  it("stops reading a picture with no length at the limit", async () => {
    let served = 0;
    const endless: Fetcher = async () =>
      new Response(
        new ReadableStream<Uint8Array>({
          pull(controller) {
            served += 64 * 1024;
            controller.enqueue(new Uint8Array(64 * 1024));
            if (served > 64 * 1024 * 1024) controller.close();
          },
        }),
        { headers: { "content-type": "image/png" } },
      );
    assert.equal(await fetchPicture("https://a.test/x", endless, publicDns), null);
    assert.ok(served <= PICTURE_MAX_BYTES + 4 * 64 * 1024, `read ${served} bytes`);
  });

  it("does not read a picture whose declared size is over the limit", async () => {
    let served = 0;
    const declared: Fetcher = async () =>
      new Response(
        new ReadableStream<Uint8Array>({
          pull(controller) {
            served += 64 * 1024;
            controller.enqueue(new Uint8Array(64 * 1024));
            if (served >= PICTURE_MAX_BYTES) controller.close();
          },
        }),
        {
          headers: { "content-type": "image/png", "content-length": String(PICTURE_MAX_BYTES + 1) },
        },
      );
    assert.equal(await fetchPicture("https://a.test/x", declared, publicDns), null);
    // The stream fills its first chunk on its own; nothing past that is asked for.
    assert.ok(served <= 2 * 64 * 1024, `read ${served} bytes`);
  });

  it("asks only public https addresses, on every hop of a redirect", async () => {
    const asked: string[] = [];
    const site =
      (routes: Record<string, string>): Fetcher =>
      async (url, init) => {
        asked.push(url);
        assert.equal(init?.redirect, "manual");
        const next = routes[url];
        if (next !== undefined)
          return new Response(null, { status: 302, headers: { location: next } });
        return answering(200, "image/jpeg", 3)(url, init);
      };
    const dns: Resolver = async (host) =>
      host === "inside.test"
        ? ["10.0.0.7"]
        : host === "twofaced.test"
          ? ["8.8.8.8", "127.0.0.1"]
          : ["93.184.216.34"];
    const at = (url: string, routes: Record<string, string> = {}) =>
      fetchPicture(url, site(routes), dns);

    assert.equal(await at("http://a.test/x.jpg"), null);
    assert.equal(await at("https://a.test:8443/x.jpg"), null);
    assert.equal(await at("https://user:pw@a.test/x.jpg"), null);
    assert.equal(await at("https://inside.test/x.jpg"), null);
    assert.equal(await at("https://twofaced.test/x.jpg"), null);
    assert.equal(await at("https://169.254.169.254/computeMetadata/v1/"), null);
    assert.equal(await at("https://[::1]/x.jpg"), null);
    assert.deepEqual(asked, []);

    // Commons answers with the file's own address; a redirect inward is refused.
    assert.equal(
      await at("https://commons.wikimedia.org/wiki/Special:FilePath/A.jpg?width=600", {
        "https://commons.wikimedia.org/wiki/Special:FilePath/A.jpg?width=600":
          "https://upload.wikimedia.org/a/a.jpg",
      }),
      "data:image/jpeg;base64,AAAA",
    );
    assert.equal(
      await at("https://a.test/x.jpg", { "https://a.test/x.jpg": "https://inside.test/x.jpg" }),
      null,
    );
    assert.equal(
      await at("https://a.test/x.jpg", { "https://a.test/x.jpg": "http://a.test/x.jpg" }),
      null,
    );
    const loop = {
      "https://a.test/1": "/2",
      "https://a.test/2": "/3",
      "https://a.test/3": "/4",
      "https://a.test/4": "/5",
    };
    assert.equal(await at("https://a.test/1", loop), null);
    assert.equal(await at("https://a.test/2", loop), "data:image/jpeg;base64,AAAA");
  });

  it("does not look up the catalogues' own hosts", async () => {
    const dns: Resolver = async () => {
      throw new Error("no lookups");
    };
    for (const url of [
      "https://image.tmdb.org/t/p/w500/a.jpg",
      "https://images.igdb.com/igdb/image/upload/t_cover_big_2x/co1.jpg",
      "https://shared.akamai.steamstatic.com/store_item_assets/a.jpg",
      "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/a.jpg",
      "https://cdn-images.dzcdn.net/images/cover/a/1000x1000.jpg",
      "https://covers.openlibrary.org/b/id/1-L.jpg",
      "https://inaturalist-open-data.s3.amazonaws.com/photos/1/large.jpg",
      "https://upload.wikimedia.org/wikipedia/commons/a/a.jpg",
      "https://firebasestorage.googleapis.com/v0/b/b/o/published%2Fa%2Fb?alt=media",
    ]) {
      assert.equal(
        await fetchPicture(url, answering(200, "image/jpeg", 3), dns),
        "data:image/jpeg;base64,AAAA",
        url,
      );
    }
  });

  it("tells public addresses from private ones", () => {
    for (const address of [
      "8.8.8.8",
      "93.184.216.34",
      "2606:4700::1111",
      "172.32.0.1",
      // A picture CDN's address: only 192.0.0.0/24 and 192.0.2.0/24 of 192.0/16 are reserved.
      "192.0.78.9",
      "2a00:1450:4001:80b::200e",
      // 6to4 around a public IPv4 address.
      "2002:808:808::1",
    ]) {
      assert.equal(isPublicAddress(address), true, address);
    }
    for (const address of [
      "10.1.2.3",
      "127.0.0.1",
      "169.254.169.254",
      "172.16.0.1",
      "192.168.1.1",
      "100.64.0.1",
      "0.0.0.0",
      "224.0.0.1",
      "::1",
      "::",
      "fd00::1",
      "fe80::1",
      "::ffff:127.0.0.1",
      "::ffff:7f00:1",
      "192.0.0.8",
      "192.0.2.1",
      "198.18.0.1",
      "198.51.100.7",
      "203.0.113.9",
      // IPv4-compatible, in both spellings.
      "::127.0.0.1",
      "::a9fe:a9fe",
      "fec0::1",
      "feff::1",
      "64:ff9b::a00:1",
      "64:ff9b::10.0.0.1",
      "64:ff9b:1::1",
      "100::1",
      "2001:db8::1",
      "2001:0:4136:e378::1",
      // 6to4 around 10.0.0.1 and 169.254.169.254.
      "2002:a00:1::1",
      "2002:a9fe:a9fe::1",
      "not an address",
    ]) {
      assert.equal(isPublicAddress(address), false, address);
    }
  });

  it("connects only to the addresses its own lookup found public, so a rebound name gets nowhere", async () => {
    // The name passed mayFetchPicture's lookup; the connection's lookup now
    // answers with the server's own loopback, as a rebinding name would.
    const asked: string[] = [];
    const rebound = publicOnlyLookup(async (host) => {
      asked.push(host);
      return [{ address: "127.0.0.1", family: 4 }];
    });
    await assert.rejects(pinnedFetch(rebound)("https://rebind.test/a.jpg"), {
      code: "ENOTPUBLIC",
    });
    assert.deepEqual(asked, ["rebind.test"]);
  });

  it("hands the connection the public addresses it found, one or all as asked", async () => {
    const lookupImpl = publicOnlyLookup(async () => [
      { address: "93.184.216.34", family: 4 },
      { address: "2606:4700::1111", family: 6 },
    ]);
    const answer = (options: { all?: boolean }) =>
      new Promise<unknown[]>((done) =>
        lookupImpl("a.test", options as never, (...args: unknown[]) => done(args)),
      );
    assert.deepEqual(await answer({}), [null, "93.184.216.34", 4]);
    const [error, all] = await answer({ all: true });
    assert.equal(error, null);
    assert.equal((all as unknown[]).length, 2);
    // Nothing found, or one private address among public ones, refuses them all.
    for (const found of [
      [],
      [
        { address: "93.184.216.34", family: 4 },
        { address: "169.254.169.254", family: 4 },
      ],
    ]) {
      const [refused] = await new Promise<unknown[]>((done) =>
        publicOnlyLookup(async () => found)("a.test", {} as never, (...args: unknown[]) =>
          done(args),
        ),
      );
      assert.equal((refused as { code?: string }).code, "ENOTPUBLIC", JSON.stringify(found));
    }
  });

  it("collects the pictures a card wants, leaving out the ones that did not come", async () => {
    const fetchImpl: Fetcher = async (url) =>
      url.includes("/a.jpg")
        ? answering(200, "image/jpeg", 2)(url)
        : answering(503, "image/jpeg", 2)(url);
    const pictures = await fetchPictures(list, fetchImpl);
    assert.deepEqual([...pictures.keys()], ["https://image.tmdb.org/t/p/w500/a.jpg"]);
  });
});

/** A plain picture of this size, see-through when asked. */
const plain = (width: number, height: number, alpha = 1) =>
  sharp({
    create: { width, height, channels: 4, background: { r: 200, g: 40, b: 40, alpha } },
  });

const halves = async (width: number, height: number) =>
  sharp({ create: { width, height, channels: 3, background: "#ff0000" } })
    .composite([
      {
        input: {
          create: { width: width / 2, height, channels: 3, background: "#0000ff" },
        },
        left: width / 2,
        top: 0,
      },
    ])
    .jpeg()
    .toBuffer();

describe("pictureForTile", () => {
  const box = { width: 96, height: 140 };

  it("makes a big picture just big enough to fill its tile", async () => {
    const bytes = await plain(3000, 2000).flatten().jpeg().toBuffer();
    const small = await pictureForTile({ type: "image/jpeg", bytes }, box);
    const { width, height, format } = await sharp(small?.bytes).metadata();
    assert.equal(small?.type, "image/jpeg");
    assert.deepEqual({ width, height, format }, { width: 210, height: 140, format: "jpeg" });
  });

  it("turns a photo as its camera meant before it is made small", async () => {
    const bytes = await plain(2000, 1000)
      .flatten()
      .withMetadata({ orientation: 6 })
      .jpeg()
      .toBuffer();
    const small = await pictureForTile({ type: "image/jpeg", bytes }, box);
    const { width, height } = await sharp(small?.bytes).metadata();
    assert.deepEqual({ width, height }, { width: 96, height: 192 });
  });

  it("keeps a see-through picture see-through and a small one its size", async () => {
    const bytes = await plain(40, 30, 0.5).png().toBuffer();
    const small = await pictureForTile({ type: "image/png", bytes }, box);
    const { width, height, hasAlpha } = await sharp(small?.bytes).metadata();
    assert.equal(small?.type, "image/png");
    assert.deepEqual({ width, height, hasAlpha }, { width: 40, height: 30, hasAlpha: true });
  });

  it("leaves an SVG alone and gives nothing for a picture that does not open", async () => {
    const svg = { type: "image/svg+xml", bytes: Buffer.from("<svg/>") };
    assert.equal(await pictureForTile(svg, box), svg);
    const broken = { type: "image/jpeg", bytes: Buffer.from([255, 216, 255, 219, 0, 0]) };
    assert.equal(await pictureForTile(broken, box), null);
  });
});

/** The memory of every wasm module made from here on, resvg's among them. */
const wasmMemories: { buffer: ArrayBuffer }[] = [];
interface Made {
  exports?: { memory?: { buffer: ArrayBuffer } };
  instance?: Made;
}
// This project's types have no WebAssembly: they leave the browser's out.
const wasm = (
  globalThis as unknown as {
    WebAssembly: { instantiate: (...given: unknown[]) => Promise<Made> };
  }
).WebAssembly;
const instantiate = wasm.instantiate.bind(wasm);
wasm.instantiate = async (...given) => {
  const made = await instantiate(...given);
  const memory = (made.instance ?? made).exports?.memory;
  if (memory !== undefined) wasmMemories.push(memory);
  return made;
};

describe("renderShareImage", () => {
  it("draws big pictures over and over in the same small memory (17.12)", async () => {
    const poster = await plain(3000, 2000).flatten().jpeg().toBuffer();
    const items = Array.from({ length: 10 }, (_, i) => ({
      title: `Card ${i}`,
      imageUrl: `https://image.tmdb.org/t/p/w500/${i}.jpg`,
    }));
    const card: ShareList = { ...list, title: "Big pictures", itemCount: 10, items };
    const fetchImpl: Fetcher = async () =>
      new Response(new Uint8Array(poster), { headers: { "content-type": "image/jpeg" } });
    const taken = () => wasmMemories.reduce((all, one) => all + one.buffer.byteLength, 0);
    const draw = async () =>
      renderShareImage(card, await fetchPictures(card, fetchImpl), fetchImpl);
    await draw();
    const first = taken();
    assert.ok(wasmMemories.length > 0, "resvg's memory is watched");
    // Ten such pictures decoded whole are 240 MB.
    assert.ok(first < 32 * 1024 * 1024, `${first} bytes after one card`);
    for (let i = 0; i < 10; i++) await draw();
    // One page of 64 KB may come of where the pieces fell; over 240 cards it was no more.
    assert.ok(taken() <= first + 64 * 1024, `${first} bytes, then ${taken()}`);
  });

  it("draws every card of a visitor's ranking with its picture, 24 asked for at once (27.12)", async () => {
    const poster = await plain(400, 600).flatten().jpeg().toBuffer();
    const at = Array.from({ length: 60 }, (_, i) => i);
    const card: ShareRanking = {
      kind: "ranking",
      title: "Sixty games",
      authorName: "",
      category: "games",
      tiers: ["S", "A", "B", "C", "D"].map((label) => ({
        label,
        caption: null,
        colorLight: "#b03a32",
      })),
      items: at.map((i) => ({
        title: `Card ${i}`,
        imageUrl: `https://image.tmdb.org/t/p/w500/${i}.jpg`,
      })),
      rows: [0, 1, 2, 3, 4].map((tier) => at.slice(tier * 12, tier * 12 + 12)),
    };
    let now = 0;
    let most = 0;
    const fetchImpl: Fetcher = async () => {
      most = Math.max(most, ++now);
      await new Promise((later) => setTimeout(later, 5));
      now--;
      return new Response(new Uint8Array(poster), { headers: { "content-type": "image/jpeg" } });
    };
    const pictures = await fetchPictures(card, fetchImpl);
    // Every tile's: seven in S, eight in each of the four in pairs.
    assert.equal(pictures.size, 39);
    assert.ok(most <= 24, `${most} at once`);
    const file = await renderShareImage(card, pictures, fetchImpl);
    assert.equal((await sharp(file).metadata()).format, "jpeg");
    assert.ok(file.length < 300 * 1024, `${file.length} bytes`);
  });

  it("draws a 1200×630 PNG with the bundled fonts, pictures or not", async () => {
    const png = await renderShareImage(placed, new Map());
    assert.deepEqual(sizeOf(png), { width: SHARE_WIDTH, height: SHARE_HEIGHT });
    assert.ok(png.length > 5000);

    // A one-pixel PNG as a picture: the tile is drawn from it rather than named.
    const pixel =
      "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
    const withPicture = await renderShareImage(
      placed,
      new Map([["https://image.tmdb.org/t/p/w500/a.jpg", pixel]]),
    );
    assert.deepEqual(sizeOf(withPicture), { width: SHARE_WIDTH, height: SHARE_HEIGHT });
  });
});

describe("a link's card", () => {
  /** Red on the left half, blue on the right. */
  const cardOf = (count: number, over: Partial<ShareList> = {}): ShareList => ({
    ...list,
    itemCount: count,
    items: Array.from({ length: count }, (_, i) => ({
      title: `Card ${i}`,
      imageUrl: `https://image.tmdb.org/t/p/w500/${i}.jpg`,
    })),
    ...over,
  });
  const drawnFrom = async (card: ShareList, bytes: Buffer) => {
    const asked: string[] = [];
    const pictures = await fetchPictures(card, async (url) => {
      asked.push(url);
      return new Response(new Uint8Array(bytes), { headers: { "content-type": "image/jpeg" } });
    });
    return { pictures, asked };
  };
  const bytesOf = (found: unknown) =>
    Buffer.from((found as { src: string }).src.split(",")[1] ?? "", "base64");

  it("is a JPEG light enough for every chat, of the card's size", async () => {
    // Noise is the heaviest a photograph can be; this is far past a real one's detail.
    const noise = await sharp({
      create: {
        width: 600,
        height: 400,
        channels: 3,
        background: "#888",
        noise: { type: "gaussian", mean: 128, sigma: 12 },
      },
    })
      .jpeg()
      .toBuffer();
    const card = cardOf(40);
    const { pictures } = await drawnFrom(card, noise);
    const file = await renderShareImage(card, pictures);
    const { format, width, height } = await sharp(file).metadata();
    assert.deepEqual({ format, width, height }, { format: "jpeg", width: 1200, height: 630 });
    assert.ok(file.length < 600 * 1024, `${file.length} bytes`);
  });

  it("cuts each picture to its place's own pixels, at the size the list keeps", async () => {
    const { pictures, asked } = await drawnFrom(cardOf(40), await halves(1200, 800));
    assert.equal(asked.length, 10);
    assert.ok(asked.every((url) => url.includes("/w500/")));
    const { width, height } = await sharp(bytesOf([...pictures.values()][0])).metadata();
    assert.deepEqual({ width, height }, { width: 266, height: 175 });
  });

  it("cuts where the author looked", async () => {
    const card = cardOf(3);
    card.items[0]!.focus = { x: 0.9, y: 0.5, zoom: 3 };
    const { pictures } = await drawnFrom(card, await halves(1200, 800));
    const { dominant } = await sharp(bytesOf([...pictures.values()][0])).stats();
    assert.ok(dominant.b > 200 && dominant.r < 60, JSON.stringify(dominant));
  });

  it("keeps the name of a card whose picture does not open", async () => {
    const card = cardOf(3);
    const { pictures } = await drawnFrom(card, Buffer.from([255, 216, 255, 219, 0, 0]));
    assert.equal(pictures.size, 0);
    assert.match(await renderShareSvg(card, pictures, undefined, true), /Card/);
  });
});

describe("cutFor", () => {
  const tile = { width: 266, height: 175 };
  const cut = async (bytes: Buffer, focus = null) => {
    const looked = await lookAt(bytes);
    const out = await cutFor(bytes, looked, tile, focus);
    const { width, height, format } = await sharp(out).metadata();
    assert.deepEqual({ width, height, format }, { ...tile, format: "jpeg" });
    return { looked, out };
  };
  const pixel = async (bytes: Buffer, left: number, top: number) => [
    ...(await sharp(bytes).extract({ left, top, width: 1, height: 1 }).raw().toBuffer()),
  ];
  const near = (found: number[], wanted: number[]) =>
    assert.ok(
      wanted.every((value, i) => Math.abs((found[i] ?? 0) - value) < 12),
      `${found} for ${wanted}`,
    );

  it("comes out the tile's size from any shape, a long strip and a speck among them", async () => {
    for (const [width, height] of [
      [3000, 2000],
      [40, 30],
      [30, 6000],
      [6000, 30],
      [1, 1],
    ] as const) {
      await cut(await plain(width, height).flatten().jpeg().toBuffer());
    }
  });

  it("reads a photo as its camera meant", async () => {
    const bytes = await plain(2000, 1000)
      .flatten()
      .withMetadata({ orientation: 6 })
      .jpeg()
      .toBuffer();
    const { looked } = await cut(bytes);
    assert.deepEqual([looked.width, looked.height], [1000, 2000]);
  });

  it("shows a logo whole: on light when its edge is empty, else on its edge's colour", async () => {
    const logo = (background: { r: number; g: number; b: number; alpha: number }) =>
      sharp({ create: { width: 400, height: 400, channels: 4, background } })
        .composite([
          {
            input: { create: { width: 380, height: 200, channels: 4, background: "#c01020" } },
          },
        ])
        .png()
        .toBuffer();
    const empty = await cut(await logo({ r: 0, g: 0, b: 0, alpha: 0 }));
    assert.equal(empty.looked.plate, "#eef0f5");
    near(await pixel(empty.out, 3, 3), [238, 240, 245]);
    near(await pixel(empty.out, 133, 87), [192, 16, 32]);
    const green = await cut(await logo({ r: 20, g: 90, b: 40, alpha: 1 }));
    assert.equal(green.looked.plate, "#145a28");
    near(await pixel(green.out, 3, 87), [20, 90, 40]);
  });
});

describe("renderShareSvg", () => {
  const ranking: ShareRanking = {
    kind: "ranking",
    title: "Seven tiers",
    authorName: "Danylo",
    category: "film_tv",
    tiers: ["S", "A", "B", "C", "D", "E", "F"].map((label) => ({
      label,
      caption: null,
      colorLight: "#777777",
    })),
    items: [{ title: "One", imageUrl: null }],
    rows: [[0], [], [], [], [], [], []],
  };

  /** Where the last band of the app's mark is drawn: the brand's lowest edge. */
  const markBottom = (svg: string): number => {
    const band = /<image\b[^>]*href="data:image\/svg\+xml[^>]*>/.exec(svg)?.[0];
    assert.ok(band !== undefined, "the brand's icon is drawn");
    const y = Number(/\by="([\d.]+)"/.exec(band)?.[1]);
    const height = Number(/\bheight="([\d.]+)"/.exec(band)?.[1]);
    const x = Number(/\bx="([\d.]+)"/.exec(band)?.[1]);
    assert.ok(x < SHARE_WIDTH, `the mark starts at x=${x}`);
    return y + height;
  };

  // The padding went outside the 1200×630 box and the footer with it.
  it("keeps the footer with the brand inside the card", async () => {
    const offline: Fetcher = async () => {
      throw new Error("offline");
    };
    assert.ok(markBottom(await renderShareSvg(list, new Map(), offline)) <= SHARE_HEIGHT);
    assert.ok(markBottom(await renderShareSvg(ranking, new Map(), offline)) <= SHARE_HEIGHT);
  });

  // Roboto has no Japanese or emoji: each was a crossed box. Arabic comes with the function.
  it("asks for the fonts and emoji Roboto does not have, and draws anyway when they do not come", async () => {
    resetAssetsForTests();
    const asked: string[] = [];
    const offline: Fetcher = async (url) => {
      asked.push(url);
      throw new Error("offline");
    };
    const svg = await renderShareSvg(
      {
        ...list,
        title: "進撃の巨人 أفضل الأفلام",
        items: [{ title: "🍕 Pizza", imageUrl: null }],
      },
      new Map(),
      offline,
    );
    assert.match(svg, /^<svg/);
    const fonts = asked.filter((url) => url.startsWith("https://fonts.googleapis.com/css2?"));
    assert.ok(
      fonts.some(
        (url) => url.includes("family=Noto+Sans+JP") && url.includes(encodeURIComponent("進撃")),
      ),
      fonts.join("\n"),
    );
    assert.ok(!fonts.some((url) => url.includes("Arabic")), fonts.join("\n"));
    assert.ok(
      asked.some((url) => url.endsWith("/1f355.svg")),
      asked.join("\n"),
    );
  });
});

describe("a card drawn from the kept copies of its pictures (27.12)", () => {
  const at = (id: string) => `https://tieryourlife.com/img/original/published/x/${id}?v=3`;
  /** A bucket with each picture and its four copies, as the site keeps them. */
  const bucketOf = async (shapes: Record<string, [number, number]>, copies = true) => {
    const files = new Map<string, Buffer>();
    for (const [id, [width, height]] of Object.entries(shapes)) {
      const whole = await halves(width, height);
      files.set(`published/x/${id}`, whole);
      for (const wide of copies ? [200, 400, 800, 1200] : []) {
        const small = sharp(whole).resize({ width: wide, withoutEnlargement: true }).webp();
        files.set(`published/x/w${wide}/${id}`, await small.toBuffer());
      }
    }
    const asked: string[] = [];
    const read = smallestRead(
      async (path) => {
        asked.push(path);
        return files.get(path) ?? null;
      },
      async (path) => files.has(path),
    );
    return { files, asked, read };
  };
  const none: Fetcher = () => Promise.reject(new Error("nothing is asked of the network"));
  const listOf = (ids: string[]): ShareList => ({
    ...list,
    itemCount: ids.length,
    items: ids.map((id) => ({ title: id, imageUrl: at(id) })),
  });
  const rankingOf = (ids: string[]): ShareRanking => ({
    kind: "ranking",
    title: "Mine",
    authorName: "",
    category: "games",
    tiers: ["S", "A", "B", "C"].map((label) => ({ label, caption: null, colorLight: "#b03a32" })),
    items: ids.map((id) => ({ title: id, imageUrl: at(id) })),
    rows: [0, 1, 2, 3].map((tier) => ids.map((_, i) => i).filter((i) => i % 4 === tier)),
  });
  const sizeIn = async (pictures: Pictures, id: string) => {
    const one = pictures.get(at(id));
    const src = typeof one === "object" ? one.src : (one ?? "");
    // Come, and not among those drawn.
    if (src === "") return { width: 0, height: 0 };
    const { width, height } = await sharp(
      Buffer.from(src.split(",")[1] ?? "", "base64"),
    ).metadata();
    return { width, height };
  };
  const twelve = Array.from({ length: 12 }, (_, i) => `p${i}`);
  const all = (ids: string[], size: [number, number]) =>
    Object.fromEntries(ids.map((id) => [id, size] as const));

  it("reads copies alone, and draws the same grid of the same places as from the pictures", async () => {
    for (const size of [
      [1200, 800],
      [800, 1200],
    ] as [number, number][]) {
      for (const card of [listOf(twelve), rankingOf(twelve)]) {
        const small = await bucketOf(all(twelve, size));
        const whole = await bucketOf(all(twelve, size), false);
        const fromSmall = await fetchPictures(card, none, publicDns, small.read);
        const fromWhole = await fetchPictures(card, none, publicDns, whole.read);
        assert.ok(
          small.asked.every((path) => /\/w(200|400)\//.test(path)),
          small.asked.join(),
        );
        assert.deepEqual([...fromSmall.keys()].sort(), [...fromWhole.keys()].sort());
        for (const id of twelve.filter((one) => fromWhole.has(at(one)))) {
          const [one, other] = [await sizeIn(fromSmall, id), await sizeIn(fromWhole, id)];
          // A copy's height is a whole number of pixels: a picture may differ by one.
          assert.ok(Math.abs(one.width - other.width) <= 1, `${id}: ${one.width}, ${other.width}`);
          assert.ok(Math.abs(one.height - other.height) <= 1, id);
        }
      }
    }
  });

  it("asks for a larger copy where the first is too small for its place", async () => {
    // Three pictures stand large, and a panorama among them is cut from its middle.
    const three = await bucketOf({ a: [1200, 300], b: [1200, 900], c: [1200, 900] });
    const pictures = await fetchPictures(listOf(["a", "b", "c"]), none, publicDns, three.read);
    assert.ok(three.asked.includes("published/x/w400/a"));
    assert.ok(three.asked.includes("published/x/w1200/a"), three.asked.join());
    assert.ok((await sizeIn(pictures, "a")).width > 300);
    const long = await bucketOf(all(twelve, [1200, 300]));
    await fetchPictures(rankingOf(twelve), none, publicDns, long.read);
    assert.ok(
      long.asked.some((path) => /\/w800\/p0$/.test(path)),
      long.asked.join(),
    );
  });

  it("reads the picture itself while it has no copy, and nothing once the picture is gone", async () => {
    const { files, asked, read } = await bucketOf(all(twelve, [1200, 800]));
    files.delete("published/x/w400/p0");
    files.delete("published/x/p1");
    const pictures = await fetchPictures(listOf(twelve), none, publicDns, read);
    assert.ok(asked.includes("published/x/p0"));
    assert.ok(pictures.has(at("p0")));
    // Its copies are still there, but a picture taken down is shown nowhere.
    assert.ok(files.has("published/x/w400/p1"));
    assert.equal(pictures.has(at("p1")), false);
  });

  it("calls a card late, not whole, when the bucket did not say whether a picture is there", async () => {
    let late = 0;
    const read = smallestRead(
      async () => halves(400, 300),
      () => Promise.reject(new Error("503")),
    );
    const pictures = await fetchPictures(listOf(["a"]), none, publicDns, read, () => void late++);
    assert.equal(pictures.size, 0);
    assert.ok(late > 0);
  });
});

describe("a logo in a ranking's picture (27.12)", () => {
  const logo = (colour: string, second = colour) =>
    sharp(
      Buffer.from(
        `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="400"><rect x="60" y="100" width="500" height="200" fill="${colour}"/><rect x="640" y="100" width="500" height="200" fill="${second}"/></svg>`,
      ),
    )
      .png()
      .toBuffer();

  it("stands on a light plate, or on a dark one where the light would hide a part of it", async () => {
    for (const colour of ["#000000", "#d6336c", "#1c7ed6", "#f08c00"])
      assert.equal(await logoPlate(await logo(colour)), "#eef0f5", colour);
    for (const [one, other] of [["#ffffff"], ["#fafafa", "#e03131"], ["#ffffff", "#f1f3f5"]])
      assert.equal(await logoPlate(await logo(one ?? "", other)), DARK_PLATE, `${one} ${other}`);
    // On either plate half of it is hard to see: the usual one.
    assert.equal(await logoPlate(await logo("#ffffff", "#20242e")), "#eef0f5");
    // The same in a list's picture.
    assert.equal((await lookAt(await logo("#ffffff"))).plate, DARK_PLATE);
  });

  it("is whole in its tile, large and small, while a photograph fills it as before", async () => {
    const files = new Map([
      ["logo", await logo("#d6336c")],
      ["photo", await halves(1200, 400)],
      ["ghost", await plain(600, 600, 0.5).png().toBuffer()],
    ]);
    const at = (id: string) => `https://image.tmdb.org/t/p/w500/${id}.png`;
    const ids = [...files.keys()];
    const card: ShareRanking = {
      kind: "ranking",
      title: "Logos",
      authorName: "",
      category: "games",
      tiers: ["S", "A", "B", "C"].map((label) => ({ label, caption: null, colorLight: "#b03a32" })),
      items: ids.map((id) => ({ title: id, imageUrl: at(id) })),
      rows: [[0, 1, 2], [0, 1], [0], [2]],
    };
    const pictures = await fetchPictures(card, async (url) => {
      const bytes = files.get(/([a-z]+)\.png$/.exec(url)?.[1] ?? "") ?? Buffer.alloc(0);
      return new Response(new Uint8Array(bytes), { headers: { "content-type": "image/png" } });
    });
    const plates = ids.map((id) => {
      const one = pictures.get(at(id));
      return typeof one === "object" ? one.plate : "none";
    });
    // A picture half see-through all over is no logo: it fills its tile.
    assert.deepEqual(plates, ["#eef0f5", undefined, undefined]);
    const svg = await renderShareSvg(card, pictures);
    const drawn = [...svg.matchAll(/<image [^>]*?width="([\d.]+)" height="([\d.]+)"[^>]*>/g)].map(
      ([, width, height]) => [Number(width), Number(height)] as const,
    );
    // Inside its tile of 168 or 68; the photograph, as long, goes over the tile's sides and is cut.
    const long = drawn.filter(([width, height]) => Math.abs(width / height - 3) < 0.1);
    assert.deepEqual(long, [
      [141, 47],
      [504, 168],
      [57, 19],
      [204, 68],
      [57, 19],
    ]);

    // The author's own top row, as large: the same logo whole, the photograph cut to its tile.
    const own: ShareList = {
      ...list,
      itemCount: 3,
      items: card.items.map((item) => ({ ...item, tierIndex: 0 })),
    };
    const row = await fetchPictures(own, async (url) => {
      const bytes = files.get(/([a-z]+)\.png$/.exec(url)?.[1] ?? "") ?? Buffer.alloc(0);
      return new Response(new Uint8Array(bytes), { headers: { "content-type": "image/png" } });
    });
    const inRow = [
      ...(await renderShareSvg(own, row)).matchAll(
        /<image [^>]*?width="([\d.]+)" height="([\d.]+)"[^>]*>/g,
      ),
    ]
      .map(([, width, height]) => [Number(width), Number(height)] as const)
      .filter(([width, height]) => Math.abs(width / height - 3) < 0.1);
    assert.deepEqual(inRow, [
      [113, 38],
      [564, 188],
    ]);
  });
});

describe("sendShareImage", () => {
  it("lets the edge keep a card for a day, so a list taken down does not stay a month", () => {
    const headers: Record<string, string> = {};
    const response = {
      setHeader: (name: string, value: string) => void (headers[name] = value),
      status: () => response,
      send: () => response,
    };
    sendShareImage(response as unknown as ExpressResponse, {
      bytes: Buffer.from([1]),
      whole: true,
    });
    assert.equal(headers["Cache-Control"], "public, max-age=86400, s-maxage=86400");
    assert.equal(headers["Content-Type"], "image/png");
    // A link's card is a JPEG under the same kind of address.
    sendShareImage(response as unknown as ExpressResponse, {
      bytes: Buffer.from([255, 216, 255, 224]),
      whole: false,
    });
    assert.equal(headers["Content-Type"], "image/jpeg");
    // One a picture was late for: the next to ask gets it whole.
    assert.equal(headers["Cache-Control"], "public, max-age=60, s-maxage=60");
  });
});

describe("shareImageFor", () => {
  const poster = () => plain(40, 60).flatten().jpeg().toBuffer();
  const shelf = () => {
    const files = new Map<string, Buffer>();
    const bucket: ShareShelf = {
      file: (path) => ({
        exists: async () => [files.has(path)],
        download: async () => {
          const bytes = files.get(path);
          if (bytes === undefined) throw Object.assign(new Error("none"), { code: 404 });
          return [bytes];
        },
        save: async (bytes) => void files.set(path, bytes),
      }),
      getFiles: async ({ prefix }) => [
        [...files.keys()]
          .filter((name) => name.startsWith(prefix))
          .map((name) => ({ name, delete: async () => files.delete(name) })),
      ],
    };
    return { files, bucket };
  };
  const drawn = (bucket: ShareShelf, fetchImpl: Fetcher) =>
    shareImageFor("l", "abc", 2, async () => list, fetchImpl, [], 10, bucket);
  const kept = "share/l/abc/2.10.png";

  it("does not keep a card a picture was late for: the next one asked for is whole, and kept", async () => {
    const { files, bucket } = shelf();
    files.set("share/l/abc/1.10.png", Buffer.from([1]));
    const bytes = await poster();
    for (const failing of [
      answering(503, "text/plain", 1),
      answering(429, "text/plain", 1),
      async () => Promise.reject(new TypeError("no connection")),
    ] as Fetcher[]) {
      const partial = await drawn(bucket, failing);
      assert.equal(partial?.whole, false);
      assert.deepEqual([...files.keys()], ["share/l/abc/1.10.png"]);
    }
    const whole = await drawn(
      bucket,
      async () =>
        new Response(new Uint8Array(bytes), { headers: { "content-type": "image/jpeg" } }),
    );
    assert.equal(whole?.whole, true);
    assert.ok(files.has(kept));
    // The version before goes on its own time.
    await new Promise((later) => setTimeout(later, 5));
    assert.deepEqual([...files.keys()], [kept]);
    // Read from now on, whatever its pictures' server says.
    assert.deepEqual(await drawn(bucket, answering(503, "text/plain", 1)), whole);
  });

  it("says in the log how long a drawing took, and nothing for a kept one", async (t) => {
    const { bucket } = shelf();
    const log = t.mock.method(console, "log", () => undefined);
    await drawn(bucket, answering(404, "text/plain", 1));
    await drawn(bucket, answering(404, "text/plain", 1));
    assert.equal(log.mock.callCount(), 1);
    const said = JSON.parse(String(log.mock.calls[0]?.arguments[0])) as Record<string, unknown>;
    assert.equal(said.message, "Share image drawn");
    assert.equal(said.kind, "l");
    assert.ok(Number(said.picturesMs) >= 0 && Number(said.drawingMs) > 0);
  });

  it("keeps a card whose picture is gone for good, with the name in its place", async () => {
    const { files, bucket } = shelf();
    const image = await drawn(bucket, answering(404, "text/plain", 1));
    assert.equal(image?.whole, true);
    assert.ok(files.has(kept));
  });

  it("does not wait for the older copies to go, nor mind their refusal", async () => {
    const { files, bucket } = shelf();
    const stuck: ShareShelf = { ...bucket, getFiles: () => new Promise(() => undefined) };
    assert.equal((await drawn(stuck, answering(404, "text/plain", 1)))?.whole, true);
    files.clear();
    const refused: ShareShelf = { ...bucket, getFiles: () => Promise.reject(new Error("no")) };
    assert.equal((await drawn(refused, answering(404, "text/plain", 1)))?.whole, true);
  });
});

describe("discardOlderCopies", () => {
  const shelfOf = (names: string[], failing: string[] = []) => {
    const deleted: string[] = [];
    const asked: string[] = [];
    const shelf: CopyShelf = {
      getFiles: async ({ prefix }) => {
        asked.push(prefix);
        return [
          names
            .filter((name) => name.startsWith(prefix))
            .map((name) => ({
              name,
              delete: async () => {
                if (failing.includes(name)) throw new Error("refused");
                deleted.push(name);
              },
            })),
          null,
          {},
        ] as const;
      },
    };
    return { shelf, deleted, asked };
  };

  it("removes every earlier copy in the card's own folder and keeps the new one", async () => {
    const { shelf, deleted, asked } = shelfOf([
      "share/l/abc/17.png",
      "share/l/abc/17.3.png",
      "share/l/abc/21.3.png",
      "share/l/abcd/5.3.png",
      "share/r/abc/9.3.png",
    ]);
    const removed = await discardOlderCopies(shelf, "l", "abc", "share/l/abc/21.3.png");
    assert.equal(removed, 2);
    assert.deepEqual(deleted.sort(), ["share/l/abc/17.3.png", "share/l/abc/17.png"]);
    assert.deepEqual(asked, ["share/l/abc/"]);
  });

  it("does nothing when the new copy is the only one", async () => {
    const { shelf, deleted } = shelfOf(["share/r/xfruzbap/0.3.png"]);
    assert.equal(await discardOlderCopies(shelf, "r", "xfruzbap", "share/r/xfruzbap/0.3.png"), 0);
    assert.deepEqual(deleted, []);
  });

  it("lets a refusal be heard, so the caller can say the folder was not tidied", async () => {
    const { shelf } = shelfOf(
      ["share/l/abc/1.3.png", "share/l/abc/2.3.png"],
      ["share/l/abc/1.3.png"],
    );
    await assert.rejects(discardOlderCopies(shelf, "l", "abc", "share/l/abc/2.3.png"), /refused/);
  });
});

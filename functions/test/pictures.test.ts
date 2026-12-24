import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Response } from "express";
import { picturePathOf, sendPicture, storagePictures, type PictureDeps } from "../src/pictures";
import { mediaSrc, storedPublicMedia } from "../src/publicMedia";

interface Answer {
  status: number;
  body: unknown;
  headers: Record<string, string>;
}

async function ask(segments: string[], deps: PictureDeps): Promise<Answer> {
  const answer: Answer = { status: 0, body: undefined, headers: {} };
  const response = {
    status(code: number) {
      answer.status = code;
      return response;
    },
    json(value: unknown) {
      answer.body = value;
      return response;
    },
    send(value: unknown) {
      answer.body = value;
      return response;
    },
    setHeader(name: string, value: string) {
      answer.headers[name] = value;
      return response;
    },
  };
  await sendPicture(response as unknown as Response, segments, deps);
  return answer;
}

const stored = new Map([["sections/anime/a07ab72c-b533", Buffer.from("anime")]]);
const deps = (): PictureDeps & { asked: string[]; shrunk: number[] } => {
  const asked: string[] = [];
  const shrunk: number[] = [];
  return {
    asked,
    shrunk,
    read: async (path) => {
      asked.push(path);
      return stored.get(path) ?? null;
    },
    shrink: async (bytes, width) => {
      shrunk.push(width);
      return Buffer.concat([bytes, Buffer.from(`@${width}`)]);
    },
  };
};

describe("pictures through the site's address", () => {
  it("maps old addresses for this bucket and keeps private references outside the public endpoint", () => {
    const prefix =
      "https://firebasestorage.googleapis.com/v0/b/tieryourlife.firebasestorage.app/o/";
    const name = "w-" + "a".repeat(32) + "_p_" + "b".repeat(36);
    for (const kind of ["published", "avatars", "sections", "topics"]) {
      const old = prefix + kind + "%2Fabc%2F" + name + "?alt=media";
      assert.equal(mediaSrc(old), "/img/original/" + kind + "/abc/" + name);
    }
    for (const url of [
      prefix + "users%2Fabc%2Fpictures%2Fp?alt=media&token=private",
      prefix + "proposals%2Fabc%2Fp?alt=media&token=private",
      prefix + "published%2F..%2Fp?alt=media",
      prefix + "published%2Fa%2Fp%252Fprivate?alt=media",
      prefix + "published%2Fa%2Fp",
      prefix.replace("tieryourlife.firebasestorage.app", "other-bucket") +
        "published%2Fa%2Fp?alt=media",
      "https://example.test/a.jpg",
      "https://tieryourlife.com/img/original/users/abc/p",
      "https://tieryourlife.com/img/original/published/../p",
      "https://tieryourlife.com/img/original/published/a/p/q",
      "https://tieryourlife.com/img/480/sections/a/p",
      "https://example.test/img/original/published/a/p",
      "http://tieryourlife.com/img/original/published/a/p",
    ]) {
      assert.equal(storedPublicMedia(url), null);
      assert.equal(mediaSrc(url), url);
    }
  });

  // Since 20.11 the backend names pictures by the site's address (Proxy #179):
  // read as the same bucket path on every host the site has had (27.11).
  it("reads the site's own /img/original/ addresses on its hosts as the bucket path", () => {
    for (const host of [
      "tieryourlife.com",
      "www.tieryourlife.com",
      "tieryourlife.web.app",
      "tieryourlife.firebaseapp.com",
    ]) {
      assert.equal(
        storedPublicMedia(`https://${host}/img/original/sections/anime/a07ab72c-1`),
        "sections/anime/a07ab72c-1",
      );
      assert.equal(
        storedPublicMedia(`https://${host}/img/original/published/L1/p-2?v=3#x`),
        "published/L1/p-2",
      );
      assert.equal(
        mediaSrc(`https://${host}/img/original/topics/t1/p`),
        "/img/original/topics/t1/p",
      );
    }
  });

  it("serves only raster originals from one explicitly public object, with bounded caching", async () => {
    const bytes = Buffer.from([0xff, 0xd8, 0xff, 0xdb]);
    const fake = {
      ...deps(),
      read: async (p: string, limit?: number) => {
        assert.ok(p === "published/list/pic" || p === "published/catalogue/w-0123", p);
        assert.equal(limit, 4 * 1024 * 1024);
        return bytes;
      },
    };
    const got = await ask(["original", "published", "list", "pic"], fake);
    assert.equal(got.status, 200);
    assert.equal(got.body, bytes);
    assert.equal(got.headers["Content-Type"], "image/jpeg");
    assert.equal(got.headers["X-Content-Type-Options"], "nosniff");
    // A year in the browser, a minute at the shared CDN, so a takedown reaches everyone new within a minute.
    assert.equal(got.headers["Cache-Control"], "public, max-age=31536000, s-maxage=60, immutable");
    assert.deepEqual(fake.shrunk, []);
    // A board's shared catalogue copy is never taken down: a week at the CDN.
    const shared = await ask(["original", "published", "catalogue", "w-0123"], fake);
    assert.equal(shared.status, 200);
    assert.equal(
      shared.headers["Cache-Control"],
      "public, max-age=31536000, s-maxage=604800, immutable",
    );
    const bad = await ask(["original", "published", "list", "pic"], {
      ...fake,
      read: async () => Buffer.from("<svg onload='alert(1)'/>"),
    });
    assert.equal(bad.status, 404);
    for (const path of [
      ["users", "uid", "pic"],
      ["proposals", "id", "p"],
      ["share", "r", "x"],
      ["avatars", "..", "p"],
      ["published", "id", "p", "more"],
    ]) {
      const denied = deps();
      assert.equal((await ask(["original", ...path], denied)).status, 404);
      assert.deepEqual(denied.asked, []);
    }
  });
  it("keeps only a published list's original in the browser for a year; avatars, sections and topics are asked again", async () => {
    const bytes = Buffer.from([0xff, 0xd8, 0xff, 0xdb]);
    for (const kind of ["avatars", "sections", "topics"]) {
      const got = await ask(["original", kind, "abc", "pic"], {
        ...deps(),
        read: async () => bytes,
      });
      assert.equal(got.status, 200, kind);
      assert.equal(
        got.headers["Cache-Control"],
        "public, max-age=0, s-maxage=60, must-revalidate",
        kind,
      );
    }
    const missing = await ask(["original", "published", "list", "gone"], {
      ...deps(),
      read: async () => null,
    });
    assert.equal(missing.status, 404);
    assert.equal(missing.headers["Cache-Control"], "public, max-age=60, s-maxage=60");
  });

  it("sends a published card picture at a tile's width, cached as its original is (Designer, 25.11)", async () => {
    const bytes = Buffer.from([0xff, 0xd8, 0xff, 0xdb]);
    const limits: (number | undefined)[] = [];
    const fake = {
      ...deps(),
      read: async (p: string, limit?: number) => {
        limits.push(limit);
        return p === "published/list/pic" || p === "published/catalogue/w-0123" ? bytes : null;
      },
    };
    const small = await ask(["200", "published", "list", "pic"], fake);
    assert.equal(small.status, 200);
    assert.equal(small.headers["Content-Type"], "image/webp");
    assert.equal(small.headers["X-Content-Type-Options"], "nosniff");
    // A takedown reaches everyone new within a minute, as with the original.
    assert.equal(
      small.headers["Cache-Control"],
      "public, max-age=31536000, s-maxage=60, immutable",
    );
    const shared = await ask(["400", "published", "catalogue", "w-0123"], fake);
    assert.equal(
      shared.headers["Cache-Control"],
      "public, max-age=31536000, s-maxage=604800, immutable",
    );
    assert.deepEqual(fake.shrunk, [200, 400]);
    assert.deepEqual(limits, [4 * 1024 * 1024, 4 * 1024 * 1024]);
    // Not a raster picture, another width, another folder: nothing made.
    const svg = { ...fake, read: async () => Buffer.from("<svg onload='alert(1)'/>") };
    assert.equal((await ask(["200", "published", "list", "pic"], svg)).status, 404);
    for (const segments of [
      ["300", "published", "list", "pic"],
      ["480", "published", "list", "pic"],
      ["200", "avatars", "me", "face"],
      ["200", "users", "me", "pic"],
      ["200", "published", "..", "pic"],
    ]) {
      const denied = deps();
      assert.equal((await ask(segments, denied)).status, 404, segments.join("/"));
      assert.deepEqual(denied.shrunk, []);
    }
  });

  it("names a section's or a topic's picture in the bucket, and nothing else", () => {
    assert.equal(picturePathOf("sections", "film_tv", "579c-14"), "sections/film_tv/579c-14");
    assert.equal(picturePathOf("topics", "AbC123", "p1"), "topics/AbC123/p1");
    assert.equal(picturePathOf("users", "me", "p1"), null);
    assert.equal(picturePathOf("sections", "..", "p1"), null);
    assert.equal(picturePathOf("sections", "a/b", "p1"), null);
    assert.equal(picturePathOf("sections", "anime", ""), null);
  });

  it("sends a picture shrunk to the width asked, kept for a year", async () => {
    const fake = deps();
    const answer = await ask(["480", "sections", "anime", "a07ab72c-b533"], fake);
    assert.equal(answer.status, 200);
    assert.equal(String(answer.body), "anime@480");
    assert.equal(answer.headers["Content-Type"], "image/webp");
    assert.match(
      answer.headers["Cache-Control"] ?? "",
      /public, max-age=31536000, s-maxage=31536000, immutable/,
    );
    assert.deepEqual(fake.shrunk, [480]);
  });

  it("makes the three widths a phone's tile chooses from, sections and topics alike", async () => {
    for (const width of ["480", "800", "1600"]) {
      for (const kind of ["sections", "topics"]) {
        const fake = {
          ...deps(),
          read: async (path: string) =>
            path === `${kind}/anime/a07ab72c-b533` ? Buffer.from("anime") : null,
        };
        const answer = await ask([width, kind, "anime", "a07ab72c-b533"], fake);
        assert.equal(answer.status, 200, `${width} ${kind}`);
        assert.equal(String(answer.body), `anime@${width}`);
        assert.deepEqual(fake.shrunk, [Number(width)]);
      }
    }
  });

  it("answers 404, kept a minute, for a width it does not make or a picture not there", async () => {
    for (const segments of [
      ["300", "sections", "anime", "a07ab72c-b533"],
      ["480", "users", "anime", "a07ab72c-b533"],
      ["480", "sections", "anime", "missing"],
      ["480", "sections", "anime"],
    ]) {
      const fake = deps();
      const answer = await ask(segments, fake);
      assert.equal(answer.status, 404, segments.join("/"));
      assert.equal(answer.headers["Cache-Control"], "public, max-age=60, s-maxage=60");
      assert.deepEqual(fake.shrunk, []);
    }
  });

  it("reads the bucket, taking a missing file for none and passing other failures on", async () => {
    const files = new Map<string, () => Promise<[Buffer]>>([
      ["sections/a/p", async () => [Buffer.from("ok")]],
      ["sections/b/p", async () => Promise.reject(Object.assign(new Error("gone"), { code: 404 }))],
      ["sections/c/p", async () => Promise.reject(Object.assign(new Error("down"), { code: 503 }))],
    ]);
    const pictures = storagePictures(() => ({
      file: (path) => ({ download: files.get(path) ?? (async () => [Buffer.from("")]) }),
    }));
    assert.equal(String(await pictures.read("sections/a/p")), "ok");
    assert.equal(await pictures.read("sections/b/p"), null);
    await assert.rejects(pictures.read("sections/c/p"), /down/);
  });

  it("caps original downloads at one byte past the maximum, before returning bytes to a client", async () => {
    const deps = storagePictures(() => ({
      file: () => ({
        download: async (options) => {
          assert.deepEqual(options, { start: 0, end: 2, decompress: false, validation: false });
          return [Buffer.from("abc")];
        },
      }),
    }));
    assert.equal(await deps.read("published/l/p", 2), null);
  });

  it("shrinks a wide picture to the width, and leaves a narrow one its own size", async () => {
    const { default: sharp } = await import("sharp");
    const wide = await sharp({
      create: { width: 1600, height: 1000, channels: 3, background: "#336699" },
    })
      .webp()
      .toBuffer();
    const pictures = storagePictures(() => ({ file: () => ({ download: async () => [wide] }) }));
    const small = await sharp(await pictures.shrink(wide, 480)).metadata();
    assert.deepEqual([small.width, small.height, small.format], [480, 300, "webp"]);
    const whole = await sharp(await pictures.shrink(wide, 1600)).metadata();
    assert.deepEqual([whole.width, whole.height], [1600, 1000]);
    const narrow = await sharp(
      await pictures.shrink(await pictures.shrink(wide, 480), 1600),
    ).metadata();
    assert.equal(narrow.width, 480);
  });
});

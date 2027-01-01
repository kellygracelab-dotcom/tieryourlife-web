import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mediaSrc } from "../../../functions/src/publicMedia";
import { sizedFor, TILE_BOX } from "../../lib/pictureSize";
import { ownPictureRef } from "../../lib/privatePictureRef";
import { coversOf, shownCopies } from "./shareCovers";

const mocks = vi.hoisted(() => ({
  shown: vi.fn<(path: string) => string | undefined>(),
  bytes: vi.fn(),
}));
vi.mock("../../ui/MediaImage", () => ({ shownPrivatePicture: mocks.shown }));
vi.mock("../../lib/privatePictureBytes", () => ({ privatePictureBytes: mocks.bytes }));

/** What each address answers: a photo's width, 0 for none, null for silence. */
let answers: (url: string) => number | null;
let asked: string[];
/** How tall the photos are to their width. */
let shape: number;
let waiting: number;
let most: number;

class Photo {
  crossOrigin = "";
  naturalWidth = 0;
  naturalHeight = 0;
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  set src(url: string) {
    asked.push(url.replace(document.baseURI, "/"));
    most = Math.max(most, (waiting += 1));
    const width = answers(url);
    if (width === null) return;
    setTimeout(() => {
      waiting -= 1;
      this.naturalWidth = width;
      this.naturalHeight = Math.round(width * shape);
      if (width === 0) this.onerror?.();
      else this.onload?.();
    });
  }
}

const tile = { width: 60, height: 87 };
const card = (id: string) => `https://tieryourlife.com/img/original/published/L1/${id}`;
/** The address the board's tile has for a card's picture. */
const onBoard = (url: string) =>
  new URL(mediaSrc(sizedFor(url, TILE_BOX).src), document.baseURI).href;

beforeEach(() => {
  asked = [];
  shape = 1;
  waiting = 0;
  most = 0;
  answers = () => 400;
  mocks.shown.mockReset();
  mocks.bytes.mockReset();
  vi.stubGlobal("Image", Photo);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("shownCopies", () => {
  it("knows which copy the browser took for each picture on the page, and leaves out what has not come", () => {
    const images = [
      { src: "a", currentSrc: "a-200", complete: true, naturalWidth: 200 },
      { src: "b", currentSrc: "", complete: true, naturalWidth: 90 },
      { src: "c", currentSrc: "c-200", complete: false, naturalWidth: 0 },
      { src: "d", currentSrc: "d-200", complete: true, naturalWidth: 0 },
    ];
    expect([...shownCopies({ images } as unknown as Document)]).toEqual([
      ["a", "a-200"],
      ["b", "b"],
    ]);
  });
});

describe("coversOf", () => {
  it("takes the very copy the board shows, and asks for nothing else", async () => {
    const copy = "https://tieryourlife.com/img/200/published/L1/p1?v=3";
    const load = coversOf(new Map([[onBoard(card("p1")), copy]]));
    answers = () => 200;
    const cover = await load(card("p1"), tile, null);
    expect(asked).toEqual([copy]);
    expect(cover!.size).toEqual({ width: 200, height: 200 });
  });

  it("asks for the next copy up where the board's would be soft, and keeps the board's if none comes", async () => {
    const copy = "https://tieryourlife.com/img/200/published/L1/p1?v=3";
    const shown = new Map([[onBoard(card("p1")), copy]]);
    const large = { width: 300, height: 436 };
    answers = (url) => (url === copy ? 200 : 800);
    expect((await coversOf(shown)(card("p1"), large, null))!.size!.width).toBe(800);
    expect(asked).toHaveLength(2);

    answers = (url) => (url === copy ? 200 : 0);
    expect((await coversOf(shown)(card("p1"), large, null))!.size!.width).toBe(200);
  });

  it("asks for a wide photo's next copy, never for the original a copy would do for", async () => {
    shape = 2 / 3;
    const widthOf = (url: string) => Number(/img\/(\d+)\//.exec(url)?.[1] ?? 1000);
    answers = widthOf;
    const copy = "https://tieryourlife.com/img/200/published/L1/p1?v=3";
    const shown = new Map([[onBoard(card("p1")), copy]]);
    // 200 × 133 in a tile 189 tall: too soft, though the tile is not wider than the copy.
    const cover = await coversOf(shown)(card("p1"), { width: 130, height: 189 }, null);
    expect(asked.map(widthOf)).toEqual([200, 400]);
    expect(cover!.size!.width).toBe(400);
  });

  it("asks for the smallest copy that is large enough when the card has not been on the screen", async () => {
    await coversOf(new Map())(card("p1"), tile, null);
    await coversOf(new Map())(card("p1"), tile, { x: 0.5, y: 0.5, zoom: 3 });
    expect(asked.map((url) => /img\/(\w+)\//.exec(url)?.[1])).toEqual(["200", "400"]);
  });

  it("goes around a copy in the cache that a canvas may not read, and gives up after that", async () => {
    answers = (url) => (url.includes("canvas=1") ? 300 : 0);
    expect(await coversOf(new Map())("https://img.test/a.jpg?alt=media", tile, null)).not.toBe(
      null,
    );
    expect(asked.at(-1)).toMatch(/canvas=1$/);
    answers = () => 0;
    expect(await coversOf(new Map())("https://img.test/b.jpg", tile, null)).toBeNull();
  });

  it("takes one's own photo from the page, and reads it only when the page has none", async () => {
    Object.assign(URL, { createObjectURL: () => "blob:read", revokeObjectURL: vi.fn() });
    mocks.shown.mockReturnValueOnce("blob:shown");
    mocks.bytes.mockResolvedValue(new Blob(["photo"]));
    const url = ownPictureRef("me", "p1");
    await coversOf(new Map())(url, tile, null);
    expect(asked).toEqual(["blob:shown"]);
    expect(mocks.bytes).not.toHaveBeenCalled();
    await coversOf(new Map())(url, tile, null);
    expect(asked).toEqual(["blob:shown", "blob:read"]);
    delete (URL as Partial<typeof URL>).createObjectURL;
    delete (URL as Partial<typeof URL>).revokeObjectURL;
  });

  it("cuts a large photo to its tile, and lets the cut go once it is drawn", async () => {
    const close = vi.fn();
    const small = vi.fn(async (..._args: unknown[]) => ({ close }));
    vi.stubGlobal("createImageBitmap", small);
    answers = () => 1000;
    const cover = await coversOf(new Map())("https://img.test/a.jpg", tile, null);
    expect(cover!.size).toBeNull();
    expect(small.mock.calls[0]!.at(-1)).toMatchObject({ resizeWidth: 60, resizeHeight: 87 });
    cover!.done();
    expect(close).toHaveBeenCalledTimes(1);

    // Refused by the browser: the photo itself.
    small.mockRejectedValueOnce(new Error("no"));
    const whole = await coversOf(new Map())("https://img.test/a.jpg", tile, null);
    expect(whole!.size).toEqual({ width: 1000, height: 1000 });
  });

  it("asks for so many at a time, and for all of them in the end", async () => {
    const load = coversOf(new Map());
    const all = Array.from({ length: 100 }, (_, n) => load(`https://img.test/${n}`, tile, null));
    expect((await Promise.all(all)).every((cover) => cover !== null)).toBe(true);
    expect(asked).toHaveLength(100);
    expect(most).toBe(24);
  });

  it("does without the ones that do not answer rather than wait for ever", async () => {
    vi.useFakeTimers();
    answers = () => null;
    const load = coversOf(new Map(), undefined, 5_000);
    const all = Promise.all(
      Array.from({ length: 60 }, (_, n) => load(`https://img.test/${n}`, tile, null)),
    );
    await vi.advanceTimersByTimeAsync(5_000);
    expect(await all).toEqual(Array.from({ length: 60 }, () => null));
    expect(asked).toHaveLength(24);
  });

  it("asks for nothing more once the window is gone", async () => {
    const gone = new AbortController();
    const load = coversOf(new Map(), gone.signal);
    const all = Array.from({ length: 50 }, (_, n) => load(`https://img.test/${n}`, tile, null));
    gone.abort();
    expect((await Promise.all(all)).every((cover) => cover === null)).toBe(true);
    expect(asked).toHaveLength(24);
  });
});

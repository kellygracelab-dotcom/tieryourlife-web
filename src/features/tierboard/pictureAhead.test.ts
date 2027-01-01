import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { forgetPicturesCome, sizeCame } from "../../lib/picturesCome";
import { aheadFor, askLarge, forgetAheadForTests } from "./pictureAhead";

const PUBLISHED = "https://image.tmdb.org/t/p/w342/poster.jpg";
/** As the view knows it; asked for, it has TMDB's readable address (publicMedia.ts). */
const LARGE = "https://image.tmdb.org/t/p/w780/poster.jpg";
const small = { src: "small", width: 200, height: 300 };
let asked: { src: string; onload?: () => void; onerror?: () => void }[] = [];

beforeEach(() => {
  asked = [];
  forgetAheadForTests();
  forgetPicturesCome();
  vi.stubGlobal(
    "Image",
    class {
      naturalWidth = 780;
      naturalHeight = 1170;
      private address = "";
      get src() {
        return this.address;
      }
      set src(value: string) {
        this.address = value;
        asked.push(this as never);
      }
    },
  );
});
afterEach(() => vi.unstubAllGlobals());

describe("a card's large picture asked for ahead", () => {
  it("is asked for once, and its size is known when it has come", () => {
    askLarge(PUBLISHED, small);
    askLarge(PUBLISHED, small);
    expect(asked.map((one) => one.src)).toEqual([`${LARGE}?cors=1`]);
    asked[0]!.onload!();
    expect(sizeCame(LARGE)).toEqual({ width: 780, height: 1170 });
  });

  it("is the one the view shows where it wants nearly the same width, and no other", () => {
    askLarge(PUBLISHED, small);
    const wide = Math.ceil((window.innerHeight - 96) * (2 / 3));
    expect(aheadFor(PUBLISHED, wide * 1.05)).toBe(LARGE);
    expect(aheadFor(PUBLISHED, wide * 2)).toBeNull();
  });

  it("is asked for again after it failed", () => {
    askLarge(PUBLISHED, small);
    asked[0]!.onerror!();
    askLarge(PUBLISHED, small);
    expect(asked).toHaveLength(2);
  });

  it("is not for a card without a picture, nor for one who saves traffic", () => {
    askLarge(null, null);
    Object.defineProperty(navigator, "connection", {
      value: { saveData: true },
      configurable: true,
    });
    askLarge(PUBLISHED, small);
    Reflect.deleteProperty(navigator, "connection");
    expect(asked).toEqual([]);
  });
});

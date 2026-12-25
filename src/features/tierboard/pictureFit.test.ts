import { describe, expect, it } from "vitest";
import { likelyLarge, pictureOnTile, pixelsWide, wholeSize } from "./pictureFit";

describe("the size a whole picture is drawn at", () => {
  it("fits it in its room, never cut", () => {
    expect(wholeSize({ width: 360, height: 500 }, { width: 1200, height: 800 }, 1)).toEqual({
      width: 360,
      height: 240,
    });
    expect(wholeSize({ width: 1000, height: 600 }, { width: 800, height: 1200 }, 1)).toEqual({
      width: 400,
      height: 600,
    });
  });

  it("stretches a small file 1.25 times at most, counting the screen's own pixels", () => {
    expect(wholeSize({ width: 1400, height: 900 }, { width: 200, height: 300 }, 1)).toEqual({
      width: 250,
      height: 375,
    });
    const dense = wholeSize({ width: 1400, height: 900 }, { width: 200, height: 300 }, 2);
    expect(dense).toEqual({ width: 125, height: 187.5 });
  });

  it("takes a small copy's shape for the large one's until that has come", () => {
    expect(likelyLarge({ width: 100, height: 200 })).toEqual({ width: 600, height: 1200 });
  });

  it("asks for as many pixels as the room and the screen can show", () => {
    expect(pixelsWide({ width: 360, height: 600 }, { width: 2, height: 3 }, 3)).toBe(1080);
    expect(pixelsWide({ width: 1200, height: 600 }, { width: 2, height: 3 }, 1)).toBe(400);
    expect(pixelsWide({ width: 1200, height: 600 }, null, 1)).toBe(600);
  });
});

describe("the small picture on a card's tile", () => {
  it("is the one that has come, and none for a card without one", () => {
    const tile = document.createElement("button");
    expect(pictureOnTile(null)).toBeNull();
    expect(pictureOnTile(tile)).toBeNull();
    tile.innerHTML = '<span class="focused-picture"><img src="https://img.test/a.jpg"></span>';
    const image = tile.querySelector("img")!;
    Object.defineProperties(image, {
      complete: { value: true, configurable: true },
      naturalWidth: { value: 0, configurable: true },
      naturalHeight: { value: 0, configurable: true },
    });
    expect(pictureOnTile(tile)).toBeNull();
    Object.defineProperties(image, { naturalWidth: { value: 40 }, naturalHeight: { value: 60 } });
    expect(pictureOnTile(tile)).toEqual({ src: "https://img.test/a.jpg", width: 40, height: 60 });
  });
});

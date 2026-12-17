import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readiedFrom } from "./PictureDialog";

// The picture window's Upload and Find a picture (Proxy #268, 17.12.2026): any
// shape at least 960 × 600 goes up whole; each place is cut from it by the focus.

const loaded = (width: number, height: number) =>
  ({ naturalWidth: width, naturalHeight: height }) as HTMLImageElement;

beforeEach(() => {
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: vi.fn(() => "blob:made") }));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the picture window's picture", () => {
  it.each([
    ["4:3", 1600, 1200],
    ["3:1", 3000, 1000],
  ])("takes a %s picture whole, not a 16:10 part of it", async (_, width, height) => {
    const bytes = new Blob(["webp"], { type: "image/webp" });
    const crop = vi.fn(async () => bytes);
    await expect(readiedFrom(loaded(width, height), crop)).resolves.toEqual({
      bytes,
      url: "blob:made",
    });
    expect(crop).toHaveBeenCalledWith(expect.anything(), { left: 0, top: 0, width, height });
  });

  it("refuses one under 960 × 600 by its size, before anything is drawn", async () => {
    const crop = vi.fn(async () => new Blob());
    await expect(readiedFrom(loaded(900, 700), crop)).resolves.toEqual({
      refused: "This picture is 900 × 700 px. Choose one at least 960 × 600 px.",
    });
    await expect(readiedFrom(loaded(3000, 500), crop)).resolves.toEqual({
      refused: "This picture is 3,000 × 500 px. Choose one at least 960 × 600 px.",
    });
    expect(crop).not.toHaveBeenCalled();
  });

  it("says a picture the page cannot draw isn't one it can read", async () => {
    const crop = vi.fn(async () => {
      throw new Error("tainted");
    });
    await expect(readiedFrom(loaded(1600, 1000), crop)).resolves.toEqual({
      refused: "That isn’t a picture this page can read.",
    });
  });
});

import { describe, expect, it, vi } from "vitest";
import { ownPictureRef } from "./privatePictureRef";
import {
  carryPickedPicture,
  pickedPicture,
  pictureBefore,
  rememberPickedPicture,
} from "./pickedPictures";

describe("temporary board previews", () => {
  it("carries a public thumbnail into its private copy only for the owner", () => {
    const draw = vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
      drawImage: vi.fn(),
    } as unknown as CanvasRenderingContext2D);
    try {
      const canvas = document.createElement("canvas");
      const thumb = "https://img.test/public.png";
      const mine = ownPictureRef("first", "photo");
      rememberPickedPicture(thumb, canvas);
      carryPickedPicture(thumb, mine);
      expect(pickedPicture(mine, "first")).toBeDefined();
      expect(pickedPicture(mine, null)).toBeUndefined();
      expect(pickedPicture(mine, "second")).toBeUndefined();
      carryPickedPicture(mine, "https://img.test/other.png");
      expect(pickedPicture("https://img.test/other.png", null)).toBeUndefined();
    } finally {
      draw.mockRestore();
    }
  });

  it("knows where a picture moved from, never a private address", () => {
    const poster = "https://img.test/poster.jpg";
    const copy = "https://img.test/copy.jpg";
    expect(pictureBefore(copy)).toBeUndefined();
    carryPickedPicture(poster, copy);
    expect(pictureBefore(copy)).toBe(poster);
    carryPickedPicture(ownPictureRef("first", "photo"), "https://img.test/leak.jpg");
    expect(pictureBefore("https://img.test/leak.jpg")).toBeUndefined();
    expect(pictureBefore(null)).toBeUndefined();
  });
});

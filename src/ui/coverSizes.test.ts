import { describe, expect, it } from "vitest";
import { neededWidth, settledSizes } from "./coverSizes";

describe("neededWidth", () => {
  const tile = { width: 88, height: 124 };

  it("takes a covering poster as wide as its tile", () => {
    expect(neededWidth(tile, "cover", 2 / 3)).toBe(88);
  });

  it("takes a covering wide picture as wide as the tile's height makes it", () => {
    expect(neededWidth(tile, "cover", 1.5)).toBe(186);
    expect(neededWidth(tile, "cover", 1)).toBe(124);
  });

  it("takes a picture not loaded yet for a poster", () => {
    expect(neededWidth({ width: 40, height: 90 }, "cover", null)).toBe(60);
  });

  it("takes a stretched picture, placed at its focus, as wide as its box", () => {
    expect(neededWidth({ width: 300, height: 124 }, "fill", 1.5)).toBe(300);
  });
});

describe("settledSizes", () => {
  it("takes the first width a picture is measured at", () => {
    expect(settledSizes(null, 110.4)).toBe("111px");
  });

  it("does not round a whole width up by a float's error", () => {
    expect(settledSizes(null, (90 * 110) / 90 + 1e-12)).toBe("110px");
  });

  it("keeps its sizes through the rounding its own copy reads back (Pizza styles, 29.11)", () => {
    // The 200 copy at 110px reads 110 × 90, at 111px 111 × 91: 110.0 and 109.8 wide.
    let sizes = settledSizes(null, 90 * (110 / 90));
    for (let i = 0; i < 10; i++) {
      const read = sizes === "110px" ? 90 * (111 / 91) : 90 * (110 / 90) + 1;
      sizes = settledSizes(sizes, read);
    }
    expect(sizes).toBe("110px");
  });

  it("follows a tile that really grew or shrank", () => {
    expect(settledSizes("110px", 140)).toBe("140px");
    expect(settledSizes("300px", 290)).toBe("290px");
    expect(settledSizes("300px", 295)).toBe("300px");
  });
});

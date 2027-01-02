import { describe, expect, it } from "vitest";
import { colourOf } from "./pictureTint";

/** So many pixels of a colour, as a canvas gives them. */
const pixels = (...runs: [count: number, r: number, g: number, b: number, a?: number][]) =>
  runs.flatMap(([count, r, g, b, a = 255]) =>
    Array.from({ length: count }, () => [r, g, b, a]).flat(),
  );

describe("the colour a picture gives its card's page", () => {
  it("is the middle of its coloured pixels, black, white and grey left out", () => {
    const poster = pixels(
      [40, 200, 40, 40],
      [40, 100, 60, 20],
      [300, 0, 0, 0],
      [60, 250, 250, 250],
    );
    expect(colourOf(poster)).toBe("rgb(150 50 30)");
  });

  it("is none for a grey picture, for a speck of colour and for what is see-through", () => {
    expect(colourOf(pixels([100, 120, 120, 125]))).toBeNull();
    expect(colourOf(pixels([1, 255, 0, 0], [99, 0, 0, 0]))).toBeNull();
    expect(colourOf(pixels([100, 255, 0, 0, 0]))).toBeNull();
    expect(colourOf([])).toBeNull();
  });
});

import { describe, expect, it } from "vitest";
import { rowFill } from "./rowFill";

// A phone's row: the window less the board's 16 + 16, the band's 64 and the row's 11 + 11.
const innerAt = (window: number) => window - 32 - 64 - 22;

describe("rowFill", () => {
  it.each([
    [360, 4, 55, 80],
    [390, 5, 49, 71],
    [412, 5, 53, 77],
    [430, 6, 46, 67],
  ])("at %i pixels puts %i cards of about %i × %i on a line", (window, perLine, width, height) => {
    const fill = rowFill(innerAt(window));
    expect(fill.perLine).toBe(perLine);
    expect(Math.round(fill.width)).toBe(width);
    expect(Math.round(fill.height)).toBe(height);
  });

  it("ends a full line at the row's edge, never past it", () => {
    for (let inner = 44; inner <= 600; inner += 0.5) {
      const { perLine, width } = rowFill(inner);
      const used = perLine * width + (perLine - 1) * 7;
      expect(used).toBeLessThanOrEqual(inner);
      expect(inner - used).toBeLessThan(perLine * 0.01 + 1e-9);
    }
  });

  it("never makes a card narrower than 44 pixels", () => {
    for (let inner = 10; inner <= 600; inner += 1)
      expect(rowFill(inner).width).toBeGreaterThanOrEqual(44);
  });
});

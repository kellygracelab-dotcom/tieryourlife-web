import { describe, expect, it } from "vitest";
import { fittedPlaceholder } from "./fittedPlaceholder";

const LONG = "Search lists — anime, games, films…";
const SHORT = "Search lists";
// Eight pixels a letter.
const width = (text: string) => text.length * 8;

describe("fittedPlaceholder", () => {
  it("keeps the long hint where it fits whole", () => {
    expect(fittedPlaceholder(LONG, SHORT, LONG.length * 8, width)).toBe(LONG);
    expect(fittedPlaceholder(LONG, SHORT, 600, width)).toBe(LONG);
  });

  it("gives the short one where the long would be cut", () => {
    expect(fittedPlaceholder(LONG, SHORT, LONG.length * 8 - 1, width)).toBe(SHORT);
    expect(fittedPlaceholder(LONG, SHORT, 200, width)).toBe(SHORT);
  });

  it("keeps the long hint while nothing can measure or the field has no width yet", () => {
    expect(fittedPlaceholder(LONG, SHORT, 100, () => null)).toBe(LONG);
    expect(fittedPlaceholder(LONG, SHORT, 0, width)).toBe(LONG);
  });
});

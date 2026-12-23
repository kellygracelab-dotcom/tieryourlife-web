import { describe, expect, it } from "vitest";
import { outOfSight } from "./headShare";

// A window 780 px tall: the site's bar down to 56 px, the tray from 715 px.
describe("the head's Share out of sight", () => {
  const at = (top: number, height = 48) => outOfSight({ top, bottom: top + height }, 56, 715);

  it("counts as seen while any of it shows", () => {
    expect(at(160)).toBe(false);
    expect(at(9)).toBe(false);
    expect(at(714)).toBe(false);
  });

  it("is out of sight past the top, under the bar and behind the tray", () => {
    expect(at(-300)).toBe(true);
    expect(at(8)).toBe(true);
    expect(at(715)).toBe(true);
  });

  it("is out of sight where the head draws none", () => {
    expect(at(0, 0)).toBe(true);
    expect(at(160, 0)).toBe(true);
  });
});

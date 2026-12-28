import { describe, expect, it } from "vitest";
import { barOffersAdd } from "./stickyBar";

describe("+ Add in the bar", () => {
  it("shows only where cards may be added and the pool's own Add is out of sight", () => {
    expect(barOffersAdd(true, false)).toBe(true);
    // In sight, as a tray or a dock at the window's foot always is.
    expect(barOffersAdd(true, true)).toBe(false);
    // Not known: never a second Add on a guess.
    expect(barOffersAdd(true, null)).toBe(false);
    // Somebody else's list as it is: nothing to add.
    expect(barOffersAdd(false, false)).toBe(false);
  });
});

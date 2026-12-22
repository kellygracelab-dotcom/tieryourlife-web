import { describe, expect, it } from "vitest";
import { barOffersAdd, tierWithoutLetter, type TierBox } from "./stickyBar";

/** A tier from `top` to `bottom`, its letter 36 px high in the band's middle. */
const tier = (index: number, top: number, bottom: number): TierBox => {
  const middle = (top + bottom) / 2;
  return { tier: index, top, bottom, labelTop: middle - 18, labelBottom: middle + 18 };
};

// The bar's foot at 104 (the site's bar, 56, and the count, 48), the window 844 high.
const FROM = 104;
const TO = 844;

describe("the tier read under the bar (Codex review 22.12, 2)", () => {
  it("is none while the tier's letter shows", () => {
    expect(tierWithoutLetter([tier(0, 120, 400), tier(1, 400, 900)], FROM, TO)).toBeNull();
  });

  it("is the tier whose rows are under the bar once its letter is behind it", () => {
    // B from -1400 to 1500: its letter, in the middle, is at 50, behind the bar.
    const boxes = [tier(0, -3000, -1400), tier(1, -1400, 1500), tier(2, 1500, 3000)];
    expect(tierWithoutLetter(boxes, FROM, TO)).toBe(1);
  });

  it("is the tier read when its letter is still below the window's foot", () => {
    // The top of a tall tier: its letter halfway down, under the fold.
    expect(tierWithoutLetter([tier(0, 90, 3000)], FROM, TO)).toBe(0);
  });

  it("counts a tray at the foot as the window's foot", () => {
    // The letter at 760 is behind a tray from 700.
    expect(tierWithoutLetter([tier(0, 90, 1430)], FROM, TO)).toBeNull();
    expect(tierWithoutLetter([tier(0, 90, 1430)], FROM, 700)).toBe(0);
  });

  it("skips a sliver of the tier above, and has none past the board's end", () => {
    const boxes = [tier(0, -2000, FROM + 10), tier(1, FROM + 10, 3000)];
    expect(tierWithoutLetter(boxes, FROM, TO)).toBe(1);
    expect(tierWithoutLetter([tier(0, -3000, 50)], FROM, TO)).toBeNull();
    expect(tierWithoutLetter([], FROM, TO)).toBeNull();
  });
});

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

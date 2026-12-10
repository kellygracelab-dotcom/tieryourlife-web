import { describe, expect, it } from "vitest";
import * as firstPaint from "../../functions/src/firstPaint";
import { paletteCss } from "./palette";
import {
  B_LIGHT,
  contrastRatio,
  DARK_LETTER,
  hasCaption,
  OLD_B_LIGHT,
  ON_BAND,
  shownLight,
  SMALL_TEXT_FROM,
  smallTextOn,
  smallWordsOn,
} from "./tierColour";

describe("B's light colour (artboard 54)", () => {
  it("draws the old olive as the new gold, in any case, and every other colour as it is", () => {
    expect(shownLight(OLD_B_LIGHT)).toBe(B_LIGHT);
    expect(shownLight("#a98b1f")).toBe(B_LIGHT);
    expect(shownLight("#B03A32")).toBe("#B03A32");
    expect(shownLight("#D8C05A")).toBe("#D8C05A");
  });
});

/** The five default tiers, light and dark, as a new list has them. */
const DEFAULTS = {
  S: { light: "#B03A32", dark: "#F1948C" },
  A: { light: "#C06A25", dark: "#E9A867" },
  B: { light: "#B88A00", dark: "#D8C05A" },
  C: { light: "#3F7F55", dark: "#7FC393" },
  D: { light: "#3C6E99", dark: "#86B8DE" },
} as const;

describe("small words on a band (Codex AU13, Android AD25)", () => {
  it("gives the figures the phone gives for A and B under white and under the near-black", () => {
    expect(contrastRatio(ON_BAND, DEFAULTS.A.light)).toBeCloseTo(3.94, 2);
    expect(contrastRatio(DARK_LETTER, DEFAULTS.A.light)).toBeCloseTo(4.71, 2);
    expect(contrastRatio(ON_BAND, DEFAULTS.B.light)).toBeCloseTo(3.15, 2);
    expect(contrastRatio(DARK_LETTER, DEFAULTS.B.light)).toBeCloseTo(5.89, 2);
    // The light theme's ordinary text would not do on A.
    expect(contrastRatio("#1B1B21", DEFAULTS.A.light)).toBeLessThan(SMALL_TEXT_FROM);
  });

  it("reads at 4.5 to 1 on every default band in both themes, the band's colour kept", () => {
    for (const [tier, { light, dark }] of Object.entries(DEFAULTS)) {
      const words = smallWordsOn(light, dark);
      const onLight = contrastRatio(words["--words-light"]!, light);
      const onDark = contrastRatio(words["--words-dark"]!, dark);
      expect(onLight, `${tier} light`).toBeGreaterThanOrEqual(SMALL_TEXT_FROM);
      expect(onDark, `${tier} dark`).toBeGreaterThanOrEqual(SMALL_TEXT_FROM);
      expect(Object.keys(words)).toEqual(["--words-light", "--words-dark"]);
    }
  });

  it("changes only A's and B's words in the light theme, to the dark theme's letter", () => {
    const changed = Object.entries(DEFAULTS)
      .filter(([, { light, dark }]) => smallWordsOn(light, dark)["--words-light"] !== ON_BAND)
      .map(([tier]) => tier);
    expect(changed).toEqual(["A", "B"]);
    expect(smallWordsOn(DEFAULTS.A.light, DEFAULTS.A.dark)["--words-light"]).toBe(DARK_LETTER);
    expect(smallWordsOn(DEFAULTS.B.light, DEFAULTS.B.dark)["--words-light"]).toBe(DARK_LETTER);
  });

  it("leaves the dark theme's near-black letter on every default dark band", () => {
    for (const { light, dark } of Object.values(DEFAULTS)) {
      expect(smallWordsOn(light, dark)["--words-dark"]).toBe(DARK_LETTER);
    }
  });

  it("reads B's old olive as the new gold, as the band draws it", () => {
    expect(smallWordsOn(OLD_B_LIGHT, DEFAULTS.B.dark)["--words-light"]).toBe(DARK_LETTER);
  });

  it("follows the same rule for an author's own colour, by its contrast", () => {
    // A pale yellow of one's own: white reads at 1.3, the near-black at 14.
    expect(smallTextOn("#F2E36B", ON_BAND)).toBe(DARK_LETTER);
    // A deep blue keeps white.
    expect(smallTextOn("#2B3A8C", ON_BAND)).toBe(ON_BAND);
    // A dark colour of one's own set too dark for the near-black: white, which reads better.
    expect(smallTextOn("#3A2A60", DARK_LETTER)).toBe(ON_BAND);
    // A middle grey where neither reaches 4.5: the better of the two, never a worse one.
    const grey = "#777777";
    const chosen = smallTextOn(grey, ON_BAND);
    expect(contrastRatio(chosen, grey)).toBeGreaterThanOrEqual(contrastRatio(ON_BAND, grey));
  });

  it("leaves the theme's letter where the colour is not six hex digits", () => {
    expect(smallTextOn("#f00", ON_BAND)).toBe(ON_BAND);
    expect(smallTextOn("tomato", DARK_LETTER)).toBe(DARK_LETTER);
  });

  it("counts a caption only when it has words", () => {
    expect(hasCaption("Masterpiece")).toBe(true);
    expect(hasCaption("  ")).toBe(false);
    expect(hasCaption(null)).toBe(false);
  });

  it("is the same in Matcha and every ready colour: a palette leaves the bands and their letter alone", () => {
    for (const source of ["matcha", "peach", "sky", 280] as const) {
      const css = paletteCss(source);
      expect(css, String(source)).not.toMatch(/--(on-band|band-words|words-|band-light|tier-)/);
    }
  });
});

// The list page's first paint (functions/src/firstPaint.ts) keeps a copy: its bands are the board's.
describe("the list page's first paint", () => {
  it("colours a band and its words as the board does", () => {
    const colours = [
      ...Object.values(DEFAULTS).flatMap(({ light, dark }) => [light, dark]),
      OLD_B_LIGHT,
      "#a98b1f",
      "#F2E36B",
      "#2B3A8C",
      "#3A2A60",
      "#000000",
      "#FFFFFF",
      "#808080",
    ];
    for (const colour of colours) {
      expect(firstPaint.shownLight(colour), colour).toBe(shownLight(colour));
      for (const letter of [ON_BAND, DARK_LETTER]) {
        expect(firstPaint.smallTextOn(colour, letter), `${colour} ${letter}`).toBe(
          smallTextOn(colour, letter),
        );
      }
    }
  });
});

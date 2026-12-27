import { afterEach, describe, expect, it, vi } from "vitest";
import {
  boardSizeOf,
  canvasMeasure,
  CAPTION_FLOOR,
  CAPTION_SIZE,
  captionFit,
  captionFitter,
  fitName,
  growsEvenly,
  nameFitter,
  type Measure,
} from "./nameFit";

/** Every letter half as wide as the type is tall: "Machina" at 10 px is 35 px. */
const halfEm: Measure = (word, size) => word.length * size * 0.5;

describe("boardSizeOf", () => {
  it("follows the spec's widths: under 600, under 1200, and the rest", () => {
    expect([599, 600, 1199, 1200].map(boardSizeOf)).toEqual(["small", "medium", "medium", "large"]);
  });
});

describe("fitName", () => {
  it("keeps the size it starts at while the longest word fits the tile less its padding", () => {
    // A 52 px tile leaves 44: "Machina" (7 letters) is 35 at 10 px.
    expect(fitName("Ex Machina", "medium", halfEm)).toEqual({ size: 10, hyphenate: false });
    expect(fitName("Ex Machina", "large", halfEm)).toEqual({ size: 11, hyphenate: false });
    expect(fitName("Dune", "small", halfEm)).toEqual({ size: 9, hyphenate: false });
  });

  it("steps down half a pixel at a time until every word fits", () => {
    // A 44 px tile leaves 36: "Climaxes" (8 letters) is 36 at 9 px.
    expect(fitName("Climaxes", "small", halfEm)).toEqual({ size: 9, hyphenate: false });
    // Nine letters are 40.5 at 9 and 38.25 at 8.5; at 8 they are 36.
    expect(fitName("Moonlight", "small", halfEm)).toEqual({ size: 8, hyphenate: false });
    // On a 52 px tile eleven letters would need 8 px, under the floor of 9: hyphens.
    expect(fitName("Oppenheimer", "medium", halfEm)).toEqual({ size: 9, hyphenate: true });
    // At 64 px they are 57.75 at 10.5 and fit at 10 (55 of 56).
    expect(fitName("Oppenheimer", "large", halfEm)).toEqual({ size: 10, hyphenate: false });
  });

  it("measures the words, not the name, and leaves a name without words at its size", () => {
    const measure = vi.fn(halfEm);
    fitName("  In   the  Mood ", "large", measure);
    expect(measure.mock.calls.map(([word]) => word)).toEqual(["In", "the", "Mood"]);
    expect(fitName("   ", "small", halfEm)).toEqual({ size: 9, hyphenate: false });
  });

  it("goes below the floor never: a word too long even there is left to hyphens", () => {
    expect(fitName("Supercalifragilistic", "small", halfEm)).toEqual({
      size: 8,
      hyphenate: true,
    });
  });
});

describe("captionFit", () => {
  // Roboto 500, em over 2048: the letters of "Midsommar" and what is left of other names.
  const ems: Record<string, number> = { M: 1788, i: 510, d: 1154, s: 1056, o: 1166, m: 1784 };
  const em = (letter: string) => (ems[letter] ?? 1100) / 2048;
  const sum = (word: string, wide: (letter: string) => number) =>
    [...word].reduce((all, letter) => all + wide(letter), 0);
  /** Linux at one pixel to one: letters of whole pixels, drawn as at the nearest whole size. */
  const asWholeSize: Measure = (word, size) =>
    sum(word, (letter) => Math.round(em(letter) * Math.round(size)));
  /** The same, each letter jumping at a size of its own. */
  const eachItsOwn: Measure = (word, size) => sum(word, (letter) => Math.round(em(letter) * size));
  const smooth: Measure = (word, size) => sum(word, (letter) => em(letter) * size);

  it("is the type over the longest word where a word grows evenly with it", () => {
    expect(growsEvenly(smooth)).toBe(true);
    expect(captionFit("Ex Machina", halfEm, true)).toBeCloseTo(9 / 31.5);
    expect(captionFit("", halfEm, true)).toBeNull();
  });

  it.each([
    ["as at the nearest whole size", asWholeSize],
    ["each at its own size", eachItsOwn],
  ])("keeps the word whole at every width where letters jump, %s", (_, measure) => {
    expect(growsEvenly(measure)).toBe(false);
    for (const name of ["Midsommar", "Interstellar", "Ex Machina", "Amsterdam", "Millennium"]) {
      const fit = captionFit(name, measure, false)!;
      const widest = (size: number) =>
        Math.max(...name.split(" ").map((word) => measure(word, size)));
      // A phone's cards are 44 to 56 px, less the caption's pixel on both sides (board.css).
      for (let room = 42; room <= 54; room += 0.1) {
        const size = Math.min(CAPTION_SIZE, Math.max(CAPTION_FLOOR, room * fit));
        if (size > CAPTION_FLOOR) expect(widest(size)).toBeLessThanOrEqual(room);
      }
    }
  });

  it("asks again how letters grow once the page's own face has come", () => {
    let measure = halfEm;
    const fit = captionFitter((word, size) => measure(word, size));
    expect(fit("Midsommar")).toBeCloseTo(9 / 40.5);
    measure = asWholeSize;
    expect(fit("Midsommar")).toBe(captionFit("Midsommar", asWholeSize, false));
    expect(fit("Midsommar")).toBeLessThan(9 / asWholeSize("Midsommar", 9));
  });
});

describe("nameFitter", () => {
  it("measures a name once at each size of the board, and answers from memory after", () => {
    const measure = vi.fn(halfEm);
    const fit = nameFitter(measure);
    const first = fit("Ex Machina", "medium");
    const calls = measure.mock.calls.length;
    expect(fit("Ex Machina", "medium")).toBe(first);
    expect(measure).toHaveBeenCalledTimes(calls);
    fit("Ex Machina", "large");
    expect(measure.mock.calls.length).toBeGreaterThan(calls);
  });
});

describe("canvasMeasure", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("sets the name's own type on the canvas and reads the word's width back", () => {
    const fonts: string[] = [];
    const context = {
      font: "",
      measureText(word: string) {
        fonts.push(this.font);
        return { width: word.length * 3 };
      },
    };
    vi.stubGlobal(
      "OffscreenCanvas",
      class {
        getContext() {
          return context;
        }
      },
    );
    const measure = canvasMeasure()!;
    expect(measure("Heat", 9.5)).toBe(12);
    expect(fonts).toEqual(["500 9.5px Roboto, system-ui, sans-serif"]);
  });

  it("measures on the page's canvas in a Safari that has no other", () => {
    vi.stubGlobal("OffscreenCanvas", undefined);
    vi.stubGlobal("CanvasRenderingContext2D", class {});
    const context = { font: "", measureText: (word: string) => ({ width: word.length * 3 }) };
    vi.stubGlobal("document", { createElement: () => ({ getContext: () => context }) });
    expect(canvasMeasure()!("Heat", 9)).toBe(12);
    expect(context.font).toBe("500 9px Roboto, system-ui, sans-serif");
  });

  it("gives nothing where there is no canvas to measure on", () => {
    vi.stubGlobal("OffscreenCanvas", undefined);
    expect(canvasMeasure()).toBeNull();
    vi.stubGlobal(
      "OffscreenCanvas",
      class {
        getContext() {
          return null;
        }
      },
    );
    expect(canvasMeasure()).toBeNull();
  });
});

// Danylo's release walk: "Moonligh / t" on a 390 px phone. Since night W3 (18.11.2026)
// the board's name tile is a poster's width, so the name goes smaller instead.
describe("fitName on the board's name tile", () => {
  it("keeps a long word whole on a phone's 44 px card", () => {
    // A 44 px tile leaves 38: "Moonlight" is 38.25 at 8.5 and 36 at 8.
    expect(fitName("Moonlight", "small", halfEm, "board")).toEqual({ size: 8, hyphenate: false });
    // "Lighthouse" is 37.5 at 7.5.
    expect(fitName("The Lighthouse", "small", halfEm, "board")).toEqual({
      size: 7.5,
      hyphenate: false,
    });
  });

  it("steps down until the whole name fits the tile's three lines", () => {
    // On a 64 px tile each word fits at 11.5, but "All at Once" takes a fourth line until 10.5.
    expect(fitName("Everything Everywhere All at Once", "large", halfEm, "board")).toEqual({
      size: 10.5,
      hyphenate: false,
    });
  });

  it("never goes under its own floor, and hyphenates only a word too long there", () => {
    expect(fitName("Supercalifragilistic", "small", halfEm, "board")).toEqual({
      size: 7,
      hyphenate: true,
    });
    // Too many lines even at the floor, but no word needs a hyphen.
    expect(fitName("Everything Everywhere All at Once", "small", halfEm, "board")).toEqual({
      size: 7,
      hyphenate: false,
    });
    expect(fitName("a b c d e f g h i j k l m n o p", "small", halfEm, "board")).toEqual({
      size: 7,
      hyphenate: false,
    });
  });

  it("keeps a poster-wide tile's answers as they were", () => {
    expect(fitName("Moonlight", "small", halfEm)).toEqual({ size: 8, hyphenate: false });
  });
});

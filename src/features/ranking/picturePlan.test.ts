import { describe, expect, it } from "vitest";
import { kindsFor, pictureHeight, planShort, planWhole, WHOLE } from "./picturePlan";

describe("planWhole", () => {
  // The Designer's own three pictures (design-share-2027-01-01, README): the app's tests have them too.
  it.each([
    [[4, 10, 8, 5, 3], 9, 96, 1271],
    [[13, 29, 34, 19, 12], 14, 60, 1325],
    [[26, 36, 109, 73, 23], 15, 56, 2121],
  ])("lays %j as the app does", (tiers, columns, width, height) => {
    const plan = planWhole(tiers, 1)!;
    expect([plan.columns, Math.round(plan.tile.width), plan.height]).toEqual([
      columns,
      width,
      height,
    ]);
  });

  it("never goes past twice its width, nor under a square, and always holds the last card", () => {
    for (const cards of [1, 5, 40, 41, 150, 267, 400, 599, 600]) {
      for (const tiers of [[cards], [0, cards, 0], [1, cards - 1], [cards, 0, 0, 0, 0, 0, 0]]) {
        for (const lines of [1, 2]) {
          const plan = planWhole(tiers, lines)!;
          expect(plan.height).toBeGreaterThanOrEqual(WHOLE.lowest);
          expect(plan.height).toBeLessThanOrEqual(WHOLE.tallest);
          const across = plan.columns * plan.tile.width + (plan.columns - 1) * WHOLE.gap;
          expect(across).toBeLessThanOrEqual(
            1080 - 2 * WHOLE.side - WHOLE.band - 2 * WHOLE.pad + 0.01,
          );
        }
      }
    }
  });

  it("gives a name of two lines its room", () => {
    const one = planWhole([4, 10, 8, 5, 3], 1)!;
    const two = planWhole([4, 10, 8, 5, 3], 2)!;
    expect(two.head - one.head).toBeCloseTo(WHOLE.title * WHOLE.titleLine);
  });
});

describe("planShort", () => {
  it("draws twelve covers in the first tiers and counts the rest", () => {
    const plan = planShort([13, 29, 34, 19, 12], 1);
    expect(plan.rows.map(({ shown, more }) => [shown, more])).toEqual([
      [4, 9],
      [4, 25],
      [4, 30],
      [0, 0],
      [0, 0],
    ]);
    expect(plan.left).toBe(95);
    expect(plan.height).toBe(1350);
  });

  it("shows a short tier whole, and leaves an empty one thin", () => {
    const plan = planShort([2, 0, 5, 40], 1);
    expect(plan.rows.map(({ shown, more }) => [shown, more])).toEqual([
      [2, 0],
      [0, 0],
      [5, 0],
      [4, 36],
    ]);
  });

  it("grows for a list of very many tiers rather than run over its foot", () => {
    const plan = planShort(
      Array.from({ length: 20 }, () => 3),
      1,
    );
    const last = plan.rows.at(-1)!;
    expect(plan.height).toBeGreaterThan(last.y + last.height + 100);
  });
});

describe("kindsFor", () => {
  it("offers the choice from 41 cards, and the short one alone past 600", () => {
    expect(kindsFor(1)).toEqual(["whole"]);
    expect(kindsFor(40)).toEqual(["whole"]);
    expect(kindsFor(41)).toEqual(["whole", "short"]);
    expect(kindsFor(600)).toEqual(["whole", "short"]);
    expect(kindsFor(601)).toEqual(["short"]);
  });

  it("knows the picture's shape before it is drawn", () => {
    expect(pictureHeight("whole", [4, 10, 8, 5, 3])).toBe(1271);
    expect(pictureHeight("short", [400, 400])).toBe(1350);
  });
});

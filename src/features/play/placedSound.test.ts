import { describe, expect, it } from "vitest";
import { keptWhole, placedPartsOf } from "./placedSound";

type Claim = Parameters<typeof placedPartsOf>[0];
const claim = (kind: Claim["kind"], more: Partial<Claim> = {}) =>
  placedPartsOf({
    ...{ kind, count: 5, refine: false, tiers: 2, into: ["s", "a"] },
    groups: kind === "edges" ? [2, 3] : undefined,
    ...more,
  });

describe("a kept game over a placed board before the engine is asked", () => {
  it("is taken when its tiers, its cards and its groups agree", () => {
    expect(claim("place")).toEqual({ tiers: 2 });
    expect(claim("place", { count: 3 })).toEqual({ tiers: 2 });
    expect(claim("edges")).toEqual({ tiers: 2, groups: [2, 3] });
    // Groups mean nothing to Place, as any key it does not know.
    expect(claim("place", { groups: [9] })).toEqual({ tiers: 2 });
  });

  it("is refused when it contradicts itself", () => {
    for (const kind of ["place", "edges"] as const) {
      for (const more of [
        { into: undefined },
        { into: ["s"], tiers: 1, groups: [5] },
        { tiers: 3 },
        { tiers: undefined },
        { refine: true },
        { leaveRest: true as const },
        { keepTier: true },
      ]) {
        expect(claim(kind, more), kind + JSON.stringify(more)).toBeNull();
      }
    }
    // Its two samples alone, and no new card.
    expect(claim("place", { count: 2 })).toBeNull();
    for (const groups of [undefined, "2,3", [5], [2, 2], [5, 0], [2.5, 2.5], ["2", 3], [1, 2, 2]]) {
      expect(claim("edges", { groups }), JSON.stringify(groups)).toBeNull();
    }
  });

  it("is of the kinds kept whole for an older tab, with Quick sort", () => {
    const kinds = ["quick", "place", "edges", "smart", "elo", undefined];
    expect(kinds.filter(keptWhole)).toEqual(["quick", "place", "edges"]);
  });
});

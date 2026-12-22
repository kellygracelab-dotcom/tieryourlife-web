import { describe, expect, it } from "vitest";
import { labelOf } from "./boardText";
import { newBoard } from "./model";

const fresh = () => {
  let n = 0;
  return newBoard("b", "Films", 1, () => `u${n++}`);
};

describe("a list's label in Your lists (artboard 42)", () => {
  it("says Public for one out in Community, From Community for somebody else's, nothing for one's own", () => {
    expect(labelOf(fresh())).toBeNull();
    expect(labelOf({ ...fresh(), publishedId: "L1", authorName: "danylo" })).toBe("Public");
    // A ranking sent to a list is out too.
    expect(labelOf({ ...fresh(), rankingOf: "L2" })).toBe("Public");
    expect(labelOf({ ...fresh(), authorName: "someone" })).toBe("From Community");
    expect(labelOf({ ...fresh(), takenFrom: "L3" })).toBe("From Community");
  });

  // A send in the background says so on its row (publish-update-speed BRIEF, 2 and 7).
  it("says Public · updating while an Update is on its way, and Publishing… for a first Publish", () => {
    const out = { ...fresh(), publishedId: "L1", authorName: "danylo" };
    expect(labelOf(out, "updating")).toBe("Public · updating");
    expect(labelOf(fresh(), "publishing")).toBe("Publishing…");
    expect(labelOf(out, null)).toBe("Public");
  });

  // An Update held for staff, or refused, is said after Public; a send on its way first (29.11).
  it("says Public · Update under review, or Public · Update not approved, to the list's author", () => {
    const out = { ...fresh(), publishedId: "L1", authorName: "danylo" };
    expect(labelOf({ ...out, updateUnderReview: true })).toBe("Public · Update under review");
    expect(labelOf({ ...out, updateRefused: { reason: "Nudity", at: 1 } })).toBe(
      "Public · Update not approved",
    );
    expect(labelOf({ ...out, updateUnderReview: true }, "updating")).toBe("Public · updating");
  });
});

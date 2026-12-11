import { describe, expect, it, vi } from "vitest";
import type { FeedTop } from "../../api/admin";
import { ApiFailure } from "../../api/errors";
import {
  DAY_MS,
  keptChoices,
  linkedListId,
  moveEntry,
  pinText,
  pinToFeedTop,
  troubleOf,
  untilOf,
  untilText,
} from "./feedTop";

vi.mock("../../lib/api", async () => (await import("../../test/apiMock")).apiStubs());

const NOW = Date.UTC(2026, 11, 11, 12);

const top = (lists: { id: string; untilMs: number | null; active?: boolean }[]): FeedTop => ({
  max: 3,
  lists: lists.map((one) => ({ active: true, shown: true, list: null, ...one })),
  updatedAtMs: null,
});

const depsFor = (answer: FeedTop) => ({
  load: vi.fn(async () => answer),
  save: vi.fn(async () => answer),
  now: () => NOW,
});

describe("the feed's top", () => {
  it("runs a day, a week or a month from now, as the contract has them, or for good", () => {
    expect(untilOf("day", NOW)).toBe(NOW + DAY_MS);
    expect(untilOf("week", NOW)).toBe(NOW + 7 * DAY_MS);
    expect(untilOf("month", NOW)).toBe(NOW + 30 * DAY_MS);
    expect(untilOf("noEnd", NOW)).toBeNull();
    expect(untilText(null)).toBe("No end");
    expect(untilText(Date.UTC(2026, 11, 18, 12))).toBe("until Dec 18");
  });

  it("sends only the choices in force, in their order, with nothing but id and end", () => {
    expect(
      keptChoices(
        [
          { id: "a", untilMs: null, active: true },
          { id: "ended", untilMs: NOW - 1, active: true },
          { id: "b", untilMs: NOW + 1 },
          { id: "c", untilMs: null, active: false },
        ],
        NOW,
      ),
    ).toEqual([
      { id: "a", untilMs: null },
      { id: "b", untilMs: NOW + 1 },
    ]);
  });

  it("moves one entry to another place and keeps the rest in order", () => {
    expect(moveEntry(["a", "b", "c"], 2, 0)).toEqual(["c", "a", "b"]);
    expect(moveEntry(["a", "b", "c"], 0, 1)).toEqual(["b", "a", "c"]);
    expect(moveEntry(["a", "b", "c"], 0, 9)).toEqual(["b", "c", "a"]);
    expect(moveEntry(["a", "b"], 5, 0)).toEqual(["a", "b"]);
  });

  it("reads a list's id out of a pasted link, and nothing out of words", () => {
    expect(linkedListId("https://tieryourlife.com/l/AbC123")).toBe("AbC123");
    expect(linkedListId(" tieryourlife.com/l/x9?hl=uk ")).toBe("x9");
    expect(linkedListId("best pizza")).toBeNull();
    expect(linkedListId("/l/")).toBeNull();
  });

  it("says each refusal in the owner's words", () => {
    expect(troubleOf({ kind: "feedTopFull" })).toBe("Three at most. Unpin one first.");
    expect(troubleOf({ kind: "notShown", id: "x" })).toBe(
      "Only an approved public list can be pinned.",
    );
    expect(troubleOf({ kind: "notYours" })).toBe("Only the owner can change the feed top.");
    expect(troubleOf({ kind: "offline" })).toBe("The feed top wasn’t saved. Try again.");
  });
});

describe("Pin to feed top from a list's menu", () => {
  it("puts the list last on the top for a week, the others as they were", async () => {
    const deps = depsFor(
      top([
        { id: "a", untilMs: null },
        { id: "gone", untilMs: NOW - 5 },
      ]),
    );
    const outcome = await pinToFeedTop("L1", deps);
    expect(deps.save).toHaveBeenCalledWith([
      { id: "a", untilMs: null },
      { id: "L1", untilMs: NOW + 7 * DAY_MS },
    ]);
    expect(outcome).toEqual({ kind: "pinned", untilMs: NOW + 7 * DAY_MS });
    expect(pinText(outcome)).toBe("Pinned to the feed top until Dec 18");
  });

  it("leaves a list on the top already where it is", async () => {
    const deps = depsFor(top([{ id: "L1", untilMs: null }]));
    const outcome = await pinToFeedTop("L1", deps);
    expect(deps.save).not.toHaveBeenCalled();
    expect(pinText(outcome)).toBe("It’s on the feed top already");
  });

  it("pins again a list whose time ended", async () => {
    const deps = depsFor(top([{ id: "L1", untilMs: NOW - 1, active: false }]));
    expect((await pinToFeedTop("L1", deps)).kind).toBe("pinned");
    expect(deps.save).toHaveBeenCalledWith([{ id: "L1", untilMs: NOW + 7 * DAY_MS }]);
  });

  it("adds no fourth, and says the backend's refusals", async () => {
    const full = depsFor(
      top([
        { id: "a", untilMs: null },
        { id: "b", untilMs: null },
        { id: "c", untilMs: NOW + 1 },
      ]),
    );
    expect(pinText(await pinToFeedTop("L1", full))).toBe("Three at most. Unpin one first.");
    expect(full.save).not.toHaveBeenCalled();

    const refused = depsFor(top([]));
    refused.save.mockRejectedValueOnce(new ApiFailure({ kind: "feedTopFull" }));
    expect(pinText(await pinToFeedTop("L1", refused))).toBe("Three at most. Unpin one first.");
    refused.save.mockRejectedValueOnce(new ApiFailure({ kind: "notShown", id: "L1" }));
    expect(pinText(await pinToFeedTop("L1", refused))).toBe(
      "Only an approved public list can be pinned.",
    );
    refused.load.mockRejectedValueOnce(new ApiFailure({ kind: "notYours" }));
    expect(pinText(await pinToFeedTop("L1", refused))).toBe(
      "Only the owner can change the feed top.",
    );
  });
});

import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiFailure } from "../../api/errors";
import type { Ranking } from "../../api/rank";
import { memoryStore } from "../../lib/storage";
import { finishedHere, readKept, writeKept } from "./kept";
import { linkMadeFor, saveLink, turnLinkOff, type Arranged } from "./link";

const cards = ["Cat", "Dog", "Owl"].map((title) => ({ title, imageUrl: null }));
const arranged: Arranged = {
  listId: "animals",
  version: 5,
  cards,
  tiers: ["S", "A"],
  labels: ["S", "A"],
  rows: [[1], [0]],
  pool: [2],
  own: 0,
  off: 0,
};
const ranking = (over: Partial<Ranking> = {}): Ranking => ({
  code: "there123",
  listId: "animals",
  listAvailable: true,
  createdAt: 1,
  yours: true,
  rows: [[0], []],
  snapshot: {
    title: "Animals",
    authorName: "",
    authorPhotoUrl: null,
    category: "other",
    tiers: ["S", "A"].map((label) => ({ label, caption: null, colorLight: "", colorDark: "" })),
    items: cards.map((card) => ({ ...card, tierIndex: null })),
  },
  ...over,
});

const api = {
  keep: vi.fn(),
  change: vi.fn(),
  read: vi.fn(),
  mine: vi.fn(),
  claim: vi.fn(),
  remove: vi.fn(),
};
let store = memoryStore();

beforeEach(() => {
  store = memoryStore();
  Object.values(api).forEach((one) => one.mockReset());
  api.keep.mockResolvedValue({ code: "made1234", claimToken: "secret" });
  api.change.mockResolvedValue({ code: "" });
  api.mine.mockResolvedValue({ rankings: [], more: false });
  api.read.mockResolvedValue(ranking());
});

describe("the link to one's own ranking", () => {
  it("is made once: the same ranking asks nothing, a changed one changes the same link", async () => {
    expect(await saveLink(arranged, null, store, api)).toBe("made1234");
    expect(api.keep).toHaveBeenCalledWith("animals", [[1], [0]], 5, undefined, [2]);
    expect(linkMadeFor(store, "animals", null)).toBe("made1234");
    // A link made on the way leaves the list in Continue.
    expect(finishedHere(store, "animals")).toBe(false);

    expect(await saveLink(arranged, null, store, api)).toBe("made1234");
    expect(api.change).not.toHaveBeenCalled();

    const moved = { ...arranged, rows: [[1, 2], [0]], pool: [], labels: ["Best", "A"] };
    expect(await saveLink(moved, null, store, api)).toBe("made1234");
    expect(api.change).toHaveBeenCalledWith("made1234", [[1, 2], [0]], ["Best", null], []);
    // The word back as it was is sent: the link says the other one.
    await saveLink(arranged, null, store, api);
    expect(api.change).toHaveBeenLastCalledWith("made1234", [[1], [0]], ["S", null], [2]);
    expect(api.keep).toHaveBeenCalledTimes(1);
  });

  it("stays the same after an Update that left the cards, and is made anew after one that did not", async () => {
    await saveLink(arranged, null, store, api);
    await saveLink({ ...arranged, version: 6 }, null, store, api);
    expect(api.change).toHaveBeenCalledTimes(1);
    api.keep.mockResolvedValue({ code: "newer123", claimToken: "secret" });
    const more = { ...arranged, version: 7, cards: [...cards, { title: "Fox", imageUrl: null }] };
    expect(await saveLink(more, null, store, api)).toBe("newer123");
    expect(api.change).toHaveBeenCalledTimes(1);
  });

  it("takes a guest's link into the account first, and finds one made on another device", async () => {
    await saveLink(arranged, null, store, api);
    await saveLink({ ...arranged, rows: [[0], [1]] }, "me", store, api);
    expect(api.claim).toHaveBeenCalledWith("made1234", "secret");
    expect(readKept(store, "animals")).toMatchObject({ code: "made1234", claimedBy: "me" });
    // The next account on this browser has none of it.
    expect(linkMadeFor(store, "animals", "other")).toBeNull();

    store = memoryStore();
    api.mine.mockResolvedValue({
      rankings: [{ code: "there123", listId: "animals" }],
      more: false,
    });
    expect(await saveLink(arranged, "me", store, api)).toBe("there123");
    expect(api.change).toHaveBeenLastCalledWith("there123", [[1], [0]], undefined, [2]);
    expect(api.keep).toHaveBeenCalledTimes(1);
  });

  it("is made anew when the one kept was turned off elsewhere, and not when the network fails", async () => {
    await saveLink(arranged, null, store, api);
    const moved = { ...arranged, rows: [[0], [1]] };
    api.change.mockRejectedValueOnce(new ApiFailure({ kind: "offline" }));
    await expect(saveLink(moved, null, store, api)).rejects.toThrow();
    expect(api.keep).toHaveBeenCalledTimes(1);
    api.change.mockRejectedValueOnce(new ApiFailure({ kind: "notFound" }));
    await saveLink(moved, null, store, api);
    expect(api.keep).toHaveBeenCalledTimes(2);
  });

  it("does not take a ranking finished in the days of Finish for a link made now", () => {
    writeKept(store, "animals", { code: "old12345", claimToken: "secret", rows: [[0], []] });
    expect(linkMadeFor(store, "animals", null)).toBeNull();
    expect(finishedHere(store, "animals")).toBe(true);
  });

  it("is forgotten once turned off, though it was gone already", async () => {
    await saveLink(arranged, "me", store, api);
    api.remove.mockRejectedValueOnce(new ApiFailure({ kind: "offline" }));
    await expect(turnLinkOff("made1234", "animals", store, api)).rejects.toThrow();
    expect(linkMadeFor(store, "animals", "me")).toBe("made1234");
    api.remove.mockRejectedValueOnce(new ApiFailure({ kind: "notFound" }));
    await turnLinkOff("made1234", "animals", store, api);
    expect(linkMadeFor(store, "animals", "me")).toBeNull();
  });
});

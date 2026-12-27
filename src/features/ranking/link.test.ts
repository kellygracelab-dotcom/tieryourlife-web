import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiFailure, type ApiError } from "../../api/errors";
import type { LinkBody } from "../../api/rank";
import { memoryStore } from "../../lib/storage";
import { finishedHere, readKept, writeKept } from "./kept";
import type { VersionHere } from "./version";
import {
  hasUnsent,
  linkFrom,
  linkMadeFor,
  linkMoves,
  noteUnsent,
  refreshLink,
  saveLink,
  saveLinkAlong,
  saveLinkAsFar,
  showsAnother,
  turnLinkOff,
  type Arranged,
} from "./link";

const arranged: Arranged = {
  listId: "animals",
  version: 5,
  count: 3,
  rows: [[1], [0]],
  pool: [2],
  removed: [],
  own: [],
  over: 0,
};
const fox = { key: "u-fox", title: "Fox" };
const elk = { key: "u-elk", title: "Elk", pictureId: "photo" };
/** With cards of one's own: 3 is the fox, 4 the elk. */
const withOwn: Arranged = { ...arranged, rows: [[1, 4], [0]], pool: [3, 2], own: [fox, elk] };

/** The version these links are of, where the test is of something else. */
const DRAFT = { version: "draft:", copy: null };

const api = {
  keep: vi.fn(),
  change: vi.fn(),
  cards: vi.fn(),
  mine: vi.fn(),
  claim: vi.fn(),
  remove: vi.fn(),
};
let store = memoryStore();
const refuse = (error: ApiError) => new ApiFailure(error);

beforeEach(() => {
  store = memoryStore();
  Object.values(api).forEach((one) => one.mockReset());
  api.keep.mockResolvedValue({ code: "made1234", claimToken: "secret" });
  api.change.mockResolvedValue({ code: "" });
  api.cards.mockResolvedValue({ revision: 1 });
  api.mine.mockResolvedValue({ rankings: [], more: false });
});

describe("the link to one's own ranking", () => {
  it("is made once: the same ranking asks nothing, a changed one changes the same link", async () => {
    expect(await saveLink(arranged, null, store, api)).toBe("made1234");
    expect(api.keep).toHaveBeenCalledWith("animals", {
      version: 5,
      rows: [[1], [0]],
      poolOrder: [2],
    });
    expect(linkMadeFor(store, "animals", null)).toBe("made1234");
    // A link made on the way leaves the list in Continue.
    expect(finishedHere(store, "animals")).toBe(false);

    expect(await saveLink(arranged, null, store, api)).toBe("made1234");
    expect(api.change).not.toHaveBeenCalled();

    const moved = {
      ...arranged,
      rows: [[1], []],
      pool: [2],
      removed: [0],
      tierLabels: ["Best", null],
    };
    expect(await saveLink(moved, null, store, api)).toBe("made1234");
    expect(api.change).toHaveBeenCalledWith("made1234", {
      version: 5,
      rows: [[1], []],
      poolOrder: [2],
      removed: [0],
      tierLabels: ["Best", null],
    });
    // The list republished: the same link, by the cards it has now.
    await saveLink({ ...arranged, version: 6, count: 4, pool: [2, 3] }, null, store, api);
    expect(api.change).toHaveBeenLastCalledWith(
      "made1234",
      expect.objectContaining({ version: 6 }),
    );
    expect(api.keep).toHaveBeenCalledTimes(1);
  });

  it("keeps an account's own cards first, once, and again when the server has others", async () => {
    await saveLink(withOwn, "me", store, api);
    expect(api.cards).toHaveBeenCalledWith("animals", [fox, elk], "me");
    expect(api.keep).toHaveBeenCalledWith("animals", {
      version: 5,
      rows: [[1, 4], [0]],
      poolOrder: [3, 2],
      ownCards: { revision: 1, keys: ["u-fox", "u-elk"] },
    });

    // Moved alone: the cards are there already.
    await saveLink({ ...withOwn, rows: [[4, 1], [0]] }, "me", store, api);
    expect(api.cards).toHaveBeenCalledTimes(1);

    api.change.mockRejectedValueOnce(refuse({ kind: "ownCardsGone" }));
    api.cards.mockResolvedValue({ revision: 9 });
    expect(await saveLink(withOwn, "me", store, api)).toBe("made1234");
    expect(api.cards).toHaveBeenCalledTimes(2);
    expect(api.change).toHaveBeenLastCalledWith(
      "made1234",
      expect.objectContaining({ ownCards: { revision: 9, keys: ["u-fox", "u-elk"] } }),
    );
    expect(readKept(store, "animals")?.own?.revision).toBe(9);
  });

  it.each(["invalid", "pictureRefused", "tooLarge", "ownCardsGone"] as const)(
    "is made without one's own cards when the server does not take them: %s",
    async (kind) => {
      const no = refuse({ kind } as ApiError);
      api.cards.mockRejectedValue(no);
      expect(await saveLinkAsFar(withOwn, "me", store, api)).toEqual({
        code: "made1234",
        unseen: 2,
      });
      expect(api.keep.mock.calls).toEqual([
        ["animals", { version: 5, rows: [[1], [0]], poolOrder: [2] }],
      ]);
      // The next press tries the cards again, and the link has them then.
      api.cards.mockResolvedValue({ revision: 1 });
      expect(await saveLinkAsFar(withOwn, "me", store, api)).toEqual({
        code: "made1234",
        unseen: 0,
      });
      expect(api.change).toHaveBeenLastCalledWith(
        "made1234",
        expect.objectContaining({ ownCards: { revision: 1, keys: ["u-fox", "u-elk"] } }),
      );
    },
  );

  it("is not made without them after a failure that may pass, a limit or a ban, nor empty", async () => {
    for (const error of [
      { kind: "offline" },
      { kind: "unavailable" },
      { kind: "tooManyRequests" },
      { kind: "banned", until: null },
      { kind: "unknown", status: 500 },
    ] as ApiError[]) {
      api.cards.mockRejectedValueOnce(refuse(error));
      await expect(saveLinkAsFar(withOwn, "me", store, api)).rejects.toMatchObject({ error });
    }
    api.cards.mockRejectedValueOnce(refuse({ kind: "pictureRefused", because: null }));
    const ownAlone = { ...withOwn, rows: [[4], []], pool: [0, 1, 2, 3] };
    await expect(saveLinkAsFar(ownAlone, "me", store, api)).rejects.toThrow();
    expect(api.keep).not.toHaveBeenCalled();
  });

  it("leaves a guest's own cards out of it, and out of the rows", async () => {
    await saveLink(withOwn, null, store, api);
    expect(api.cards).not.toHaveBeenCalled();
    expect(api.keep).toHaveBeenCalledWith("animals", {
      version: 5,
      rows: [[1], [0]],
      poolOrder: [2],
    });
  });

  it("looks for the account's other link before it makes one for a link turned off elsewhere", async () => {
    await saveLink(arranged, "me", store, api);
    api.change.mockRejectedValueOnce(refuse({ kind: "linkOff", listId: null }));
    api.mine.mockResolvedValue({
      rankings: [{ code: "there123", listId: "animals" }],
      more: false,
    });
    const moved = { ...arranged, rows: [[0], [1]] };
    expect(await saveLink(moved, "me", store, api)).toBe("there123");
    expect(api.change).toHaveBeenLastCalledWith("there123", expect.anything());
    expect(api.keep).toHaveBeenCalledTimes(1);

    // That one is no more either, or there is none: a new one.
    api.change.mockRejectedValue(refuse({ kind: "linkOff", listId: null }));
    api.keep.mockResolvedValue({ code: "new12345", claimToken: "t" });
    expect(await saveLink(arranged, "me", store, api)).toBe("new12345");
    expect(api.keep).toHaveBeenCalledTimes(2);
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
    expect(api.change).toHaveBeenLastCalledWith("there123", expect.anything());
    expect(api.keep).toHaveBeenCalledTimes(1);
  });

  it("is made anew when the one kept was turned off elsewhere, and not when the network fails", async () => {
    await saveLink(arranged, null, store, api);
    const moved = { ...arranged, rows: [[0], [1]] };
    api.change.mockRejectedValueOnce(refuse({ kind: "offline" }));
    await expect(saveLink(moved, null, store, api)).rejects.toThrow();
    expect(api.keep).toHaveBeenCalledTimes(1);
    api.change.mockRejectedValueOnce(refuse({ kind: "linkOff", listId: null }));
    await saveLink(moved, null, store, api);
    expect(api.keep).toHaveBeenCalledTimes(2);
  });

  it("does not take a ranking finished in the days of Finish for a link made now", () => {
    writeKept(store, "animals", { code: "old12345", claimToken: "secret", rows: [[0], []] });
    expect(linkMadeFor(store, "animals", null)).toBeNull();
    expect(finishedHere(store, "animals")).toBe(true);
  });

  it("is forgotten once turned off, though it was gone already", async () => {
    await saveLink(arranged, null, store, api);
    api.remove.mockRejectedValueOnce(refuse({ kind: "offline" }));
    await expect(turnLinkOff("made1234", "animals", store, api)).rejects.toThrow();
    expect(linkMadeFor(store, "animals", null)).toBe("made1234");
    api.remove.mockRejectedValueOnce(refuse({ kind: "linkOff", listId: null }));
    await turnLinkOff("made1234", "animals", store, api);
    // The guest's token goes with it, should this browser have another guest by now.
    expect(api.remove).toHaveBeenLastCalledWith("made1234", "secret");
    expect(linkMadeFor(store, "animals", null)).toBeNull();
  });
});

describe("the link kept up without a press", () => {
  it("makes none, and says the changes by the one there is", async () => {
    await refreshLink(arranged, null, store, api);
    noteUnsent(store, "animals", null, DRAFT);
    expect(readKept(store, "animals")).toBeNull();

    await saveLink(arranged, null, store, api);
    noteUnsent(store, "animals", null, DRAFT);
    expect(hasUnsent(store, "animals", null, DRAFT)).toBe(true);
    // Back as it was: nothing to send.
    await refreshLink(arranged, null, store, api);
    expect(hasUnsent(store, "animals", null, DRAFT)).toBe(false);
    expect(api.change).not.toHaveBeenCalled();
    noteUnsent(store, "animals", null, DRAFT);
    await refreshLink({ ...arranged, rows: [[0, 1], []] }, null, store, api);
    expect(api.change).toHaveBeenCalledTimes(1);
    expect(hasUnsent(store, "animals", null, DRAFT)).toBe(false);
    expect(api.keep).toHaveBeenCalledTimes(1);
  });

  it("sends no card of one's own that did not go with a press, and takes away the ones that went", async () => {
    await saveLink({ ...withOwn, rows: [[1, 3], [0]], pool: [2], own: [fox] }, "me", store, api);
    // The elk is new: the person was not told who will see it.
    await refreshLink(withOwn, "me", store, api);
    expect(api.change).toHaveBeenLastCalledWith("made1234", {
      version: 5,
      rows: [[1], [0]],
      poolOrder: [3, 2],
      ownCards: { revision: 1, keys: ["u-fox"] },
      knownRevision: 1,
    });
    // The fox is taken off the board: the link has no cards of one's own any more.
    await refreshLink({ ...withOwn, rows: [[1, 3], [0]], pool: [2], own: [elk] }, "me", store, api);
    expect(api.change).toHaveBeenLastCalledWith("made1234", {
      version: 5,
      rows: [[1], [0]],
      poolOrder: [2],
      knownRevision: 1,
    });
    // Back by an Undo: its photo is gone from the server, and goes again with a press alone.
    await refreshLink(withOwn, "me", store, api);
    expect(api.change).not.toHaveBeenLastCalledWith(
      "made1234",
      expect.objectContaining({ ownCards: expect.anything() }),
    );
    expect(api.cards).toHaveBeenCalledTimes(1);
    await saveLink(withOwn, "me", store, api);
    expect(api.cards).toHaveBeenLastCalledWith("animals", [fox, elk], "me");
  });

  it("names fewer of the cards kept with the press, and lets the rest go at the next one", async () => {
    await saveLink(withOwn, "me", store, api);
    const less = { ...withOwn, rows: [[1], [0]], pool: [3, 2], own: [fox] };
    await refreshLink(less, "me", store, api);
    expect(api.change).toHaveBeenLastCalledWith(
      "made1234",
      expect.objectContaining({ ownCards: { revision: 1, keys: ["u-fox"] } }),
    );
    expect(api.cards).toHaveBeenCalledTimes(1);
    await saveLink({ ...less, rows: [[0], [1]] }, "me", store, api);
    expect(api.cards).toHaveBeenLastCalledWith("animals", [fox], "me");
  });

  it("goes on without the cards the server has no more, and never keeps them again itself", async () => {
    await saveLink(withOwn, "me", store, api);
    api.change.mockRejectedValueOnce(refuse({ kind: "ownCardsGone" }));
    await refreshLink({ ...withOwn, rows: [[4, 1], [0]] }, "me", store, api);
    expect(api.cards).toHaveBeenCalledTimes(1);
    expect(api.change).toHaveBeenLastCalledWith("made1234", {
      version: 5,
      rows: [[1], [0]],
      poolOrder: [2],
      knownRevision: null,
    });
    expect(readKept(store, "animals")?.own).toBeUndefined();
  });

  it("keeps in the link the cards another device pressed Share with, and sends no photo itself", async () => {
    // Here Share was pressed before there were cards of one's own; there, with both.
    await saveLink(arranged, "me", store, api);
    const kept = { revision: 7, keys: ["u-fox", "u-elk", "u-not-here"] };
    api.change.mockRejectedValueOnce(refuse({ kind: "ownCardsGone", ownCards: kept }));
    await refreshLink({ ...withOwn, rows: [[0, 4], [1]] }, "me", store, api);
    expect(api.change.mock.calls.map(([, body]) => body as LinkBody)).toEqual([
      { version: 5, rows: [[0], [1]], poolOrder: [2], knownRevision: null },
      {
        version: 5,
        rows: [[0, 4], [1]],
        poolOrder: [3, 2],
        ownCards: { revision: 7, keys: ["u-fox", "u-elk"] },
        knownRevision: 7,
      },
    ]);
    expect(hasUnsent(store, "animals", "me", DRAFT)).toBe(false);

    // The next change names them at once, one that came to this board since among them.
    const late = { key: "u-not-here", title: "Owl" };
    const more = { ...withOwn, rows: [[5], [0, 1]], pool: [3, 4, 2], own: [fox, elk, late] };
    await refreshLink(more, "me", store, api);
    expect(api.change).toHaveBeenLastCalledWith(
      "made1234",
      expect.objectContaining({ ownCards: kept, knownRevision: 7 }),
    );
    expect(api.change).toHaveBeenCalledTimes(3);
    expect(api.cards).not.toHaveBeenCalled();

    // What the server has of them is not known here: a press keeps them again, changed or not.
    await saveLink(more, "me", store, api);
    expect(api.cards).toHaveBeenCalledTimes(1);
    expect(api.change).toHaveBeenLastCalledWith(
      "made1234",
      expect.not.objectContaining({ knownRevision: expect.anything() }),
    );
    expect(readKept(store, "animals")?.own?.keys).toBeUndefined();
  });

  it("follows a set kept anew elsewhere, and lets go of one it has no card of", async () => {
    await saveLink(withOwn, "me", store, api);
    const moved = { ...withOwn, rows: [[4, 1], [0]] };
    api.change.mockRejectedValueOnce(
      refuse({ kind: "ownCardsGone", ownCards: { revision: 2, keys: ["u-elk"] } }),
    );
    await refreshLink(moved, "me", store, api);
    expect(api.change).toHaveBeenLastCalledWith("made1234", {
      version: 5,
      rows: [[3, 1], [0]],
      poolOrder: [2],
      ownCards: { revision: 2, keys: ["u-elk"] },
      knownRevision: 2,
    });
    api.change.mockRejectedValueOnce(
      refuse({ kind: "ownCardsGone", ownCards: { revision: 3, keys: ["u-owl"] } }),
    );
    await refreshLink(withOwn, "me", store, api);
    expect(api.change).toHaveBeenLastCalledWith("made1234", {
      version: 5,
      rows: [[1], [0]],
      poolOrder: [2],
      knownRevision: 3,
    });
    expect(api.cards).toHaveBeenCalledTimes(1);
    // A second refusal in a row is left for the next change, with what it said.
    api.change.mockRejectedValue(
      refuse({ kind: "ownCardsGone", ownCards: { revision: 9, keys: ["u-fox"] } }),
    );
    const other = { ...withOwn, rows: [[0, 3], [1]], pool: [4, 2] };
    await expect(refreshLink(other, "me", store, api)).rejects.toThrow();
    expect(hasUnsent(store, "animals", "me", DRAFT)).toBe(true);
    expect(readKept(store, "animals")?.own).toMatchObject({ revision: 9, keys: ["u-fox"] });
  });

  it("keeps the last ranking when nothing it may show is placed", async () => {
    await saveLink(arranged, "me", store, api);
    await refreshLink({ ...withOwn, rows: [[4], []], pool: [3, 0, 1, 2] }, "me", store, api);
    expect(api.change).not.toHaveBeenCalled();
  });

  it("forgets a link turned off elsewhere, and makes no other; keeps one the network failed", async () => {
    await saveLink(arranged, null, store, api);
    const moved = { ...arranged, rows: [[0], [1]] };
    noteUnsent(store, "animals", null, DRAFT);
    api.change.mockRejectedValueOnce(refuse({ kind: "offline" }));
    await expect(refreshLink(moved, null, store, api)).rejects.toThrow();
    expect(hasUnsent(store, "animals", null, DRAFT)).toBe(true);
    api.change.mockRejectedValueOnce(refuse({ kind: "linkOff", listId: null }));
    await refreshLink(moved, null, store, api);
    expect(linkMadeFor(store, "animals", null)).toBeNull();
    expect(api.keep).toHaveBeenCalledTimes(1);
  });

  it("goes in turn: what was arranged last is what the link says", async () => {
    await saveLink(arranged, null, store, api);
    let slow!: () => void;
    api.change.mockReturnValueOnce(new Promise<void>((resolve) => (slow = resolve)));
    const first = refreshLink({ ...arranged, rows: [[0], [1]] }, null, store, api);
    const second = saveLink({ ...arranged, rows: [[0, 1], []] }, null, store, api);
    await vi.waitFor(() => expect(api.change).toHaveBeenCalledTimes(1));
    slow();
    await Promise.all([first, second]);
    expect(api.change.mock.calls.map(([, body]) => (body as { rows: unknown }).rows)).toEqual([
      [[0], [1]],
      [[0, 1], []],
    ]);
    expect(readKept(store, "animals")?.rows).toEqual([[0, 1], []]);
  });
});

describe("the version a link follows", () => {
  const copy = { version: "board-1", copy: "board-1" };
  const draft = { version: "draft:one", copy: "board-1" };
  const moved = { ...arranged, rows: [[0], [1]] };
  const code = (at: VersionHere, who: string | null = null) => linkFrom(store, "animals", who, at);

  it("is the one it was copied from: another of the same list changes nothing", async () => {
    await saveLink({ ...arranged, from: copy.version }, null, store, api);
    expect(code(copy)).toBe("made1234");
    expect(code(draft)).toBeNull();
    noteUnsent(store, "animals", null, draft);
    expect(hasUnsent(store, "animals", null, copy)).toBe(false);
    await refreshLink({ ...moved, from: draft.version }, null, store, api);
    expect(api.change).not.toHaveBeenCalled();
    // Copied from the draft: the same address, which follows the draft from now on.
    expect(await saveLink({ ...moved, from: draft.version }, null, store, api)).toBe("made1234");
    expect([code(copy), code(draft)]).toEqual([null, "made1234"]);
    // Begun anew it is another draft.
    expect(code({ ...draft, version: "draft:two" })).toBeNull();
  });

  it("changes with a press even when both versions stand alike", async () => {
    await saveLink({ ...arranged, from: copy.version }, null, store, api);
    await saveLink({ ...arranged, from: draft.version }, null, store, api);
    expect(api.change).not.toHaveBeenCalled();
    expect(code(draft)).toBe("made1234");
  });

  it("is the copy for a link that does not say, and the old draft where there is no copy", async () => {
    await saveLink(arranged, null, store, api);
    expect(code(copy)).toBe("made1234");
    expect(code({ version: "draft:", copy: "board-1" })).toBeNull();
    expect(code(DRAFT)).toBe("made1234");
    expect(code({ version: "draft:one", copy: null })).toBeNull();
    noteUnsent(store, "animals", null, copy);
    expect(readKept(store, "animals")).toMatchObject({ from: "board-1", unsent: true });
  });

  it("goes with a draft that is saved to one's lists", async () => {
    await saveLink({ ...arranged, from: draft.version }, null, store, api);
    expect(linkMoves(store, "animals", null, copy, "x")).toBe(false);
    expect(linkMoves(store, "animals", null, draft, "board-1")).toBe(true);
    expect(code(copy)).toBe("made1234");
  });

  it("is told from the page's before a press, one made on another device too", async () => {
    const another = (at: typeof copy, who: string | null) =>
      showsAnother(store, "animals", who, at, api);
    expect(await another(draft, null)).toBe(false);
    expect(await another(copy, "me")).toBe(false);
    expect(api.mine).not.toHaveBeenCalled();
    expect(await another(draft, "me")).toBe(false);
    api.mine.mockResolvedValue({
      rankings: [{ listId: "animals", code: "far12345" }],
      more: false,
    });
    expect(await another(draft, "me")).toBe(true);
    await saveLink({ ...arranged, from: copy.version }, "me", store, api);
    expect(await another(draft, "me")).toBe(true);
    expect(await another(copy, "me")).toBe(false);
  });

  it("is left alone by a ranking shown to all from another one", async () => {
    await saveLinkAlong(arranged, copy, "me", store, api);
    expect(code(copy, "me")).toBe("made1234");
    await saveLinkAlong(moved, draft, "me", store, api);
    expect(api.change).not.toHaveBeenCalled();
    await saveLinkAlong(moved, copy, "me", store, api);
    expect(api.change).toHaveBeenCalledTimes(1);
  });
});

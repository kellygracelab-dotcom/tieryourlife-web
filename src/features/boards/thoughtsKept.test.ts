import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AccountAction } from "../../api/client";
import { ApiFailure } from "../../api/errors";
import type { NotesChange, NotesChoice, OwnListNotes } from "../../api/listNotes";
import { memoryStore } from "../../lib/storage";
import { NOT_ANSWERED } from "./thoughts";
import {
  answerThoughts,
  changeThoughts,
  firstSwitch,
  forgetThoughts,
  landThoughts,
  readThoughts,
  resetThoughtsForTests,
  setFirstSwitch,
  settleTrouble,
  SWITCH,
  thoughtsKey,
  thoughtsOf,
} from "./thoughtsKept";

const KEY = thoughtsKey("me", "L1");
const shown = (part: Partial<OwnListNotes> = {}): OwnListNotes => ({
  version: 1,
  show: true,
  hidden: [],
  notes: [
    { at: 0, card: "a", text: "A" },
    { at: 1, card: "b", text: "B" },
  ],
  waiting: null,
  ...part,
});
let current = true;
const action: AccountAction = {
  uid: "me",
  isCurrent: () => current,
  idToken: () => Promise.resolve("token"),
};
const load = vi.fn<(listId: string) => Promise<OwnListNotes>>();
const change = vi.fn<(listId: string, change: NotesChange) => Promise<NotesChoice>>();
const deps = { load, change };
const later = <T>() => {
  let settle!: (value: T) => void;
  const promise = new Promise<T>((resolve) => (settle = resolve));
  return { promise, settle };
};
const hide = (card: string) =>
  changeThoughts(KEY, "L1", card, () => ({ hide: [card] }), deps, action);
const show = (card: string) =>
  changeThoughts(KEY, "L1", card, (version) => ({ unhide: [card], version }), deps, action);

beforeEach(async () => {
  resetThoughtsForTests();
  current = true;
  load.mockReset().mockResolvedValue(shown());
  change.mockReset();
  await readThoughts(KEY, "L1", deps, action);
});

describe("a change of who sees the words", () => {
  it("is done only once the server says so", async () => {
    const answer = later<NotesChoice>();
    change.mockReturnValue(answer.promise);
    const done = hide("a");
    expect(thoughtsOf(KEY).doing).toEqual(new Set(["a"]));
    expect(thoughtsOf(KEY).own?.hidden).toEqual([]);
    answer.settle({ version: 2, show: true, hidden: ["a"] });
    await expect(done).resolves.toBe("done");
    expect(thoughtsOf(KEY).doing.size).toBe(0);
    expect(thoughtsOf(KEY).own).toMatchObject({ version: 2, hidden: ["a"] });
    expect(thoughtsOf(KEY).own?.notes.map((note) => note.card)).toEqual(["b"]);
  });

  it("goes after the one before it, over its version", async () => {
    const first = later<NotesChoice>();
    change.mockReturnValueOnce(first.promise);
    change.mockResolvedValueOnce({ version: 3, show: true, hidden: [] });
    const both = [hide("a"), show("a")];
    await vi.waitFor(() => expect(change).toHaveBeenCalledTimes(1));
    first.settle({ version: 2, show: true, hidden: ["a"] });
    await Promise.all(both);
    expect(change).toHaveBeenLastCalledWith("L1", { unhide: ["a"], version: 2 }, action);
    expect(thoughtsOf(KEY).own?.version).toBe(3);
  });

  it("that did not get through says others may still see them, or that nothing changed", async () => {
    change.mockRejectedValue(new ApiFailure({ kind: "unavailable" }));
    await expect(hide("a")).resolves.toBe("failed");
    await expect(show("b")).resolves.toBe("failed");
    expect([...thoughtsOf(KEY).trouble]).toEqual([
      ["a", "stillSeen"],
      ["b", "notSaved"],
    ]);
    expect(thoughtsOf(KEY).own).toEqual(shown());
    settleTrouble(KEY, "a");
    expect([...thoughtsOf(KEY).trouble.keys()]).toEqual(["b"]);
  });

  it("met by another device's choice takes that one, and is not repeated", async () => {
    change.mockRejectedValueOnce(
      new ApiFailure({ kind: "notesChanged", choice: { version: 7, show: false, hidden: [] } }),
    );
    load.mockResolvedValue(shown({ version: 7, show: false, notes: [] }));
    const turned = changeThoughts(
      KEY,
      "L1",
      SWITCH,
      (version) => ({ show: true, version }),
      deps,
      action,
    );
    await expect(turned).resolves.toBe("changed");
    expect(change).toHaveBeenCalledTimes(1);
    expect(thoughtsOf(KEY).own).toMatchObject({ version: 7, show: false, notes: [] });
    expect(thoughtsOf(KEY).trouble.get(SWITCH)).toBe("changed");
  });

  it("is nothing to an account that has left meanwhile", async () => {
    const answer = later<NotesChoice>();
    change.mockReturnValue(answer.promise);
    const done = hide("a");
    current = false;
    answer.settle({ version: 2, show: true, hidden: ["a"] });
    await expect(done).resolves.toBe("failed");
    expect(thoughtsOf(KEY).own).toEqual(shown());
  });
});

describe("how it stands", () => {
  it("is not taken back by an answer older than a change", async () => {
    const old = later<OwnListNotes>();
    load.mockReturnValue(old.promise);
    const read = readThoughts(KEY, "L1", deps, action);
    change.mockResolvedValue({ version: 2, show: true, hidden: ["a"] });
    await hide("a");
    old.settle(shown());
    expect((await read)?.version).toBe(2);
    expect(thoughtsOf(KEY).own?.hidden).toEqual(["a"]);
  });

  it("stays as known when the server does not answer", async () => {
    load.mockRejectedValue(new Error("offline"));
    await expect(readThoughts(KEY, "L1", deps, action)).resolves.toBeNull();
    expect(thoughtsOf(KEY).own).toEqual(shown());
  });

  it("is each account's own, and gone with a list taken down", () => {
    expect(thoughtsOf(thoughtsKey("other", "L1")).own).toBeUndefined();
    landThoughts(
      KEY,
      {
        sent: { cards: [{ at: 0, card: "a", text: "A2" }] },
        said: { version: 2, show: true, cards: [0], hidden: [] },
        waits: false,
      },
      NOT_ANSWERED,
    );
    expect(thoughtsOf(KEY).own?.notes).toEqual([{ at: 0, card: "a", text: "A2" }]);
    forgetThoughts(KEY);
    expect(thoughtsOf(KEY).own).toBeUndefined();
  });

  describe("an Update's late answer", () => {
    const late = {
      sent: { cards: [{ at: 0, card: "a", text: "A2" }] },
      said: { version: 2, show: true, cards: [0], hidden: [] },
      waits: false,
    };

    it("does not take back a Hide the server did since", async () => {
      change.mockResolvedValue({ version: 3, show: true, hidden: ["a"] });
      await hide("a");
      landThoughts(KEY, late, NOT_ANSWERED);
      expect(thoughtsOf(KEY).own).toMatchObject({ version: 3, hidden: ["a"], notes: [] });
    });

    it("nor a turning off, though it was turned on again", async () => {
      change.mockResolvedValueOnce({ version: 3, show: false, hidden: [] });
      await hide("a");
      change.mockResolvedValueOnce({ version: 4, show: true, hidden: [] });
      await hide("a");
      landThoughts(KEY, late, NOT_ANSWERED);
      expect(thoughtsOf(KEY).own).toMatchObject({ version: 4, show: true, notes: [] });
    });

    it("uses up the answers it was sent with, and leaves one given since", () => {
      const before = { show: new Map([["a", "A2"]]), keep: ["c"] };
      answerThoughts(KEY, { show: new Map([...before.show, ["b", "B"]]), keep: ["c", "d"] });
      landThoughts(KEY, late, before);
      expect(thoughtsOf(KEY).answered).toEqual({ show: new Map([["b", "B"]]), keep: ["d"] });
    });
  });

  it("an answer does not outlive a turning off, nor a card's own Hide", async () => {
    answerThoughts(KEY, {
      show: new Map([
        ["a", "A"],
        ["b", "B"],
      ]),
      keep: [],
    });
    change.mockResolvedValueOnce({ version: 2, show: true, hidden: ["a"] });
    await hide("a");
    expect(thoughtsOf(KEY).answered.show).toEqual(new Map([["b", "B"]]));
    change.mockResolvedValueOnce({ version: 3, show: false, hidden: ["a"] });
    await hide("a");
    expect(thoughtsOf(KEY).answered).toEqual(NOT_ANSWERED);
  });

  it("before a first publication is off, board by board", () => {
    const store = memoryStore();
    expect(firstSwitch("films", store)).toBe(false);
    setFirstSwitch("films", true, store);
    expect(firstSwitch("films", store)).toBe(true);
    expect(firstSwitch("games", store)).toBe(false);
    setFirstSwitch("films", false, store);
    expect(firstSwitch("films", store)).toBe(false);
  });
});

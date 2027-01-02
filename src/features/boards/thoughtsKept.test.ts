import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AccountAction } from "../../api/client";
import { ApiFailure } from "../../api/errors";
import type { NotesChange, NotesChoice, OwnListNotes } from "../../api/listNotes";
import { memoryStore } from "../../lib/storage";
import {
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
    landThoughts(KEY, {
      sent: { cards: [{ at: 0, card: "a", text: "A2" }] },
      said: { version: 2, show: true, cards: [0], hidden: [] },
      waits: false,
    });
    expect(thoughtsOf(KEY).own?.notes).toEqual([{ at: 0, card: "a", text: "A2" }]);
    forgetThoughts(KEY);
    expect(thoughtsOf(KEY).own).toBeUndefined();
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

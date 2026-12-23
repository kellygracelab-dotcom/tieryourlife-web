import { afterEach, describe, expect, it, vi } from "vitest";
import {
  localStorageStore,
  memoryStore,
  resetStorageTroubleForTests,
  storageRefused,
} from "./storage";
import { startedIdsOf, startedGoneIdsOf } from "./startedKeys";
import {
  adoptUnsaved,
  forgetUnsavedOf,
  UNSAVED_CHARS,
  UNSAVED_LISTS,
  unsavedBoardKey,
  unsavedGameKey,
  writeUnsaved,
} from "./unsavedKeys";

const at = (time: number, more = "") => JSON.stringify({ at: time, more });

afterEach(() => vi.restoreAllMocks());

/** A browser with room for so many characters. */
function roomFor(room: number) {
  const real = Storage.prototype.setItem;
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key, value) {
    let used = value.length;
    for (const other of Object.keys(this))
      if (other !== key) used += this.getItem(other)?.length ?? 0;
    if (used > room) throw new DOMException("full", "QuotaExceededError");
    real.call(this, key, value);
  });
}

describe("where an unsaved version of somebody else's list waits", () => {
  it("is kept for the account and the guest apart, and out of Continue's sight", () => {
    const store = memoryStore();
    const keys = [
      unsavedBoardKey("abc", null),
      unsavedBoardKey("abc", "u1"),
      unsavedGameKey("abc", null),
      unsavedGameKey("abc", "u1"),
    ];
    expect(new Set(keys).size).toBe(4);
    for (const key of keys) {
      writeUnsaved(store, key, at(1));
      expect(key).not.toMatch(/^(play:|tyl:(draft|board|started))/);
    }
    expect(startedIdsOf(store, null)).toEqual([]);
    expect(startedIdsOf(store, "u1")).toEqual([]);
    expect(startedGoneIdsOf(store, "u1")).toEqual([]);
  });

  it("keeps each person's fifty lists touched last, a list's board and game together", () => {
    const store = memoryStore();
    writeUnsaved(store, unsavedBoardKey("other", "u1"), at(1));
    writeUnsaved(store, unsavedBoardKey("old", null), at(2));
    writeUnsaved(store, unsavedGameKey("old", null), at(3));
    // Begun as long ago, and played since.
    writeUnsaved(store, unsavedBoardKey("played", null), at(2));
    writeUnsaved(store, unsavedGameKey("played", null), at(10_000));
    for (let i = 0; i < UNSAVED_LISTS - 1; i++) {
      writeUnsaved(store, unsavedBoardKey(`l${i}`, null), at(100 + i));
    }
    expect(store.read(unsavedBoardKey("old", null))).toBeNull();
    expect(store.read(unsavedGameKey("old", null))).toBeNull();
    expect(store.read(unsavedBoardKey("played", null))).not.toBeNull();
    expect(store.read(unsavedBoardKey("l0", null))).not.toBeNull();
    // Another person's are counted by themselves.
    expect(store.read(unsavedBoardKey("other", "u1"))).not.toBeNull();
  });

  it("never takes more than its share of the browser's room", () => {
    const store = memoryStore();
    const big = "x".repeat(UNSAVED_CHARS / 2);
    writeUnsaved(store, unsavedBoardKey("a", null), at(1, big));
    writeUnsaved(store, unsavedBoardKey("b", null), at(2, big));
    expect(store.read(unsavedBoardKey("a", null))).toBeNull();
    expect(store.read(unsavedBoardKey("b", null))).not.toBeNull();
  });

  it("in a full browser gives up the oldest, and says nothing", () => {
    roomFor(300);
    writeUnsaved(localStorageStore, unsavedBoardKey("a", null), at(1, "a".repeat(100)));
    writeUnsaved(localStorageStore, unsavedBoardKey("b", null), at(2, "b".repeat(100)));
    writeUnsaved(localStorageStore, unsavedBoardKey("c", null), at(3, "c".repeat(100)));
    expect(localStorage.getItem(unsavedBoardKey("a", null))).toBeNull();
    expect(localStorage.getItem(unsavedBoardKey("b", null))).not.toBeNull();
    expect(localStorage.getItem(unsavedBoardKey("c", null))).not.toBeNull();
    expect(storageRefused()).toBe(false);
  });

  it("holds what never fits for the visit, and takes nobody else's place for nothing", () => {
    roomFor(300);
    writeUnsaved(localStorageStore, unsavedBoardKey("a", null), at(1));
    const big = at(2, "b".repeat(400));
    writeUnsaved(localStorageStore, unsavedBoardKey("b", null), big);
    expect(localStorage.getItem(unsavedBoardKey("a", null))).toBe(at(1));
    expect(localStorageStore.read(unsavedBoardKey("b", null))).toBe(big);
    expect(storageRefused()).toBe(false);
    resetStorageTroubleForTests();
  });

  it("gives way to what is saved", () => {
    roomFor(300);
    writeUnsaved(localStorageStore, unsavedBoardKey("a", null), at(1, "a".repeat(200)));
    expect(localStorageStore.write("tyl:board:1", "b".repeat(200))).toBe(true);
    expect(localStorage.getItem("tyl:board:1")).toHaveLength(200);
    expect(storageRefused()).toBe(false);
  });

  it("a blocked browser throws nothing and says nothing", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    expect(() => writeUnsaved(localStorageStore, unsavedGameKey("a", null), at(1))).not.toThrow();
    expect(storageRefused()).toBe(false);
  });

  it("moves the open list's version to the account that signs in, and only that list's", () => {
    const store = memoryStore();
    store.write(unsavedBoardKey("abc", null), at(1));
    store.write(unsavedGameKey("abc", null), at(2));
    store.write(unsavedBoardKey("other", null), at(3));
    adoptUnsaved(store, "abc", "u1");
    expect(store.read(unsavedBoardKey("abc", "u1"))).toBe(at(1));
    expect(store.read(unsavedGameKey("abc", "u1"))).toBe(at(2));
    expect(store.read(unsavedBoardKey("abc", null))).toBeNull();
    expect(store.read(unsavedGameKey("abc", null))).toBeNull();
    expect(store.read(unsavedBoardKey("other", null))).toBe(at(3));
  });

  it("leaves the guest theirs when the account has a version of its own", () => {
    const store = memoryStore();
    store.write(unsavedBoardKey("abc", null), at(1));
    store.write(unsavedGameKey("abc", null), at(2));
    store.write(unsavedBoardKey("abc", "u1"), at(3));
    adoptUnsaved(store, "abc", "u1");
    expect(store.read(unsavedBoardKey("abc", "u1"))).toBe(at(3));
    expect(store.read(unsavedGameKey("abc", "u1"))).toBeNull();
    expect(store.read(unsavedBoardKey("abc", null))).toBe(at(1));
    expect(store.read(unsavedGameKey("abc", null))).toBe(at(2));
  });

  it("goes with a deleted account, and nobody else's does", () => {
    const store = memoryStore();
    for (const owner of [null, "u1", "u10"]) {
      store.write(unsavedBoardKey("abc", owner), at(1));
      store.write(unsavedGameKey("abc", owner), at(1));
    }
    forgetUnsavedOf(store, "u1");
    expect(store.keys?.()).toHaveLength(4);
    expect(store.read(unsavedBoardKey("abc", "u1"))).toBeNull();
    expect(store.read(unsavedGameKey("abc", "u1"))).toBeNull();
  });
});

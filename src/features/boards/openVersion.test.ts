import { beforeEach, describe, expect, it } from "vitest";
import type { PublishedList } from "../../api/types";
import { memoryStore, type KeyValueStore } from "../../lib/storage";
import { unsavedBoardKey } from "../../lib/unsavedKeys";
import { itemsIn, poolTier, type Board } from "./model";
import { findVersion, keepVersion, listOpen } from "./openVersion";
import { boardFromList } from "./publish";
import type { Trial } from "./useCommunityTrial";

let id = 0;
const nextUid = () => `n${++id}`;
const listOf = (titles: string[], updatedAt: number): PublishedList => ({
  id: "abc",
  title: "Pets",
  authorUid: "u1",
  authorName: "danylo",
  authorPhotoUrl: null,
  category: "other",
  itemCount: titles.length,
  coverImageUrl: null,
  previewImages: [],
  tierColors: [],
  updatedAt,
  takeCount: 0,
  tiers: [{ label: "S", caption: null, colorLight: "#b03a32", colorDark: "#f1948c" }],
  items: titles.map((title) => ({ title, imageUrl: null, tierIndex: null })),
});
const pets = listOf(["Dog", "Cat"], 1);
const board = (): Board => boardFromList(pets, [[0]], 10, nextUid);
const trialOf = (one: Board): Trial => ({
  board: one,
  pickedUp: false,
  previous: [{ board: null, pickedUp: false }],
});
const left = (one: Board) => itemsIn(one, poolTier(one)!.uid).map((card) => card.title);

/** Whoever the site shows, as owners.arrived notes it. */
const here = (owner: string | null) => localStorage.setItem("tyl:owner", owner ?? "");
const find = (list: PublishedList, owner: string | null, store: KeyValueStore) =>
  findVersion({ list, owner, now: 20, nextUid, store });

beforeEach(() => {
  id = 0;
  here(null);
});

describe("the version on the page that is open", () => {
  it("goes on over a newer version of the list that arrives, and is not called picked up", () => {
    const store = memoryStore();
    listOpen("abc");
    expect(find(pets, null, store)).toBeNull();
    keepVersion(pets, null, trialOf(board()), null, store);
    const found = find(listOf(["Eel", "Cat", "Dog"], 2), null, store)!;
    expect(found.trial.pickedUp).toBe(false);
    expect(found.trial.previous).toEqual([]);
    expect(left(found.trial.board!)).toEqual(["Cat", "Eel"]);
  });

  it("is picked up only once the page was left", () => {
    const store = memoryStore();
    const leave = listOpen("abc");
    find(pets, null, store);
    const trial = trialOf(board());
    keepVersion(pets, null, trial, null, store);
    // Drawn anew within the visit: the very same, its Undo too.
    expect(find(pets, null, store)?.trial).toBe(trial);
    leave();
    listOpen("abc");
    expect(find(pets, null, store)?.trial).toEqual({
      board: trial.board,
      pickedUp: true,
      previous: [],
    });
  });

  it("goes to the account signed in over it, from a browser that keeps nothing too", () => {
    const store: KeyValueStore = { read: () => null, write: () => false, remove: () => undefined };
    const leave = listOpen("abc");
    find(pets, null, store);
    const trial = trialOf(board());
    keepVersion(pets, null, trial, null, store);
    here("u9");
    leave();
    listOpen("abc");
    expect(find(pets, "u9", store)?.trial).toBe(trial);
  });

  it("is not the next account's, nor the guest's after a sign-out", () => {
    const store = memoryStore();
    here("u9");
    listOpen("abc");
    find(pets, "u9", store);
    keepVersion(pets, "u9", trialOf(board()), null, store);
    here(null);
    expect(find(pets, null, store)).toBeNull();
    here("u8");
    listOpen("other")();
    listOpen("abc");
    expect(find(pets, "u8", store)).toBeNull();
    expect(store.read(unsavedBoardKey("abc", "u9"))).not.toBeNull();
  });

  it("is never made of a list of one's own", () => {
    const store = memoryStore();
    keepVersion(pets, "u1", trialOf(board()), null, store);
    expect(store.keys?.()).toEqual([]);
    expect(find(pets, "u1", store)).toBeNull();
  });
});

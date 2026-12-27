import { beforeEach, describe, expect, it } from "vitest";
import type { PublishedList } from "../../api/types";
import { memoryStore } from "../../lib/storage";
import { readKept, writeKept } from "../ranking/kept";
import { boardFromList } from "./publish";
import { editAddress, followHere } from "./rankingVersion";
import { boardsRepository } from "./repository";
import { keepUnsaved, seenOf } from "./unsavedVersion";

const list = {
  id: "animals",
  title: "Animals",
  category: "other",
  updatedAt: 7,
  tiers: [{ label: "S", caption: null, colorLight: "#111111", colorDark: "#222222" }],
  items: ["Cat", "Dog"].map((title) => ({ title, imageUrl: null, tierIndex: null })),
} as unknown as PublishedList;
let n = 0;
const board = (uid: string, deletedAt: number | null = null) => ({
  ...boardFromList(list, [[0]], 100, () => `u${n++}`),
  uid,
  deletedAt,
});

let store = memoryStore();
let boards = boardsRepository(store);
const link = { code: "made1234", listId: "animals" };
const kept = { code: "made1234", claimToken: "", claimedBy: "me", link: true as const };
const to = () => editAddress(link, "me", store, boards);
const draft = (begun?: string) =>
  keepUnsaved(
    store,
    "animals",
    "me",
    { board: board("draft"), seen: seenOf(list), copy: null, ...(begun && { begun }) },
    1,
  );

beforeEach(() => {
  store = memoryStore();
  boards = boardsRepository(store);
});

describe("Edit on one's own link", () => {
  it("opens the copy or the draft it was made from, whichever that is", () => {
    boards.save(board("copy1"));
    draft("one");
    writeKept(store, "animals", { ...kept, from: "copy1" });
    expect(to()).toBe("/b/copy1");
    writeKept(store, "animals", { ...kept, from: "draft:one" });
    expect(to()).toBe("/l/animals");
  });

  it("edits the link itself once that version is no more", () => {
    boards.save(board("copy1", 200));
    draft("two");
    for (const from of ["copy1", "never", "draft:one"]) {
      writeKept(store, "animals", { ...kept, from });
      expect(to()).toBeNull();
    }
  });

  it("takes the copy where the link does not say, then the draft from before", () => {
    writeKept(store, "animals", kept);
    expect(to()).toBeNull();
    draft();
    expect(to()).toBe("/l/animals");
    boards.save(board("copy1"));
    expect(to()).toBe("/b/copy1");
  });

  it("knows a link made on another device from then on, and no other link of the list", () => {
    expect(to()).toBeNull();
    boards.save(board("copy1"));
    expect(to()).toBe("/b/copy1");
    followHere(link, "me", store, boards);
    expect(readKept(store, "animals")).toMatchObject({ ...kept, from: "copy1" });
    followHere({ ...link, code: "other123" }, "me", store, boards);
    expect(readKept(store, "animals")?.code).toBe("made1234");
    expect(editAddress({ ...link, code: "other123" }, "me", store, boards)).toBeNull();
  });
});

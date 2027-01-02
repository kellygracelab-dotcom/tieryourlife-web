import { describe, expect, it, vi } from "vitest";
import type { ApiClient } from "./client";
import {
  changeListNotes,
  heldNotesOf,
  loadListNotes,
  loadOwnListNotes,
  notedCardsOf,
  notesChoiceOf,
} from "./listNotes";

const answering = (answer: unknown) => {
  const request = vi.fn(() => Promise.resolve(answer));
  return { request, client: { request } as unknown as ApiClient };
};

describe("the words shown on a list's cards, as the server gives them", () => {
  it("are read by anybody, a guest too, and only what is words", async () => {
    const { client, request } = answering({
      version: 4,
      notes: [{ at: 0, text: "Cold" }, { at: -1, text: "x" }, { at: 2, text: " " }, null, 7],
    });
    await expect(loadListNotes(client, "L 1")).resolves.toEqual({
      version: 4,
      notes: [{ at: 0, text: "Cold" }],
    });
    expect(request).toHaveBeenCalledWith("GET", "/lists/L%201/notes", { auth: "reader" });
  });

  it("are the waiting ones for an author whose Update waits for staff", async () => {
    const { client } = answering({
      version: 4,
      notes: [{ at: 0, card: "a", text: "Was" }],
      waiting: [{ at: 1, card: "a", text: "Will be" }],
    });
    expect((await loadListNotes(client, "L1")).notes).toEqual([{ at: 1, text: "Will be" }]);
  });

  it("come to their author with the choice and the cards' own names", async () => {
    const { client } = answering({
      version: 2,
      show: true,
      hidden: ["b", 3],
      notes: [
        { at: 0, card: "a", text: "Cold" },
        { at: 1, text: "No card" },
      ],
      waiting: null,
    });
    await expect(loadOwnListNotes(client, "L1")).resolves.toEqual({
      version: 2,
      show: true,
      hidden: ["b"],
      notes: [{ at: 0, card: "a", text: "Cold" }],
      waiting: null,
    });
  });

  it("are not chosen about where the server says nothing", async () => {
    await expect(loadOwnListNotes(answering({}).client, "L1")).resolves.toEqual({
      version: 0,
      show: null,
      hidden: [],
      notes: [],
      waiting: null,
    });
    expect(notesChoiceOf({ version: 1, show: null })?.show).toBeNull();
    expect(notesChoiceOf({ show: true })).toBeNull();
  });

  it("count as hidden only when the answer says how it stands now", async () => {
    const { client, request } = answering({ version: 3, show: true, hidden: ["a"] });
    await expect(changeListNotes(client, "L1", { hide: ["a"] })).resolves.toEqual({
      version: 3,
      show: true,
      hidden: ["a"],
    });
    expect(request).toHaveBeenCalledWith("PUT", "/lists/L1/notes", {
      body: { hide: ["a"] },
      action: undefined,
    });
    await expect(
      changeListNotes(answering(undefined).client, "L1", { show: false }),
    ).rejects.toThrow();
  });

  it("name their cards on the list by places, or there are none", () => {
    expect(notedCardsOf({ version: 1, cards: [0, 2.5, -1, "3", 4] })).toEqual({
      version: 1,
      cards: [0, 4],
    });
    for (const none of [undefined, null, {}, { version: 1, cards: [] }, { cards: [0] }]) {
      expect(notedCardsOf(none)).toBeNull();
    }
  });

  it("say what staff compare them with, none for a new one", () => {
    expect(
      heldNotesOf([
        { at: 0, text: "New" },
        { at: 1, text: "B", was: "A" },
      ]),
    ).toEqual([
      { at: 0, text: "New", was: null },
      { at: 1, text: "B", was: "A" },
    ]);
    expect(heldNotesOf(null)).toEqual([]);
  });
});

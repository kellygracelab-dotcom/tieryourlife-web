import { describe, expect, it } from "vitest";
import { listEndOf } from "./listEnd";

const list = { id: "a", title: "Soups", authorUid: "tyl-editorial", itemCount: 3 };

describe("listEndOf", () => {
  it("takes what is in the reader's language, and nothing else", () => {
    const sent = { locale: "uk", text: "Слова", lists: [list] };
    expect(listEndOf(sent, "uk")).toMatchObject({ text: "Слова", lists: [{ id: "a" }] });
    expect(listEndOf(sent, "en")).toBeNull();
    for (const odd of [null, undefined, "no", {}, { locale: "uk" }]) {
      expect(listEndOf(odd, "uk")).toBeNull();
    }
  });

  it("leaves out what is no list, and words that say nothing", () => {
    const end = listEndOf({ locale: "en", text: " ", lists: [null, {}, { id: 1 }, list] }, "en");
    expect(end?.text).toBeNull();
    expect(end?.lists.map((one) => one.id)).toEqual(["a"]);
    // A card is drawn from its previews: a list sent without them has none.
    expect(end?.lists[0]?.previewImages).toEqual([]);
  });
});

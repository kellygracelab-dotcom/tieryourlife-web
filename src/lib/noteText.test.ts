import { describe, expect, it } from "vitest";
import { cleanNote, NOTE_KEPT_LIMIT, noteKind, paragraphsOf, rebasedNote } from "./noteText";

describe("the words on a card", () => {
  it("have one kind of line break, no half of a character, nothing empty around", () => {
    expect(cleanNote("one\r\ntwo\rthree\ud83d")).toBe("one\ntwo\nthree");
    expect(cleanNote("🙂")).toBe("🙂");
    expect(cleanNote("\n one \n\n two \n")).toBe("one \n\n two");
  });

  it("are short up to 100 on one line", () => {
    expect(noteKind(" \n ")).toBe("empty");
    expect(noteKind(` ${"x".repeat(100)}\n`)).toBe("short");
    expect(noteKind("x".repeat(101))).toBe("long");
    expect(noteKind("one\ntwo")).toBe("long");
  });

  it("come in paragraphs that know their place in the text", () => {
    expect(paragraphsOf("one\ntwo\n\nthree")).toEqual([
      { from: 0, words: "one\ntwo" },
      { from: 9, words: "three" },
    ]);
    // Empty lines with spaces in them, and what stands around the words.
    expect(paragraphsOf("\n one\n \t\n\n  two\n  three \n")).toEqual([
      { from: 2, words: "one" },
      { from: 12, words: "two\n  three" },
    ]);
    expect(paragraphsOf(" \n ")).toEqual([]);
  });
});

describe("words changed elsewhere while they are written here", () => {
  it.each([
    ["nothing typed: theirs", "was", "was", "theirs", "theirs"],
    ["typed over what both had", "was it", "was", "theirs\n\nwas", "theirs\n\nwas it"],
    ["typed, and theirs is another text", "mine", "was", "theirs", "mine\n\ntheirs"],
    ["typed on an empty card", "mine", "", "theirs", "mine\n\ntheirs"],
    ["typed, and taken off there", "was it", "was", "", "was it"],
    ["the same typed on both", "same ", "was", "same", "same"],
    ["emptied here, changed there", "", "was", "theirs", "theirs"],
    ["a dollar typed is a dollar", "cost $& me", "cost", "cost", "cost $& me"],
  ])("%s", (_name, draft, base, kept, expected) => {
    expect(rebasedNote(draft, base, kept)).toBe(expected);
  });

  it("never grow past what the account takes", () => {
    const long = "x".repeat(NOTE_KEPT_LIMIT - 2);
    expect(rebasedNote("mine", "", long)).toBe(long);
  });
});

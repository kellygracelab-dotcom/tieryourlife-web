import { describe, expect, it } from "vitest";
import type { OwnListNotes } from "../../api/listNotes";
import { addToPool, moveItem, newBoard, rankedTiers, type Board } from "./model";
import { setNote } from "./notes";
import {
  afterChoice,
  afterSend,
  questionFor,
  questionFrom,
  seenBy,
  thoughtCounts,
  thoughtsBehind,
  thoughtsToPublish,
  thoughtsToSend,
} from "./thoughts";

/** Cards a, b, c and d in the pool, with the words given. */
function films(words: Record<string, string>): Board {
  const names = ["a", "b", "c", "d"];
  let tier = 0;
  const board = addToPool(
    newBoard("films", "Films", 100, () => `t${tier++}`),
    names.map((title) => ({ title, imageUrl: null })),
    100,
    () => names.shift()!,
  );
  return Object.entries(words).reduce((now, [uid, text]) => setNote(now, uid, text, 200), board);
}
const own = (part: Partial<OwnListNotes> = {}): OwnListNotes => ({
  version: 1,
  show: true,
  hidden: [],
  notes: [],
  waiting: null,
  ...part,
});
const note = (card: string, text: string, at = 0) => ({ at, card, text });
const wordsIn = (question: ReturnType<typeof questionFor>) =>
  question === null ? null : [question.kind, ...question.words.keys()];

describe("what an Update asks first", () => {
  const board = films({ a: "A", b: "B" });

  it("is about every card's words while nothing was chosen, and never again after a no", () => {
    expect(wordsIn(questionFor(board, own({ show: null })))).toEqual(["first", "a", "b"]);
    expect(questionFor(board, own({ show: false }))).toBeNull();
    expect(questionFor(films({}), own({ show: null }))).toBeNull();
    // Not known how it stands: nothing is asked, and nothing goes.
    expect(questionFor(board, null)).toBeNull();
    expect(thoughtsToSend(board, null)).toBeUndefined();
  });

  it("is about new words alone once they are shown, and not about those corrected", () => {
    const shown = own({ notes: [note("a", "Before")] });
    expect(wordsIn(questionFor(board, shown))).toEqual(["more", "b"]);
    expect(questionFor(films({ a: "A" }), shown)).toBeNull();
    expect(questionFor(board, { ...shown, hidden: ["b"] })).toBeNull();
    // Those waiting for staff were asked about already.
    expect(questionFor(board, { ...shown, waiting: [note("a", "A"), note("b", "B")] })).toBeNull();
  });

  it("is asked again about words changed since the answer", () => {
    const shown = own();
    const answered = { show: new Map([["a", "A"]]), keep: ["b"] };
    expect(questionFor(board, shown, answered)).toBeNull();
    expect(wordsIn(questionFor(films({ a: "A2", b: "B" }), shown, answered))).toEqual([
      "more",
      "a",
      "b",
    ]);
  });

  it("from a card's own page is about that card among those to be seen", () => {
    const some = own({ show: false, hidden: ["a", "b"] });
    expect(questionFrom(board, some, "a")).toEqual({
      kind: "card",
      card: "a",
      words: new Map([["a", "A"]]),
    });
    expect(questionFrom(board, some, "c")).toBeNull();
  });
});

describe("what an Update sends", () => {
  it("is what the person was asked about, never a new thought they were not", () => {
    const board = films({ a: "A2", b: "B", c: "C" });
    const shown = own({ notes: [note("a", "A")] });
    expect(thoughtsToSend(board, shown)).toEqual({ cards: [note("a", "A2")] });
    const answered = { show: new Map([["b", "B"]]), keep: ["c"] };
    expect(thoughtsToSend(board, shown, answered)).toEqual({
      cards: [note("a", "A2"), note("b", "B", 1)],
      hide: ["c"],
    });
    // Written on since the answer: it stays home until asked about.
    expect(
      thoughtsToSend(films({ b: "B, and more" }), shown, { show: new Map([["b", "B"]]), keep: [] }),
    ).toEqual({ cards: [] });
  });

  it("is nothing while they are not shown", () => {
    for (const show of [null, false]) {
      expect(thoughtsToSend(films({ a: "A" }), own({ show }))).toBeUndefined();
    }
  });

  it("names each card by its place in the list as sent, and none from the trash", () => {
    const board = films({ b: "B", c: "C", d: "D" });
    const ranked = moveItem(board, "c", rankedTiers(board)[0]!.uid, 0, 300);
    const trashed = {
      ...ranked,
      items: ranked.items.map((item) => (item.uid === "b" ? { ...item, deletedAt: 400 } : item)),
    };
    const sent = thoughtsToPublish(trashed, true);
    expect(sent).toEqual({ show: true, cards: [note("c", "C", 0), note("d", "D", 2)] });
  });

  it("of a first publication says the switch, off too, and nothing where no card has words", () => {
    expect(thoughtsToPublish(films({ a: "A" }), false)).toEqual({ show: false, cards: [] });
    expect(thoughtsToPublish(films({}), true)).toBeUndefined();
  });
});

describe("whether Update has words to send", () => {
  it("is so for words corrected, added or taken off a card, when they are shown", () => {
    const shown = own({ notes: [note("a", "A")] });
    expect(thoughtsBehind(films({ a: "A" }), shown)).toBe(false);
    expect(thoughtsBehind(films({ a: "A2" }), shown)).toBe(true);
    expect(thoughtsBehind(films({ a: "A", b: "B" }), shown)).toBe(true);
    expect(thoughtsBehind(films({}), shown)).toBe(true);
    for (const show of [null, false]) {
      expect(thoughtsBehind(films({ a: "A2" }), own({ show }))).toBe(false);
    }
  });
});

describe("how it stands after the server's answer", () => {
  const sent = { cards: [note("a", "A"), note("b", "B", 1)] };

  it("is what was sent and the server kept", () => {
    const said = { version: 5, show: true, cards: [0], hidden: ["b"] };
    expect(afterSend(own(), { sent, said, waits: false })).toEqual(
      own({ version: 5, hidden: ["b"], notes: [note("a", "A")] }),
    );
  });

  it("leaves others with what they saw while the Update waits", () => {
    const before = own({ notes: [note("a", "Was")] });
    const after = afterSend(before, {
      sent,
      said: { version: 2, show: true, cards: [0, 1], hidden: [] },
      waits: true,
    });
    expect(after.notes).toEqual(before.notes);
    expect(after.waiting).toEqual(sent.cards);
  });

  it("has nothing out once turned off, from the waiting Update too", () => {
    const before = own({ notes: [note("a", "A")], waiting: [note("a", "A"), note("b", "B", 1)] });
    expect(afterChoice(before, { version: 2, show: false, hidden: [] })).toMatchObject({
      notes: [],
      waiting: [],
    });
    expect(afterChoice(before, { version: 2, show: true, hidden: ["a"] })).toMatchObject({
      notes: [],
      waiting: [note("b", "B", 1)],
    });
  });
});

describe("who sees the words in the field", () => {
  const some = own({ hidden: ["c"], notes: [note("a", "A")], waiting: [note("a", "A2")] });

  it.each([
    ["a", "A", "everyone"],
    ["a", "A2", "olderCheck"],
    ["a", "A3", "older"],
    ["a", "", "erased"],
    ["b", "B", "afterUpdate"],
    ["c", "C", "hidden"],
    ["c", "", "private"],
  ] as const)("%s with %j: %s", (card, draft, seen) => {
    expect(seenBy(card, draft, some)).toBe(seen);
  });

  it("is nobody else on a list not out, with them off, and until staff let the list out", () => {
    expect(seenBy("a", "A", null)).toBe("private");
    expect(seenBy("a", "A", own({ show: false }))).toBe("private");
    expect(seenBy("a", "A", own({ notes: [note("a", "A")] }), true)).toBe("afterCheck");
  });
});

describe("the switch's counts", () => {
  it("say how many are seen, go next, wait and are hidden", () => {
    const board = films({ a: "A", b: "B", c: "C", d: "D" });
    const some = own({
      hidden: ["c"],
      notes: [note("a", "A")],
      waiting: [note("a", "A"), note("b", "B", 1)],
    });
    expect(thoughtCounts(board, some)).toEqual({ all: 4, seen: 1, next: 1, check: 1, hidden: 1 });
    expect(thoughtCounts(board, some, true)).toMatchObject({ seen: 0, check: 1 });
    expect(thoughtCounts(board, null)).toMatchObject({ all: 4, seen: 0 });
  });
});

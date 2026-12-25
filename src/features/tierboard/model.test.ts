import { describe, expect, it } from "vitest";
import {
  canUndo,
  init,
  MAX_HISTORY,
  placedCount,
  pool,
  reduce,
  tierForKey,
  tierOf,
  type BoardAction,
  type BoardState,
} from "./model";

const run = (state: BoardState, ...actions: BoardAction[]) => actions.reduce(reduce, state);

describe("board model", () => {
  it("starts over from the rows it is given when the list changes shape", () => {
    const before = reduce(init(2, 3), { type: "place", item: 0, tier: 0 });
    const after = reduce(before, { type: "reset", tierCount: 2, itemCount: 4, rows: [[0], [3]] });
    expect(after).toEqual({ itemCount: 4, rows: [[0], [3]], selected: null, history: [] });
    expect(reduce(after, { type: "reset", tierCount: 3, itemCount: 4, rows: null }).rows).toEqual([
      [],
      [],
      [],
    ]);
  });

  it("starts with every item in the pool and nothing to undo", () => {
    const state = init(3, 4);
    expect(state.rows).toEqual([[], [], []]);
    expect(pool(state)).toEqual([0, 1, 2, 3]);
    expect(placedCount(state)).toBe(0);
    expect(canUndo(state)).toBe(false);
  });

  it("places an item at the end of a tier and takes it out of the pool", () => {
    const state = run(
      init(2, 3),
      { type: "place", item: 2, tier: 0 },
      { type: "place", item: 0, tier: 0 },
    );
    expect(state.rows).toEqual([[2, 0], []]);
    expect(pool(state)).toEqual([1]);
    expect(placedCount(state)).toBe(2);
    expect(tierOf(state, 2)).toBe(0);
    expect(tierOf(state, 1)).toBeNull();
  });

  it("moves an item between tiers instead of duplicating it", () => {
    const state = run(
      init(2, 2),
      { type: "place", item: 0, tier: 0 },
      { type: "place", item: 0, tier: 1 },
    );
    expect(state.rows).toEqual([[], [0]]);
  });

  it("ignores placing an item where it already is, but drops the selection", () => {
    const placed = run(init(2, 2), { type: "place", item: 0, tier: 0 });
    expect(reduce(placed, { type: "place", item: 0, tier: 0 })).toBe(placed);
    const selected = reduce(placed, { type: "select", item: 0 });
    const again = reduce(selected, { type: "place", item: 0, tier: 0 });
    expect(again.selected).toBeNull();
    expect(again.history).toEqual(placed.history);
  });

  it("puts a card at a place in a row, from the pool or from another tier", () => {
    const three = run(
      init(2, 5),
      { type: "place", item: 0, tier: 0 },
      { type: "place", item: 1, tier: 0 },
      { type: "place", item: 2, tier: 0 },
    );
    expect(reduce(three, { type: "place", item: 3, tier: 0, index: 0 }).rows[0]).toEqual([
      3, 0, 1, 2,
    ]);
    expect(reduce(three, { type: "place", item: 3, tier: 0, index: 2 }).rows[0]).toEqual([
      0, 1, 3, 2,
    ]);
    // Past the end, or below the start, is the end or the start.
    expect(reduce(three, { type: "place", item: 3, tier: 0, index: 99 }).rows[0]).toEqual([
      0, 1, 2, 3,
    ]);
    expect(reduce(three, { type: "place", item: 3, tier: 0, index: -4 }).rows[0]).toEqual([
      3, 0, 1, 2,
    ]);
    const moved = reduce(run(three, { type: "place", item: 4, tier: 1 }), {
      type: "place",
      item: 4,
      tier: 0,
      index: 1,
    });
    expect(moved.rows).toEqual([[0, 4, 1, 2], []]);
  });

  it("moves a card along its own row, counting places among the other cards", () => {
    const row = run(
      init(1, 4),
      { type: "place", item: 0, tier: 0 },
      { type: "place", item: 1, tier: 0 },
      { type: "place", item: 2, tier: 0 },
      { type: "place", item: 3, tier: 0 },
    );
    expect(reduce(row, { type: "place", item: 0, tier: 0, index: 3 }).rows[0]).toEqual([
      1, 2, 3, 0,
    ]);
    expect(reduce(row, { type: "place", item: 3, tier: 0, index: 0 }).rows[0]).toEqual([
      3, 0, 1, 2,
    ]);
    expect(reduce(row, { type: "place", item: 2, tier: 0, index: 1 }).rows[0]).toEqual([
      0, 2, 1, 3,
    ]);
    // Dropped where it already is: nothing to undo.
    expect(reduce(row, { type: "place", item: 1, tier: 0, index: 1 })).toBe(row);
    // And undo puts the row back as it was.
    const swapped = reduce(row, { type: "place", item: 0, tier: 0, index: 3 });
    expect(reduce(swapped, { type: "undo" }).rows[0]).toEqual([0, 1, 2, 3]);
  });

  it("keeps a card picked while it is moved along its row by keys", () => {
    const row = run(
      init(1, 3),
      { type: "place", item: 0, tier: 0 },
      { type: "place", item: 1, tier: 0 },
      { type: "select", item: 0 },
    );
    const stepped = reduce(row, { type: "place", item: 0, tier: 0, index: 1 });
    expect(stepped.rows[0]).toEqual([1, 0]);
    expect(stepped.selected).toBe(0);
  });

  it("refuses items and tiers the board does not have", () => {
    const state = init(2, 2);
    expect(reduce(state, { type: "place", item: 5, tier: 0 })).toBe(state);
    expect(reduce(state, { type: "place", item: 0, tier: 2 })).toBe(state);
    expect(reduce(state, { type: "place", item: 0.5, tier: 0 })).toBe(state);
    expect(reduce(state, { type: "select", item: 9 })).toBe(state);
  });

  it("sends an item back to the pool and ignores unplacing a pooled one", () => {
    const state = run(
      init(2, 2),
      { type: "place", item: 1, tier: 1 },
      { type: "unplace", item: 1 },
    );
    expect(state.rows).toEqual([[], []]);
    expect(reduce(state, { type: "unplace", item: 1 })).toBe(state);
  });

  it("selects, toggles and clears the selection", () => {
    const one = reduce(init(1, 2), { type: "select", item: 1 });
    expect(one.selected).toBe(1);
    expect(reduce(one, { type: "select", item: 1 }).selected).toBeNull();
    expect(reduce(one, { type: "select", item: 0 }).selected).toBe(0);
    expect(reduce(one, { type: "select", item: null }).selected).toBeNull();
    const cleared = reduce(init(1, 1), { type: "select", item: null });
    expect(cleared).toBe(cleared);
  });

  it("undoes placements one at a time and picks the card that came back", () => {
    const state = run(
      init(2, 2),
      { type: "place", item: 0, tier: 0 },
      { type: "place", item: 1, tier: 1 },
      { type: "select", item: 0 },
    );
    const once = reduce(state, { type: "undo" });
    expect(once.rows).toEqual([[0], []]);
    expect(once.selected).toBe(1);
    const twice = reduce(once, { type: "undo" });
    expect(twice.rows).toEqual([[], []]);
    expect(twice.selected).toBe(0);
    expect(canUndo(twice)).toBe(false);
    expect(reduce(twice, { type: "undo" })).toBe(twice);
  });

  it("turns a game's step over with the pool in its order on either side", () => {
    // Before the game: 3 1 0 2 waiting. The game put 1 and 3 in tiers.
    const played: BoardState = {
      ...init(2, 4, [[3], [1]], [2, 0]),
      history: [[[], []]],
      poolHistory: [[3, 1, 0, 2]],
      toggleAt: 0,
    };
    const undo: BoardAction = { type: "undo" };
    const before = reduce(played, undo);
    expect(pool(before)).toEqual([3, 1, 0, 2]);
    const again = reduce(before, undo);
    expect([again.rows, pool(again)]).toEqual([
      [[3], [1]],
      [2, 0],
    ]);
    expect(pool(reduce(again, undo))).toEqual([3, 1, 0, 2]);
    // Moves made since are undone first, and leave both sides as they were.
    const moved = run(
      again,
      { type: "unplace", item: 3, index: 1 },
      { type: "place", item: 2, tier: 1 },
      undo,
      undo,
    );
    expect([moved.rows, pool(moved)]).toEqual([
      [[3], [1]],
      [2, 0],
    ]);
    expect(pool(reduce(moved, undo))).toEqual([3, 1, 0, 2]);
  });

  it("undoes a move between tiers without picking anything", () => {
    const state = run(
      init(2, 2),
      { type: "place", item: 0, tier: 0 },
      { type: "place", item: 0, tier: 1 },
    );
    const back = reduce(state, { type: "undo" });
    expect(back.rows).toEqual([[0], []]);
    expect(back.selected).toBeNull();
  });

  it("picks the next card of the pool after the picked one is placed", () => {
    const first = run(init(2, 4), { type: "select", item: 1 }, { type: "place", item: 1, tier: 0 });
    expect(first.selected).toBe(2);
    const second = reduce(first, { type: "place", item: 2, tier: 1 });
    expect(second.selected).toBe(3);
    // The last card of the pool hands over to the first one still there.
    const wrapped = reduce(second, { type: "place", item: 3, tier: 1 });
    expect(wrapped.selected).toBe(0);
    const done = reduce(wrapped, { type: "place", item: 0, tier: 0 });
    expect(done.selected).toBeNull();
    expect(pool(done)).toEqual([]);
  });

  it("keeps a card the board picked when it is tapped, as the hint says, and puts it down on a second tap", () => {
    const next = run(init(2, 3), { type: "select", item: 0 }, { type: "place", item: 0, tier: 0 });
    expect(next.selected).toBe(1);
    const tapped = reduce(next, { type: "select", item: 1 });
    expect(tapped.selected).toBe(1);
    expect(reduce(tapped, { type: "place", item: 1, tier: 1 }).rows).toEqual([[0], [1]]);
    expect(reduce(tapped, { type: "select", item: 1 }).selected).toBeNull();
    // Another card is picked at once; one picked by hand goes down at its first tap.
    expect(reduce(next, { type: "select", item: 2 }).selected).toBe(2);
    expect(
      run(init(1, 2), { type: "select", item: 0 }, { type: "select", item: 0 }).selected,
    ).toBeNull();
    // The card an undo brings back is the board's pick too.
    const back = reduce(next, { type: "undo" });
    expect(back.selected).toBe(0);
    expect(reduce(back, { type: "select", item: 0 }).selected).toBe(0);
  });

  it("picks the next card the search leaves in sight, or none, never a hidden one", () => {
    const among = [3, 7, 8];
    const next = run(
      init(2, 10),
      { type: "select", item: 3 },
      { type: "place", item: 3, tier: 0, among },
    );
    expect(next.selected).toBe(7);
    const none = run(
      init(2, 10),
      { type: "select", item: 3 },
      { type: "place", item: 3, tier: 0, among: [3] },
    );
    expect(none.selected).toBeNull();
  });

  it("picks nothing after a drag, or after a placed card changes its tier", () => {
    const dragged = run(init(2, 3), { type: "place", item: 0, tier: 0 });
    expect(dragged.selected).toBeNull();
    const draggedPastThePick = run(
      init(2, 3),
      { type: "select", item: 2 },
      { type: "place", item: 0, tier: 0 },
    );
    expect(draggedPastThePick.selected).toBeNull();
    const moved = run(dragged, { type: "select", item: 0 }, { type: "place", item: 0, tier: 1 });
    expect(moved.rows).toEqual([[], [0]]);
    expect(moved.selected).toBeNull();
  });

  it("keeps only the last few hundred steps", () => {
    let state = init(2, 1);
    for (let i = 0; i < MAX_HISTORY + 20; i++) {
      state = reduce(state, { type: "place", item: 0, tier: i % 2 });
    }
    expect(state.history).toHaveLength(MAX_HISTORY);
  });

  it("maps number keys to the first nine tiers only", () => {
    expect(tierForKey("1", 5)).toBe(0);
    expect(tierForKey("5", 5)).toBe(4);
    expect(tierForKey("6", 5)).toBeNull();
    expect(tierForKey("9", 20)).toBe(8);
    expect(tierForKey("0", 20)).toBeNull();
    expect(tierForKey("a", 20)).toBeNull();
    expect(tierForKey("12", 20)).toBeNull();
  });

  it("takes the digits an Arabic or a Persian keyboard types", () => {
    expect(tierForKey("١", 5)).toBe(0); // ١
    expect(tierForKey("٣", 5)).toBe(2); // ٣
    expect(tierForKey("۲", 5)).toBe(1); // ۲
    expect(tierForKey("٩", 5)).toBeNull(); // ٩, past the five tiers
    expect(tierForKey("٠", 20)).toBeNull(); // ٠
  });
});

describe("the pool's order", () => {
  it("puts a card dragged within the pool where it was let go, and Undo puts it back", () => {
    const start = init(2, 4, null, [0, 1, 2, 3]);
    const moved = reduce(start, { type: "unplace", item: 3, index: 1 });
    expect(pool(moved)).toEqual([0, 3, 1, 2]);
    expect(canUndo(moved)).toBe(true);
    expect(pool(reduce(moved, { type: "undo" }))).toEqual([0, 1, 2, 3]);
  });

  it("orders a pool that kept none once a card is dragged in it", () => {
    const moved = reduce(init(2, 3), { type: "unplace", item: 0, index: 2 });
    expect(pool(moved)).toEqual([1, 2, 0]);
    expect(pool(reduce(moved, { type: "undo" }))).toEqual([0, 1, 2]);
  });

  it("lets a card off a tier land at its place in the pool", () => {
    const placed = run(init(2, 4, null, [0, 1, 2, 3]), { type: "place", item: 2, tier: 0 });
    const back = reduce(placed, { type: "unplace", item: 2, index: 0 });
    expect(back.rows[0]).toEqual([]);
    expect(pool(back)).toEqual([2, 0, 1, 3]);
    // Undo: in the tier again, and the pool as it was.
    const undone = reduce(back, { type: "undo" });
    expect(undone.rows[0]).toEqual([2]);
    expect(pool(undone)).toEqual([0, 1, 3]);
    expect(pool(reduce(undone, { type: "undo" }))).toEqual([0, 1, 2, 3]);
  });

  it("sends a card back from its menu to the end of an ordered pool", () => {
    const placed = run(init(2, 3, null, [0, 1, 2]), { type: "place", item: 0, tier: 1 });
    expect(pool(reduce(placed, { type: "unplace", item: 0 }))).toEqual([1, 2, 0]);
  });

  it("counts the place among the cards in sight when a search hides some", () => {
    const start = init(1, 5, null, [0, 1, 2, 3, 4]);
    // In sight: 1 and 3. Dropped before 3: in front of it in the whole pool.
    const moved = reduce(start, { type: "unplace", item: 0, index: 1, among: [1, 3] });
    expect(pool(moved)).toEqual([1, 2, 0, 3, 4]);
    // After the last in sight.
    const last = reduce(start, { type: "unplace", item: 0, index: 2, among: [1, 3] });
    expect(pool(last)).toEqual([1, 2, 3, 0, 4]);
  });

  it("remembers nothing for a card let go where it was, and keeps a card moved by keys picked", () => {
    const start = init(1, 3, null, [0, 1, 2]);
    expect(reduce(start, { type: "unplace", item: 1, index: 1 })).toBe(start);
    const picked = reduce(start, { type: "select", item: 1 });
    const stepped = reduce(picked, { type: "unplace", item: 1, index: 0 });
    expect(pool(stepped)).toEqual([1, 0, 2]);
    expect(stepped.selected).toBe(1);
  });
});

describe("a card the board puts up itself", () => {
  it("is picked, not toggled, and a tap on it makes it the person's", () => {
    const start = init(2, 3);
    const up = reduce(start, { type: "select", item: 1, byBoard: true });
    expect([up.selected, up.pickedByBoard]).toEqual([1, true]);
    expect(reduce(up, { type: "select", item: 1, byBoard: true }).selected).toBe(1);
    const tapped = reduce(up, { type: "select", item: 1 });
    expect([tapped.selected, tapped.pickedByBoard]).toEqual([1, false]);
  });
});

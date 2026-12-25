import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { GRID_GAP, linkGrid, textWidth } from "../src/linkGrid";

const of = (cards: number, shape: number, title = "K-pop girl groups") =>
  linkGrid(
    title,
    cards,
    Array.from({ length: Math.min(cards, 10) }, () => shape),
  );
const gridOf = (cards: number, shape: number) => {
  const { columns, rows, more } = of(cards, shape);
  return [columns, rows, more];
};

describe("linkGrid", () => {
  it("chooses the grid by the shape most of the pictures have (Designer's sheet, 25.12)", () => {
    assert.deepEqual(gridOf(40, 1.5), [4, 2, 33]);
    assert.deepEqual(gridOf(43, 1.33), [5, 2, 34]);
    assert.deepEqual(gridOf(31, 0.67), [6, 1, 26]);
    // One odd picture does not change it.
    assert.equal(linkGrid("Films", 31, [0.67, 0.67, 2.4, 0.67, 0.67]).columns, 6);
  });

  it("shows every card of a short list of posters, and leaves a tiny one unstretched", () => {
    assert.deepEqual(gridOf(7, 0.67), [7, 1, 0]);
    assert.deepEqual(gridOf(5, 0.67), [5, 1, 0]);
    assert.deepEqual(gridOf(3, 1.5), [3, 1, 0]);
    assert.deepEqual(gridOf(1, 0.67), [3, 1, 0]);
    assert.ok(of(1, 0.67).tile.width < 300);
  });

  it("stays inside its block, and cuts no more than a tenth of the usual picture's width", () => {
    for (let cards = 1; cards <= 60; cards++) {
      for (const shape of [0.6, 0.67, 0.8, 1, 1.33, 1.78, 3]) {
        const { columns, rows, tile, height, more } = of(cards, shape);
        const name = `${cards} of ${shape}`;
        assert.ok(columns * tile.width + (columns - 1) * GRID_GAP <= 1096, name);
        assert.ok(rows * tile.height + (rows - 1) * GRID_GAP <= height, name);
        assert.ok(tile.width > 0 && tile.height > 0, name);
        assert.ok(tile.width / tile.height >= shape * 0.9 - 0.02, name);
        assert.equal(more, cards > columns * rows ? cards - columns * rows + 1 : 0, name);
      }
    }
  });

  it("sets a short title large, a longer one smaller, and only then in two lines", () => {
    assert.deepEqual(of(9, 1).title, { size: 56, lines: 1, height: 65 });
    assert.equal(of(9, 1).height, 361);
    const long = of(9, 1, "Ukrainian games: from S.T.A.L.K.E.R. to The Sinking City");
    assert.deepEqual([long.title.size, long.title.lines, long.height], [46, 2, 320]);
    const middle = of(9, 1, "THE BEST GAMES OF ALL TIME EVER MADE").title;
    assert.deepEqual([middle.size, middle.lines], [46, 1]);
  });

  it("takes a Japanese letter and a capital for wider than a small one", () => {
    assert.equal(textWidth("進撃", 10), 20);
    assert.ok(textWidth("WWW", 10) > textWidth("www", 10) - 1);
    assert.ok(textWidth("ABC", 10) > textWidth("abc", 10));
  });
});

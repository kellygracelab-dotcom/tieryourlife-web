/**
 * Where everything stands on the picture of a link to a list nobody has
 * placed (Designer, 25.12.2026; Danylo: yes): the title's size, the grid of
 * pictures under it, the size of one, and how many cards stay behind a "+33".
 * The grid is chosen by the shape the list's pictures mostly have, so posters
 * stand in one tall row and flags in two wide ones. Pure, and asked twice: for
 * the pixels each picture is made in, and for the drawing itself.
 */

/** The card's width inside its margins, and the line the pictures end at. */
const ROOM = 1096;
const BOTTOM = 530;
const TOP_MARGIN = 40;
/** The line of numbers under the title, with the space above and below it. */
export const COUNT_LINE = { above: 10, height: 28, below: 26 } as const;
export const GRID_GAP = 10;
export const TITLE_LINE = 1.15;
const TITLE_SIZES = { short: 56, long: 46 } as const;
/** Pictures looked at for the list's usual shape, and the most a grid holds. */
export const LINK_TILES = 10;
/** Up to this many cards the row is not stretched: two pictures do not fill the width. */
const FEW = 4;
/** Up to this many, a grid that hides some of them is chosen last. */
const SOME = 7;
/** Narrower than this and a picture is tall: one row. */
const TALL = 0.9;
/** The usual picture keeps this much of each side. */
const KEPT = 0.9;

export interface LinkGrid {
  title: { size: number; lines: 1 | 2; height: number };
  /** The height the pictures may take; a lower grid stands in its middle. */
  height: number;
  columns: number;
  rows: number;
  /** One picture. */
  tile: { width: number; height: number };
  /** Cards not clearly seen, counted on the last picture; 0 when all are there. */
  more: number;
}

const WIDE =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Extended_Pictographic}\u3000-\u303f\uff00-\uff60]/u;

/** A line's width at a size, by kinds of letters: nothing here measures a font, so it errs wide. */
export function textWidth(text: string, size: number): number {
  let ems = 0;
  for (const char of text) {
    if (WIDE.test(char)) ems += 1;
    else if (/[MWmwЖШЩЮФМжшщюфм@%—…]/u.test(char)) ems += 0.88;
    else if (/\p{Lu}/u.test(char)) ems += 0.68;
    else if (/[\sfijlrtI.,:;!'’|()[\]-]/u.test(char)) ems += 0.36;
    else ems += 0.57;
  }
  return ems * size;
}

const median = (values: readonly number[]): number =>
  values.length === 0 ? 1 : ([...values].sort((a, b) => a - b)[values.length >> 1] as number);

/** Columns by rows for [cards] of the usual [shape] (width / height) in a block this high. */
function gridOf(cards: number, shape: number, height: number): [number, number] {
  if (cards <= FEW) return [Math.max(3, cards), 1];
  if (shape < TALL) return [cards <= SOME ? cards : 6, 1];
  const grids: [number, number][] = [
    [6, 1],
    [5, 1],
    [4, 1],
    [5, 2],
    [4, 2],
  ];
  if (cards === SOME) grids.unshift([SOME, 1]);
  let best: { grid: [number, number]; cost: number } = { grid: [5, 1], cost: Infinity };
  for (const [columns, rows] of grids) {
    if (columns * rows > cards) continue;
    const width = (ROOM - GRID_GAP * (columns - 1)) / columns;
    const high = (height - GRID_GAP * (rows - 1)) / rows;
    const cost =
      Math.abs(Math.log((shape * high) / width)) +
      (rows > 1 ? 0.1 : 0) +
      (cards <= SOME && columns * rows < cards ? 0.3 : 0);
    if (cost < best.cost) best = { grid: [columns, rows], cost };
  }
  return best.grid;
}

/** [shapes] are the width / height of the pictures that came, in the list's order. */
export function linkGrid(title: string, cards: number, shapes: readonly number[]): LinkGrid {
  const short = textWidth(title, TITLE_SIZES.short) <= ROOM;
  const size = short ? TITLE_SIZES.short : TITLE_SIZES.long;
  const lines = short || textWidth(title, size) <= ROOM ? 1 : 2;
  const titleHeight = Math.ceil(lines * size * TITLE_LINE);
  const height =
    BOTTOM - TOP_MARGIN - titleHeight - COUNT_LINE.above - COUNT_LINE.height - COUNT_LINE.below;
  const shape = median(shapes.slice(0, LINK_TILES));
  const [columns, rows] = gridOf(cards, shape, height);
  const width = Math.floor((ROOM - GRID_GAP * (columns - 1)) / columns);
  const high = Math.floor((height - GRID_GAP * (rows - 1)) / rows);
  const places = columns * rows;
  return {
    title: { size, lines, height: titleHeight },
    height,
    columns,
    rows,
    tile: {
      width: cards <= FEW ? Math.min(width, Math.round((high * shape) / KEPT)) : width,
      height: Math.min(high, Math.round(width / (shape * KEPT))),
    },
    more: cards > places ? cards - places + 1 : 0,
  };
}

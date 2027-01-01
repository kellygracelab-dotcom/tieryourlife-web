/*
 * How the picture of a ranking is laid out, apart from the code that draws
 * it, so the Share window knows the picture's shape before that code comes.
 * The whole list's layout is the Android app's too (Designer, 01.01.2027,
 * layout.js): a list shared from either looks the same. Changed here, it is
 * changed there.
 */

/** The whole list, or the first tiers large with the rest counted. */
export type PictureKind = "whole" | "short";

/** From this many placed cards on there is a choice between the two. */
export const CHOICE_FROM = 41;
/** Past this many the whole list would be dots: the short picture alone. */
export const WHOLE_MAX = 600;

export const PICTURE_WIDTH = 1080;

/** The kinds on offer for so many placed cards, the one shown first at the front. */
export function kindsFor(placed: number): readonly [PictureKind, ...PictureKind[]] {
  if (placed > WHOLE_MAX) return ["short"];
  return placed < CHOICE_FROM ? ["whole"] : ["whole", "short"];
}

export const WHOLE = {
  side: 44,
  top: 52,
  title: 54,
  titleLine: 1.1,
  by: 30,
  byGap: 12,
  above: 32,
  rowGap: 8,
  pad: 8,
  gap: 5,
  band: 72,
  foot: 60,
  footGap: 32,
  bottom: 44,
  /** A tile's height to its width. */
  ratio: 16 / 11,
  widest: 150,
  /** As tall as a feed shows whole; past it only where the tiles would be too small. */
  height: 1350,
  tallest: 2160,
  lowest: 1080,
  /** The narrowest tile a picture is still told by. */
  narrowest: 56,
  empty: 56,
  /** The names are written from this tile width on. */
  namesFrom: 76,
  columns: { from: 3, to: 40 },
} as const;

export interface WholePlan {
  columns: number;
  tile: { width: number; height: number };
  /** Where the first tier starts. */
  head: number;
  height: number;
}

const linesOf = (cards: number, columns: number) => Math.max(1, Math.ceil(cards / columns));

/** A tier's height with so many cards, so many to a line. */
export const wholeRowHeight = (cards: number, columns: number, tileHeight: number): number => {
  if (cards === 0) return WHOLE.empty;
  const lines = linesOf(cards, columns);
  return 2 * WHOLE.pad + lines * tileHeight + (lines - 1) * WHOLE.gap;
};

/**
 * The whole list: as few cards to a line as keep the picture within a feed's
 * height; where that makes them too narrow, as many to a line as keep them
 * wide enough, the picture growing to twice its width; past that, whatever
 * fits. Null where nothing does.
 */
export function planWhole(tiers: readonly number[], titleLines: number): WholePlan | null {
  const K = WHOLE;
  const inner = PICTURE_WIDTH - 2 * K.side - K.band - 2 * K.pad;
  const head = K.top + K.title * (1 + K.titleLine * (titleLines - 1)) + K.byGap + K.by + K.above;
  const foot = K.footGap + K.foot + K.bottom;
  const at = (columns: number) => {
    const width = Math.min(K.widest, (inner - (columns - 1) * K.gap) / columns);
    const rows = tiers.reduce(
      (sum, cards) => sum + wholeRowHeight(cards, columns, width * K.ratio),
      (tiers.length - 1) * K.rowGap,
    );
    return { columns, width, height: head + rows + foot };
  };
  const all = Array.from({ length: K.columns.to - K.columns.from + 1 }, (_, n) =>
    at(K.columns.from + n),
  );
  let best = all.find((one) => one.height <= K.height);
  if (best === undefined || best.width < K.narrowest) {
    const wide = all.findLast((one) => one.width >= K.narrowest);
    best =
      wide !== undefined && wide.height <= K.tallest
        ? wide
        : all.find((one) => one.height <= K.tallest);
  }
  if (best === undefined) return null;
  return {
    columns: best.columns,
    tile: { width: best.width, height: best.width * K.ratio },
    head,
    height: Math.max(K.lowest, Math.ceil(best.height)),
  };
}

/** The short picture, as the app has drawn it all along (BoardPicture.kt). */
export const SHORT = {
  height: 1350,
  side: 60,
  top: 64,
  title: 58,
  titleSmallest: 42,
  titleLine: 1.08,
  byGap: 14,
  by: 30,
  above: 44,
  rowGap: 12,
  band: 112,
  thin: 64,
  pad: 14,
  tile: { width: 144, height: 206 },
  gap: 12,
  /** The covers drawn in all; the rest are counted. */
  covers: 12,
  seeGap: 16,
  see: 26,
  seeRoom: 64,
  foot: 64,
  bottom: 52,
} as const;

export interface ShortRow {
  tier: number;
  y: number;
  height: number;
  /** How many of its first cards are drawn; none on a thin row, which says how many there are. */
  shown: number;
  /** Counted on the last tile. */
  more: number;
}

export interface ShortPlan {
  rows: ShortRow[];
  /** Ranked cards not on the picture: a line under the tiers says where the rest are. */
  left: number;
  height: number;
}

/** The first tiers as one line of large covers each, twelve in all; the others thin, with their count. */
export function planShort(tiers: readonly number[], titleLines: number): ShortPlan {
  const S = SHORT;
  const head = S.top + S.title * (1 + S.titleLine * (titleLines - 1)) + S.byGap + S.by + S.above;
  const room = S.height - S.bottom - S.foot - S.seeRoom - S.seeGap - head;
  const cells = Math.floor(
    (PICTURE_WIDTH - 2 * S.side - S.band - 2 * S.pad + S.gap) / (S.tile.width + S.gap),
  );
  const large = 2 * S.pad + S.tile.height;
  const shown = tiers.map(() => 0);
  let used = tiers.length * S.thin + (tiers.length - 1) * S.rowGap;
  let budget: number = S.covers;
  for (const [tier, cards] of tiers.entries()) {
    if (cards === 0) continue;
    used += large - S.thin;
    if (budget === 0 || used > room) break;
    shown[tier] = cards <= Math.min(cells, budget) ? cards : Math.min(cells - 1, budget);
    budget -= shown[tier];
  }
  let y = head;
  const rows = tiers.map((cards, tier) => {
    const drawn = shown[tier] ?? 0;
    const height = drawn > 0 ? large : S.thin;
    const row = { tier, y, height, shown: drawn, more: drawn > 0 ? cards - drawn : 0 };
    y += height + S.rowGap;
    return row;
  });
  const placed = tiers.reduce((sum, cards) => sum + cards, 0);
  const left = placed - shown.reduce((sum, cards) => sum + cards, 0);
  // A list of very many tiers is taller than a feed's page rather than cut.
  const height = Math.max(S.height, y - S.rowGap + S.seeGap + S.seeRoom + S.foot + S.bottom);
  return { rows, left, height };
}

/** The picture's height, for the place kept for it: before it is drawn its name is taken as one line. */
export function pictureHeight(kind: PictureKind, tiers: readonly number[], titleLines = 1): number {
  if (kind === "short") return SHORT.height;
  return planWhole(tiers, titleLines)?.height ?? SHORT.height;
}

import "@fontsource/roboto/700.css";
import { givenAuthorName, type PublishedList, type PublishedTier } from "../../api/types";
import { cardNamesOn } from "../../lib/cardNames";
import { frameOf, shownFocus, type CoverFocus } from "../../lib/coverFocus";
import { isEditorial } from "../../lib/editorial";
import { drawnLines, fitText, type Measure } from "../../lib/textFit";
import { fill, formatCount, plural, strings } from "../../strings";
import {
  PICTURE_WIDTH,
  planShort,
  planWhole,
  SHORT,
  WHOLE,
  wholeRowHeight,
  type PictureKind,
} from "./picturePlan";
import type { Picture, Progress, Shared } from "./share";
import { coversOf, shownCopies, type Cover, type LoadCover } from "./shareCovers";

/*
 * The picture a ranking is shared as, the same one the app makes (Designer,
 * 01.01.2027): dark in either theme, as the list's link preview is, the name
 * and how many cards are ranked at the top, every tier with every card, and a
 * footer that says where to rank it. The short one has the first tiers large
 * and counts the rest. Where everything stands is picturePlan.ts.
 */

export interface PictureData {
  title: string;
  /** Whose list it is, where it has an address of its own and the rows are theirs. */
  author: string | null;
  /** The person's own rows on somebody else's list: the line says "My ranking". */
  mine: boolean;
  tiers: readonly PublishedTier[];
  items: PublishedList["items"];
  rows: readonly (readonly number[])[];
  /** The list's own address, whole, where there is one to name; else the picture says to rank it at the site. */
  address: string | null;
  /** Each pictured card's name on its foot, as the board shows it while names are on (artboard 36). */
  names: boolean;
}

const withoutScheme = (address: string): string =>
  address.replace(/^[a-z][a-z\d+.-]*:\/\//i, "").replace(/\/+$/, "");

/** An address with a list's path is the list's own; a ranking's code nobody types off a picture. */
const listAddress = (address: string): string | null =>
  /\/l\/./.test(withoutScheme(address)) ? withoutScheme(address) : null;

export function pictureOf({ list, rows, address, mine }: Shared): PictureData {
  const own = mine ? null : listAddress(address);
  const name = isEditorial(list) ? "" : givenAuthorName(list).trim();
  return {
    title: list.title,
    author: own === null || name === "" ? null : name,
    mine,
    tiers: list.tiers,
    items: list.items,
    rows: list.tiers.map((_, tier) => rows[tier] ?? []),
    address: own,
    names: cardNamesOn(),
  };
}

/** The part of a 2D context the drawing needs, so a test can hand in a recorder. */
export type Paint = Pick<
  CanvasRenderingContext2D,
  | "fillStyle"
  | "font"
  | "textAlign"
  | "textBaseline"
  | "direction"
  | "fillRect"
  | "fillText"
  | "measureText"
  | "beginPath"
  | "roundRect"
  | "fill"
  | "save"
  | "restore"
  | "clip"
  | "drawImage"
  | "arc"
  | "createLinearGradient"
  | "createRadialGradient"
>;

const FONT = "Roboto, system-ui, sans-serif";
const bold = (size: number) => `700 ${size}px ${FONT}`;
const regular = (size: number) => `400 ${size}px ${FONT}`;

/** The app's colours for it (BoardPicture.kt). */
const INK = {
  paper: "#12151c",
  glow: "rgba(169, 199, 255, 0.15)",
  noGlow: "rgba(169, 199, 255, 0)",
  row: "#1b2029",
  cell: "#2a3140",
  onBand: "#1b1b1f",
  text: "#eef0f5",
  muted: "#a3a9b8",
  faint: "#6b7385",
  onCell: "#d6dbe6",
  pill: "#a9c7ff",
  onPill: "#0b2a55",
  shade: "rgba(0, 0, 0, 0.78)",
  noShade: "rgba(0, 0, 0, 0)",
} as const;

/** How far below its middle a line's baseline sits, as a share of its size. */
const BASELINE_DROP = 0.36;

const RTL = /[\p{Script=Arabic}\p{Script=Hebrew}]/u;
const LETTER = /\p{L}/u;
/** The way a line runs, by its first letter: the picture itself is not mirrored. */
const directionOf = (text: string): CanvasDirection =>
  RTL.test(LETTER.exec(text)?.[0] ?? "") ? "rtl" : "ltr";

function say(paint: Paint, text: string, x: number, baseline: number) {
  paint.direction = directionOf(text);
  paint.fillText(text, x, baseline);
}

function rounded(
  paint: Paint,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  colour: string,
) {
  paint.fillStyle = colour;
  paint.beginPath();
  paint.roundRect(x, y, w, h, r);
  paint.fill();
}

function ellipsize(paint: Paint, text: string, maxWidth: number): string {
  if (paint.measureText(text).width <= maxWidth) return text;
  // By whole characters: an emoji is never halved.
  const cut = Array.from(text);
  while (cut.length > 1 && paint.measureText(`${cut.join("")}…`).width > maxWidth) cut.pop();
  return `${cut.join("").trimEnd()}…`;
}

/** Lines broken between words, at most so many, the last one cut where there is more. */
function wrapped(paint: Paint, text: string, maxWidth: number, most: number): string[] {
  const words = text.split(/\s+/).filter((word) => word !== "");
  const lines: string[] = [];
  let line = "";
  for (const [at, word] of words.entries()) {
    const longer = line === "" ? word : `${line} ${word}`;
    if (line === "" || paint.measureText(longer).width <= maxWidth) {
      line = longer;
      continue;
    }
    if (lines.length === most - 1) {
      line = `${line} ${words.slice(at).join(" ")}`;
      break;
    }
    lines.push(line);
    line = word;
  }
  if (line !== "") lines.push(line);
  return lines.map((part) => ellipsize(paint, part, maxWidth));
}

/** At most so many lines, the last ending in an ellipsis when there were more. */
function clamped(lines: string[], most: number, paint: Paint, width: number): string[] {
  if (lines.length <= most) return lines;
  const last = `${lines[most - 1] ?? ""} ${lines.slice(most).join(" ")}`;
  return [...lines.slice(0, most - 1), ellipsize(paint, last, width)];
}

/**
 * The list's name on two lines at most, broken between words; a word wider
 * than the page (a name in Japanese has no spaces) between its characters,
 * the hyphen left out between two of those. The type gets smaller down to
 * `floor` before anything is cut.
 */
export function titleLines(
  paint: Paint,
  title: string,
  width: number,
  size: number,
  floor: number,
): { size: number; lines: string[] } {
  const at = (px: number) => {
    paint.font = bold(px);
    const measure: Measure = (text) => paint.measureText(text).width;
    return drawnLines(title, width, px, measure).map((line) =>
      line.replace(/([\p{scx=Hani}\p{scx=Hira}\p{scx=Kana}])-$/u, "$1"),
    );
  };
  let px = size;
  let lines = at(px);
  while (lines.length > 2 && px > floor) {
    px = Math.max(floor, px - 2);
    lines = at(px);
  }
  return { size: px, lines: clamped(lines, 2, paint, width) };
}

/** "by Mia · 107 cards ranked", the name bright and bold; one's own rows on somebody's list say so. */
function byLine(paint: Paint, data: PictureData, x: number, baseline: number, width: number) {
  const placed = placedIn(data.rows);
  const text = data.mine
    ? [placed > 0 ? strings.shareCard.mine : "", plural(strings.card.items, placed)]
        .filter((part) => part !== "")
        .join(" · ")
    : [
        ...(data.author === null ? [] : [fill(strings.card.by, { name: data.author })]),
        plural(strings.shareCard.ranked, placed),
      ].join(" · ");
  paint.textAlign = "left";
  paint.textBaseline = "alphabetic";
  paint.font = regular(WHOLE.by);
  paint.fillStyle = INK.muted;
  const line = ellipsize(paint, text, width);
  const at = data.author === null ? -1 : line.indexOf(data.author);
  // A line that runs the other way is drawn in one piece: its parts stand in another order.
  if (at < 0 || data.author === null || directionOf(line) === "rtl") {
    say(paint, line, x, baseline);
    return;
  }
  paint.direction = "ltr";
  const before = line.slice(0, at);
  paint.fillText(before, x, baseline);
  const name = x + paint.measureText(before).width;
  paint.font = bold(WHOLE.by);
  paint.fillStyle = INK.text;
  paint.fillText(data.author, name, baseline);
  const after = name + paint.measureText(data.author).width;
  paint.font = regular(WHOLE.by);
  paint.fillStyle = INK.muted;
  paint.fillText(line.slice(at + data.author.length), after, baseline);
}

/** A tier's name on its band, as large as fits with every word whole; the board's own way (bandFit). */
function bandLabel(
  paint: Paint,
  label: string,
  box: { x: number; y: number; width: number; height: number },
  start: number,
) {
  const inset = 6;
  const line = 1.12;
  const width = box.width - inset * 2;
  const measure: Measure = (text, size) => {
    paint.font = bold(size);
    return paint.measureText(text).width;
  };
  const room = { width, height: box.height - inset * 2 };
  const { size } = fitText(label, room, { start, floor: 12, line }, measure);
  const all = drawnLines(label, width, size, measure);
  paint.font = bold(size);
  const lines = clamped(all, Math.max(1, Math.floor(room.height / (size * line))), paint, width);
  paint.fillStyle = INK.onBand;
  paint.textAlign = "center";
  paint.textBaseline = "alphabetic";
  const step = size * line;
  const first = box.y + box.height / 2 - ((lines.length - 1) * step) / 2 + size * BASELINE_DROP;
  lines.forEach((text, at) => say(paint, text, box.x + box.width / 2, first + at * step));
}

const HEX = /^#[0-9a-f]{6}$/i;

/** A tier's row: its dark paper, and the band in the tier's dark colour. */
function rowPaper(
  paint: Paint,
  tier: PublishedTier,
  row: { x: number; y: number; width: number; height: number },
  band: number,
  radius: number,
) {
  paint.save();
  paint.beginPath();
  paint.roundRect(row.x, row.y, row.width, row.height, radius);
  paint.clip();
  paint.fillStyle = INK.row;
  paint.fillRect(row.x, row.y, row.width, row.height);
  paint.fillStyle = HEX.test(tier.colorDark) ? tier.colorDark : INK.cell;
  paint.fillRect(row.x, row.y, band, row.height);
  paint.restore();
}

/** One card's place on the picture. */
export interface Tile {
  item: number;
  x: number;
  y: number;
  width: number;
  height: number;
  radius: number;
  /** Its name along its foot, once it has its picture. */
  named: boolean;
}

/** A card without a picture, or whose picture did not come: its name in its place. */
function nameTile(paint: Paint, tile: Tile, title: string) {
  rounded(paint, tile.x, tile.y, tile.width, tile.height, tile.radius, INK.cell);
  const size = Math.max(10, 22 * (tile.width / SHORT.tile.width));
  paint.fillStyle = INK.onCell;
  paint.font = regular(size);
  paint.textAlign = "center";
  paint.textBaseline = "alphabetic";
  const step = size * 1.2;
  const most = Math.max(1, Math.min(5, Math.floor((tile.height - 8) / step)));
  const lines = wrapped(paint, title, tile.width - Math.max(6, tile.width / 12), most);
  const first = tile.y + tile.height / 2 - ((lines.length - 1) * step) / 2 + size * BASELINE_DROP;
  lines.forEach((text, at) => say(paint, text, tile.x + tile.width / 2, first + at * step));
}

/** As the app draws it: white, two lines at most, on a shade that darkens toward the foot. */
function nameStrip(paint: Paint, tile: Tile, title: string) {
  const size = Math.max(13, 18 * (tile.width / SHORT.tile.width));
  const inset = 6;
  const step = size * 1.15;
  paint.font = bold(size);
  const lines = wrapped(paint, title, tile.width - inset * 2, 2);
  if (lines.length === 0) return;
  const foot = tile.y + tile.height;
  const top = foot - lines.length * step - 24;
  const shade = paint.createLinearGradient(0, top, 0, foot);
  shade.addColorStop(0, INK.noShade);
  shade.addColorStop(1, INK.shade);
  paint.fillStyle = shade;
  paint.fillRect(tile.x, top, tile.width, foot - top);
  paint.fillStyle = "#ffffff";
  paint.textAlign = "center";
  paint.textBaseline = "alphabetic";
  lines.forEach((text, at) =>
    say(paint, text, tile.x + tile.width / 2, foot - 7 - (lines.length - 1 - at) * step),
  );
}

/**
 * A card's picture filling its tile, cropped at the edges with its proportions
 * kept, at the part the board shows (ui/FocusedPicture): where the card's own
 * framing says, else where its shape does. Squeezed whole into the narrow
 * tile, a round pizza came out oval (UX review of 23.12, item 3).
 */
export function drawCover(
  paint: Paint,
  tile: Tile,
  cover: Cover,
  focus: CoverFocus | null | undefined,
  title: string,
) {
  const { x, y, width, height } = tile;
  paint.save();
  paint.beginPath();
  paint.roundRect(x, y, width, height, tile.radius);
  paint.clip();
  // Under a picture with see-through parts.
  paint.fillStyle = INK.cell;
  paint.fillRect(x, y, width, height);
  if (cover.size === null) paint.drawImage(cover.image, x, y, width, height);
  else {
    const part = frameOf(cover.size, width / height, shownFocus(focus, cover.size));
    paint.drawImage(cover.image, part.left, part.top, part.width, part.height, x, y, width, height);
  }
  if (tile.named) nameStrip(paint, tile, title);
  paint.restore();
}

/**
 * The site's mark, as /favicon.svg draws it: the five tiers' stripes in a
 * rounded square, a dark square on them and the S of two rings. Drawn here
 * rather than loaded, so the footer never waits for it. Its units are the
 * favicon's, 72 across from 18.
 */
function drawMark(paint: Paint, x: number, y: number, size: number) {
  const k = size / 72;
  const at = (unit: number) => (unit - 18) * k;
  paint.save();
  paint.beginPath();
  paint.roundRect(x, y, size, size, 16 * k);
  paint.clip();
  const stripes: [string, number][] = [
    ["#B03A32", 18],
    ["#C06A25", 32.4],
    ["#A98B1F", 46.8],
    ["#3F7F55", 61.2],
    ["#3C6E99", 75.6],
  ];
  // Each stripe down to the foot, the next painted over it: no seam of paper between two.
  for (const [colour, from] of stripes) {
    paint.fillStyle = colour;
    paint.fillRect(x, y + at(from), size, (90 - from) * k);
  }
  paint.restore();
  rounded(paint, x + at(33), y + at(33), 42 * k, 42 * k, 12 * k, "#121318");
  // The S: the upper ring open on its right, the lower on its left, the two
  // meeting at the middle, each ring from 2.73 to 8.19 units out.
  const outer = 8.19 * k;
  const inner = 2.73 * k;
  const cx = x + at(54);
  const upper = y + at(48.54);
  const lower = y + at(59.46);
  const turn = Math.PI / 18;
  const down = Math.PI / 2;
  paint.fillStyle = "#F7F5FA";
  paint.beginPath();
  paint.arc(cx, upper, outer, turn, down, true);
  paint.arc(cx, upper, inner, down, turn, false);
  paint.fill();
  paint.beginPath();
  paint.arc(cx, lower, outer, -down, Math.PI + turn, false);
  paint.arc(cx, lower, inner, Math.PI + turn, -down, true);
  paint.fill();
}

/** The pill's type: from its size down to the floor before an address gives way to the site's. */
const PILL = { size: 26, floor: 18, inset: 26 } as const;

/**
 * The footer: the mark and the name on the left; on the right the list's own
 * address whole, or that anybody can rank it at the site. An address cut
 * short leads nowhere, so one that does not fit gives way to the site's.
 */
function footer(
  paint: Paint,
  place: { side: number; top: number; height: number; mark: number },
  address: string | null,
) {
  const middle = place.top + place.height / 2;
  drawMark(paint, place.side, middle - place.mark / 2, place.mark);
  paint.fillStyle = INK.text;
  paint.textAlign = "left";
  paint.textBaseline = "alphabetic";
  paint.font = bold(32);
  const brand = place.side + place.mark + 14;
  paint.direction = "ltr";
  paint.fillText(strings.brand, brand, middle + 32 * BASELINE_DROP);
  const right = PICTURE_WIDTH - place.side;
  const room = right - (brand + paint.measureText(strings.brand).width + 28) - PILL.inset * 2;
  const sizeFor = (text: string): number | null => {
    for (let size: number = PILL.size; size >= PILL.floor; size -= 1) {
      paint.font = bold(size);
      if (paint.measureText(text).width <= room) return size;
    }
    return null;
  };
  const site = new URL("https://tieryourlife.com").host;
  const offers = [address, `${strings.shareCard.rankIt} · ${site}`, site].filter(
    (text) => text !== null,
  );
  const text = offers.find((offer) => sizeFor(offer) !== null) ?? site;
  const size = sizeFor(text) ?? PILL.floor;
  paint.font = bold(size);
  const width = paint.measureText(text).width + PILL.inset * 2;
  rounded(paint, right - width, place.top, width, place.height, place.height / 2, INK.pill);
  paint.fillStyle = INK.onPill;
  paint.textAlign = "left";
  say(paint, text, right - width + PILL.inset, middle + size * BASELINE_DROP);
}

const placedIn = (rows: readonly (readonly number[])[]): number =>
  rows.reduce((sum, row) => sum + row.length, 0);

/** The picture without its covers: its height, how to draw that much of it, and where each cover goes. */
export interface Laid {
  height: number;
  tiles: Tile[];
  draw: () => void;
}

function paper(paint: Paint, height: number) {
  paint.fillStyle = INK.paper;
  paint.fillRect(0, 0, PICTURE_WIDTH, height);
  // The light from the top right corner, as on the link's preview.
  const [x, y] = [PICTURE_WIDTH * 0.9, -SHORT.height * 0.05];
  const glow = paint.createRadialGradient(x, y, 0, x, y, 700);
  glow.addColorStop(0, INK.glow);
  glow.addColorStop(1, INK.noGlow);
  paint.fillStyle = glow;
  paint.fillRect(0, 0, PICTURE_WIDTH, height);
}

/** The first baseline of a name set in a box that starts at `top`. */
const TITLE_RISE = 0.84;

function layWhole(paint: Paint, data: PictureData): Laid | null {
  const K = WHOLE;
  const width = PICTURE_WIDTH - 2 * K.side;
  const title = titleLines(paint, data.title, width, K.title, K.title);
  const counts = data.rows.map((row) => row.length);
  const plan = planWhole(counts, title.lines.length);
  if (plan === null) return null;
  const tiles: Tile[] = [];
  const rows = data.rows.map((row, tier) => {
    const before = counts
      .slice(0, tier)
      .reduce((sum, cards) => sum + wholeRowHeight(cards, plan.columns, plan.tile.height), 0);
    const y = plan.head + before + tier * K.rowGap;
    const left = K.side + K.band + K.pad;
    row.forEach((item, at) => {
      // On whole pixels: a cover cut to its tile's own size stays as sharp as it came.
      const x = Math.round(left + (at % plan.columns) * (plan.tile.width + K.gap));
      const top = Math.round(
        y + K.pad + Math.floor(at / plan.columns) * (plan.tile.height + K.gap),
      );
      tiles.push({
        item,
        x,
        y: top,
        width: Math.round(plan.tile.width),
        height: Math.round(plan.tile.height),
        radius: Math.max(5, plan.tile.width / 12),
        named: data.names && plan.tile.width >= K.namesFrom,
      });
    });
    return { y, height: wholeRowHeight(row.length, plan.columns, plan.tile.height) };
  });
  return {
    height: plan.height,
    tiles,
    draw: () => {
      paper(paint, plan.height);
      heading(paint, data, title, { side: K.side, top: K.top, line: K.titleLine, gap: K.byGap });
      rows.forEach(({ y, height }, at) => {
        const tier = data.tiers[at]!;
        rowPaper(paint, tier, { x: K.side, y, width, height }, K.band, 18);
        bandLabel(
          paint,
          tier.label,
          { x: K.side, y, width: K.band, height },
          height > 60 ? 42 : 32,
        );
      });
      footer(
        paint,
        { side: K.side, top: plan.height - K.bottom - K.foot, height: K.foot, mark: 52 },
        data.address,
      );
    },
  };
}

function heading(
  paint: Paint,
  data: PictureData,
  title: { size: number; lines: string[] },
  at: { side: number; top: number; line: number; gap: number },
) {
  paint.fillStyle = INK.text;
  paint.font = bold(title.size);
  paint.textAlign = "left";
  paint.textBaseline = "alphabetic";
  let baseline = at.top + title.size * TITLE_RISE;
  title.lines.forEach((line, index) => {
    if (index > 0) baseline += title.size * at.line;
    say(paint, line, at.side, baseline);
  });
  const foot = baseline + title.size * (1 - TITLE_RISE);
  byLine(paint, data, at.side, foot + at.gap + WHOLE.by * 0.9, PICTURE_WIDTH - 2 * at.side);
}

function layShort(paint: Paint, data: PictureData): Laid {
  const S = SHORT;
  const width = PICTURE_WIDTH - 2 * S.side;
  const title = titleLines(paint, data.title, width, S.title, S.titleSmallest);
  const counts = data.rows.map((row) => row.length);
  const plan = planShort(counts, title.lines.length);
  const left = S.side + S.band + S.pad;
  const slot = (at: number, y: number) => ({
    x: left + at * (S.tile.width + S.gap),
    y: Math.round(y + S.pad),
    ...S.tile,
    radius: 12,
  });
  const tiles = plan.rows.flatMap(({ tier, y, shown }) =>
    (data.rows[tier] ?? [])
      .slice(0, shown)
      .map((item, at): Tile => ({ item, ...slot(at, y), named: data.names })),
  );
  return {
    height: plan.height,
    tiles,
    draw: () => {
      paper(paint, plan.height);
      heading(paint, data, title, { side: S.side, top: S.top, line: S.titleLine, gap: S.byGap });
      for (const row of plan.rows) {
        const tier = data.tiers[row.tier]!;
        const { y, height } = row;
        rowPaper(paint, tier, { x: S.side, y, width, height }, S.band, 20);
        const thin = row.shown === 0;
        bandLabel(paint, tier.label, { x: S.side, y, width: S.band, height }, thin ? 34 : 54);
        paint.textBaseline = "alphabetic";
        if (thin) {
          const cards = counts[row.tier] ?? 0;
          const size = cards === 0 ? 24 : 26;
          paint.font = cards === 0 ? regular(size) : bold(size);
          paint.fillStyle = cards === 0 ? INK.faint : INK.muted;
          paint.textAlign = "left";
          say(
            paint,
            cards === 0 ? strings.shareCard.nothingYet : plural(strings.card.items, cards),
            S.side + S.band + 22,
            y + height / 2 + size * BASELINE_DROP,
          );
        } else if (row.more > 0) {
          const chip = slot(row.shown, y);
          rounded(paint, chip.x, chip.y, chip.width, chip.height, chip.radius, INK.cell);
          paint.fillStyle = INK.onCell;
          paint.font = bold(40);
          paint.textAlign = "center";
          paint.direction = "ltr";
          paint.fillText(
            `+${formatCount(row.more)}`,
            chip.x + chip.width / 2,
            chip.y + chip.height / 2 + 40 * BASELINE_DROP,
          );
        }
      }
      const last = plan.rows.at(-1);
      if (plan.left > 0 && last !== undefined) {
        paint.font = bold(S.see);
        paint.fillStyle = INK.muted;
        paint.textAlign = "center";
        paint.textBaseline = "alphabetic";
        say(
          paint,
          plural(strings.shareCard.seeAll, placedIn(data.rows)),
          PICTURE_WIDTH / 2,
          last.y + last.height + S.seeGap + S.see,
        );
      }
      footer(
        paint,
        { side: S.side, top: plan.height - S.bottom - S.foot, height: S.foot, mark: 56 },
        data.address,
      );
    },
  };
}

/** The picture laid out; a whole list nothing could hold is the short one. */
export const layPicture = (paint: Paint, data: PictureData, kind: PictureKind): Laid =>
  (kind === "whole" ? layWhole(paint, data) : null) ?? layShort(paint, data);

/** A file asked for is here in 20 to 150 ms; past this the browser is only putting it off. */
const FILE_WAIT_MS = 500;

/**
 * The canvas as a file. Chrome writes it in the page's idle time, and when it
 * finds none it waits: a picture all drawn stood without its buttons for 7.5 s
 * on a slow processor, and over 5 s on CI (01.01.2027). The writing itself
 * takes 16 ms, so what is late is written at once instead.
 */
const blobOf = (canvas: HTMLCanvasElement, type: string, quality?: number) =>
  new Promise<Blob>((resolve, reject) => {
    const late = setTimeout(() => {
      try {
        const [, written = ""] = canvas.toDataURL(type, quality).split(",");
        if (written === "") throw new Error("no image");
        resolve(new Blob([Uint8Array.from(atob(written), (one) => one.charCodeAt(0))], { type }));
      } catch (reason) {
        reject(reason as Error);
      }
    }, FILE_WAIT_MS);
    canvas.toBlob(
      (blob) => {
        clearTimeout(late);
        if (blob === null) reject(new Error("no image"));
        else resolve(blob);
      },
      type,
      quality,
    );
  });

/** The type the picture is set in, here before a letter of it is drawn; without it, the next best. */
async function typeReady(words: string): Promise<void> {
  if (typeof document === "undefined" || document.fonts?.load === undefined) return;
  const late = new Promise<void>((resolve) => setTimeout(resolve, FONT_WAIT_MS));
  const asked = Promise.all([
    document.fonts.load(bold(WHOLE.title), words),
    document.fonts.load(regular(WHOLE.by), words),
  ]).then(
    () => undefined,
    () => undefined,
  );
  await Promise.race([asked, late]);
}
const FONT_WAIT_MS = 2_500;

/**
 * Draws the picture on `canvas`: the words, the tiers and the cards' places
 * at once, then each cover as it comes, so what is on the screen fills in.
 * The files are made from the same canvas once every cover is settled.
 */
export async function drawPicture(
  canvas: HTMLCanvasElement,
  data: PictureData,
  kind: PictureKind,
  onProgress: (progress: Progress) => void = () => undefined,
  signal?: AbortSignal,
  load: LoadCover = coversOf(shownCopies(), signal),
): Promise<Picture> {
  const context = canvas.getContext("2d");
  if (context === null) throw new Error("no 2d context");
  const placed = data.rows.flat().flatMap((item) => data.items[item]?.title ?? []);
  const said = [data.title, data.author ?? "", ...data.tiers.map((tier) => tier.label)];
  await typeReady([...new Set([...said, strings.brand, ...placed].join(""))].join(""));
  const laid = layPicture(context, data, kind);
  canvas.width = PICTURE_WIDTH;
  canvas.height = laid.height;
  laid.draw();
  const pictured = laid.tiles.filter((tile) => data.items[tile.item]?.imageUrl);
  for (const tile of laid.tiles) {
    const card = data.items[tile.item];
    if (card?.imageUrl)
      rounded(context, tile.x, tile.y, tile.width, tile.height, tile.radius, INK.cell);
    else nameTile(context, tile, card?.title ?? "");
  }
  let come = 0;
  onProgress({ come, all: pictured.length, height: laid.height });
  await Promise.all(
    pictured.map(async (tile) => {
      const card = data.items[tile.item]!;
      const cover = await load(card.imageUrl!, tile, card.pictureFocus);
      if (cover === null) nameTile(context, tile, card.title);
      else {
        drawCover(context, tile, cover, card.pictureFocus, card.title);
        cover.done();
      }
      come += 1;
      onProgress({ come, all: pictured.length, height: laid.height });
    }),
  );
  signal?.throwIfAborted();
  return {
    jpeg: await blobOf(canvas, "image/jpeg", 0.92),
    png: () => blobOf(canvas, "image/png"),
  };
}

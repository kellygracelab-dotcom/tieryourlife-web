/**
 * The picture a chat shows for a link: a 1200×630 card with the list's title,
 * its author and its tiers, drawn with the pictures the list already has.
 * Pure: shareImage.ts fetches the pictures and turns the tree into pixels.
 */

import { SITE_LOGO_SRC } from "./siteLogo";
import { categoryLabel, SITE_NAME } from "./og";
import { COUNT_LINE, GRID_GAP, LINK_TILES, linkGrid, textWidth, TITLE_LINE } from "./linkGrid";
import type { Focus } from "./collage";
import { AS_WRITTEN, around, directionOf, fill, say, wordsFor } from "./previewWords";

export const SHARE_WIDTH = 1200;
export const SHARE_HEIGHT = 630;

/** Tiers drawn on a ranking card; the rest are counted. */
export const SHARE_TIERS = 5;
/** Pictures per tier row on a ranking card. */
export const ROW_TILES = 9;
/** The tile of a ranking's rows, five of them: fewer are drawn larger (rowTile). */
const ROW_TILE = { width: 43, height: 64 } as const;
/** The largest it gets: a full row, its tier and its count then fill the card's width. */
const ROW_MOST = 132;
const ROW_GAP = 6;
/** The height the rows have under a title of two lines. */
const ROWS_ROOM = 354;
/**
 * Pictures on their way at once. Every one a card draws is fetched: past 24
 * they were tiles with a name, which looked like a fault (27.12.2026).
 */
export const PICTURES_AT_ONCE = 24;

const PAPER = "#e9e7e2";

/** B's old light colour is drawn as the new gold, as the site and the app draw it (artboard 54, 18.11.2026). */
const shownLight = (hex: string): string =>
  hex.trim().toLowerCase() === "#a98b1f" ? "#B88A00" : hex;
const SURFACE = "#ffffff";
const INK = "#1a1a1a";
const INK_DIM = "#5d5c66";
const INK_FAINT = "#8a8a99";
const POOL = "#dad7e0";
const FONT = "Roboto";

export interface ShareTier {
  label: string;
  caption: string | null;
  colorLight: string;
  /** The tier's colour on a dark page, as the list keeps it; a person's list's card is dark. */
  colorDark?: string;
}

export interface ShareItem {
  title: string;
  imageUrl: string | null;
  /** The author's tier for the card on a published list; null or absent, unplaced. */
  tierIndex?: number | null;
  /** Where its picture is looked at, when the author chose. */
  focus?: Focus | null;
}

export interface ShareList {
  kind: "list";
  title: string;
  /** An editorial list names nobody on its card. */
  editorial?: boolean;
  authorName: string;
  category: string;
  itemCount: number;
  tiers: ShareTier[];
  items: ShareItem[];
  /** The section's name as read; left out, only the first nine's are known. */
  section?: string | null;
  /**
   * The page's language: the site's own words on the card are in it, and a
   * house list's words are translated already; a person's are as written.
   */
  locale?: string;
}

export interface ShareRanking {
  kind: "ranking";
  title: string;
  editorial?: boolean;
  authorName: string;
  category: string;
  tiers: ShareTier[];
  items: ShareItem[];
  /** Item indexes per tier, in order. */
  rows: number[][];
  locale?: string;
}

export type ShareCard = ShareList | ShareRanking;

/** A picture made for its place on a link's card, with the shape (width / height) it came in. */
export interface ShapedPicture {
  src: string;
  shape: number;
}

/** What the renderer resolves before drawing: an address to a data URI, or nothing. */
export type Pictures = ReadonlyMap<string, string | ShapedPicture>;

const pictureOf = (item: ShareItem, pictures: Pictures): string | undefined => {
  const found = item.imageUrl === null ? undefined : pictures.get(item.imageUrl);
  // A picture that came and could not be cut keeps its shape and has no pixels.
  return typeof found === "object" ? found.src || undefined : found;
};

/** A satori element: a tag, its style and children. */
export interface Node {
  type: string;
  props: {
    style?: Record<string, string | number>;
    src?: string;
    children?: Node | string | (Node | string)[];
  };
}

const el = (
  type: string,
  style: Record<string, string | number>,
  children?: Node | string | (Node | string)[],
  extra: Record<string, string> = {},
): Node => ({ type, props: { style, ...extra, ...(children === undefined ? {} : { children }) } });

/** The addresses of the pictures a card draws, in drawing order, each once. */
export function picturesWanted(card: ShareCard): string[] {
  const wanted: string[] = [];
  const take = (item: ShareItem | undefined) => {
    if (item?.imageUrl && !wanted.includes(item.imageUrl)) {
      wanted.push(item.imageUrl);
    }
  };
  const top = card.kind === "list" ? authorTop(card) : null;
  if (top !== null) {
    // Only the top row's cells are drawn with pictures: seven at most.
    topCells(top.row.items).shown.forEach((index) => take(card.items[index]));
  } else if (card.kind === "list") {
    card.items
      .filter((item) => item.imageUrl !== null)
      .slice(0, LINK_TILES)
      .forEach(take);
  } else {
    for (const row of card.rows.slice(0, SHARE_TIERS)) {
      row.slice(0, ROW_TILES).forEach((index) => take(card.items[index]));
    }
  }
  return wanted;
}

/** A list its author has not placed, or a house list: its card asks to rank it. */
export const isLinkCard = (card: ShareCard): card is ShareList =>
  card.kind === "list" && authorTop(card) === null;

/**
 * The biggest tile the card draws its pictures in, in pixels: a picture is
 * made this small before it is drawn (shareImage.ts), so no card holds a
 * poster's millions of pixels for a stamp of it. A link's card has no one
 * tile: each picture is cut for its place (linkPlan).
 */
export function largestTile(card: ShareCard): { width: number; height: number } {
  return card.kind === "ranking"
    ? rowTile(Math.min(card.tiers.length, SHARE_TIERS))
    : { width: TOP.width, height: TOP.height };
}

/** The tile of a ranking card of [rows] tiers: as tall as they have room for. */
export function rowTile(rows: number): { width: number; height: number } {
  const room = Math.floor((ROWS_ROOM - ROW_GAP * (rows - 1)) / Math.max(1, rows));
  if (rows >= SHARE_TIERS) return ROW_TILE;
  const height = Math.min(ROW_MOST, room);
  return { width: Math.round((height * ROW_TILE.width) / ROW_TILE.height), height };
}

/** The catalogue's smaller size is plenty for a tile; a full poster is slow to fetch. */
export const tileSizeOf = (url: string): string => url.replace("/t/p/w500/", "/t/p/w185/");

const tile = (item: ShareItem, pictures: Pictures, width: number, height: number): Node => {
  const src = pictureOf(item, pictures);
  if (src !== undefined) {
    return el("img", { width, height, borderRadius: 6, objectFit: "cover" }, undefined, { src });
  }
  return el(
    "div",
    {
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      width,
      height,
      padding: 4,
      borderRadius: 6,
      background: POOL,
      color: INK_DIM,
      overflow: "hidden",
    },
    el(
      "div",
      {
        display: "block",
        fontSize: Math.round(height / 6.5),
        lineHeight: 1.2,
        textAlign: "center",
        // One long word is wider than a tile and used to lose its last letters.
        wordBreak: "break-word",
        lineClamp: height > 100 ? 4 : 3,
        ...authored(item.title, "center"),
      },
      item.title.slice(0, 40),
    ),
  );
};

/** Roboto's letters are some 0.6 of the size wide: with nothing here to measure, a guess that errs wide. */
const widthOf = (text: string, size: number): number => Array.from(text).length * size * 0.6;

const wordsOf = (text: string): string[] => text.split(/\s+/).filter((part) => part.length > 0);

/** How many lines the text takes at a size, broken between words only. */
function lineCount(text: string, room: number, size: number): number {
  let lines = 0;
  let line = "";
  for (const word of wordsOf(text)) {
    const longer = line.length === 0 ? word : `${line} ${word}`;
    if (line.length > 0 && widthOf(longer, size) > room) {
      lines++;
      line = word;
    } else {
      line = longer;
    }
  }
  return lines + (line.length > 0 ? 1 : 0);
}

/** The smallest a band's name goes; the name's line; a caption's type, at most two lines. */
export const BAND_FLOOR = 9;
const LABEL_LINE = 1.1;
const CAPTION = { size: 9, line: 11, lines: 2, gap: 2 } as const;

/**
 * A tier's name on its square, as the site's board sets it: the largest
 * size, from the letter's own down to the floor, at which every word fits
 * the square whole and the lines fit above the caption; and how many lines
 * the square holds at that size. Only a name too long even at the floor
 * ends in an ellipsis.
 */
export function bandLabel(
  label: string,
  caption: string | null,
  size: number,
): { size: number; lines: number } {
  const room = size - 8;
  const captionLines =
    caption === null ? 0 : Math.min(CAPTION.lines, lineCount(caption, room, CAPTION.size));
  const height = room - (captionLines === 0 ? 0 : captionLines * CAPTION.line + CAPTION.gap);
  const most = (at: number) => Math.max(1, Math.floor(height / (at * LABEL_LINE)));
  for (let at = Math.round(size * 0.44); at > BAND_FLOOR; at--) {
    if (wordsOf(label).some((word) => widthOf(word, at) > room)) continue;
    if (lineCount(label, room, at) <= most(at)) return { size: at, lines: most(at) };
  }
  return { size: BAND_FLOOR, lines: most(BAND_FLOOR) };
}

const band = (tier: ShareTier, size: number): Node => {
  const caption = tier.caption?.trim() ? tier.caption.trim() : null;
  const fit = bandLabel(tier.label, caption, size);
  return el(
    "div",
    {
      display: "flex",
      flexDirection: "column",
      alignItems: "center",
      justifyContent: "center",
      // The padding is inside, as bandLabel counts it: outside, the bands met.
      boxSizing: "border-box",
      width: size,
      height: size,
      padding: 4,
      borderRadius: 10,
      background: shownLight(tier.colorLight),
      color: SURFACE,
      flexShrink: 0,
      overflow: "hidden",
    },
    [
      el(
        "div",
        {
          display: "block",
          maxWidth: "100%",
          fontSize: fit.size,
          fontWeight: 500,
          lineHeight: LABEL_LINE,
          textAlign: "center",
          // Only a word wider than the square even at the floor is broken.
          wordBreak: "break-word",
          lineClamp: fit.lines,
          ...authored(tier.label, "center"),
        },
        tier.label,
      ),
      ...(caption !== null
        ? [
            el(
              "div",
              {
                display: "block",
                maxWidth: "100%",
                fontSize: CAPTION.size,
                lineHeight: `${CAPTION.line}px`,
                marginTop: CAPTION.gap,
                opacity: 0.85,
                textAlign: "center",
                wordBreak: "break-word",
                lineClamp: CAPTION.lines,
                ...authored(caption, "center"),
              },
              caption,
            ),
          ]
        : []),
    ],
  );
};

/**
 * The line under the title, with the author's name laid out on its own. In
 * one run of text an Arabic or Hebrew name pulled the English beside it into
 * its direction: the card read "’احمدs list".
 */
interface Byline {
  before: string;
  name: string | null;
  after: string;
}

/** A line's name and the words either side of it, by [template]'s `{name}`. */
const bylineOf = (template: string, name: string, after = ""): Byline & { name: string } => {
  const { before, after: rest } = around(template);
  return { before, name, after: rest + after };
};

const RTL_LETTER = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/u;
const LETTER = /\p{L}/u;

/** The scripts written from right to left; their letters, and the marks RLM and ALM, are strong R. */
const RIGHT_TO_LEFT_LETTER =
  /[‏؜]|(?=\p{L})[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}\p{Script=Samaritan}\p{Script=Mandaic}\p{Script=Adlam}\p{Script=Hanifi_Rohingya}\p{Script=Yezidi}\p{Script=Mende_Kikakui}\p{Script=Imperial_Aramaic}\p{Script=Phoenician}\p{Script=Kharoshthi}\p{Script=Avestan}\p{Script=Nabataean}\p{Script=Palmyrene}\p{Script=Old_South_Arabian}\p{Script=Old_North_Arabian}\p{Script=Manichaean}\p{Script=Psalter_Pahlavi}\p{Script=Inscriptional_Pahlavi}\p{Script=Inscriptional_Parthian}\p{Script=Hatran}\p{Script=Lydian}\p{Script=Cypriot}\p{Script=Old_Hungarian}\p{Script=Sogdian}\p{Script=Old_Sogdian}\p{Script=Elymaic}\p{Script=Chorasmian}\p{Script=Old_Uyghur}\p{Script=Meroitic_Cursive}\p{Script=Meroitic_Hieroglyphs}]/u;
/** Any other letter, and LRM, is strong L. Digits, marks, spaces and signs are neither. */
const LEFT_TO_RIGHT_LETTER = /‎|\p{L}/u;

/**
 * The direction a person's own text is written in, as a browser takes it for
 * dir="auto", the way the site shows titles and names: that of its first
 * letter, past any digits, spaces or signs. Null for text with no letter,
 * which goes the way of the line it stands in.
 */
export function textDirection(text: string): "ltr" | "rtl" | null {
  for (const char of text) {
    if (RIGHT_TO_LEFT_LETTER.test(char)) return "rtl";
    if (LEFT_TO_RIGHT_LETTER.test(char)) return "ltr";
  }
  return null;
}

/**
 * The style that lays a person's text out in its own direction. Satori orders
 * a line's words and numbers by the Unicode algorithm, but from the left
 * unless told otherwise: "أفضل 10 games 2026" came out "10 أفضل games 2026".
 * From the right it reads as written, and the text still starts on the side
 * [align] says, where the card's other lines start. Left-to-right text gets
 * nothing: as before.
 */
const authored = (text: string, align: "left" | "center" = "left"): Record<string, string> =>
  textDirection(text) === "rtl" ? { direction: "rtl", textAlign: align } : {};
const CLOSING = /[.,:;!?،؛؟…]+$/u;

/**
 * A right-to-left line's words as runs a reader takes one after another:
 * satori sets every line left to right, so an Arabic line put down whole
 * came out with its number and its Latin words on the wrong side. Each
 * right-to-left word, number or mark stands alone, to be laid out from the
 * right; a run of left-to-right words ("Card 10, Card 11") stays whole, in
 * its own order.
 */
export function rtlRuns(text: string): string[] {
  const words = text.split(/\s+/).filter((part) => part.length > 0);
  // "l" a left-to-right word, "r" a right-to-left one, "n" a number or a mark.
  const kinds = words.map((word) => (RTL_LETTER.test(word) ? "r" : LETTER.test(word) ? "l" : "n"));
  const runs: string[] = [];
  let latin: string | null = null;
  words.forEach((word, at) => {
    // A number after a left-to-right word belongs to its run ("Wolf 359"), and
    // so does a mark between two of them; a mark before an Arabic word does not.
    const inside =
      kinds[at] === "n" &&
      latin !== null &&
      (/\d/.test(word) || kinds.slice(at + 1).find((k) => k !== "n") === "l");
    if (kinds[at] === "l" || inside) {
      latin = latin === null ? word : `${latin} ${word}`;
      return;
    }
    if (latin !== null) runs.push(latin);
    latin = null;
    runs.push(word);
  });
  if (latin !== null) runs.push(latin);
  // A run's closing mark stands after it, to its left: satori put "؟" on the right.
  return runs.flatMap((run) => {
    const mark = CLOSING.exec(run)?.[0];
    return mark === undefined || mark.length === run.length
      ? [run]
      : [run.slice(0, -mark.length), mark];
  });
}

/**
 * One line of a card in its language's direction: as it was for a
 * left-to-right one; for a right-to-left one its words from the right, the
 * line still standing where the others start. [pieces] are in reading order;
 * a node (a name) stays whole.
 */
function lineIn(
  locale: string | undefined,
  style: Record<string, string | number>,
  pieces: (Node | string)[],
): Node {
  if (directionOf(locale ?? AS_WRITTEN) === "ltr") {
    return el(
      "div",
      { display: "flex", alignItems: "baseline", whiteSpace: "pre", ...style },
      pieces,
    );
  }
  const size = typeof style.fontSize === "number" ? style.fontSize : 22;
  return el(
    "div",
    {
      display: "flex",
      flexDirection: "row-reverse",
      justifyContent: "flex-end",
      alignItems: "baseline",
      whiteSpace: "nowrap",
      gap: Math.round(size * 0.28),
      ...style,
    },
    // Each run in a box of its own: satori joins strings side by side into one text.
    pieces.flatMap((piece) =>
      typeof piece === "string"
        ? rtlRuns(piece).map((run) => el("div", { flexShrink: 0 }, run))
        : [piece],
    ),
  );
}

/** "1,234" in the language's own way of writing numbers. */
const numberIn = (locale: string | undefined, n: number): string =>
  new Intl.NumberFormat(locale ?? AS_WRITTEN).format(n);

const heading = (card: ShareCard, line: Byline): Node => {
  const title = card.title.trim() || wordsFor(card.locale ?? AS_WRITTEN).untitled;
  return el("div", { display: "flex", flexDirection: "column", gap: 8 }, [
    el(
      "div",
      {
        fontSize: 44,
        fontWeight: 500,
        lineHeight: 1.15,
        color: INK,
        lineClamp: 2,
        ...authored(title),
      },
      title,
    ),
    line.name === null
      ? directionOf(card.locale ?? AS_WRITTEN) === "rtl"
        ? lineIn(card.locale, { fontSize: 22, color: INK_DIM }, [line.before + line.after])
        : el("div", { fontSize: 22, color: INK_DIM, lineClamp: 1 }, line.before + line.after)
      : lineIn(card.locale, { fontSize: 22, color: INK_DIM }, [
          ...(line.before === "" ? [] : [line.before]),
          el(
            "div",
            {
              flexShrink: 1,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
              ...authored(line.name),
            },
            line.name,
          ),
          ...(line.after === "" ? [] : [line.after]),
        ]),
  ]);
};

/** The site's own icon (public/favicon.svg) at the size of a line of text. */
const mark = (size: number): Node =>
  el("img", { width: size, height: size, flexShrink: 0 }, undefined, { src: SITE_LOGO_SRC });

const brand = (): Node =>
  el("div", { display: "flex", alignItems: "center", gap: 10, color: INK_FAINT, fontSize: 18 }, [
    mark(28),
    SITE_NAME,
  ]);

const frame = (children: (Node | string)[]): Node =>
  el(
    "div",
    {
      display: "flex",
      flexDirection: "column",
      justifyContent: "space-between",
      // Satori adds padding outside the box by default: the card came out
      // 1296×710 and was cut to 1200×630, footer and all.
      boxSizing: "border-box",
      width: SHARE_WIDTH,
      height: SHARE_HEIGHT,
      padding: "44px 48px 36px",
      background: PAPER,
      fontFamily: FONT,
    },
    children,
  );

/*
 * A person's list (Designer, 23.11.2026): the author's own top row on the
 * app's dark page, so the picture reads as their ranking, not a list to rank.
 */

/** Cells in a person's top row; past it, the last cell counts the rest. */
export const TOP_TILES = 7;

/** The site's address, as pages.ts names it; written here so the card needs no page code. */
const SITE_ADDRESS = "tieryourlife.com";
const NIGHT = "#12151c";
const NIGHT_PANEL = "#1b1f29";
const NIGHT_CELL = "#2a2f3b";
const NIGHT_INK = "#f4f5f8";
const NIGHT_DIM = "#a3a8b5";
const PILL = "#a8c7fa";
const PILL_INK = "#0b1d3a";
const TOP = { width: 134, height: 188, gap: 8, pad: 12, label: 92 } as const;
const STRIP = { height: 56, label: 92 } as const;

/** One of the author's tiers with the positions of its cards, in the list's order. */
export interface AuthorRow {
  tier: number;
  items: number[];
}

/**
 * The author's top row, the first ranked tier with cards (S, unless S is
 * empty), and the next tier with cards after it; null when the list places
 * nothing, as one published before arrangements travelled.
 */
export function authorTop(card: ShareList): { row: AuthorRow; next: AuthorRow | null } | null {
  if (card.editorial === true) return null;
  const rows: number[][] = card.tiers.map(() => []);
  card.items.forEach((item, position) => {
    const index = item.tierIndex;
    if (typeof index === "number") rows[index]?.push(position);
  });
  const filled = rows.map((items, tier) => ({ tier, items })).filter((row) => row.items.length > 0);
  const [row, next] = filled;
  return row === undefined ? null : { row, next: next ?? null };
}

/** The cells drawn: every card when they fit, else one fewer and a cell for the rest. */
export function topCells(row: readonly number[]): { shown: number[]; more: number } {
  if (row.length <= TOP_TILES) return { shown: [...row], more: 0 };
  return { shown: row.slice(0, TOP_TILES - 1), more: row.length - (TOP_TILES - 1) };
}

/**
 * What the count says the cards are, by section, in English. A section with
 * no clear noun says "cards"; another language says "cards" (rankedIn).
 */
const NOUNS: Record<string, readonly [string, string]> = {
  games: ["game", "games"],
  "video games": ["game", "games"],
  "board games": ["game", "games"],
  film_tv: ["film or show", "films & shows"],
  films: ["film", "films"],
  movies: ["film", "films"],
  shows: ["show", "shows"],
  "tv shows": ["show", "shows"],
  series: ["series", "series"],
  anime: ["anime", "anime"],
  manga: ["manga", "manga"],
  books: ["book", "books"],
  albums: ["album", "albums"],
  songs: ["song", "songs"],
  artists: ["artist", "artists"],
  people: ["person", "people"],
  cars: ["car", "cars"],
  countries: ["country", "countries"],
  cities: ["city", "cities"],
  animals: ["animal", "animals"],
};

/** "149 games", "1 book", "12 cards": the count with the section's own noun. */
export function rankedCount(category: string, section: string | null | undefined, n: number) {
  const noun = NOUNS[category] ?? NOUNS[(section ?? "").trim().toLowerCase()] ?? ["card", "cards"];
  return `${new Intl.NumberFormat("en").format(n)} ${n === 1 ? noun[0] : noun[1]}`;
}

/** "149 games ranked" in English, "149 карток у рейтингу" in Ukrainian: a person's card's count. */
export function rankedIn(
  locale: string,
  category: string,
  section: string | null | undefined,
  n: number,
): string {
  if (locale === AS_WRITTEN) return `${rankedCount(category, section, n)} ranked`;
  return say(locale, wordsFor(locale).rankedCards, n);
}

/** The colour a tier is drawn in on the dark card: its dark one, else its light one. */
const nightColour = (tier: ShareTier): string =>
  typeof tier.colorDark === "string" && /^#[0-9a-f]{6}$/i.test(tier.colorDark.trim())
    ? tier.colorDark.trim()
    : shownLight(tier.colorLight);

/** Dark letters on a light tier colour, light ones on a dark colour (a list's own or a light fallback). */
function inkOn(hex: string): string {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex.trim());
  if (match === null) return NIGHT;
  const [r, g, b] = match.slice(1).map((part) => {
    const c = parseInt(part, 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.3 ? NIGHT : NIGHT_INK;
}

/** The largest size, down to the floor, at which a tier's name fits its cell whole. */
export function cellLabel(label: string, width: number, height: number, most: number) {
  const room = width - 12;
  for (let at = most; at > BAND_FLOOR; at--) {
    // widthOf errs wide enough for the bold letters as well.
    if (wordsOf(label).some((word) => widthOf(word, at) > room)) continue;
    const lines = lineCount(label, room, at);
    if (lines * at * LABEL_LINE <= height - 8) return { size: at, lines };
  }
  return { size: BAND_FLOOR, lines: Math.max(1, Math.floor((height - 8) / (BAND_FLOOR * 1.1))) };
}

const tierCell = (tier: ShareTier, width: number, height: number, most: number): Node => {
  const colour = nightColour(tier);
  const fit = cellLabel(tier.label, width, height, most);
  return el(
    "div",
    {
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      boxSizing: "border-box",
      width,
      height,
      padding: 6,
      flexShrink: 0,
      background: colour,
      color: inkOn(colour),
      overflow: "hidden",
    },
    el(
      "div",
      {
        display: "block",
        maxWidth: "100%",
        fontSize: fit.size,
        fontWeight: 700,
        lineHeight: LABEL_LINE,
        textAlign: "center",
        wordBreak: "break-word",
        lineClamp: fit.lines,
        ...authored(tier.label, "center"),
      },
      tier.label,
    ),
  );
};

const topTile = (item: ShareItem, pictures: Pictures): Node => {
  const { width, height } = TOP;
  const src = pictureOf(item, pictures);
  if (src !== undefined) {
    return el("img", { width, height, borderRadius: 8, objectFit: "cover" }, undefined, { src });
  }
  // No picture, or none in time: the card's name on a dark cell, as a tile without one.
  return el(
    "div",
    {
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      boxSizing: "border-box",
      width,
      height,
      padding: 10,
      borderRadius: 8,
      background: NIGHT_CELL,
      color: NIGHT_INK,
      overflow: "hidden",
      flexShrink: 0,
    },
    el(
      "div",
      {
        display: "block",
        fontSize: 18,
        lineHeight: 1.25,
        textAlign: "center",
        wordBreak: "break-word",
        lineClamp: 6,
        ...authored(item.title, "center"),
      },
      item.title.trim().slice(0, 60),
    ),
  );
};

const moreTile = (more: number, locale: string | undefined): Node =>
  el(
    "div",
    {
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      width: TOP.width,
      height: TOP.height,
      borderRadius: 8,
      background: NIGHT_CELL,
      color: NIGHT_INK,
      fontSize: 34,
      fontWeight: 700,
      flexShrink: 0,
    },
    `+${numberIn(locale, more)}`,
  );

/**
 * «A, B, C, D — open the list to see all 176»: the next tier's first names,
 * or the invitation alone, the invitation in the card's language.
 */
export function stripText(
  card: ShareList,
  next: AuthorRow | null,
): { names: string; rest: string } {
  const locale = card.locale ?? AS_WRITTEN;
  const all = say(locale, wordsFor(locale).seeAll, card.itemCount);
  const names = (next?.items ?? [])
    .map((index) => card.items[index]?.title.trim() ?? "")
    .filter((title) => title.length > 0)
    .slice(0, 4)
    .join(", ");
  return names === "" ? { names: "", rest: all } : { names, rest: ` — ${all}` };
}

/** «My S tier. What's yours?», with the label of the row shown, in the card's language. */
export const pillText = (tier: ShareTier, locale: string = AS_WRITTEN): string => {
  const label = tier.label.trim();
  const short = label.length > 24 ? `${label.slice(0, 23)}…` : label;
  return fill(locale, wordsFor(locale).myTier, { tier: short });
};

/** The dark page both kinds of a list's card stand on. */
const NIGHT_CARD = {
  display: "flex",
  flexDirection: "column",
  boxSizing: "border-box",
  width: SHARE_WIDTH,
  height: SHARE_HEIGHT,
  padding: "40px 52px 30px",
  backgroundColor: NIGHT,
  // A soft light in the top right corner.
  backgroundImage:
    "radial-gradient(circle at 100% 0%, rgba(150, 170, 220, 0.2) 0%, rgba(18, 21, 28, 0) 55%)",
  fontFamily: FONT,
  color: NIGHT_INK,
} as const;

const address = (): Node =>
  el(
    "div",
    {
      display: "flex",
      alignItems: "center",
      flexShrink: 0,
      gap: 12,
      color: NIGHT_INK,
      fontSize: 23,
      fontWeight: 500,
    },
    [mark(38), SITE_ADDRESS],
  );

function authorCard(
  card: ShareList,
  top: { row: AuthorRow; next: AuthorRow | null },
  pictures: Pictures,
): Node {
  const locale = card.locale ?? AS_WRITTEN;
  const words = wordsFor(locale);
  const author = card.authorName.trim() || words.someone;
  const tier = card.tiers[top.row.tier] as ShareTier;
  const placed = card.items.filter(
    (item) => typeof item.tierIndex === "number" && card.tiers[item.tierIndex] !== undefined,
  ).length;
  const { shown, more } = topCells(top.row.items);
  const nextTier = top.next === null ? undefined : card.tiers[top.next.tier];
  const strip = stripText(card, top.next);
  const title = card.title.trim() || words.untitled;
  const line = bylineOf(
    words.by,
    author,
    ` · ${rankedIn(locale, card.category, card.section, placed)}`,
  );
  const panelHeight = TOP.height + 2 * TOP.pad;

  return el("div", NIGHT_CARD, [
    el(
      "div",
      {
        fontSize: 46,
        fontWeight: 800,
        lineHeight: 1.15,
        color: NIGHT_INK,
        lineClamp: 2,
        ...authored(title),
      },
      title,
    ),
    lineIn(locale, { marginTop: 10, fontSize: 24, color: NIGHT_DIM }, [
      ...(line.before === "" ? [] : [line.before]),
      el(
        "div",
        {
          flexShrink: 1,
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
          fontWeight: 700,
          color: NIGHT_INK,
          ...authored(line.name),
        },
        line.name,
      ),
      ...(line.after === "" ? [] : [line.after]),
    ]),
    el(
      "div",
      {
        display: "flex",
        alignItems: "center",
        marginTop: 30,
        height: panelHeight,
        borderRadius: 14,
        background: NIGHT_PANEL,
        overflow: "hidden",
      },
      [
        tierCell(tier, TOP.label, panelHeight, 64),
        el("div", { display: "flex", gap: TOP.gap, paddingLeft: 10 }, [
          ...shown.flatMap((index) => {
            const item = card.items[index];
            return item === undefined ? [] : [topTile(item, pictures)];
          }),
          ...(more > 0 ? [moreTile(more, locale)] : []),
        ]),
      ],
    ),
    el(
      "div",
      {
        display: "flex",
        alignItems: "center",
        marginTop: 10,
        height: STRIP.height,
        borderRadius: 12,
        background: NIGHT_PANEL,
        overflow: "hidden",
      },
      [
        ...(nextTier === undefined ? [] : [tierCell(nextTier, STRIP.label, STRIP.height, 30)]),
        lineIn(
          locale,
          {
            flexGrow: 1,
            minWidth: 0,
            paddingLeft: 18,
            paddingRight: 18,
            fontSize: 21,
            fontWeight: 500,
            color: NIGHT_DIM,
          },
          [
            ...(strip.names === ""
              ? []
              : [
                  el(
                    "div",
                    {
                      flexShrink: 1,
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                      ...authored(strip.names),
                    },
                    strip.names,
                  ),
                ]),
            directionOf(locale) === "rtl" ? strip.rest : el("div", { flexShrink: 0 }, strip.rest),
          ],
        ),
      ],
    ),
    el(
      "div",
      {
        display: "flex",
        justifyContent: "space-between",
        alignItems: "center",
        marginTop: "auto",
      },
      [
        lineIn(
          locale,
          {
            alignItems: "center",
            height: 46,
            padding: "0 22px",
            borderRadius: 23,
            background: PILL,
            color: PILL_INK,
            fontSize: 21,
            fontWeight: 500,
          },
          [pillText(tier, locale)],
        ),
        address(),
      ],
    ),
  ]);
}

/*
 * A list nobody has placed yet, or a house list (Designer, 25.12.2026): what
 * it is about, its pictures large, and the question. The tiers stand by the
 * question, never beside or under the pictures: there the list read as
 * already ranked.
 */

/** Tiers shown beside the question. */
const LINK_TIERS = 7;
/** A first tier's name longer than this is not asked about: "Rank it yourself". */
const ASKED_LABEL = 12;
const CHIP = { letter: 42, plain: 30, gap: 5 } as const;

/** The grid of a link's card and the cards in it, those whose picture came first. */
export function linkPlan(card: ShareList, pictures: Pictures) {
  const came = (item: ShareItem) => item.imageUrl !== null && pictures.has(item.imageUrl);
  const pictured = card.items.filter(came);
  const shapes = pictured.flatMap((item) => {
    const found = pictures.get(item.imageUrl as string);
    return typeof found === "object" ? [found.shape] : [];
  });
  const title = card.title.trim() || wordsFor(card.locale ?? AS_WRITTEN).untitled;
  const grid = linkGrid(title, Math.max(card.itemCount, card.items.length), shapes);
  return {
    ...grid,
    text: title,
    shown: [...pictured, ...card.items.filter((item) => !came(item))].slice(
      0,
      grid.columns * grid.rows,
    ),
  };
}

const linkTile = (
  item: ShareItem,
  pictures: Pictures,
  { width, height }: { width: number; height: number },
  more: number,
  locale: string,
): Node => {
  const src = pictureOf(item, pictures);
  const fill = { display: "flex", alignItems: "center", justifyContent: "center" } as const;
  return el(
    "div",
    {
      ...fill,
      position: "relative",
      boxSizing: "border-box",
      width,
      height,
      borderRadius: 12,
      background: NIGHT_CELL,
      overflow: "hidden",
      flexShrink: 0,
    },
    [
      ...(src !== undefined
        ? [el("img", { width, height, objectFit: "cover" }, undefined, { src })]
        : more > 0
          ? []
          : [
              el(
                "div",
                {
                  display: "block",
                  padding: 14,
                  fontSize: width > 200 ? 28 : 23,
                  fontWeight: 500,
                  lineHeight: 1.2,
                  textAlign: "center",
                  wordBreak: "break-word",
                  lineClamp: Math.max(1, Math.min(5, Math.floor((height - 28) / 34))),
                  color: NIGHT_INK,
                  ...authored(item.title, "center"),
                },
                item.title.trim().slice(0, 80),
              ),
            ]),
      ...(more > 0
        ? [
            el(
              "div",
              {
                ...fill,
                position: "absolute",
                left: 0,
                top: 0,
                width,
                height,
                background: "rgba(14, 16, 22, 0.72)",
                color: NIGHT_INK,
                fontSize: height > 200 ? 52 : 38,
                fontWeight: 700,
              },
              `+${numberIn(locale, more)}`,
            ),
          ]
        : []),
    ],
  );
};

/**
 * «What's your S tier?», or «Rank it yourself» for a first tier with a long
 * name, or where the question would push the tiers into the address.
 */
export function askText(tiers: readonly ShareTier[], locale: string = AS_WRITTEN): string {
  const words = wordsFor(locale);
  const label = tiers[0]?.label.trim() ?? "";
  if (label === "" || Array.from(label).length > ASKED_LABEL) return words.rankIt;
  const asked = fill(locale, words.yourTier, { tier: label });
  return textWidth(asked, 23) <= 460 ? asked : words.rankIt;
}

const tierChips = (tiers: readonly ShareTier[]): Node => {
  const shown = tiers.slice(0, LINK_TIERS);
  // One long name among them and none is written: a word cut to two letters says nothing.
  const named = shown.every((tier) => Array.from(tier.label.trim()).length <= 2);
  const size = named ? CHIP.letter : CHIP.plain;
  return el(
    "div",
    { display: "flex", gap: CHIP.gap, flexShrink: 0 },
    shown.map((tier) => {
      const colour = nightColour(tier);
      return el(
        "div",
        {
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          width: size,
          height: size,
          borderRadius: named ? 10 : 8,
          background: colour,
          color: inkOn(colour),
          fontSize: 23,
          fontWeight: 700,
        },
        named ? tier.label.trim() : "",
      );
    }),
  );
};

function linkCard(card: ShareList, pictures: Pictures): Node {
  const locale = card.locale ?? AS_WRITTEN;
  const words = wordsFor(locale);
  const plan = linkPlan(card, pictures);
  const section = card.section === undefined ? categoryLabel(card.category) : card.section;
  // No count of rankings: the card is kept until the list changes, and a
  // count drawn on its first day said "0 rankings" for good.
  const rest = [say(locale, words.cards, card.itemCount), section]
    .filter((part) => part !== null)
    .join(" · ");
  const line = bylineOf(words.by, card.authorName.trim() || words.someone, ` · ${rest}`);
  const rows = Array.from({ length: plan.rows }, (_, row) =>
    plan.shown.slice(row * plan.columns, (row + 1) * plan.columns),
  );
  return el("div", NIGHT_CARD, [
    el(
      "div",
      {
        fontSize: plan.title.size,
        fontWeight: 800,
        lineHeight: TITLE_LINE,
        // Said outright: an Arabic font's own line is higher and pushed the rest down.
        height: plan.title.height,
        lineClamp: plan.title.lines,
        ...authored(plan.text),
      },
      plan.text,
    ),
    lineIn(
      locale,
      { marginTop: COUNT_LINE.above, height: COUNT_LINE.height, fontSize: 24, color: NIGHT_DIM },
      card.editorial === true
        ? [rest]
        : [
            ...(line.before === "" ? [] : [line.before]),
            el(
              "div",
              {
                flexShrink: 1,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
                fontWeight: 700,
                color: NIGHT_INK,
                ...authored(line.name),
              },
              line.name,
            ),
            line.after,
          ],
    ),
    el(
      "div",
      {
        display: "flex",
        flexDirection: "column",
        justifyContent: "center",
        gap: GRID_GAP,
        marginTop: COUNT_LINE.below,
        height: plan.height,
      },
      rows.map((row, at) =>
        el(
          "div",
          { display: "flex", gap: GRID_GAP },
          row.map((item, column) =>
            linkTile(
              item,
              pictures,
              plan.tile,
              at * plan.columns + column === plan.columns * plan.rows - 1 ? plan.more : 0,
              locale,
            ),
          ),
        ),
      ),
    ),
    el(
      "div",
      {
        display: "flex",
        justifyContent: "space-between",
        alignItems: "center",
        marginTop: "auto",
      },
      [
        el("div", { display: "flex", alignItems: "center", gap: 20 }, [
          lineIn(
            locale,
            {
              alignItems: "center",
              flexShrink: 0,
              height: 46,
              padding: "0 22px",
              borderRadius: 23,
              background: PILL,
              color: PILL_INK,
              fontSize: 23,
              fontWeight: 500,
            },
            [askText(card.tiers, locale)],
          ),
          tierChips(card.tiers),
        ]),
        address(),
      ],
    ),
  ]);
}

function rankingCard(card: ShareRanking, pictures: Pictures): Node {
  const locale = card.locale ?? AS_WRITTEN;
  const words = wordsFor(locale);
  const author = card.authorName.trim() || words.someone;
  const placed = card.rows.reduce((sum, row) => sum + row.length, 0);
  const head = say(locale, words.rankedHead, card.items.length, { placed });
  const whose = around(words.listOf);
  const line: Byline =
    card.editorial === true
      ? { before: head, name: null, after: "" }
      : { before: `${head} · ${whose.before}`, name: author, after: whose.after };
  const { width, height } = largestTile(card);
  const rows = card.tiers.slice(0, SHARE_TIERS).map((tier, index) => {
    const row = card.rows[index] ?? [];
    const items = row
      .slice(0, ROW_TILES)
      .map((position) => card.items[position])
      .filter((item): item is ShareItem => item !== undefined);
    const more = row.length - items.length;
    return el("div", { display: "flex", alignItems: "center", gap: 8, height }, [
      band(tier, height),
      ...items.map((item) => tile(item, pictures, width, height)),
      ...(more > 0
        ? [
            el(
              "div",
              {
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                width,
                height,
                borderRadius: 6,
                background: POOL,
                color: INK_DIM,
                fontSize: Math.round((height * 14) / ROW_TILE.height),
              },
              `+${numberIn(locale, more)}`,
            ),
          ]
        : []),
    ]);
  });
  const hidden = card.tiers.length - SHARE_TIERS;
  return frame([
    heading(card, line),
    el("div", { display: "flex", flexDirection: "column", gap: ROW_GAP }, rows),
    el("div", { display: "flex", justifyContent: "space-between", alignItems: "center" }, [
      lineIn(
        locale,
        { fontSize: 16, color: INK_FAINT },
        hidden > 0 ? [say(locale, words.moreTiers, hidden)] : [""],
      ),
      brand(),
    ]),
  ]);
}

/** The card as a tree satori can draw, given the pictures that came. */
export function shareCardOf(card: ShareCard, pictures: Pictures): Node {
  if (card.kind === "ranking") return rankingCard(card, pictures);
  // A person's list shows its own ranking; a house list, or one that places
  // nothing, asks to rank it.
  const top = authorTop(card);
  return top === null ? linkCard(card, pictures) : authorCard(card, top, pictures);
}

/**
 * The look of the card. A copy is kept for good per version of a list, and a
 * chat keeps a picture by its address, so a change in the drawing has to
 * change both or nobody ever sees it. 4: the footer inside the card, every
 * script's letters, the author's name apart. 5: no count of rankings, and no
 * "Other" for a section approved after the first nine. 6: a newer section by
 * its own name, a house list's card in its reader's language, and a tier's
 * whole name on its band, smaller and between words, not its first three
 * letters. 7: a person's list as their own top row on the app's dark page.
 * The next look of every card is 12 (see [MARKED_LOOK], [LINK_LOOK] and [RANKING_LOOK]).
 */
export const SHARE_LOOK = 7;

/**
 * 8, only for a card whose drawing changed with it: Arabic and Hebrew from
 * whole fonts of their own, every mark at the height its font means
 * (fontMarks.ts), and a person's right-to-left words in their order. That is
 * a card in a right-to-left language, or one with a right-to-left letter or a
 * combining mark anywhere in its words. Every other card is the same picture
 * as at 7 and keeps its copy and its address.
 */
export const MARKED_LOOK = 8;

/**
 * 9, only for the card of a list nobody has placed, or a house list: its
 * pictures large on the dark page (25.12.2026). A person's own ranking and a
 * visitor's are the same pictures as before and keep their copies. 10 a few hours
 * later: its question in the site's own form of address.
 */
export const LINK_LOOK = 10;

/**
 * 11, only for a visitor's ranking: every card in it has its picture, and
 * fewer than five tiers are drawn larger (27.12.2026).
 */
export const RANKING_LOOK = 11;

/** A combining mark, but for the variation selectors an emoji carries: those drew as before. */
const MARK = /(?![︀-️])\p{M}/u;

/** The look a card is drawn and kept under. */
export function shareLookOf(card: ShareCard): number {
  if (card.kind === "ranking") return RANKING_LOOK;
  if (authorTop(card) === null) return LINK_LOOK;
  if (directionOf(card.locale ?? AS_WRITTEN) === "rtl") return MARKED_LOOK;
  const words = [
    card.title,
    card.authorName,
    ...card.tiers.flatMap((tier) => [tier.label, tier.caption ?? ""]),
    ...card.items.map((item) => item.title),
  ];
  return words.some((text) => RIGHT_TO_LEFT_LETTER.test(text) || MARK.test(text))
    ? MARKED_LOOK
    : SHARE_LOOK;
}

/** Where a chat fetches the picture from; versioned, so a republish (?v=its updatedAt) gets a new one. */
export const shareImageUrl = (
  host: string,
  kind: "l" | "r",
  id: string,
  version: number | string,
  locale: string = AS_WRITTEN,
  look: number = SHARE_LOOK,
): string =>
  `https://${host}/og/${kind}/${encodeURIComponent(id)}.png?v=${version}.${look}` +
  (locale === AS_WRITTEN ? "" : `&hl=${encodeURIComponent(locale)}`);

/** The one copy kept per version of a list or ranking, and per look of the card. */
export const shareImagePath = (
  kind: "l" | "r",
  id: string,
  version: number | string,
  look: number = SHARE_LOOK,
): string => `${shareImageFolder(kind, id)}${version}.${look}.png`;

/** Where every copy of one list's or ranking's card lives. The slash keeps `abc` out of `abcd`. */
export const shareImageFolder = (kind: "l" | "r", id: string): string => `share/${kind}/${id}/`;

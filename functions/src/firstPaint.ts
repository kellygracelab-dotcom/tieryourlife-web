/**
 * A published list's first screen in the page itself (audit WB27: SEO 2): its
 * title as the page's heading and its first cards, drawn with the site's own
 * classes, so the stylesheets the page already names lay them out where the
 * app draws them. A reader sees the list before the scripts have come, and a
 * reader without scripts, or a crawler, reads it at all.
 *
 * It stands inside #root: the app's first render replaces it whole (React's
 * createRoot empties its container), so nothing is ever there twice. Only
 * what the list itself says is written here: the words of the site's own
 * interface come with the app in the reader's language, and where they will
 * stand, an unseen line of the same class keeps their room, so the board
 * does not move down when they arrive.
 */

import { fromIgdb, igdbCreditPaint } from "./igdbCredit";
import { escapeHtml } from "./og";
import { saidIn } from "./previewWords";
import {
  PICTURES_ORIGIN,
  isReadable,
  onPicturesSite,
  sizedFor,
  srcSetOnPicturesSite,
  storedPublicMedia,
  TILE_BOX,
} from "./publicMedia";

/** How many of a list's first cards its page asks for with the page itself. */
export const PRELOADED_CARDS = 16;

/*
 * The tile's width as the page measures it (coverSizes.ts) before its picture
 * is there: 52 on a phone's tray and a laptop's board, 64 on a desktop's (88
 * where the tray stands beside it; either takes the 200 copy on a plain or a
 * twice-as-sharp screen). The browser picks the same copy for the preload as
 * for the tile, so it asks once.
 */
export const PRELOAD_SIZES = "(max-width: 1199px) 52px, 64px";

/**
 * Cards drawn in the page: two screens of a phone, a screen of a desktop's
 * board. The app draws the rest; the list's data is in the page anyway.
 */
export const FIRST_PAINT_CARDS = 60;

/** The mark a test or a script finds the first paint by. */
export const FIRST_PAINT_MARK = "data-first-paint";

/*
 * src/lib/tierColour.ts, word for word: a band's colours as the board draws
 * them, so the first paint's bands are the app's.
 */
const OLD_B_LIGHT = "#A98B1F";
const B_LIGHT = "#B88A00";
const ON_BAND = "#FFFFFF";
const DARK_LETTER = "#121318";
const SMALL_TEXT_FROM = 4.5;

export const shownLight = (hex: string): string =>
  hex.trim().toLowerCase() === OLD_B_LIGHT.toLowerCase() ? B_LIGHT : hex;

function luminanceOf(hex: string): number | null {
  const digits = /^#?([0-9a-f]{6})$/i.exec(hex.trim())?.[1];
  if (digits === undefined) return null;
  const [r = 0, g = 0, b = 0] = [0, 2, 4].map((at) => {
    const c = parseInt(digits.slice(at, at + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(foreground: string, background: string): number {
  const a = luminanceOf(foreground);
  const b = luminanceOf(background);
  if (a === null || b === null) return 1;
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

export function smallTextOn(band: string, letter: string): string {
  const now = contrastRatio(letter, band);
  if (now >= SMALL_TEXT_FROM) return letter;
  const other = (luminanceOf(letter) ?? 0) >= 0.5 ? DARK_LETTER : ON_BAND;
  return contrastRatio(other, band) > now ? other : letter;
}

/** A colour that can go into a style attribute: "#RRGGBB" or "#RGB", nothing else. */
const COLOUR = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
const colour = (value: unknown, fallback: string): string =>
  typeof value === "string" && COLOUR.test(value.trim()) ? value.trim() : fallback;

const text = (value: unknown): string => (typeof value === "string" ? value : "");

interface ShownTier {
  label: string;
  caption: string;
  colorLight: string;
  colorDark: string;
}

interface ShownCard {
  title: string;
  imageUrl: string | null;
}

/** The list as the first paint reads it: what listPayload gives the page, and its words. */
export interface FirstPaintList {
  title: string;
  authorName: string;
  anonymous: boolean;
  authorNameMissing?: boolean;
  tiers: readonly unknown[];
  items: readonly unknown[];
  basedOn: unknown;
  listSource?: unknown;
}

export interface FirstPaintWords {
  /** The list's title in the reader's language, a house list's; any other as written. */
  title: (title: string) => string;
  /** A tier's or a card's words, likewise. */
  word: (text: string) => string;
  /** The author's language where these are the author's words under a page in another. */
  language?: string;
}

/** The words' language and direction, as an element's attributes (previewWords.ts saidIn). */
const said = (language: string | undefined, text: string): string => {
  const { lang, dir } = saidIn(language, text);
  return `${lang === undefined ? "" : ` lang="${attr(lang)}"`} dir="${dir}"`;
};
/** The same on a <bdi>, whose direction is its own words' already. */
const saidApart = (language: string | undefined, text: string): string =>
  language === undefined ? "" : said(language, text);

const tierOf = (raw: unknown, word: (text: string) => string): ShownTier => {
  const tier = (raw ?? {}) as Record<string, unknown>;
  return {
    label: word(text(tier.label)),
    caption: word(text(tier.caption)),
    colorLight: colour(tier.colorLight, "#5D5C66"),
    colorDark: colour(tier.colorDark, ""),
  };
};

const cardOf = (raw: unknown, word: (text: string) => string): ShownCard => {
  const item = (raw ?? {}) as Record<string, unknown>;
  const url = item.imageUrl;
  return {
    title: word(text(item.title)),
    imageUrl: typeof url === "string" && url.startsWith("https://") ? url : null,
  };
};

/** src/features/tierboard/arrange.ts: the author's rows, and the cards left unplaced. */
function arranged(items: readonly unknown[], tierCount: number) {
  const rows: number[][] = Array.from({ length: tierCount }, () => []);
  const pool: number[] = [];
  items.forEach((raw, position) => {
    const index = ((raw ?? {}) as { tierIndex?: unknown }).tierIndex;
    const row = Number.isInteger(index) ? rows[index as number] : undefined;
    if (row === undefined) pool.push(position);
    else row.push(position);
  });
  return { rows, pool };
}

/** The cards' positions as a new reader's board shows them: the author's rows, then the rest. */
export function boardOrder(items: readonly unknown[], tierCount: number): number[] {
  const { rows, pool } = arranged(items, tierCount);
  return [...rows.flat(), ...pool];
}

const attr = (value: string): string => escapeHtml(value);

/** A band's colours, as RankingBoard's tier style says them. */
function bandStyle(tier: ShownTier): string {
  const light = shownLight(tier.colorLight);
  const parts = [`--band-light: ${light}`];
  if (tier.colorDark !== "") parts.push(`--band-dark: ${tier.colorDark}`);
  if (tier.caption.trim() !== "") {
    parts.push(`--words-light: ${smallTextOn(light, ON_BAND)}`);
    parts.push(`--words-dark: ${smallTextOn(tier.colorDark || light, DARK_LETTER)}`);
  }
  return parts.join("; ");
}

/**
 * A card's picture, asked by the address the board's tile asks it by: a
 * published copy by the preload's srcset and sizes (the browser takes the
 * copy it already has), any other as the tile sizes it.
 */
function picture(url: string, eager: boolean, origin: string): string {
  const stored = storedPublicMedia(url);
  const sized = sizedFor(url, TILE_BOX);
  const published = stored !== null && stored.startsWith("published/");
  const src = onPicturesSite(sized.src, origin);
  const srcSet = sized.srcSet === undefined ? null : srcSetOnPicturesSite(sized.srcSet, origin);
  const sizes = published ? PRELOAD_SIZES : (sized.sizes ?? null);
  return [
    `<img alt=""${isReadable(src) ? ` crossorigin="anonymous"` : ""} src="${attr(src)}"`,
    srcSet === null ? "" : ` srcset="${attr(srcSet)}"`,
    sizes === null ? "" : ` sizes="${attr(sizes)}"`,
    eager ? "" : ` loading="lazy"`,
    ` decoding="async" draggable="false" />`,
  ].join("");
}

function tile(card: ShownCard, eager: boolean, origin: string, language?: string): string {
  const name = escapeHtml(card.title);
  const marks = said(language, card.title);
  if (card.imageUrl === null) {
    return `<li><span class="tile tile--name"><span class="tile__name"${marks}>${name}</span></span></li>`;
  }
  return (
    `<li><span class="tile"><span class="focused-picture">${picture(card.imageUrl, eager, origin)}</span>` +
    `<span class="tile__caption"${marks}>${name}</span></span></li>`
  );
}

/** An unseen line of a class the app fills, holding its room until the app's words come. */
export const held = (tag: string, className: string, inner = "&nbsp;"): string =>
  `<${tag} class="${className}" aria-hidden="true" style="visibility: hidden">${inner}</${tag}>`;

/** The site's bar as a guest's page has it: the name, and the room of what the app draws in it. */
const topBar = (home = "/"): string =>
  `<header class="top top--guest"><a class="brand" href="${home}">` +
  `<img class="brand__mark" alt="" width="26" height="26" src="/mark.png" />` +
  `<span class="brand__name">TierYourLife</span></a>` +
  held("div", "top__search", "&nbsp;") +
  held(
    "div",
    "top__actions",
    `<span class="btn btn--tonal top__make"><span class="top__make-text">New list</span></span>` +
      `<span class="btn btn--text top__sign-in"><span>Sign in</span></span>`,
  ) +
  `</header>`;

/** Any other page's first paint for inside #root: the bar, its name leading [home], and [main] as the app's page has it. */
export const pageFirstPaint = (kind: string, main: string, home?: string): string =>
  `<div class="shell" ${FIRST_PAINT_MARK}="${kind}">${topBar(home)}<main id="main" class="shell__main">${main}</main></div>`;

/**
 * The page's first screen, for inside #root: the site's bar, the list's head
 * with its title, the author's rows and the cards left over, at most
 * [FIRST_PAINT_CARDS] cards in all, the first [PRELOADED_CARDS] asked at once.
 * [end] stands under the board (listEnd.ts), a house list's. IGDB's line is
 * under the last row where the list has its games.
 */
export function listFirstPaint(
  list: FirstPaintList,
  words: FirstPaintWords,
  editorial: boolean,
  origin: string = PICTURES_ORIGIN,
  end = "",
): string {
  const tiers = list.tiers.map((tier) => tierOf(tier, words.word));
  const cards = list.items.map((item) => cardOf(item, words.word));
  const { rows, pool } = arranged(list.items, tiers.length);
  const title = words.title(list.title);
  let room = FIRST_PAINT_CARDS;
  let drawn = 0;
  const take = (positions: readonly number[]): string => {
    const shown = positions.slice(0, Math.max(0, room));
    room -= shown.length;
    return shown
      .map((position) => tile(cards[position]!, drawn++ < PRELOADED_CARDS, origin, words.language))
      .join("");
  };

  // Tiers after the last card drawn are left to the app, as the cards are.
  const bands: string[] = [];
  for (const [at, tier] of tiers.entries()) {
    if (room <= 0) break;
    bands.push(
      `<div class="tier band" style="${attr(bandStyle(tier))}">` +
        `<div class="tier__band"><span class="tier__label"${said(words.language, tier.label)}>${escapeHtml(tier.label)}</span>` +
        (tier.caption.trim() === ""
          ? ""
          : `<bdi class="tier__caption"${saidApart(words.language, tier.caption)}>${escapeHtml(tier.caption)}</bdi>`) +
        `</div><ul class="tier__items" aria-label="${attr(tier.label)}">${take(rows[at] ?? [])}</ul></div>`,
    );
  }
  const left = room > 0 ? take(pool) : "";

  // The head's lines as ListPage draws them for a visitor; their words are the app's.
  // Unseen, in English: as wide as the app's words, near enough, so the title wraps where the app's does.
  // Before the first move the author's filled board has Start from scratch where Undo stands (Codex 4).
  const authorsRows = rows.some((row) => row.length > 0);
  const countRow = `<p class="ranking__progress">${list.items.length - pool.length} of ${list.items.length} placed</p><div class="ranking__actions">${
    authorsRows
      ? `<span class="btn btn--text ranking__stand-in"><span>Start from scratch</span></span>`
      : `<span class="btn btn--text"><span class="ms btn__icon"></span><span>Undo</span></span>`
  }</div>`;
  const named = !editorial;
  const credit =
    list.basedOn !== null && typeof list.basedOn === "object"
      ? held("p", "list-head__based-on")
      : "";
  const source = list.listSource !== undefined ? held("p", "list-head__based-on") : "";
  const head =
    `<header class="list-head list-head--visitor"><div class="list-head__text">` +
    `<h1 class="list-head__title"><bdi${saidApart(words.language, title)}>${escapeHtml(title)}</bdi></h1>` +
    held(
      "p",
      editorial
        ? "list-head__meta list-head__count list-head__count--alone"
        : "list-head__meta list-head__count",
    ) +
    (named
      ? held(
          "div",
          "list-head__lines",
          `<div class="byline"><span class="byline__name">&nbsp;</span><span class="btn follow follow--chip"><span class="follow__label">&nbsp;</span></span></div>`,
        )
      : "") +
    credit +
    source +
    `</div>` +
    held(
      "span",
      "list-head__tools",
      `<span class="btn play-button"><span class="ms btn__icon play-button__icon"></span><span class="play-button__word">Play</span></span>` +
        `<span class="btn btn--tonal list-head__save"><span class="ms btn__icon"></span><span><span class="save-label"><span class="save-label__words">Save a copy</span><span class="save-label__words save-label__room">Save my version</span></span></span></span>` +
        `<span class="btn btn--outlined list-head__share"><span class="ms"></span></span>` +
        `<span class="menu"><span class="menu__button"><span class="ms"></span></span></span>`,
    ) +
    // How to start, in the row the version tabs take after the first move (ListPage, Codex 4).
    (authorsRows
      ? `<div class="version-tabs version-tabs--start">${held("p", "list-head__start")}</div>`
      : "") +
    // The board's count row, which a wide window shows in the head (index.css keeps one of the two).
    `<span class="list-head__bar">${held("div", "ranking__bar ranking__bar--head", countRow)}</span></header>`;

  const side =
    `<div class="ranking__side">${held("div", "ranking__bar", countRow)}` +
    (left === ""
      ? ""
      : `<div class="pool pool--single">` +
        held(
          "div",
          "pool__head",
          `<div class="pool__lead"><h2 class="pool__title">&nbsp;</h2></div>`,
        ) +
        `<ul class="pool__items">${left}</ul></div>`) +
    `</div>`;

  return (
    `<div class="shell" ${FIRST_PAINT_MARK}="list">` +
    topBar() +
    // The dock under the board, as a laptop's window has it unless chosen otherwise (dock.ts).
    `<main id="main" class="shell__main"><article class="list-page board-frame list-page--under">${head}` +
    `<section class="ranking ranking--under"><div class="ranking__main"><div class="board">${bands.join("")}${igdbCreditPaint(list.items.some(fromIgdb))}</div></div>${side}</section>${end}` +
    `</article></main></div>`
  );
}

/** The shell's empty #root, as index.html has it. */
const EMPTY_ROOT = '<div id="root"></div>';

/**
 * The shell with [markup] inside #root, for the app to replace; the shell as
 * it was when its #root is not the empty one this expects.
 */
export function withFirstPaint(shell: string, markup: string): string {
  const at = shell.indexOf(EMPTY_ROOT);
  if (at < 0 || markup === "") return shell;
  return (
    shell.slice(0, at) + `<div id="root">${markup}</div>` + shell.slice(at + EMPTY_ROOT.length)
  );
}

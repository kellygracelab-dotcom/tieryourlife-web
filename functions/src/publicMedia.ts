// Only folders the production Storage rules already allow anybody to read.
const KINDS = ["published", "avatars", "sections", "topics"];
const ID = /^[A-Za-z0-9_-]{1,128}$/;
// Republished pictures can carry a publication UUID after the original picture ID.
const PICTURE = /^[A-Za-z0-9_-]+$/;
/*
 * A published list's card picture at a tile's width: /img/{200|400|800|1200}/published/{id}/{picture}.
 * A 600 × 900 copy shown at 64 × 96 made a list of 177 cards 28 MB, its tiles
 * grey for 10-17 s (Designer, 25.11). A page takes the smallest copy that
 * covers what it draws on that screen: 200 a tile on a plain screen, 400 a
 * tile on a sharp one, 800 Play's duel and a picture's own window, which
 * took the whole original before and still do past it (Danylo, 28.11:
 * beautiful on any device, not blurry). 1200 for the duel and a picture's
 * window on a sharp phone, which took an original of up to a megabyte
 * (Danylo, 29.11: quality first, loading as fast as can be).
 */
export const CARD_WIDTHS: readonly number[] = [200, 400, 800, 1200];

/**
 * The original's width in a card's srcset, past the largest copy: a browser
 * that needs more than 1200 pixels takes the original, as large as it is.
 */
export const ORIGINAL_WIDTH = 2000;

/**
 * Published pictures' copies by a new address, after the Proxy drew them
 * again larger in the same files (Backend #215, 28.11; v3 after #217 fitted
 * Open Library and Commons copies to 1200 px, same day): a browser keeps a
 * copy a year (/img is immutable), and the new address is a new one to it.
 * /img reads no parameters, so any copy answers it.
 */
export const PICTURES_VERSION = "?v=3";

/** A published picture's copy at a width, or its original, by the site's address. */
export const publishedAt = (stored: string, width: number | "original"): string =>
  `/img/${width}/${stored}${PICTURES_VERSION}`;

/**
 * A published picture's srcset: every copy and the original. The page's
 * tiles and the list page's preloads (pages.ts) say it in the same words,
 * so a browser takes the preloaded copy for the tile and asks once.
 */
export const publishedSrcSet = (stored: string): string =>
  [
    ...CARD_WIDTHS.map((w) => `${publishedAt(stored, w)} ${w}w`),
    `${publishedAt(stored, "original")} ${ORIGINAL_WIDTH}w`,
  ].join(", ");

const PREFIX = "https://firebasestorage.googleapis.com/v0/b/tieryourlife.firebasestorage.app/o/";

export function publicMediaPath(kind: string, id: string, picture: string): string | null {
  const path = `${kind}/${id}/${picture}`;
  return path.length <= 1024 && KINDS.includes(kind) && ID.test(id) && PICTURE.test(picture)
    ? path
    : null;
}

/*
 * The site's own addresses for the same public bytes. Since 20.11.2026 the
 * backend names every picture on the wire as https://tieryourlife.com/img/original/…
 * (Proxy #179), and boards and apps keep the older hosts they were given.
 * Read as the bucket path, a tile or a card goes to its small copy
 * (/img/480, /img/200) instead of the original: missed, a new browser fetched
 * ~1.7 MB of section originals the CDN keeps a minute (Coordinator, 27.11).
 */
const SITE_ORIGINALS = [
  "https://tieryourlife.com/img/original/",
  "https://www.tieryourlife.com/img/original/",
  "https://tieryourlife.web.app/img/original/",
  "https://tieryourlife.firebaseapp.com/img/original/",
];

/**
 * Decode only our bucket's public media addresses: Storage's own, and the
 * site's /img/original/ on its hosts. Never interpret an arbitrary URL as a bucket read.
 */
export function storedPublicMedia(url: string): string | null {
  const site = SITE_ORIGINALS.find((prefix) => url.startsWith(prefix));
  if (site !== undefined) {
    const parts = url.slice(site.length).split(/[?#]/)[0]!.split("/");
    return parts.length === 3 ? publicMediaPath(parts[0]!, parts[1]!, parts[2]!) : null;
  }
  if (!url.startsWith(PREFIX)) return null;
  const query = url.indexOf("?", PREFIX.length);
  if (query < 0 || new URLSearchParams(url.slice(query + 1)).get("alt") !== "media") return null;
  const parts = url.slice(PREFIX.length, query).split(/%2f/i);
  return parts.length === 3 ? publicMediaPath(parts[0]!, parts[1]!, parts[2]!) : null;
}

/**
 * The site's pictures are asked from their own Hosting site, which nothing but
 * its rewrite to the same function is released to: every release of the site
 * emptied the CDN, /img with it, and the first reader after one waited 5.8-7.1 s
 * for a big list's copies (QA N1, 29.11). Warming from the function's region
 * did not reach a reader's edge (live, 29.11: Frankfurt still missed them).
 * Only on the site's own host: anywhere else (a test's page, the emulators)
 * pictures are asked where the page is.
 */
export const PICTURES_SITE = "https://tieryourlife-img.web.app";
const SITE_HOSTS = ["tieryourlife.com", "www.tieryourlife.com"];

function picturesOriginHere(): string {
  const page = (globalThis as { location?: { hostname?: string } }).location;
  if (page !== undefined) return SITE_HOSTS.includes(page.hostname ?? "") ? PICTURES_SITE : "";
  // The Web function in production names it in the pages it draws (pages.ts).
  const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process
    ?.env;
  return env?.GCLOUD_PROJECT === "tieryourlife" && env.FUNCTIONS_EMULATOR !== "true"
    ? PICTURES_SITE
    : "";
}

/** Where this page or function asks for the site's pictures: PICTURES_SITE, or "" for its own host. */
export const PICTURES_ORIGIN = picturesOriginHere();

const SITE_PICTURES = [
  "/img/",
  "https://tieryourlife.com/img/",
  "https://www.tieryourlife.com/img/",
];

const TMDB_SITE = "https://image.tmdb.org/t/p/";
const IGDB_SITE = "https://images.igdb.com/";

/**
 * TMDB lets a page read a poster only when asked with its origin, does not say
 * so (no Vary), and has it kept a year: a browser that once took a poster
 * plainly, as the site showed them until 01.01.2027, answers the page that
 * asks to read it with the copy that may not be read, and nothing is shown
 * (Coordinator, 01.01.2027). Asked readable, a poster has an address of its
 * own; TMDB's CDN keeps both as one.
 */
const readablePoster = (url: string): string =>
  url.startsWith(TMDB_SITE) && !url.includes("?") ? `${url}?cors=1` : url;

/**
 * An address, or a srcset, as it is asked for plainly: a poster's readable
 * address is never asked for so, or the copy kept under it for a year would
 * be one that may not be read.
 */
export const plainAddress = (addresses: string): string =>
  addresses.replace(/(https:\/\/image\.tmdb\.org\/t\/p\/[^\s,?]+)\?cors=1(?=[\s,]|$)/g, "$1");

/**
 * The address a page asks for a picture by, the same wherever it is asked
 * from: one the site serves at the pictures' own site, a poster of TMDB's at
 * its readable address, any other as it is.
 */
export function onPicturesSite(url: string, origin = PICTURES_ORIGIN): string {
  if (origin === "") return readablePoster(url);
  const prefix = SITE_PICTURES.find((one) => url.startsWith(one));
  return prefix === undefined ? readablePoster(url) : `${origin}/img/${url.slice(prefix.length)}`;
}

/**
 * Whether a picture is asked for so that a canvas may read it (crossorigin),
 * by the address of onPicturesSite: where its site is known to allow it.
 * What Share draws is then the very copy on the screen. Shown plainly, Safari
 * asked for all of them a second time (267 covers, 2.5 MB; Danylo,
 * 01.01.2027: nothing is downloaded again). The site's own have been sent with
 * that leave since they have their own site (#311); IGDB's answers say they
 * differ by origin, so a plain copy is not taken for a readable one.
 */
export const isReadable = (src: string): boolean =>
  ["/img/", `${PICTURES_SITE}/img/`, TMDB_SITE, IGDB_SITE].some((site) => src.startsWith(site));

/** Every address of a srcset at the pictures' own site. */
export function srcSetOnPicturesSite(srcSet: string, origin = PICTURES_ORIGIN): string {
  return srcSet
    .split(", ")
    .map((offer) => {
      const at = offer.lastIndexOf(" ");
      return at < 0
        ? onPicturesSite(offer, origin)
        : onPicturesSite(offer.slice(0, at), origin) + offer.slice(at);
    })
    .join(", ");
}

/** Change only the address used to display bytes; board records keep their original URLs. */
export function mediaSrc(url: string): string {
  const path = storedPublicMedia(url);
  return onPicturesSite(path === null ? url : `/img/original/${path}`);
}

/** TMDB serves each poster at fixed widths, named in its address. */
export const TMDB = /^(https:\/\/image\.tmdb\.org\/t\/p\/)w\d+(\/.+)$/;
/** The widths TMDB keeps a poster at, short of the original. */
export const TMDB_WIDTHS = [92, 154, 185, 342, 500, 780] as const;
const TMDB_LARGEST = 780;
/** Wikimedia Commons draws a file at any width asked for. */
const COMMONS = /^(https:\/\/commons\.wikimedia\.org\/wiki\/Special:FilePath\/[^?]+)\?width=\d+$/;

export interface Sized {
  src: string;
  srcSet?: string;
  /** The width the browser picks a copy from `srcSet` for, as `sizes` says it. */
  sizes?: string;
}

/**
 * The largest box a picture is drawn in, in CSS pixels: a width, or a width and
 * a height. A picture covers its box, so a wide picture in a tall tile is as
 * high as the tile and wider than it: its longer side is what has to be sharp.
 */
export type Box = number | { width: number; height: number };

/**
 * A board's tile at its largest (ranking.css: 88 × 124 on a wide window; 64 × 90,
 * 52 × 74 and 44 × 64 elsewhere). Its pictures are picked for this box, and the
 * browser scales the choice by the screen's density.
 */
export const TILE_BOX = { width: 88, height: 124 };

export const longerSide = (box: Box): number =>
  typeof box === "number" ? box : Math.max(box.width, box.height);

/**
 * A card's picture at the size it is drawn: a 64-pixel tile does not need the
 * 500-pixel poster the card keeps for the share image, and a sharp screen
 * needs twice or three times the tile (Danylo, 28.11: beautiful on any
 * device, not blurry). A published picture is offered at every copy with
 * `sizes` at its box's longer side, so the browser takes the smallest copy
 * that covers it on that screen, as the phone app does (SmallCardCopies);
 * the stored address as it is for any other source.
 */
export function sizedFor(url: string, box: Box): Sized {
  const longer = longerSide(box);
  const tmdb = TMDB.exec(url);
  if (tmdb !== null) {
    // The smallest of TMDB's widths that covers the box on that screen.
    const at = (density: number) => {
      const w = TMDB_WIDTHS.find((one) => one >= longer * density) ?? TMDB_LARGEST;
      return `${tmdb[1]}w${w}${tmdb[2]}`;
    };
    return { src: at(1), srcSet: `${at(1)} 1x, ${at(2)} 2x, ${at(3)} 3x` };
  }
  const commons = COMMONS.exec(url);
  if (commons !== null) {
    const at = (w: number) => `${commons[1]}?width=${w}`;
    return {
      src: at(longer * 2),
      srcSet: `${at(longer * 2)} 1x, ${at(longer * 3)} 2x, ${at(longer * 4)} 3x`,
    };
  }
  // A published list's picture in the site's bucket: its copies and its original.
  const stored = storedPublicMedia(url);
  if (stored !== null && stored.startsWith("published/")) {
    const copy = CARD_WIDTHS.find((w) => w >= longer * 2);
    return {
      // For a browser that reads no srcset: twice the box, as before.
      src: publishedAt(stored, copy ?? "original"),
      srcSet: publishedSrcSet(stored),
      sizes: `${Math.ceil(longer)}px`,
    };
  }
  return { src: mediaSrc(url) };
}

/**
 * A published list's cover collage as one small picture (cover-collage BRIEF,
 * 23.11.2026): /img/collage/{listId}.webp. The feed drew up to six pictures
 * for every list without a cover of its own, each its own request; the
 * shared Proxy now names this address in the list's summary (`collageUrl`),
 * and the card loads one picture instead. Drawn once per set of pictures and
 * kept in the bucket beside the link cards, so a page of them comes from
 * there, not drawn again for every visitor (Danylo, 23.11: covers came
 * slower). The address carries the list's version, so a browser keeps it for
 * good and the CDN for a minute, as a published list's own pictures.
 */

import { createHash } from "node:crypto";
import type { Firestore } from "firebase-admin/firestore";
import type { Response } from "express";
import { limiter } from "./limit";
import { PUBLISHED_KEPT, PUBLISHED_ORIGINAL, rasterType } from "./pictures";

export const COLLAGE_WIDTH = 480;
export const COLLAGE_HEIGHT = 300;
/**
 * The collage at once or twice that size: /img/collage/{id}.webp?s=2 is
 * 960×600, for a cover on a sharp screen, where 480×300 was soft (Designer's
 * measure, 28.11: 87-91% of the pixels a DPR 2 screen draws).
 */
export type CollageScale = 1 | 2;
export const collageScaleOf = (raw: unknown): CollageScale => (raw === "2" ? 2 : 1);
/** The site's mosaic leaves 2px between its pictures (src/ui/ListArt.css, .art--mosaic). */
export const COLLAGE_GAP = 2;
/** The most pictures the mosaic shows, and the fewest that make a collage. */
export const COLLAGE_MAX = 6;
export const COLLAGE_MIN = 2;
/** Pictures tried in all: the mosaic fills a place a broken one leaves with the next. */
const COLLAGE_TRIES = 12;
const QUALITY = 80;
/** The drawing's own version: a change to how a collage is drawn makes every kept one new. */
export const COLLAGE_LOOK = 1;
/** Collages drawn at once in one instance; the others wait, the kept ones go out meanwhile. */
const DRAWING_AT_ONCE = 3;
/**
 * A picture bigger than this many pixels is not decoded: one at a time and
 * cut down on loading, but a PNG cannot be, and the function has 512 MiB.
 * A 48-megapixel phone photo still fits.
 */
export const COLLAGE_PIXEL_LIMIT = 50_000_000;

const PUBLISHED = "publishedLists";
const LIST_ID = /^[A-Za-z0-9_-]{8,64}$/;
const NOT_FOUND = "no-store";

/** A rectangle in the collage, in whole pixels. */
export interface Cell {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Pictures per row, as the mosaic lays out each count: five is three over two. */
const ROWS: Readonly<Record<number, readonly number[]>> = {
  2: [2],
  3: [3],
  4: [2, 2],
  5: [3, 2],
  6: [3, 3],
};

/**
 * Where each picture goes for [count] pictures, in drawing order: the
 * site's mosaic in the 480×300 frame, rows of equal height, the cells of a
 * row of equal width, 2px apart. Edges are rounded, so a gap may come out
 * a pixel wider or narrower, as a browser rounds a grid of thirds.
 */
export function collageCells(count: number, scale: CollageScale = 1): Cell[] {
  const rows = ROWS[Math.min(Math.max(count, COLLAGE_MIN), COLLAGE_MAX)] ?? [];
  const gap = COLLAGE_GAP * scale;
  const rowHeight = (COLLAGE_HEIGHT * scale - (rows.length - 1) * gap) / rows.length;
  return rows.flatMap((perRow, row) => {
    const width = (COLLAGE_WIDTH * scale - (perRow - 1) * gap) / perRow;
    const top = Math.round(row * (rowHeight + gap));
    const bottom = Math.round(row * (rowHeight + gap) + rowHeight);
    return Array.from({ length: perRow }, (_, at) => {
      const left = Math.round(at * (width + gap));
      const right = Math.round(at * (width + gap) + width);
      return { left, top, width: right - left, height: bottom - top };
    });
  });
}

/** Where a picture is looked at (CONTRACT, Cover focus): a point as fractions, and a zoom 1–4. */
export interface Focus {
  x: number;
  y: number;
  zoom: number;
}

/** A focus as stored, read with care, as the site's focusOf: anything out of range is none. */
export function focusOf(raw: unknown): Focus | null {
  if (raw === null || typeof raw !== "object") return null;
  const { x, y, zoom } = raw as Record<string, unknown>;
  const fraction = (value: unknown): value is number =>
    typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1;
  if (!fraction(x) || !fraction(y)) return null;
  if (typeof zoom !== "number" || !Number.isFinite(zoom) || zoom < 1 || zoom > 4) return null;
  return { x, y, zoom };
}

/** A picture taller than wide by more than this shows high without a focus (cover focus SPEC). */
const TALL_RATIO = 1.2;
const TALL_DEFAULT: Focus = { x: 0.5, y: 0.35, zoom: 1 };
const CENTRE: Focus = { x: 0.5, y: 0.5, zoom: 1 };

const clamp = (value: number, low: number, high: number): number =>
  Math.min(high, Math.max(low, value));

/**
 * The part of a width×height picture a frame of [aspect] shows, in the
 * picture's own pixels: the cover focus SPEC's crop, as the site's frameOf
 * and the Proxy's cropOf (src/lib/coverCropVectors.json holds the cases).
 * Without a focus a tall picture shows its top part, any other its middle,
 * as the site's FocusedPicture draws it.
 */
export function cropOf(
  width: number,
  height: number,
  aspect: number,
  focus: Focus | null,
): { left: number; top: number; width: number; height: number } {
  const shown = focus ?? (height / width > TALL_RATIO ? TALL_DEFAULT : CENTRE);
  let cw: number;
  let ch: number;
  if (width / height > aspect) {
    ch = height;
    cw = height * aspect;
  } else {
    cw = width;
    ch = width / aspect;
  }
  cw /= shown.zoom;
  ch /= shown.zoom;
  return {
    left: clamp(shown.x * width - cw / 2, 0, width - cw),
    top: clamp(shown.y * height - ch / 2, 0, height - ch),
    width: cw,
    height: ch,
  };
}

/** What the collage needs of a published list, as the Proxy stores it. */
interface StoredList {
  underReview?: boolean;
  coverImageUrl?: unknown;
  previewImages?: unknown;
  items?: unknown;
  collageBytes?: unknown;
  collageVersion?: unknown;
  updatedAt?: { toMillis(): number };
}

/** One picture of the collage: its address and where it is cut. */
export interface CollagePicture {
  url: string;
  focus: Focus | null;
  bytes?: string;
}

/** Old lists keep the word "null" as their cover; only a web address is a picture. */
const webPicture = (value: unknown): string | null =>
  typeof value === "string" && value.startsWith("https://") ? value : null;

/**
 * The pictures a list's card shows as its collage, in order, each with its
 * focus: the list's previews that are web addresses, each cut where the
 * first card with that picture is (the Proxy's toSummary and
 * previewFocusOf, which the site's mosaic draws). Empty when the list has a
 * cover of its own or fewer than two previews: its card shows no collage.
 */
export function collagePictures(data: StoredList): CollagePicture[] {
  if (webPicture(data.coverImageUrl) !== null) return [];
  const previews = (Array.isArray(data.previewImages) ? data.previewImages : []).flatMap(
    (one: unknown) => {
      const url = webPicture(one);
      return url === null ? [] : [url];
    },
  );
  if (previews.length < COLLAGE_MIN) return [];
  return focusedPreviews(previews, data.items, data.collageBytes);
}

/** The first valid crop for each stored preview, shared by the renderer and the first screen. */
export function focusedPreviews(
  previews: readonly string[],
  items: unknown,
  collageBytes?: unknown,
): CollagePicture[] {
  const focusByPicture = new Map<string, Focus>();
  for (const raw of Array.isArray(items) ? items : []) {
    const card = raw as { imageUrl?: unknown; pictureFocus?: unknown } | null;
    if (card === null || typeof card !== "object" || typeof card.imageUrl !== "string") continue;
    if (focusByPicture.has(card.imageUrl) || !card.pictureFocus) continue;
    // The first card with the picture says where it is cut, as the Proxy reads it.
    const focus = focusOf(card.pictureFocus);
    if (focus !== null) focusByPicture.set(card.imageUrl, focus);
  }
  const hashes =
    collageBytes !== null && typeof collageBytes === "object" && !Array.isArray(collageBytes)
      ? (collageBytes as Record<string, unknown>)
      : {};
  return previews.map((url) => {
    const hash = hashes[url];
    return {
      url,
      focus: focusByPicture.get(url) ?? null,
      ...(typeof hash === "string" && /^[0-9a-f]{64}$/.test(hash) ? { bytes: hash } : {}),
    };
  });
}

/**
 * The catalogue's poster at a size a collage cell of up to 239×300 shows
 * sharply; twice that size takes the w500 it is stored at.
 */
export const collageSizeOf = (url: string, scale: CollageScale = 1): string =>
  scale === 1 ? url.replace("/t/p/w500/", "/t/p/w342/") : url;

/** Where drawn collages are kept: a cache, anything in it can be drawn again. */
export interface CollageShelf {
  /** A kept collage, or null when there is none (or it cannot be read). */
  read: (path: string) => Promise<Buffer | null>;
  /** Keeps a collage, then lets the list's older ones go. */
  keep: (path: string, folder: string, webp: Buffer, otherScale: string) => Promise<void>;
}

export interface CollageDeps {
  /** One picture's bytes, or null when it cannot be had: fetched safely, or read from the bucket. */
  load: (url: string, scale: CollageScale) => Promise<Buffer | null>;
  /** Drawn collages kept between visitors; none draws every time. */
  shelf?: CollageShelf;
}

/** Where every kept collage of one list lives, beside its link cards. The slash keeps `abc` out of `abcd`. */
export const collageFolder = (id: string): string => `share/c/${id}/`;

/**
 * Where the collage of these pictures is kept: named by the pictures, their
 * focus and the drawing, so any change to what the card shows is another
 * name, whatever the list's version says.
 */
export function collagePath(
  id: string,
  pictures: readonly CollagePicture[],
  scale: CollageScale = 1,
): string {
  return `${collageFolder(id)}${collageVersion(pictures, scale)}.webp`;
}

/** The unscaled digest is also the public URL version used by the proxy and its warmer. */
export function collageVersion(
  pictures: readonly CollagePicture[],
  scale: CollageScale = 1,
): string {
  // The plain size keeps the names its collages were kept under.
  const drawing =
    scale === 1 ? { look: COLLAGE_LOOK, pictures } : { look: COLLAGE_LOOK, pictures, scale };
  return createHash("sha256").update(JSON.stringify(drawing)).digest("hex").slice(0, 32);
}

/** During rollout an existing list keeps its exact numeric URL until the visible art changes. */
export function publicCollageVersion(
  pictures: readonly CollagePicture[],
  marker: unknown,
  updatedAt: number,
): string {
  if (marker === 1) return collageVersion(pictures);
  if (marker && typeof marker === "object") {
    const { digest, timestamp } = marker as Record<string, unknown>;
    if (
      typeof digest === "string" &&
      /^[0-9a-f]{32}$/.test(digest) &&
      typeof timestamp === "number" &&
      Number.isSafeInteger(timestamp) &&
      timestamp >= 0
    ) {
      const current = collageVersion(pictures);
      return current === digest ? String(timestamp) : current;
    }
  }
  return String(updatedAt);
}

type Sharp = typeof import("sharp");

const loadSharp = async (): Promise<Sharp> => (await import("sharp")).default;

/** A picture that loaded and that sharp can read, with its size as shown (EXIF turned). */
interface Piece {
  bytes: Buffer;
  focus: Focus | null;
  width: number;
  height: number;
}

const decoding = { autoOrient: true, limitInputPixels: COLLAGE_PIXEL_LIMIT } as const;

/** A loaded picture's size, or null when it is not a raster sharp will decode. */
async function pieceOf(
  sharp: Sharp,
  bytes: Buffer | null,
  focus: Focus | null,
): Promise<Piece | null> {
  if (bytes === null || rasterType(bytes) === null) return null;
  try {
    const meta = await sharp(bytes, decoding).metadata();
    const { width, height } = meta.autoOrient ?? meta;
    if (!width || !height || width * height > COLLAGE_PIXEL_LIMIT) return null;
    return { bytes, focus, width, height };
  } catch {
    return null;
  }
}

/**
 * The pictures that load, up to six, in their order: the first six asked
 * for together, and as many more as broken ones left room for, as the
 * mosaic fills their places with the pictures after them.
 */
async function loadPieces(
  sharp: Sharp,
  pictures: readonly CollagePicture[],
  deps: CollageDeps,
  missed: () => void,
  scale: CollageScale,
): Promise<Piece[]> {
  const pieces: Piece[] = [];
  let next = 0;
  while (pieces.length < COLLAGE_MAX && next < Math.min(pictures.length, COLLAGE_TRIES)) {
    const batch = pictures.slice(next, next + COLLAGE_MAX - pieces.length);
    next += batch.length;
    const loaded = await Promise.all(
      batch.map((picture) => deps.load(picture.url, scale).catch(() => null)),
    );
    for (const [at, bytes] of loaded.entries()) {
      const piece = await pieceOf(sharp, bytes, batch[at]?.focus ?? null);
      if (piece !== null) pieces.push(piece);
      else missed();
    }
  }
  return pieces.slice(0, COLLAGE_MAX);
}

/** One picture cut by its focus to fill [cell]: shrunk first, so sharp decodes it small. */
async function cut(sharp: Sharp, piece: Piece, cell: Cell): Promise<Buffer> {
  const crop = cropOf(piece.width, piece.height, cell.width / cell.height, piece.focus);
  const scale = cell.width / crop.width;
  const width = Math.max(cell.width, Math.round(piece.width * scale));
  const height = Math.max(cell.height, Math.round(piece.height * scale));
  return sharp(piece.bytes, decoding)
    .resize({ width, height, fit: "fill" })
    .extract({
      left: clamp(Math.round(crop.left * scale), 0, width - cell.width),
      top: clamp(Math.round(crop.top * scale), 0, height - cell.height),
      width: cell.width,
      height: cell.height,
    })
    .ensureAlpha()
    .png()
    .toBuffer();
}

/**
 * The collage as a 480×300 WebP, the gaps and any empty room transparent so
 * the tile's own background shows through; null when fewer than two of the
 * pictures can be drawn. A picture that fails to cut leaves, and the rest
 * are laid out again for their count, as the mosaic does.
 */
export async function drawCollage(
  pictures: readonly CollagePicture[],
  deps: CollageDeps,
  missed: () => void = () => undefined,
  scale: CollageScale = 1,
): Promise<Buffer | null> {
  const sharp = await loadSharp();
  let pieces = await loadPieces(sharp, pictures, deps, missed, scale);
  while (pieces.length >= COLLAGE_MIN) {
    const cells = collageCells(pieces.length, scale);
    const cuts: { input: Buffer; left: number; top: number }[] = [];
    let failed = -1;
    // One at a time: a few decoded pictures at once is all the memory this takes.
    for (const [at, piece] of pieces.entries()) {
      const cell = cells[at];
      if (cell === undefined) break;
      try {
        cuts.push({ input: await cut(sharp, piece, cell), left: cell.left, top: cell.top });
      } catch {
        failed = at;
        break;
      }
    }
    if (failed >= 0) {
      missed();
      pieces = pieces.filter((_, at) => at !== failed);
      continue;
    }
    return sharp({
      create: {
        width: COLLAGE_WIDTH * scale,
        height: COLLAGE_HEIGHT * scale,
        channels: 4,
        background: { r: 0, g: 0, b: 0, alpha: 0 },
      },
    })
      .composite(cuts)
      .webp({ quality: QUALITY })
      .toBuffer();
  }
  return null;
}

const drawing = limiter(DRAWING_AT_ONCE);

/**
 * The collage of these pictures: the kept one, or drawn and kept. One drawn
 * while a picture would not load still goes out but is not kept, so a
 * picture that failed for a moment is not left out for good.
 */
async function keptOrDrawn(
  id: string,
  pictures: readonly CollagePicture[],
  deps: CollageDeps,
  scale: CollageScale,
): Promise<{ webp: Buffer; whole: boolean } | null> {
  const path = collagePath(id, pictures, scale);
  const kept = await deps.shelf?.read(path).catch(() => null);
  if (kept) return { webp: kept, whole: true };
  let whole = true;
  const webp = await drawing(() =>
    drawCollage(
      pictures,
      deps,
      () => {
        whole = false;
      },
      scale,
    ),
  );
  if (webp !== null && whole && deps.shelf) {
    await deps.shelf
      .keep(path, collageFolder(id), webp, collagePath(id, pictures, scale === 1 ? 2 : 1))
      .catch((error: unknown) => console.warn("Collage not kept", error));
  }
  return webp === null ? null : { webp, whole };
}

const notFound = (response: Response): void => {
  // Not kept anywhere: a list back from review, or one given its pictures, draws at once.
  response.setHeader("Cache-Control", NOT_FOUND);
  response.status(404).json({ error: "No such picture", code: "NOT_FOUND" });
};

/**
 * Answers /img/collage/{listId}.webp, ?s=2 for twice its size; `name` is the last part. A list
 * missing or under review gets nothing, as its page and its link's picture
 * (pages.ts listPage, listShareImage); so does one whose card shows no
 * collage. The `v` in the address only tells versions apart.
 */
export async function sendCollage(
  response: Response,
  name: string,
  head: boolean,
  db: () => Firestore,
  deps: CollageDeps,
  scale: CollageScale = 1,
  kept: () => Promise<boolean> = async () => false,
  requestedVersion?: unknown,
): Promise<void> {
  const id = name.endsWith(".webp") ? name.slice(0, -".webp".length) : "";
  if (!LIST_ID.test(id)) return notFound(response);
  const doc = await db().collection(PUBLISHED).doc(id).get();
  const data = doc.exists ? (doc.data() as StoredList | undefined) : undefined;
  if (data === undefined || data.underReview === true) return notFound(response);
  const pictures = collagePictures(data);
  if (pictures.length < COLLAGE_MIN) return notFound(response);
  const drawn = await keptOrDrawn(id, pictures, deps, scale);
  if (drawn === null) return notFound(response);
  const { webp, whole } = drawn;
  response.setHeader("Content-Type", "image/webp");
  // Asked from the site by its pictures' own site (publicMedia.ts PICTURES_SITE).
  response.setHeader("Access-Control-Allow-Origin", "*");
  response.setHeader("Content-Length", String(webp.length));
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
  // A browser keeps a version for good; the CDN a week while a deletion purges it, a minute
  // otherwise, as a card's picture (pictures.ts). A minute had the home page's fifteen
  // collages drawn by the function for nearly every visitor: 7-9 s on a phone (28.11).
  // An older tab may still ask for a digest after the list changes. The URL
  // remains readable, but current pixels must not be cached under the old digest.
  const outdated =
    typeof requestedVersion === "string" &&
    /^(?:[0-9a-f]{32}|\d+)$/.test(requestedVersion) &&
    requestedVersion !==
      publicCollageVersion(pictures, data.collageVersion, data.updatedAt?.toMillis() ?? 0);
  response.setHeader(
    "Cache-Control",
    outdated || !whole ? "no-store" : (await kept()) ? PUBLISHED_KEPT : PUBLISHED_ORIGINAL,
  );
  response.status(200);
  if (head) response.end();
  else response.send(webp);
}

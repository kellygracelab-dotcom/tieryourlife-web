import {
  CARD_WIDTHS,
  mediaSrc,
  onPicturesSite,
  publishedAt,
  storedPublicMedia,
} from "../../../functions/src/publicMedia";
import { frameOf, shownFocus, type CoverFocus } from "../../lib/coverFocus";
import type { Size } from "../../lib/framing";
import { sizedFor, TILE_BOX } from "../../lib/pictureSize";
import { PICTURE_WAIT_MS } from "../../lib/pictureWait";
import { privatePicturePath } from "../../lib/privatePictureRef";
import { shownPrivatePicture } from "../../ui/MediaImage";

/*
 * The covers of the picture a ranking is shared as. Hundreds of them are
 * mostly in the browser already, as the board's tiles: each is taken by the
 * very address its tile came by, out of the browser's cache, and only what
 * has not been on the screen is asked from the network.
 */

/** A cover ready to be drawn. */
export interface Cover {
  image: CanvasImageSource;
  /** Its own size, to be framed by; null for one cut to its tile already, or that has none to say. */
  size: Size | null;
  /** It has been drawn: what it holds may go. */
  done: () => void;
}

/** A card's picture for a tile so large, framed as the card says; null when it cannot be had. */
export type LoadCover = (
  url: string,
  tile: Size,
  focus: CoverFocus | null | undefined,
) => Promise<Cover | null>;

/** The addresses the page's own pictures came by: the browser's pick for each `src` on it. */
export function shownCopies(doc: Document = document): ReadonlyMap<string, string> {
  const shown = new Map<string, string>();
  for (const image of doc.images) {
    if (image.src === "" || !image.complete || image.naturalWidth === 0) continue;
    shown.set(image.src, image.currentSrc || image.src);
  }
  return shown;
}

/** So many asked for at a time: past it a slow connection would keep the last ones past their wait. */
const AT_ONCE = 24;
/** All of them together: what has not come by then is drawn as its card's name. */
export const COVERS_WAIT_MS = 45_000;
/** How much a small copy may be stretched before a larger one is asked for. */
const STRETCH = 1.35;

/** Runs at most so many at once, the rest in the order they were asked. */
function gate(most: number) {
  let free = most;
  const waiting: (() => void)[] = [];
  return async <T>(run: () => Promise<T>): Promise<T> => {
    if (free === 0) await new Promise<void>((next) => waiting.push(next));
    else free -= 1;
    try {
      return await run();
    } finally {
      const next = waiting.shift();
      if (next === undefined) free += 1;
      else next();
    }
  };
}

export const fetchImage = (url: string, wait = PICTURE_WAIT_MS) =>
  new Promise<HTMLImageElement | null>((resolve) => {
    const image = new Image();
    const late = setTimeout(() => resolve(null), wait);
    image.crossOrigin = "anonymous";
    image.onload = () => {
      clearTimeout(late);
      resolve(image);
    };
    image.onerror = () => {
      clearTimeout(late);
      resolve(null);
    };
    image.src = url;
  });

const sizeOf = ({ naturalWidth: width, naturalHeight: height }: HTMLImageElement): Size | null =>
  width > 0 && height > 0 ? { width, height } : null;

/** How many times a picture is enlarged to fill a tile at a zoom. */
const stretchOf = (size: Size, tile: Size, zoom: number): number =>
  Math.max(tile.width / size.width, tile.height / size.height) * zoom;

/** The address a tile on the board asks for a card's picture by. */
const tileSrc = (url: string): string =>
  new URL(mediaSrc(sizedFor(url, TILE_BOX).src), document.baseURI).href;

async function privateImage(path: string): Promise<HTMLImageElement | null> {
  const shown = shownPrivatePicture(path);
  if (shown !== undefined) {
    const image = await fetchImage(shown);
    if (image !== null) return image;
  }
  const { privatePictureBytes } = await import("../../lib/privatePictureBytes");
  const bytes = await privatePictureBytes(path);
  if (!bytes) return null;
  const local = URL.createObjectURL(bytes);
  try {
    return await fetchImage(local);
  } finally {
    URL.revokeObjectURL(local);
  }
}

const wholeAddress = (url: string): string => new URL(mediaSrc(url), document.baseURI).href;

/** The smallest copy so many pixels wide, where the site keeps copies; the picture as it is stored otherwise. */
function copyAt(url: string, needed: number): string {
  const stored = storedPublicMedia(url);
  const width = CARD_WIDTHS.find((one) => one >= needed);
  return stored !== null && stored.startsWith("published/") && width !== undefined
    ? new URL(onPicturesSite(publishedAt(stored, width)), document.baseURI).href
    : wholeAddress(url);
}

/**
 * The picture itself. The copy the board shows serves unless the tile here is
 * so much larger that it would be soft: then the next one up is asked for,
 * and the board's stays for when that does not come.
 */
async function imageFor(
  url: string,
  tile: Size,
  zoom: number,
  shown: ReadonlyMap<string, string>,
): Promise<HTMLImageElement | null> {
  const path = privatePicturePath(url);
  if (path) return privateImage(path);
  const whole = wholeAddress(url);
  const upright = Math.max(tile.width, tile.height) * zoom;
  const tried = new Set<string>();
  let soft: HTMLImageElement | null = null;
  let next = shown.get(tileSrc(url)) ?? copyAt(url, upright);
  while (!tried.has(next)) {
    tried.add(next);
    const image = await fetchImage(next);
    let needed = upright;
    if (image !== null) {
      const size = sizeOf(image);
      const stretch = size === null ? 0 : stretchOf(size, tile, zoom);
      if (size === null || stretch <= STRETCH) return image;
      if (soft === null || image.naturalWidth > soft.naturalWidth) soft = image;
      // Its shape is known now: a wide photo in an upright tile needs a copy wider than the tile is tall.
      needed = size.width * stretch;
    }
    const larger = copyAt(url, needed);
    next = tried.has(larger) ? whole : larger;
  }
  if (soft !== null) return soft;
  // A picture the page has already shown may sit in the cache without CORS
  // headers, which makes that same address unusable on a canvas. A fresh one
  // goes around the cached copy.
  return fetchImage(`${whole}${whole.includes("?") ? "&" : "?"}canvas=1`);
}

const nothing = () => undefined;

/**
 * The part of the picture its tile shows, at the tile's own size. The photos
 * are a thousand pixels and more: read all at once, as the picture was put
 * together, two hundred of them held the page still for four seconds. The
 * browser cuts one apart from the page, and what goes on the picture is small.
 */
async function cut(
  image: HTMLImageElement,
  tile: Size,
  focus: CoverFocus | null | undefined,
): Promise<Cover> {
  const size = sizeOf(image);
  const whole: Cover = { image, size, done: nothing };
  if (size === null || typeof createImageBitmap !== "function") return whole;
  if (stretchOf(size, tile, focus?.zoom ?? 1) >= 1) return whole;
  const part = frameOf(size, tile.width / tile.height, shownFocus(focus, size));
  try {
    const small = await createImageBitmap(
      image,
      Math.round(part.left),
      Math.round(part.top),
      Math.max(1, Math.round(part.width)),
      Math.max(1, Math.round(part.height)),
      { resizeWidth: tile.width, resizeHeight: tile.height, resizeQuality: "high" },
    );
    return { image: small, size: null, done: () => small.close() };
  } catch {
    // Drawn from the photo itself, as large as it is.
    return whole;
  }
}

/** A few cut at a time, so the page answers between them. */
const CUTTING = 12;

/**
 * Loads the covers of one picture. `shown` is what the page has on the screen
 * (shownCopies); once `signal` says the window is gone, nothing more is asked for.
 */
export function coversOf(
  shown: ReadonlyMap<string, string>,
  signal?: AbortSignal,
  wait: number = COVERS_WAIT_MS,
): LoadCover {
  const asked = gate(AT_ONCE);
  const cutting = gate(CUTTING);
  const until = Date.now() + wait;
  return async (url, tile, focus) => {
    const image = await asked(() => {
      const left = until - Date.now();
      if (left <= 0 || signal?.aborted === true) return Promise.resolve(null);
      let late: ReturnType<typeof setTimeout> | undefined;
      return Promise.race([
        imageFor(url, tile, focus?.zoom ?? 1, shown),
        new Promise<null>((resolve) => {
          late = setTimeout(() => resolve(null), left);
        }),
      ]).finally(() => clearTimeout(late));
    });
    return image === null || signal?.aborted === true
      ? null
      : cutting(() => cut(image, tile, focus));
  };
}

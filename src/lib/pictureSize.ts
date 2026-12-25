import {
  CARD_WIDTHS,
  mediaSrc,
  publishedAt,
  sizedFor,
  storedPublicMedia,
  TMDB,
  TMDB_WIDTHS,
  type Box,
  type Sized,
} from "../../functions/src/publicMedia";

// A tile's picture is sized where the list page's first paint draws it too (functions/src/firstPaint.ts).
export {
  longerSide,
  ORIGINAL_WIDTH,
  PICTURES_VERSION,
  sizedFor,
  TILE_BOX,
  type Box,
  type Sized,
} from "../../functions/src/publicMedia";

/** Play's duel card at its largest (play.css: 300 wide, 300 / 422 tall). */
export const DUEL_CARD_BOX = { width: 300, height: 422 };

/**
 * A picture drawn at a width `sizes` says, one screen's or another's (a
 * mosaic's cell, a third of a phone or a sixth of a computer's tile): TMDB's
 * posters are offered by their widths, so the browser takes the one that
 * covers the cell on that screen. By density, a phone at 2.6 took w780 for
 * a cell about 130 px wide (QA, 04.12). Any other as sizedFor offers it, with
 * these `sizes`.
 */
export function sizedAcross(url: string, box: Box, sizes: string): Sized {
  const tmdb = TMDB.exec(url);
  if (tmdb === null) return { ...sizedFor(url, box), sizes };
  const at = (w: number) => `${tmdb[1]}w${w}${tmdb[2]}`;
  return {
    src: sizedFor(url, box).src,
    srcSet: TMDB_WIDTHS.map((w) => `${at(w)} ${w}w`).join(", "),
    sizes,
  };
}

/** The same responsive request for a mosaic cell and its picture in the cover picker. */
export const mosaicImage = (url: string): Sized =>
  sizedAcross(url, { width: 160, height: 200 }, "(max-width: 600px) 32vw, 200px");

/**
 * `sizes` for a picture drawn larger than its box: a cover zoomed in to its
 * focus shows a part of it, as many times wider.
 */
export function zoomedSizes(
  sizes: string | undefined,
  zoom: number | undefined,
): string | undefined {
  const px = sizes === undefined ? null : /^(\d+(?:\.\d+)?)px$/.exec(sizes);
  if (px === null || px === undefined || zoom === undefined || !(zoom > 1)) return sizes;
  return `${Math.ceil(Number(px[1]) * zoom)}px`;
}

/** Wikimedia Commons draws a file at the width its address asks for. */
const COMMONS = /^(https:\/\/commons\.wikimedia\.org\/wiki\/Special:FilePath\/[^?]+)\?width=\d+$/;
/** The widths Commons keeps ready; it never draws a file wider than it is. */
const COMMONS_WIDTHS = [960, 1280, 1920] as const;

/**
 * One address for a picture seen whole and large (PictureView): the smallest
 * copy at least `pixels` wide, and the original past the largest. One address
 * and no srcset, so the file's own pixels are known and it is not stretched
 * past them (Designer, 25.12). Any other source has only the address it is
 * kept by.
 */
export function largeCopy(url: string, pixels: number): string {
  const tmdb = TMDB.exec(url);
  if (tmdb !== null) {
    const width = pixels <= 780 ? "w780" : "original";
    return `${tmdb[1]}${width}${tmdb[2]}`;
  }
  const commons = COMMONS.exec(url);
  if (commons !== null) {
    const width = COMMONS_WIDTHS.find((one) => one >= pixels) ?? COMMONS_WIDTHS.at(-1);
    return `${commons[1]}?width=${width}`;
  }
  const stored = storedPublicMedia(url);
  if (stored !== null && stored.startsWith("published/")) {
    return mediaSrc(publishedAt(stored, CARD_WIDTHS.find((one) => one >= pixels) ?? "original"));
  }
  return url;
}

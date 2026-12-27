/**
 * One picture of a link's card, made in the pixels of its place: cut as the
 * site cuts a cover (cropOf), or shown whole on its own colour when it is a
 * logo, a flat colour or nothing all round its edge. Every picture comes out
 * a plain JPEG of the tile's size, so the drawing never holds more pixels
 * than it shows (#422).
 */

import type { Sharp } from "sharp";
import { cropOf, type Focus } from "./collage";

export interface Tile {
  width: number;
  height: number;
}

/** A picture of more pixels than this is not decoded. */
export const PICTURE_PIXEL_LIMIT = 50_000_000;
/** Under a picture with nothing at its edge, and under a light one, which is lost on the first. */
const PLATE = "#eef0f5";
export const DARK_PLATE = "#2a2f3b";
const PROBE = 48;
/** Space round a picture shown whole. */
const PLATE_MARGIN = { across: 28, down: 24 } as const;
const JPEG = { quality: 92, chromaSubsampling: "4:4:4" } as const;

const brightness = ([red = 0, green = 0, blue = 0]: readonly number[]): number => {
  const linear = (value: number) =>
    value <= 10 ? value / 3295 : ((value / 255 + 0.055) / 1.055) ** 2.4;
  return 0.2126 * linear(red) + 0.7152 * linear(green) + 0.0722 * linear(blue);
};
const coloursOf = (hex: string): number[] =>
  [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));

/** How much of what is seen of a picture is all but [plate]'s own brightness, 0 to 1. */
function lostOn(plate: string, rgba: Uint8Array): number {
  const under = brightness(coloursOf(plate)) + 0.05;
  let seen = 0;
  let lost = 0;
  for (let at = 0; at < rgba.length; at += 4) {
    const alpha = rgba[at + 3] ?? 0;
    if (alpha < 60) continue;
    seen += alpha;
    const over = brightness(rgba.subarray(at, at + 3) as unknown as number[]) + 0.05;
    if (Math.max(over, under) / Math.min(over, under) < 1.6) lost += alpha;
  }
  return seen === 0 ? 0 : lost / seen;
}

/**
 * The plate a picture with nothing at its edge stands on, a logo as a rule:
 * light, or dark where a fifth of it would be lost on the light one (a white
 * name) and less on the dark. Null when under a tenth of the edge is see-through.
 */
export function plateUnder(rgba: Uint8Array, width: number, height: number): string | null {
  const edge = edgeOf(rgba, width, height);
  if (edge.filter((pixel) => (pixel[3] ?? 0) < 40).length <= edge.length * 0.1) return null;
  const lost = lostOn(PLATE, rgba);
  return lost > 0.2 && lost > lostOn(DARK_PLATE, rgba) ? DARK_PLATE : PLATE;
}

function edgeOf(rgba: Uint8Array, width: number, height: number): number[][] {
  const edge: number[][] = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (x > 0 && y > 0 && x < width - 1 && y < height - 1) continue;
      const at = (y * width + x) * 4;
      edge.push([...rgba.subarray(at, at + 4)]);
    }
  }
  return edge;
}

/**
 * The colour a picture stands on when it is to be shown whole: plateUnder's
 * when its edge is see-through, its edge's own when that is one colour all
 * round, else null. [rgba] are the pixels row by row.
 */
export function plateOf(rgba: Uint8Array, width: number, height: number): string | null {
  const under = plateUnder(rgba, width, height);
  if (under !== null) return under;
  const edge = edgeOf(rgba, width, height);
  const usual = [0, 1, 2].map(
    (channel) =>
      edge.map((pixel) => pixel[channel] ?? 0).sort((a, b) => a - b)[edge.length >> 1] ?? 0,
  );
  const same = edge.filter(
    (pixel) =>
      (pixel[3] ?? 0) > 200 &&
      usual.every((value, channel) => Math.abs((pixel[channel] ?? 0) - value) < 14),
  );
  return same.length > edge.length * 0.97
    ? `#${usual.map((value) => value.toString(16).padStart(2, "0")).join("")}`
    : null;
}

/** What a picture is, read once: its size as it is looked at, and its plate. */
export interface Looked {
  width: number;
  height: number;
  plate: string | null;
}

const open = async (bytes: Buffer): Promise<Sharp> => {
  // Loaded here, not with the module: the other pages never wait for it.
  const { default: sharp } = await import("sharp");
  return sharp(bytes, { autoOrient: true, limitInputPixels: PICTURE_PIXEL_LIMIT });
};

/** Its size as it is looked at, from its first bytes; null when it cannot be read. */
export async function sizeOf(bytes: Buffer): Promise<Tile | null> {
  try {
    const { width, height } = (await (await open(bytes)).metadata()).autoOrient;
    return { width, height };
  } catch {
    return null;
  }
}

const probe = (picture: Sharp) =>
  picture
    .resize(PROBE, PROBE, { fit: "inside" })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

/** The plate a logo stands on whole; null for a picture that fills its edge. */
export async function logoPlate(bytes: Buffer): Promise<string | null> {
  const { data, info } = await probe(await open(bytes));
  return plateUnder(data, info.width, info.height);
}

export async function lookAt(bytes: Buffer): Promise<Looked> {
  const picture = await open(bytes);
  const { autoOrient } = await picture.metadata();
  const { data, info } = await probe(picture);
  return { ...autoOrient, plate: plateOf(data, info.width, info.height) };
}

/** The picture as its place shows it, a JPEG of exactly [tile]'s pixels. */
export async function cutFor(
  bytes: Buffer,
  { width, height, plate }: Looked,
  tile: Tile,
  focus: Focus | null,
): Promise<Buffer> {
  const picture = await open(bytes);
  if (plate !== null) {
    const room = {
      width: Math.max(1, tile.width - PLATE_MARGIN.across),
      height: Math.max(1, tile.height - PLATE_MARGIN.down),
    };
    const scale = Math.min(room.width / width, room.height / height);
    const shown = {
      width: Math.max(1, Math.round(width * scale)),
      height: Math.max(1, Math.round(height * scale)),
    };
    const left = Math.floor((tile.width - shown.width) / 2);
    const top = Math.floor((tile.height - shown.height) / 2);
    return picture
      .resize({ ...shown, fit: "fill" })
      .flatten({ background: plate })
      .extend({
        left,
        top,
        right: tile.width - shown.width - left,
        bottom: tile.height - shown.height - top,
        background: plate,
      })
      .jpeg(JPEG)
      .toBuffer();
  }
  const crop = cropOf(width, height, tile.width / tile.height, focus);
  const scale = tile.width / crop.width;
  if (scale >= 1) {
    // Cut first: a long strip made bigger whole would be millions of pixels.
    const left = Math.min(width - 1, Math.floor(crop.left));
    const top = Math.min(height - 1, Math.floor(crop.top));
    return picture
      .extract({
        left,
        top,
        width: Math.max(1, Math.min(width - left, Math.round(crop.width))),
        height: Math.max(1, Math.min(height - top, Math.round(crop.height))),
      })
      .resize({ ...tile, fit: "fill" })
      .flatten({ background: PLATE })
      .jpeg(JPEG)
      .toBuffer();
  }
  // Made small first: a JPEG is then read at an eighth to a half of its size.
  const whole = {
    width: Math.max(tile.width, Math.round(width * scale)),
    height: Math.max(tile.height, Math.round(height * scale)),
  };
  return picture
    .resize({ ...whole, fit: "fill" })
    .extract({
      left: Math.min(whole.width - tile.width, Math.round(crop.left * scale)),
      top: Math.min(whole.height - tile.height, Math.round(crop.top * scale)),
      ...tile,
    })
    .flatten({ background: PLATE })
    .jpeg(JPEG)
    .toBuffer();
}

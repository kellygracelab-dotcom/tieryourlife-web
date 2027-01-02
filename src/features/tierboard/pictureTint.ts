import { useEffect, useState } from "react";
import { isReadable, mediaSrc } from "../../../functions/src/publicMedia";
import { sizedFor, TILE_BOX } from "../../lib/pictureSize";
import { privatePicturePath } from "../../lib/privatePictureRef";
import { shownPrivatePicture } from "../../ui/MediaImage";

/** The picture is read at this many pixels a side: its colour needs no more. */
const SIDE = 24;
/** A pixel greyer, darker or lighter than this has no colour to give. */
const LEAST_CHROMA = 36;
/** Under this share of coloured pixels the picture counts as grey. */
const LEAST_SHARE = 0.04;

/**
 * The middle colour of a picture's coloured pixels, black, white and grey
 * left out (DESIGN of 02.01.2027, 3); null for a grey one. `pixels` is a
 * canvas's RGBA.
 */
export function colourOf(pixels: ArrayLike<number>): string | null {
  let red = 0;
  let green = 0;
  let blue = 0;
  let coloured = 0;
  for (let at = 0; at + 3 < pixels.length; at += 4) {
    const [r, g, b, a] = [pixels[at]!, pixels[at + 1]!, pixels[at + 2]!, pixels[at + 3]!];
    if (a < 128 || Math.max(r, g, b) - Math.min(r, g, b) < LEAST_CHROMA) continue;
    red += r;
    green += g;
    blue += b;
    coloured++;
  }
  if (coloured === 0 || coloured < (pixels.length / 4) * LEAST_SHARE) return null;
  return `rgb(${[red, green, blue].map((sum) => Math.round(sum / coloured)).join(" ")})`;
}

/** The colours found on this visit, by the address the card keeps; null where there is none to find. */
const found = new Map<string, string | null>();

/** An address a canvas may read the picture from, or null for another site's. */
function readableSrc(url: string): string | null {
  const own = privatePicturePath(url);
  if (own !== null) return shownPrivatePicture(own) ?? null;
  const src = mediaSrc(sizedFor(url, TILE_BOX).src);
  return isReadable(src) ? src : null;
}

/** The colour a card's picture gives its page; null until it is known, and for good where it has none. */
export function usePictureTint(url: string | null): string | null {
  const [, seen] = useState(0);
  useEffect(() => {
    if (url === null || found.has(url)) return;
    const src = readableSrc(url);
    if (src === null) return;
    let active = true;
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.onload = () => {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = SIDE;
        canvas.height = SIDE;
        const pen = canvas.getContext("2d", { willReadFrequently: true });
        if (pen === null) return;
        pen.drawImage(image, 0, 0, SIDE, SIDE);
        found.set(url, colourOf(pen.getImageData(0, 0, SIDE, SIDE).data));
      } catch {
        // Not to be read after all: the tier's colour stands.
        found.set(url, null);
      }
      if (active) seen((count) => count + 1);
    };
    image.src = src;
    return () => {
      active = false;
    };
  }, [url]);
  return url === null ? null : (found.get(url) ?? null);
}

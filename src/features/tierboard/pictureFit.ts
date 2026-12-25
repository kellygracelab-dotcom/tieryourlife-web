import type { Size } from "../../lib/framing";

/** A picture is not drawn larger than this many times its own pixels: past it the eye sees the blur. */
export const MOST_STRETCH = 1.25;

/** How long the longer side of a large copy is taken to be until it has come. */
const LARGE_SIDE = 1200;

/** The size, in CSS pixels, a whole picture takes in its box on a screen of this density. */
export function wholeSize(box: Size, picture: Size, density: number): Size {
  const scale = Math.min(
    box.width / picture.width,
    box.height / picture.height,
    MOST_STRETCH / density,
  );
  return { width: picture.width * scale, height: picture.height * scale };
}

/** What a small copy says of the large one on its way: the same shape, about as large as large ones are. */
export function likelyLarge(small: Size): Size {
  const times = LARGE_SIDE / Math.max(small.width, small.height);
  return { width: small.width * times, height: small.height * times };
}

/** How many pixels wide a copy has to be to be sharp in this box; the shape a square's until it is known. */
export function pixelsWide(box: Size, shape: Size | null, density: number): number {
  const { width, height } = shape ?? { width: 1, height: 1 };
  return Math.ceil(Math.min(box.width, (box.height * width) / height) * density);
}

/** A picture as the board already shows it: the very address the browser has, and its shape. */
export interface SmallPicture extends Size {
  src: string;
}

/** The small picture a card's tile holds now, to stand in while the large one comes; null when it has none. */
export function pictureOnTile(tile: Element | null | undefined): SmallPicture | null {
  for (const image of tile?.querySelectorAll<HTMLImageElement>(".focused-picture > img") ?? []) {
    if (!image.complete || !(image.naturalWidth > 0) || !(image.naturalHeight > 0)) continue;
    const src = image.currentSrc || image.src;
    if (src !== "") return { src, width: image.naturalWidth, height: image.naturalHeight };
  }
  return null;
}

import type { Size } from "../../lib/framing";
import { isReadable, mediaSrc } from "../../../functions/src/publicMedia";
import { largeCopy } from "../../lib/pictureSize";
import { hasCome, pictureCame } from "../../lib/picturesCome";
import { privatePicturePath } from "../../lib/privatePictureRef";
import { pixelsWide, type SmallPicture } from "./pictureFit";

/** The large copy asked for before its view opened, by the address the card keeps. */
const asked = new Map<string, { src: string; pixels: number }>();
const ASKED_MAX = 200;
/** A copy asked for this near the width the view then wants is the one it shows. */
const NEAR = 0.1;

/** About the room PictureView gives a picture on this window (picture.css), before it is laid out. */
export function roomAhead({ width, height }: Size): Size {
  if (width < 600) return { width, height: Math.max(1, height - 176) };
  const around = height <= 420 ? 60 : 96;
  return { width: width - 192, height: Math.max(1, height - around) };
}

const near = (a: number, b: number) => Math.abs(a - b) <= b * NEAR;

/** The copy asked for ahead, where it is as good as one `pixels` wide. */
export function aheadFor(url: string, pixels: number): string | null {
  const one = asked.get(url);
  return one !== undefined && near(one.pixels, pixels) ? one.src : null;
}

/**
 * Asks for a card's large picture when somebody is about to open it: the
 * pointer or the focus is on View picture, a finger has come down on it, or
 * the card's menu is open. The view waited 290 to 470 ms for the pictures'
 * server over a small copy stretched six times (Danylo, 26.12.2026). Never
 * for a card only picked, nor for one who asks to save traffic.
 */
export function askLarge(url: string | null | undefined, small: SmallPicture | null): void {
  if (url == null || privatePicturePath(url) !== null) return;
  const line = (navigator as { connection?: { saveData?: boolean } }).connection;
  if (line?.saveData === true) return;
  const room = roomAhead({ width: window.innerWidth, height: window.innerHeight });
  const pixels = pixelsWide(room, small, window.devicePixelRatio || 1);
  if (aheadFor(url, pixels) !== null) return;
  const src = largeCopy(url, pixels);
  asked.delete(url);
  asked.set(url, { src, pixels });
  if (asked.size > ASKED_MAX) asked.delete(asked.keys().next().value!);
  bring(src, "high", () => {
    if (asked.get(url)?.src === src) asked.delete(url);
  });
}

/** Loads a copy before it is shown, from the address it will be shown from; come, it shows at once. */
export function bring(src: string, priority: "high" | "auto" = "auto", onFail?: () => void): void {
  if (hasCome(src)) return;
  const image = new Image();
  // As the view asks for it (MediaImage.tsx): asked otherwise, Safari downloads it again.
  if (isReadable(mediaSrc(src))) image.crossOrigin = "anonymous";
  image.fetchPriority = priority;
  image.onload = () => {
    const { naturalWidth: width, naturalHeight: height } = image;
    if (width > 0 && height > 0) pictureCame(src, { width, height });
  };
  if (onFail !== undefined) image.onerror = onFail;
  image.src = mediaSrc(src);
}

/** For a button that opens the view: the picture is asked for as soon as it is about to be pressed. */
export const beforeView = (ask: () => void) => ({
  onPointerEnter: ask,
  onPointerDown: ask,
  onFocus: ask,
});

/** For tests: nothing asked for yet. */
export const forgetAheadForTests = (): void => asked.clear();

import { useLayoutEffect, useRef, useState, type RefObject } from "react";

/** A picture not loaded yet is taken for a poster: two wide for three high. */
const GUESSED_ASPECT = 2 / 3;

/**
 * The width a picture's file has to be, in CSS pixels, to fill its box: a
 * covering picture as wide as its box or as its box's height makes it,
 * whichever is more (a wide picture in a tall tile is wider than the tile);
 * a picture stretched to its box (a focus placed by FocusedPicture) its box.
 */
export function neededWidth(
  box: { width: number; height: number },
  fit: string,
  aspect: number | null,
): number {
  if (fit !== "cover") return box.width;
  return Math.max(box.width, box.height * (aspect ?? GUESSED_ASPECT));
}

const PIXELS = /^\d+(?:\.\d+)?px$/;

/**
 * The `sizes` a picture keeps once it has one: a new width only when it
 * differs by more than 2 px or 2 %. A picture picked from a srcset reports
 * its file's size divided by the density `sizes` gave it, so its shape read
 * back moves by a rounding each time `sizes` moves, and a wide one in a
 * 64 × 90 tile went 110px, 111px, 110px... thousands of times a second: the
 * page was too busy to leave (Danylo's Pizza styles, 29.11). The copies are
 * 200, 400, 800 wide, so 2 % never picks a worse one.
 */
export function settledSizes(kept: string | null, width: number): string {
  // 90 × 110 / 90 is 110.00000000000001: not a reason for 111.
  const next = Math.ceil(width - 1e-6);
  if (kept === null) return `${next}px`;
  const before = Number.parseFloat(kept);
  return Number.isFinite(before) && Math.abs(next - before) <= Math.max(2, before * 0.02)
    ? kept
    : `${next}px`;
}

/**
 * `sizes` for a picture as it is drawn: `guess` (sizedFor's, for the largest
 * box it is drawn in) until it is laid out, then the width its file needs in
 * the box it has on this window, with its own shape once it has loaded. So a
 * phone's small tile takes a small copy, and a wide picture a wider one
 * (Coordinator, 28.11: the copy that covers the box × density, with cover).
 * A `sizes` with media queries is left as it is.
 *
 * The shape is read once for each picture (`picture`, its address): a copy
 * picked by `sizes` reports its size divided by the density `sizes` gave
 * it, so reading it again after `sizes` moved read a rounding back, and
 * that moved `sizes` again, for ever (Pizza styles, 29.11; a picture ten
 * wide for one read 79 × 8, then 77 × 8, then 74 × 7 on a phone).
 */
export function useCoverSizes(
  image: RefObject<HTMLImageElement | null>,
  guess: string | undefined,
  picture?: string,
): string | undefined {
  const [measured, setMeasured] = useState<string | null>(null);
  const active = guess !== undefined && PIXELS.test(guess);
  const shape = useRef<{ picture: string | undefined; aspect: number } | null>(null);
  const current = useRef(picture);
  useLayoutEffect(() => {
    current.current = picture;
  });
  useLayoutEffect(() => {
    const element = image.current;
    if (!active || element === null) return;
    const measure = () => {
      const { width, height } = element.getBoundingClientRect();
      if (!(width > 0 && height > 0)) return;
      if (
        shape.current?.picture !== current.current &&
        element.naturalWidth > 0 &&
        element.naturalHeight > 0
      ) {
        shape.current = {
          picture: current.current,
          aspect: element.naturalWidth / element.naturalHeight,
        };
      }
      const read = shape.current;
      const aspect = read !== null && read.picture === current.current ? read.aspect : null;
      const fit = getComputedStyle(element).objectFit;
      const needed = neededWidth({ width, height }, fit, aspect);
      setMeasured((kept) => settledSizes(kept, needed));
    };
    measure();
    element.addEventListener("load", measure);
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(element);
    return () => {
      element.removeEventListener("load", measure);
      observer?.disconnect();
    };
  }, [image, active]);
  return active && measured !== null ? measured : guess;
}

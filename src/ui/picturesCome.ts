import type { Size } from "../lib/framing";

/**
 * The pictures that have come on this visit, by the address a page draws
 * them from, each with the size it came at once read (null until read). A
 * picture drawn again at one of these addresses is in the browser already:
 * a card moved to another row, its ghost under the pointer, a card just
 * added with the picture its search showed. It shows at once, not hidden
 * until its load event as a picture still on its way is, which left the
 * card grey for a moment at every move (Danylo, live, 04.12).
 */
const came = new Map<string, Size | null>();

/** Addresses remembered at most, the oldest going first: a few hundred KB of text. */
export const CAME_MAX = 2_000;

/** Whether the picture at `src` has come on this visit and not failed since. */
export const hasCome = (src: string): boolean => came.has(src);

/** The size the picture at `src` came at, as first read; null when not known. */
export const sizeCame = (src: string): Size | null => came.get(src) ?? null;

/**
 * The picture at `src` has come. Its size is kept as first read: a copy
 * picked by `sizes` reports a rounding of it later (coverSizes.ts).
 */
export function pictureCame(src: string, size: Size | null = null): void {
  const known = came.get(src);
  if (known !== undefined && (known !== null || size === null)) return;
  came.delete(src);
  came.set(src, size);
  while (came.size > CAME_MAX) came.delete(came.keys().next().value!);
}

/** The picture at `src` failed: drawn again, it waits for its load as any other. */
export const pictureFailed = (src: string): void => void came.delete(src);

/** For tests: a fresh visit, nothing come yet. */
export const forgetPicturesCome = (): void => came.clear();

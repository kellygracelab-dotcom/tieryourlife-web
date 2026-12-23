import { shared } from "../../lib/usageEvents";

/*
 * What this browser can do with a picture, asked before the picture is drawn
 * and apart from the code that draws it, which comes as a chunk of its own.
 */

/** A phone hands a picture to its share sheet; a computer saves the file. */
export const onPhone = (): boolean =>
  typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches;

/** A phone whose share sheet takes a picture. */
export function sendsPictures(): boolean {
  if (!onPhone() || typeof navigator.share !== "function") return false;
  const files = [new File([" "], "ranking.png", { type: "image/png" })];
  return navigator.canShare?.({ files }) === true;
}

/** Whether a picture can go on the clipboard here. */
export const copiesPictures = (): boolean =>
  typeof ClipboardItem === "function" &&
  typeof navigator.clipboard?.write === "function" &&
  (typeof ClipboardItem.supports !== "function" || ClipboardItem.supports("image/png"));

/**
 * The picture on the clipboard. It is called in the press itself and takes
 * the picture still being drawn: Safari refuses a write that begins after the
 * press is over, but waits for what was promised in it.
 */
export async function copyPicture(picture: Promise<Blob>): Promise<void> {
  await navigator.clipboard.write([new ClipboardItem({ "image/png": picture })]);
  shared("image");
}

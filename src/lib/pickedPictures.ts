import type { FoundPicture } from "../api/pictures";
import { MAX_BOARD_ITEMS } from "../api/boards";
import { privatePicturePath } from "./privatePictureRef";

// Retain only pixels the person selected or lifted. Share the pixel budget
// across a batch so even a large paste can keep its first row.
const MAX_SIDE = 192;
const PIXEL_BUDGET = 32 * MAX_SIDE * MAX_SIDE;
const previews = new Map<string, HTMLCanvasElement>();
let pixels = 0;

function store(url: string, canvas: HTMLCanvasElement) {
  const old = previews.get(url);
  if (old) {
    pixels -= old.width * old.height;
    previews.delete(url);
  }
  previews.set(url, canvas);
  pixels += canvas.width * canvas.height;
  while (pixels > PIXEL_BUDGET || previews.size > MAX_BOARD_ITEMS) {
    const [first, evicted] = previews.entries().next().value!;
    previews.delete(first);
    pixels -= evicted.width * evicted.height;
  }
}

export function rememberPickedPicture(
  url: string,
  source: HTMLImageElement | HTMLCanvasElement,
  batchSize = 1,
): void {
  const image = source instanceof HTMLImageElement ? source : null;
  if (
    image &&
    (!image.complete || (image.currentSrc.startsWith("blob:") && !privatePicturePath(url)))
  )
    return;
  const width = image ? image.naturalWidth : source.width;
  const height = image ? image.naturalHeight : source.height;
  if (!width || !height) return;
  const side = Math.min(MAX_SIDE, Math.floor(Math.sqrt(PIXEL_BUDGET / batchSize)));
  const scale = Math.min(1, side / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext("2d");
  if (!context) return;
  // Drawing works for cross-origin images. Never read or persist these pixels.
  try {
    context.drawImage(source, 0, 0, canvas.width, canvas.height);
  } catch {
    return;
  }
  store(url, canvas);
}

/** A public thumbnail becoming its saved copy. Private pixels never change owners. */
export function carryPickedPicture(from: string, to: string) {
  const preview = previews.get(from);
  if (preview && from !== to && !privatePicturePath(from)) store(to, preview);
}

export function pickedPicture(url: string | null | undefined, owner: string | null) {
  if (!url) return undefined;
  const path = privatePicturePath(url);
  if (path && (!owner || !path.startsWith("users/" + owner + "/pictures/"))) return undefined;
  return previews.get(url);
}

/** The picture a tile shows goes on the card with it, so the card does not wait for its own. */
export function rememberTile(found: FoundPicture, tile: HTMLElement): void {
  const image = tile.querySelector("img");
  if (image === null) return;
  const shown = found.source === "web" ? (found.thumbUrl ?? found.imageUrl) : found.imageUrl;
  rememberPickedPicture(shown, image);
}

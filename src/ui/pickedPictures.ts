// Search results and board tiles can request different sizes of the same
// catalogue picture. Keep a small copy of the pixels the person actually saw
// while the board's own image loads, including on a newly mounted drag ghost.
const previews = new Map<string, HTMLCanvasElement>();
const MAX_PREVIEWS = 32;
const MAX_SIDE = 192;

export function rememberPickedPicture(url: string, image: HTMLImageElement): void {
  if (!image.complete || !image.naturalWidth || !image.naturalHeight) return;
  const scale = Math.min(1, MAX_SIDE / Math.max(image.naturalWidth, image.naturalHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  const context = canvas.getContext("2d");
  if (!context) return;
  // Drawing a cross-origin catalogue image is allowed. Its pixels stay in
  // the canvas: no readback, persistent storage or extra network request.
  try {
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
  } catch {
    // An image that lost its decoded surface still makes a regular card.
    return;
  }
  previews.delete(url);
  previews.set(url, canvas);
  if (previews.size > MAX_PREVIEWS) previews.delete(previews.keys().next().value!);
}

export const pickedPicture = (url: string) => previews.get(url);

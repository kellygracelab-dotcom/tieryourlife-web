import { isInAppBrowser } from "../../lib/inAppBrowser";

/*
 * What this browser can do with a picture, asked before the picture is drawn
 * and apart from the code that draws it, which comes as a chunk of its own.
 */

/** A phone or a tablet; a computer has a mouse. */
export const onPhone = (): boolean =>
  typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches;

/** A browser inside another app (Threads, Instagram), which saves no file and does not say so. */
export const inAnotherApp = (): boolean => isInAppBrowser(navigator.userAgent);

/** The name a list's picture is saved by: its letters and digits in any script. */
export function fileNameFor(title: string): string {
  const slug = title
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return `${slug || "ranking"}-tieryourlife.jpg`;
}

const fileOf = (blob: Blob, title: string): File =>
  new File([blob], fileNameFor(title), { type: blob.type || "image/jpeg" });

/** A phone whose share sheet takes a picture. */
export function sendsPictures(): boolean {
  if (!onPhone() || inAnotherApp() || typeof navigator.share !== "function") return false;
  const files = [fileOf(new Blob([" "], { type: "image/jpeg" }), "")];
  return navigator.canShare?.({ files }) === true;
}

/** Whether a picture can go on the clipboard here. */
export const copiesPictures = (): boolean =>
  typeof ClipboardItem === "function" &&
  typeof navigator.clipboard?.write === "function" &&
  (typeof ClipboardItem.supports !== "function" || ClipboardItem.supports("image/png"));

/**
 * How things are handed on here: a phone by its share sheet, a computer by
 * the clipboard and a file, and where neither works (inside another app, a
 * phone whose sheet takes no files) the picture is saved and the link copied.
 */
export type Ways = "sheet" | "clipboard" | "plain";

export const waysHere = (): Ways =>
  sendsPictures() ? "sheet" : onPhone() || inAnotherApp() ? "plain" : "clipboard";

/**
 * The picture on the clipboard. It is called in the press itself and takes
 * the picture still being drawn: Safari refuses a write that begins after the
 * press is over, but waits for what was promised in it.
 */
export async function copyPicture(png: Promise<Blob>): Promise<void> {
  // A browser that refuses at once leaves the promise unread: its failure is the caller's to tell.
  png.catch(() => undefined);
  await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
}

/** What became of something given to the share sheet; "late" when the press was too long ago. */
export type Sent = "sent" | "closed" | "late" | "refused";

const sheet = (data: ShareData): Promise<Sent> =>
  navigator.share(data).then(
    () => "sent",
    (reason: unknown) => {
      const name = reason instanceof DOMException ? reason.name : "";
      return name === "AbortError" ? "closed" : name === "NotAllowedError" ? "late" : "refused";
    },
  );

/** To the phone's share sheet, the address beside the picture. */
export const sendPicture = (blob: Blob, title: string, address: string): Promise<Sent> =>
  sheet({ files: [fileOf(blob, title)], title, text: `${title}\n${address}` });

export const sendLink = (data: ShareData): Promise<Sent> => sheet(data);

function saveBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.append(link);
  link.click();
  link.remove();
  // Safari reads the address after the click: it is let go later.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/**
 * Saved as a file, or shown to be held and saved by hand in a browser inside
 * another app: there a download comes to nothing, and nothing tells the page.
 */
export async function keepPicture(blob: Blob, title: string): Promise<"saved" | "held"> {
  if (!inAnotherApp()) {
    saveBlob(blob, fileNameFor(title));
    return "saved";
  }
  const { showPicture } = await import("./HeldPicture");
  await showPicture(blob, title, { toHold: true });
  return "held";
}

import { rememberPickedPicture } from "./pickedPictures";
import { whileWorking } from "./work";
import { mediaSrc } from "../../functions/src/publicMedia";
import { errorOf } from "../api/errors";
import type { UploadAllowance } from "../api/pictures";
import { getFirebaseAuth, getFirebaseStorage } from "./firebase";
import { MAX_PICTURE_BYTES, ownPictureRef, picturePath } from "./privatePictureRef";
import { forgetPrivateBytes, keepPrivateBytes, privatePictureBytes } from "./privatePictureBytes";
import type { PixelRect, Size } from "./framing";

/**
 * A card's picture is a poster: a tile shows it at 64 px, the share image at
 * 96, a list's cover at about 400. A long side of 640 serves all of them at
 * twice the size, and keeps a photograph to some 50 KB, so a dozen go up in
 * seconds. (The phone keeps 1000; the bucket's ceiling is the same.)
 */
export const MAX_SIDE = 640;
export const JPEG_QUALITY = 0.8;
export const MAX_BYTES = MAX_PICTURE_BYTES;

export type Shrink = (file: Blob, onDraw?: (canvas: HTMLCanvasElement) => void) => Promise<Blob>;

/** Anything the canvas can draw, drawn no larger than a card needs it, as a JPEG. */
export const shrinkOnCanvas: Shrink = async (file, onDraw) => {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (context === null) throw new Error("no 2d context");
  // A photograph shrinks five times or more; the default smoothing leaves it grainy.
  context.imageSmoothingQuality = "high";
  context.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  onDraw?.(canvas);
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob === null ? reject(new Error("no image")) : resolve(blob)),
      "image/jpeg",
      JPEG_QUALITY,
    );
  });
};

/** A face is cut to this square on the device, as the phone cuts it, before it goes up. */
export const FACE_EDGE = 256;

/** A square of a picture, in the picture's own pixels. */
export interface PixelSquare {
  left: number;
  top: number;
  side: number;
}

/** A face cut on this device: an address to show it from at once, and the bytes to send up. */
export interface FaceCut {
  shown: string;
  bytes: Promise<Blob>;
}

export type CutFace = (picture: CanvasImageSource, square: PixelSquare) => FaceCut;

/**
 * The square drawn at FACE_EDGE as a JPEG. The drawing is done at once, so
 * the face can be shown in the same frame it was chosen in; it throws for a
 * picture whose host does not let the page read it.
 */
export const cutFaceOnCanvas: CutFace = (picture, square) => {
  const canvas = document.createElement("canvas");
  canvas.width = FACE_EDGE;
  canvas.height = FACE_EDGE;
  const context = canvas.getContext("2d");
  if (context === null) throw new Error("no 2d context");
  context.imageSmoothingQuality = "high";
  const { left, top, side } = square;
  context.drawImage(picture, left, top, side, side, 0, 0, FACE_EDGE, FACE_EDGE);
  const shown = canvas.toDataURL("image/jpeg", JPEG_QUALITY);
  const bytes = new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob === null ? reject(new Error("no image")) : resolve(blob)),
      "image/jpeg",
      JPEG_QUALITY,
    );
  });
  return { shown, bytes };
};

/**
 * A section's or a topic's picture as it goes up: any shape since Proxy #268
 * (17.12.2026), each place cut from it by its focus. 1600 px on its long
 * side at most, as the app sends, and never below 960 × 600, the backend's
 * floor: a panorama too low at 1600 across goes up at 600 high instead, and
 * a crop smaller than the floor (a section proposal zoomed in) is drawn up to it.
 */
export const SECTION_PICTURE_LONG = 1600;
export const SECTION_PICTURE_MIN: Size = { width: 960, height: 600 };
export const WEBP_QUALITY = 0.85;

/** The size a picture, or a part of one, goes up at: its own shape, scaled as above. */
export function sectionPictureSize(part: Size): Size {
  const down = Math.min(1, SECTION_PICTURE_LONG / Math.max(part.width, part.height));
  const scale = Math.max(
    down,
    SECTION_PICTURE_MIN.width / part.width,
    SECTION_PICTURE_MIN.height / part.height,
  );
  return {
    width: Math.max(SECTION_PICTURE_MIN.width, Math.round(part.width * scale)),
    height: Math.max(SECTION_PICTURE_MIN.height, Math.round(part.height * scale)),
  };
}

/** Too small to be a section's or a topic's picture: under 960 wide or 600 high. */
export const tooSmallForSection = (size: Size): boolean =>
  size.width < SECTION_PICTURE_MIN.width || size.height < SECTION_PICTURE_MIN.height;

/** The whole of a picture, as a rectangle of its own pixels. */
export const wholeOf = (size: Size): PixelRect => ({
  left: 0,
  top: 0,
  width: size.width,
  height: size.height,
});

/** The part of a picture inside a frame, drawn at the size it goes up at, as its bytes. */
export type CropPicture = (picture: CanvasImageSource, crop: PixelRect) => Promise<Blob>;

const blobOf = (canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob> =>
  new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob === null ? reject(new Error("no image")) : resolve(blob)),
      type,
      quality,
    );
  });

/**
 * A section's or a topic's picture, or the part of one a proposal framed, as a WebP. A browser that cannot write WebP hands back a
 * PNG instead, several times the size; a JPEG of the same quality goes up
 * then. The bytes carry their own type, and the upload names it.
 */
export const cropSectionOnCanvas: CropPicture = async (picture, crop) => {
  const size = sectionPictureSize(crop);
  const canvas = document.createElement("canvas");
  canvas.width = size.width;
  canvas.height = size.height;
  const context = canvas.getContext("2d");
  if (context === null) throw new Error("no 2d context");
  context.imageSmoothingQuality = "high";
  context.drawImage(
    picture,
    crop.left,
    crop.top,
    crop.width,
    crop.height,
    0,
    0,
    size.width,
    size.height,
  );
  const webp = await blobOf(canvas, "image/webp", WEBP_QUALITY);
  return webp.type === "image/webp" ? webp : blobOf(canvas, "image/jpeg", WEBP_QUALITY);
};

/** A picture as text, for keeping in the tab's storage: a data: address. */
export const dataUrlOf = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("unread"));
    reader.onerror = () => reject(reader.error ?? new Error("unread"));
    reader.readAsDataURL(blob);
  });

export interface UploadedPicture {
  pictureId: string;
  /** Where the editor can show it from; the owner alone may read the folder. */
  previewUrl: string;
}

/**
 * dailyLimit: the backend copies only so many web pictures a day for one
 * person; uploadLimit: the account's own uploads for today are used up.
 */
export type PictureFailure =
  "signIn" | "notAnImage" | "tooBig" | "upload" | "dailyLimit" | "uploadLimit";

export class PictureRefused extends Error {
  readonly reason: PictureFailure;

  constructor(reason: PictureFailure) {
    super(`picture refused: ${reason}`);
    this.name = "PictureRefused";
    this.reason = reason;
  }
}

export { picturePath } from "./privatePictureRef";

export type AskUploads = (count: number) => Promise<UploadAllowance>;

/**
 * The backend's word, fetched with the first question (the API client is not
 * needed before). A unit test has no backend to ask: there every upload fits,
 * and a test of the limit hands in its own answer.
 */
const askBackend: AskUploads =
  import.meta.env.MODE === "test"
    ? async () => ({
        used: 0,
        left: Number.POSITIVE_INFINITY,
        limit: Number.POSITIVE_INFINITY,
        guest: false,
        warnAt: null,
        resetsAt: 0,
      })
    : async (count) => (await import("./api")).uploadsLeft(count);

/**
 * Uploads the backend said have room today, and until when the word holds:
 * a selection is asked about once, and its pictures then go up without
 * asking again (CONTRACT, GET /lists/pictures/uploads).
 */
const allowance = { room: 0, until: 0 };
const ALLOWANCE_MS = 10 * 60_000;

/** Forgets what was allowed: a new account, or a test. */
export function forgetUploadRoom(): void {
  allowance.room = 0;
  allowance.until = 0;
}

/**
 * Asks once how many of `count` own pictures fit today, before any of them
 * goes up: the backend removes an upload past the day's limit after it lands,
 * and its card would lose the picture. The first that many may go (CONTRACT,
 * "the upload limit in short"); none fitting is refused as uploadLimit (an
 * account) or signIn (a guest). A backend that does not answer leaves the
 * uploads to go as before.
 */
export async function askUploads(count: number, ask: AskUploads = askBackend): Promise<number> {
  if (count <= 0) return 0;
  let left = Number.POSITIVE_INFINITY;
  try {
    ({ left } = await ask(count));
  } catch (failure) {
    const why = errorOf(failure);
    if (why.kind === "tooManyRequests" && why.code === "UPLOAD_DAILY_LIMIT") left = why.left ?? 0;
    else if (why.kind === "tooManyRequests" && why.code === "SIGN_IN_FOR_MORE_UPLOADS") {
      if ((why.left ?? 0) <= 0) {
        forgetUploadRoom();
        throw new PictureRefused("signIn");
      }
      left = why.left ?? 0;
    }
  }
  // One question covers up to 100; what is left says whether more fit.
  const fit = Math.max(0, Math.min(count, left));
  if (fit === 0) {
    forgetUploadRoom();
    throw new PictureRefused("uploadLimit");
  }
  allowance.room = (Date.now() < allowance.until ? allowance.room : 0) + fit;
  allowance.until = Date.now() + ALLOWANCE_MS;
  return fit;
}

/** One upload from what a selection was allowed, or asked about alone. */
async function claimUpload(ask: AskUploads): Promise<void> {
  if (allowance.room <= 0 || Date.now() >= allowance.until) await askUploads(1, ask);
  allowance.room -= 1;
}

/** Storage's calls and the bucket, fetched with the first picture that needs them. */
async function bucket() {
  const [calls, storage] = await Promise.all([import("firebase/storage"), getFirebaseStorage()]);
  return { ...calls, storage };
}

/** Pictures belong to an account: a guest's folder would not follow a collision sign-in. */
function ownerUid(): string | null {
  const user = getFirebaseAuth().currentUser;
  return user === null || user.isAnonymous ? null : user.uid;
}

/**
 * One picture into the person's own folder, the one place a client may write.
 * Shrunk first, the way the phone does it, so a holiday photograph fits the
 * bucket's four megabytes and the feed's copy stays small. A caller with its
 * bytes already made (a face's square, a section's WebP crop) hands in a
 * shrink that returns them; they go up as the type they say they are.
 */
export const uploadPicture = (...args: Parameters<typeof sendPicture>): Promise<UploadedPicture> =>
  whileWorking(sendPicture(...args));

async function sendPicture(
  file: Blob,
  shrink: Shrink = shrinkOnCanvas,
  newId: () => string = () => crypto.randomUUID(),
  ask: AskUploads = askBackend,
): Promise<UploadedPicture> {
  const uid = ownerUid();
  if (uid === null) throw new PictureRefused("signIn");
  if (!file.type.startsWith("image/")) throw new PictureRefused("notAnImage");
  let preview: HTMLCanvasElement | undefined;
  let bytes: Blob;
  try {
    bytes = await shrink(file, (canvas) => {
      preview = canvas;
    });
  } catch {
    throw new PictureRefused("notAnImage");
  }
  if (bytes.size >= MAX_BYTES) throw new PictureRefused("tooBig");
  await claimUpload(ask);
  const pictureId = newId();
  try {
    const { ref, storage, uploadBytes } = await bucket();
    const target = ref(storage, picturePath(uid, pictureId));
    await uploadBytes(target, bytes, {
      contentType: bytes.type.startsWith("image/") ? bytes.type : "image/jpeg",
    });
    keepPrivateBytes(picturePath(uid, pictureId), bytes);
    const previewUrl = ownPictureRef(uid, pictureId);
    if (preview) rememberPickedPicture(previewUrl, preview);
    return { pictureId, previewUrl };
  } catch {
    throw new PictureRefused("upload");
  }
}

const KEPT_REFUSALS: Partial<Record<string, PictureFailure>> = {
  NOT_A_PICTURE: "notAnImage",
  TOO_BIG: "tooBig",
  KEEP_LIMIT: "dailyLimit",
};

/**
 * A picture found on the web, made one of the person's own by the backend
 * (a browser may not read another site's bytes): the card keeps it whatever
 * that site does, as it keeps an upload. Shown from the copy, or from where it
 * was found while the copy's address cannot be had.
 */
export const keepWebPicture = (...args: Parameters<typeof copyOfWeb>): Promise<UploadedPicture> =>
  whileWorking(copyOfWeb(...args));

async function copyOfWeb(
  url: string,
  keep: (url: string) => Promise<string>,
): Promise<UploadedPicture> {
  const uid = ownerUid();
  if (uid === null) throw new PictureRefused("signIn");
  let pictureId: string;
  try {
    pictureId = await keep(url);
  } catch (failure) {
    const why = errorOf(failure);
    throw new PictureRefused(
      why.kind === "pictureRefused" ? (KEPT_REFUSALS[why.because ?? ""] ?? "upload") : "upload",
    );
  }
  const bytes = await privatePictureBytes(picturePath(uid, pictureId));
  return { pictureId, previewUrl: bytes ? ownPictureRef(uid, pictureId) : url };
}

/** The id of a picture the backend copied for this list, when the address is one of those. */
export function publishedPictureOf(url: string, listId: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.hostname !== "firebasestorage.googleapis.com") return null;
  const match = /^\/v0\/b\/[^/]+\/o\/(.+)$/.exec(parsed.pathname);
  if (match === null) return null;
  let path: string;
  try {
    path = decodeURIComponent(match[1] ?? "");
  } catch {
    return null;
  }
  const [folder, owner, pictureId, ...rest] = path.split("/");
  return folder === "published" &&
    owner === listId &&
    pictureId !== undefined &&
    rest.length === 0 &&
    /^[A-Za-z0-9_-]+$/.test(pictureId)
    ? pictureId
    : null;
}

/**
 * The feed's copy brought back into the private folder under a new id, so a
 * republish can name it: the backend keeps only the copies the new snapshot
 * names, and it names them by id, never by address.
 */
export async function copyPublishedBack(
  url: string,
  newId: () => string = () => crypto.randomUUID(),
  ask: AskUploads = askBackend,
): Promise<UploadedPicture> {
  const uid = ownerUid();
  if (uid === null) throw new PictureRefused("signIn");
  await claimUpload(ask);
  let bytes: Blob;
  try {
    const response = await fetch(mediaSrc(url));
    if (!response.ok) throw new Error(`${response.status}`);
    bytes = await response.blob();
  } catch {
    throw new PictureRefused("upload");
  }
  const pictureId = newId();
  try {
    const { ref, storage, uploadBytes } = await bucket();
    const target = ref(storage, picturePath(uid, pictureId));
    await uploadBytes(target, bytes, {
      contentType: bytes.type.startsWith("image/") ? bytes.type : "image/jpeg",
    });
    // Shown from the copy: the feed's goes once the list is sent again.
    keepPrivateBytes(picturePath(uid, pictureId), bytes);
    return { pictureId, previewUrl: ownPictureRef(uid, pictureId) };
  } catch {
    throw new PictureRefused("upload");
  }
}

/**
 * Once a list is live the feed has its own copies; the originals would only
 * sit in the private folder until a sweep, or forever. Best effort: a copy
 * that will not go is not worth failing anything over.
 */
export async function discardPictures(pictureIds: readonly string[]): Promise<void> {
  const uid = ownerUid();
  if (uid === null || pictureIds.length === 0) return;
  const loaded = await bucket().catch(() => null);
  if (loaded === null) return;
  const { deleteObject, ref, storage } = loaded;
  await Promise.all(
    pictureIds.map((pictureId) =>
      deleteObject(ref(storage, picturePath(uid, pictureId)))
        .then(() => forgetPrivateBytes(picturePath(uid, pictureId)))
        .catch(() => undefined),
    ),
  );
}

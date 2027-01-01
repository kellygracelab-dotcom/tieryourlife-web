import type { PublishedList } from "../../api/types";
import { shared } from "../../lib/usageEvents";
import { keepPicture, sendPicture, sendsPictures } from "./handing";
import { kindsFor, type PictureKind } from "./picturePlan";

/** What is known of a ranking where it is shared. */
export interface Shared {
  list: PublishedList;
  rows: readonly (readonly number[])[];
  /** The list's own link, or the site's where it has none. */
  address: string;
  /** One's own rows on somebody else's list. */
  mine: boolean;
  /** One's own list that is not out: a picture of it is counted as one. */
  unpublished?: boolean;
}

/** How far a picture is: of so many covers, so many are settled; and how tall it is. */
export interface Progress {
  come: number;
  all: number;
  height: number;
}

/** A picture drawn. */
export interface Picture {
  /** To be saved or sent: a list of 267 cards is under a megabyte, a PNG of it three. */
  jpeg: Blob;
  /** For the clipboard, which takes no other kind; made when it is asked for. */
  png: () => Promise<Blob>;
}

/**
 * Draws a ranking's picture on `canvas`. The code that draws comes as a chunk
 * of its own, for the person who shares and nobody else.
 */
export async function drawOn(
  canvas: HTMLCanvasElement,
  ranking: Shared,
  kind: PictureKind,
  onProgress?: (progress: Progress) => void,
  signal?: AbortSignal,
): Promise<Picture> {
  const { drawPicture, pictureOf } = await import("./shareImage");
  return drawPicture(canvas, pictureOf(ranking), kind, onProgress, signal);
}

export const placedIn = (rows: readonly (readonly number[])[]): number =>
  rows.reduce((sum, row) => sum + row.length, 0);

/** "saved" when the picture went to a file, which the page says, since a download shows little. */
export type Share = (ranking: Shared) => Promise<"saved" | void>;

const drawn = async (ranking: Shared): Promise<Blob> => {
  const [kind] = kindsFor(placedIn(ranking.rows));
  return (await drawOn(document.createElement("canvas"), ranking, kind)).jpeg;
};

/** The picture at one press, as after a game: to the phone's share sheet, or saved. */
export const sharePicture: Share = async (ranking) => {
  const { list, address, unpublished } = ranking;
  const blob = await drawn(ranking);
  const sent = sendsPictures() ? await sendPicture(blob, list.title, address) : "refused";
  if (sent === "closed") return;
  // The sheet refused, the press too long ago, say: the file is saved instead.
  const kept = sent === "sent" ? sent : await keepPicture(blob, list.title);
  shared("image", unpublished);
  if (kept === "saved") return kept;
};

/** The picture saved as a file, on a phone too. */
export const downloadPicture: Share = async (ranking) => {
  const blob = await drawn(ranking);
  const kept = await keepPicture(blob, ranking.list.title);
  shared("image", ranking.unpublished);
  if (kept === "saved") return kept;
};

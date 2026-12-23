import type { PublishedList } from "../../api/types";
import type { Share } from "./shareImage";

export type { Share } from "./shareImage";

/**
 * The picture people download, drawn by code only the person who presses the
 * button needs: it comes as a chunk of its own on that first press.
 */
export const downloadShare: Share = async (list, rows, address, mine) =>
  (await import("./shareImage")).downloadShare(list, rows, address, mine);

/** One's own board's picture, pool and all, to the phone's share sheet or saved; the same chunk. */
export const shareBoard: Share = async (list, rows, address, mine) =>
  (await import("./shareImage")).shareBoardPicture(list, rows, address, mine);

/** One's own ranking drawn, to be looked at before it is handed on (ShareRanking.tsx). */
export const drawRanking = async (
  list: PublishedList,
  rows: readonly (readonly number[])[],
  address: string,
): Promise<Blob> => (await import("./shareImage")).drawBoardPicture(list, rows, address);

/** The picture drawn before, to the phone's share sheet or saved. */
export const handRanking = async (blob: Blob, title: string, address: string) =>
  (await import("./shareImage")).handPicture(blob, title, address);

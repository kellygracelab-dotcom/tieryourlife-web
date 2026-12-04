import { collageSrcOf } from "../../api/lists";
import type { ListSummary } from "../../api/types";
import { sameFocus } from "../../lib/coverFocus";
import { cardFocusByPicture, previewsOf, type Board } from "./model";
import { samePicture } from "./publishedChanges";

export type PublicArt = Pick<ListSummary, "previewImages" | "previewFocus" | "collageUrl">;

/** Only the pictures actually displayed contribute to a board's local cover identity. */
function cellsOf(board: Board) {
  if (board.coverImageUrl !== null) return [];
  const urls =
    board.coverImageUrls.length > 1 ? board.coverImageUrls.slice(0, 6) : previewsOf(board);
  const focuses = cardFocusByPicture(board);
  return urls.map((url) => ({ url, focus: focuses.get(url) ?? null }));
}

export function publishedCollageOf(board: Board): string | null {
  const known = board.publishedCollage;
  if (!known || !board.publishedId || board.deletedAt !== null || board.heldForReview) return null;
  const path = `/img/collage/${encodeURIComponent(board.publishedId)}.webp`;
  if (known.url.split("?")[0] !== path) return null;
  return JSON.stringify(cellsOf(board)) === known.key ? known.url : null;
}

/** Keep the URL supplied by the proxy: it hashes stored public addresses before rewriting them for clients. */
export async function matchPublicArt(
  board: Board,
  id: string,
  art: PublicArt,
): Promise<Board["publishedCollage"]> {
  const url = collageSrcOf(art.collageUrl);
  if (!url || url.split("?")[0] !== `/img/collage/${encodeURIComponent(id)}.webp`) return undefined;
  if (board.publishedCollage?.url === url) return board.publishedCollage;
  const cells = cellsOf(board);
  if (cells.length < 2 || cells.length !== art.previewImages.length) return undefined;
  const matches = await Promise.all(
    cells.map(({ url: local, focus }, i) => {
      if (!sameFocus(focus, art.previewFocus?.[i])) return false;
      const card = board.items.find(
        (item) => item.deletedAt === null && item.imageUrl === local && item.pictureId,
      );
      return samePicture(
        { imageUrl: local, pictureId: card?.pictureId ?? null },
        art.previewImages[i] ?? null,
      ).catch(() => false);
    }),
  );
  return matches.every(Boolean) ? { key: JSON.stringify(cells), url } : undefined;
}

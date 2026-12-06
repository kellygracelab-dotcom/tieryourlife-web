import { isTmdbPicture } from "../../api/pictureAttribution";
import type { EditorAction } from "../editor/model";
import { addToPool, creditOf, toPoolFront, type Board, type NextUid } from "./model";

export function addEditorCard(
  board: Board,
  action: Extract<EditorAction, { type: "addItem" }>,
  now: number,
  nextUid: NextUid,
) {
  const key = action.key;
  const cardUid =
    key !== undefined && !board.items.some((item) => item.uid === key) ? key : nextUid();
  const added = addToPool(
    board,
    [
      {
        title: action.title.trim(),
        imageUrl: action.imageUrl,
        pictureId: action.pictureId ?? null,
        credit: creditOf(action.credit),
        attribution: action.attribution ?? null,
        source: isTmdbPicture(action.attribution, key) ? "TMDB" : "MANUAL",
      },
    ],
    now,
    () => cardUid,
  );
  return {
    cardUid,
    board: action.drafted && added !== board ? toPoolFront(added, cardUid, now) : added,
  };
}

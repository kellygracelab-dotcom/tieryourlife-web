import { FocusedPicture } from "../../ui/FocusedPicture";
import { PrivatePictureOwner } from "../../ui/privatePictureOwner";
import { pickedPicture, pictureBefore } from "../../lib/pickedPictures";
import { useContext, useSyncExternalStore, type CSSProperties } from "react";
import type { PublishedItem } from "../../api/types";
import type { DragState } from "./drag";
import { CardName } from "./CardName";
import { FoldedCorner } from "./fold";
import type { BoardSize } from "./nameFit";
import { sizedFor, TILE_BOX } from "../../lib/pictureSize";

interface DragGhostProps {
  /** The drag as it is right now, the pointer's place included. */
  now: () => DragState;
  /** Told of every change of the drag: the ghost follows each move without the board. */
  subscribe: (onChange: () => void) => () => void;
  items: PublishedItem[];
  board: BoardSize;
  /** The cards their owner wrote something on. */
  noted: ReadonlySet<number>;
}

const TILT = "rotate(-4deg) scale(1.06)";

export function DragGhost({ now, subscribe, items, board, noted }: DragGhostProps) {
  const owner = useContext(PrivatePictureOwner);
  const state = useSyncExternalStore(subscribe, now, now);
  if (state.phase !== "dragging") return null;
  const card = items[state.item];
  if (card === undefined) return null;
  const { at, grab } = state;
  const before = pictureBefore(card.imageUrl);
  // The ghost sits exactly where the card was, so the card appears to be the
  // thing moving. The tilt lives here rather than in CSS `rotate`/`scale`:
  // those apply before `transform`, which would spin the card around a point
  // near the page's corner instead of its own centre.
  const style: CSSProperties = {
    transform: `translate(${at.x - grab.x}px, ${at.y - grab.y}px) ${TILT}`,
    ...(grab.width > 0 && grab.height > 0 ? { width: grab.width, height: grab.height } : {}),
  };
  return (
    <div
      className={noted.has(state.item) ? "ghost noted" : "ghost"}
      style={style}
      aria-hidden="true"
    >
      {card.imageUrl !== null ? (
        <FocusedPicture
          {...sizedFor(card.imageUrl, TILE_BOX)}
          preview={pickedPicture(card.imageUrl, owner)}
          before={before === undefined ? undefined : sizedFor(before, TILE_BOX)}
          focus={card.pictureFocus}
        />
      ) : (
        <CardName title={card.title} board={board} onBoard />
      )}
      {noted.has(state.item) && <FoldedCorner />}
    </div>
  );
}

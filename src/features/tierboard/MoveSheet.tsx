import { useSaid } from "../../lib/authorsWords";
import { letterKept } from "../../lib/translator";
import { useId, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import type { PublishedTier } from "../../api/types";
import { strings } from "../../strings";
import { Icon } from "../../ui/Icon";
import { useModal } from "../../ui/useModal";
import { hasCaption, shownLight } from "../../lib/tierColour";
import { forWhiteLetter } from "../../lib/whiteLetter";
import { ExpandMark } from "./ExpandMark";
import type { SmallPicture } from "./pictureFit";
import { WholePicture } from "./WholePicture";

/** A tier's label this long at most stands in a grid of equal buttons; longer ones take their own width. */
const LETTERS = 3;

interface MoveSheetProps {
  /** The card's name, which is the sheet's title. */
  name: string;
  /** The card's picture, whole over the name; a press shows it over the window. Null for a card without one. */
  picture?: { url: string; small: () => SmallPicture | null; onView: () => void } | null;
  /** Open: the card's own page, on a list of one's own. */
  onOpen?: (() => void) | undefined;
  /** About the picture: who made it, its licence, the page it is from. */
  onAbout?: (() => void) | undefined;
  /** The page the picture is from, in a new tab. */
  onOpenPage?: (() => void) | undefined;
  /** Adjust picture: which part of it the tile shows. */
  onAdjust?: (() => void) | undefined;
  tiers: readonly PublishedTier[];
  /** Where the card is now, or null in the pool. */
  current: number | null;
  onPlace: (tier: number) => void;
  onUnplace: () => void;
  /** Rename: the owner's, on any card of their own list (night pass W22). */
  onRename?: (() => void) | undefined;
  onRemove?: () => void;
  onClose: () => void;
}

/**
 * A card's window on a phone, by a double tap (Designer, 25.12; the same on
 * the app): its picture whole, its name with About the picture, MOVE TO A
 * TIER with every tier a button in its colour, the current one ringed, then
 * Back to the deck, Open its page, Rename and Adjust picture, and last, under
 * a line and red, Remove from list. The picture gives its height to the tiers
 * where the window is low; the name and the tiers do not scroll away, the
 * rows under them do. It lies on the body, not in the tile, so a pool that
 * scrolls cannot clip it; the cross, a press outside and Escape close it, and
 * the keyboard gets what `useModal` gives every dialog.
 */
export function MoveSheet({
  name,
  picture = null,
  onOpen,
  onAbout,
  onOpenPage,
  onAdjust,
  tiers,
  current,
  onPlace,
  onUnplace,
  onRename,
  onRemove,
  onClose,
}: MoveSheetProps) {
  const said = useSaid();
  const id = useId();
  const box = useRef<HTMLDivElement>(null);

  useModal(box, onClose, ".move-sheet__tier:not([disabled]), button:not([disabled])");

  // Read off the tile once, as the window opens.
  const [small] = useState(() => picture?.small() ?? null);
  const words = tiers.some(
    (tier) => Array.from(tier.label).length > LETTERS || hasCaption(tier.caption),
  );
  const rows = [
    onOpen !== undefined && (
      <button key="open" type="button" className="move-sheet__row" onClick={onOpen}>
        <Icon name="menu_book" className="move-sheet__row-icon" />
        {strings.note.open}
      </button>
    ),
    current !== null && (
      <button key="back" type="button" className="move-sheet__row" onClick={onUnplace}>
        <Icon name="arrow_downward" className="move-sheet__row-icon" />
        {strings.boards.backToPool}
      </button>
    ),
    onOpenPage !== undefined && (
      <button key="page" type="button" className="move-sheet__row" onClick={onOpenPage}>
        <Icon name="open_in_new" className="move-sheet__row-icon" />
        {strings.link.openPage}
      </button>
    ),
    onRename !== undefined && (
      <button key="rename" type="button" className="move-sheet__row" onClick={onRename}>
        <Icon name="edit" className="move-sheet__row-icon" />
        {strings.card.rename}
      </button>
    ),
    onAdjust !== undefined && (
      <button key="adjust" type="button" className="move-sheet__row" onClick={onAdjust}>
        <Icon name="tune" className="move-sheet__row-icon" />
        {strings.cover.adjustPicture}
      </button>
    ),
    onRemove !== undefined && (
      <button
        key="remove"
        type="button"
        className="move-sheet__row move-sheet__row--danger"
        onClick={onRemove}
      >
        <Icon name="delete" className="move-sheet__row-icon" />
        {strings.boards.removeFromList}
      </button>
    ),
  ].filter(Boolean);

  return createPortal(
    <div
      className="scrim"
      onClick={onClose}
      // A double click opens the sheet with its first click; its second lands
      // here and must neither close the sheet nor press the row under it.
      onClickCapture={(event) => {
        if (event.detail > 1) event.stopPropagation();
      }}
    >
      <div
        ref={box}
        className={
          picture === null ? "dialog move-sheet" : "dialog move-sheet move-sheet--pictured"
        }
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${id}-title`}
        onClick={(event) => event.stopPropagation()}
      >
        <button
          type="button"
          className="move-sheet__close"
          aria-label={strings.rankings.close}
          onClick={onClose}
        >
          <Icon name="close" />
        </button>
        {picture !== null && (
          <button
            type="button"
            className="move-sheet__picture"
            aria-label={strings.look.view}
            onClick={(event) => {
              // Safari gives a tapped button no focus, and the view gives it back to what had it.
              event.currentTarget.focus();
              picture.onView();
            }}
          >
            <WholePicture url={picture.url} alt="" small={small} />
            <span className="move-sheet__larger">
              <ExpandMark />
            </span>
          </button>
        )}
        <div className="move-sheet__main">
          <div className="move-sheet__head">
            <h2 id={`${id}-title`} className="dialog__title move-sheet__title">
              {name}
            </h2>
            {onAbout && (
              <button type="button" className="move-sheet__link" onClick={onAbout}>
                {strings.link.about}
              </button>
            )}
          </div>
          <p className="move-sheet__who">{strings.boards.moveTo}</p>
          <ul
            className={words ? "move-sheet__tiers move-sheet__tiers--words" : "move-sheet__tiers"}
          >
            {tiers.map((tier, index) => (
              <li key={`${index}-${tier.label}`}>
                <button
                  type="button"
                  className="move-sheet__tier band"
                  style={
                    {
                      // A white letter reads on it, as on One by one's buttons.
                      "--band-light": forWhiteLetter(shownLight(tier.colorLight)),
                      "--band-dark": tier.colorDark,
                    } as CSSProperties
                  }
                  disabled={index === current}
                  onClick={() => onPlace(index)}
                >
                  <bdi
                    className="move-sheet__label"
                    {...said(tier.label)}
                    {...letterKept(tier.label)}
                  >
                    {tier.label}
                  </bdi>
                  {hasCaption(tier.caption) && (
                    <bdi className="move-sheet__caption" {...said(tier.caption ?? "")}>
                      {tier.caption}
                    </bdi>
                  )}
                  {index === current && (
                    <span className="visually-hidden">{strings.boards.currentTier}</span>
                  )}
                </button>
              </li>
            ))}
          </ul>
          {rows.length > 0 && (
            <div
              className="move-sheet__rows"
              style={{ "--rows": Math.min(rows.length, 2) } as CSSProperties}
            >
              {rows}
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}

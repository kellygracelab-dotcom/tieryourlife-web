import {
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { strings } from "../../strings";
import { Button } from "../../ui/Button";
import { Icon } from "../../ui/Icon";
import { useModal } from "../../ui/useModal";
import { lessMotion } from "./media";
import { LEAVE_MS, LEAVE_REDUCED_MS, SheetArrival, SheetLeave } from "./sheet";
import "./play.css";

interface PlaySheetProps {
  title: string;
  /** A page reached from another: an arrow back at the start of the title row. */
  onBack?: () => void;
  /** Under the title: what the game is over. */
  subtitle?: ReactNode;
  children: ReactNode;
  /** Pinned to the sheet's foot, under whatever scrolls. */
  footer?: ReactNode;
  /** The buttons; a SheetCancel among them closes the sheet as the scrim and Escape do. */
  actions: ReactNode;
  /** Called once the sheet has gone. */
  onClose: () => void;
  /** A selector for what takes the focus on open; the first control otherwise. */
  focus?: string;
  /** At the end of the title row: the picker's cards chip. */
  aside?: ReactNode;
  /** Under the buttons: Paused's note that the game is kept. */
  after?: ReactNode;
  /** The picker's 640 instead of 520, for its four games side by side (Designer's variant B). */
  wide?: boolean;
  /** A class of its own, for what one sheet lays out otherwise. */
  className?: string;
}

/**
 * The one container the picker, the choice of cards and "Paused" share: a dialog 520
 * wide on a scrim, a sheet from the bottom with a handle below 600, as the
 * app's. It comes in and goes out with the design's motion. The focus moves
 * in, stays in, and goes back to the Play button when it closes; Escape and
 * the scrim close it.
 */
export function PlaySheet({
  title,
  onBack,
  subtitle,
  children,
  footer,
  actions,
  onClose,
  focus,
  aside,
  after,
  wide = false,
  className,
}: PlaySheetProps) {
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const arriving = useContext(SheetArrival);
  const [leaving, setLeaving] = useState(false);
  const leave = () => setLeaving(true);
  useModal(box, leave, focus, onClose);

  // The board behind hears its keys on the window: 1 placed its picked card
  // and Ctrl+Z undid a move under the scrim. A key stops at the document,
  // after the sheet's own controls have had it; Escape and Tab go on to
  // useModal, on the window too.
  useEffect(() => {
    const hold = (event: KeyboardEvent) => {
      if (event.key !== "Escape" && event.key !== "Tab") event.stopPropagation();
    };
    document.addEventListener("keydown", hold);
    return () => document.removeEventListener("keydown", hold);
  }, []);

  // Gone once the exit has played; the latest onClose is the one called.
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });
  useEffect(() => {
    if (!leaving) return;
    const timer = setTimeout(() => close.current(), lessMotion() ? LEAVE_REDUCED_MS : LEAVE_MS);
    return () => clearTimeout(timer);
  }, [leaving]);

  const motion = leaving ? " play-scrim--leaving" : arriving ? " play-scrim--arriving" : "";
  return createPortal(
    <div
      className={`scrim play-scrim${motion}`}
      onClick={leave}
      // Closed is closed: a press meant for the page behind, while the sheet
      // goes out, chose cards or started a game on the control under it.
      onClickCapture={(event) => {
        if (!leaving) return;
        event.preventDefault();
        event.stopPropagation();
      }}
    >
      <div
        ref={box}
        className={["dialog play-sheet", wide && "play-sheet--wide", className]
          .filter(Boolean)
          .join(" ")}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${id}-title`}
        onClick={(event) => event.stopPropagation()}
      >
        <span
          className="play-sheet__handle"
          aria-hidden="true"
          onPointerDown={(event) => box.current !== null && dragDown(event, box.current, leave)}
        />
        <div className="play-sheet__scroll">
          <div
            className={
              onBack === undefined ? "play-sheet__head" : "play-sheet__head play-sheet__head--back"
            }
          >
            {onBack !== undefined && (
              <button
                type="button"
                className="play-sheet__back"
                aria-label={strings.play.back}
                onClick={onBack}
              >
                <Icon name="arrow_back" />
              </button>
            )}
            <h2 id={`${id}-title`} className="dialog__title">
              {title}
            </h2>
            {aside}
          </div>
          {subtitle !== undefined && <p className="play-sheet__subtitle">{subtitle}</p>}
          {children}
        </div>
        {footer}
        <div className="dialog__actions play-sheet__actions">
          <SheetLeave.Provider value={leave}>{actions}</SheetLeave.Provider>
        </div>
        {after}
      </div>
    </div>,
    document.body,
  );
}

/** How far the handle is pulled before the sheet goes when it is let go. */
export const DRAG_CLOSE_PX = 80;

/**
 * The handle of a sheet from the bottom, as the app's: the sheet follows a
 * finger or a mouse down, goes when let go far enough down, and comes back
 * up otherwise.
 */
function dragDown(
  event: ReactPointerEvent<HTMLSpanElement>,
  sheet: HTMLElement,
  leave: () => void,
): void {
  const move = (by: number) => {
    sheet.style.transform = by > 0 ? `translateY(${by}px)` : "";
  };
  const handle = event.currentTarget;
  const from = event.clientY;
  handle.setPointerCapture?.(event.pointerId);
  const onMove = (moved: PointerEvent) => move(moved.clientY - from);
  const onUp = (up: PointerEvent) => {
    handle.removeEventListener("pointermove", onMove);
    handle.removeEventListener("pointerup", onUp);
    handle.removeEventListener("pointercancel", onUp);
    if (up.type === "pointerup" && up.clientY - from >= DRAG_CLOSE_PX) leave();
    else move(0);
  };
  handle.addEventListener("pointermove", onMove);
  handle.addEventListener("pointerup", onUp);
  handle.addEventListener("pointercancel", onUp);
}

/** "Cancel" in a sheet's buttons: the sheet goes, exit and all. */
export function SheetCancel() {
  const leave = useContext(SheetLeave);
  return <Button onClick={leave}>{strings.play.cancel}</Button>;
}

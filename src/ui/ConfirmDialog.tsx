import { useEffect, useId, useRef, useState, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { useModal } from "./useModal";

interface ConfirmDialogProps {
  title: string;
  body: ReactNode;
  /** The destructive action's words; `busyLabel` while it is under way. */
  confirmLabel: string;
  busyLabel?: string;
  cancelLabel: string;
  /** While the action is under way nothing dismisses the dialog. */
  busy?: boolean;
  narrow?: boolean;
  /** What went wrong the last time, shown above the buttons. */
  trouble?: ReactNode;
  /**
   * "danger" (the default) for what cannot be undone; "plain" for a filled
   * button that only agrees to something, as accepting the rules.
   */
  tone?: "danger" | "plain";
  /**
   * The title and the body scroll above buttons that stay; when they do not
   * fit, a line sits over the buttons and the last lines fade until the end.
   */
  scrolls?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/**
 * "Are you sure?" before something that cannot be undone. Cancel takes the
 * focus, not the destructive button, for anybody who pressed Enter before
 * reading; Tab stays inside; closing hands the focus back to whatever opened it.
 */
export function ConfirmDialog({
  title,
  body,
  confirmLabel,
  busyLabel,
  cancelLabel,
  busy = false,
  narrow = false,
  trouble,
  tone = "danger",
  scrolls = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const titleId = useId();
  const box = useRef<HTMLDivElement>(null);
  const reading = useRef<HTMLDivElement>(null);
  const { overflows, atEnd } = useScrollEnd(scrolls ? reading : null);
  useModal(
    box,
    () => {
      if (!busy) onCancel();
    },
    ".confirm__cancel",
  );

  const head = (
    <>
      <h2 id={titleId} className="dialog__title">
        {title}
      </h2>
      <div className="dialog__body">{body}</div>
    </>
  );
  const classes = [
    "dialog",
    narrow && "dialog--narrow",
    scrolls && "dialog--scrolls",
    scrolls && overflows && "dialog--overflows",
    scrolls && overflows && !atEnd && "dialog--more",
  ]
    .filter(Boolean)
    .join(" ");
  return createPortal(
    <div className="scrim" onClick={busy ? undefined : onCancel}>
      <div
        ref={box}
        className={classes}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(event) => event.stopPropagation()}
      >
        {scrolls ? (
          <div ref={reading} className="dialog__reading">
            {head}
          </div>
        ) : (
          head
        )}
        {trouble}
        <div className="dialog__actions">
          <button
            type="button"
            className="btn btn--text confirm__cancel"
            onClick={onCancel}
            disabled={busy}
          >
            <span>{cancelLabel}</span>
          </button>
          <button
            type="button"
            className={tone === "plain" ? "btn btn--filled" : "btn dialog__danger"}
            onClick={onConfirm}
            disabled={busy}
          >
            <span>{busy && busyLabel !== undefined ? busyLabel : confirmLabel}</span>
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/**
 * Whether an element's content is taller than it, and whether it is scrolled
 * to the end: read on scrolling, on a change of its size or its content's
 * (a narrow window, a large font, the trouble shown), and at once.
 */
function useScrollEnd(target: RefObject<HTMLElement | null> | null): {
  overflows: boolean;
  atEnd: boolean;
} {
  const [state, setState] = useState({ overflows: false, atEnd: true });
  useEffect(() => {
    const element = target?.current;
    if (!element) return;
    const read = () => {
      const overflows = element.scrollHeight > element.clientHeight + 1;
      const atEnd = element.scrollTop + element.clientHeight >= element.scrollHeight - 1;
      setState((was) =>
        was.overflows === overflows && was.atEnd === atEnd ? was : { overflows, atEnd },
      );
    };
    read();
    element.addEventListener("scroll", read, { passive: true });
    window.addEventListener("resize", read);
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(read);
    observer?.observe(element);
    for (const child of Array.from(element.children)) observer?.observe(child);
    return () => {
      element.removeEventListener("scroll", read);
      window.removeEventListener("resize", read);
      observer?.disconnect();
    };
  }, [target]);
  return state;
}

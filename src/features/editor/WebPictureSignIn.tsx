import { useId, useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { strings } from "../../strings";
import { Icon } from "../../ui/Icon";
import { Button } from "../../ui/Button";
import { useModal } from "../../ui/useModal";

export function WebPictureSignIn({
  trigger,
  onClose,
  onSignIn,
}: {
  trigger: HTMLButtonElement;
  onClose: () => void;
  onSignIn: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const backdrop = useRef<HTMLDivElement>(null);
  const title = useId();
  const body = useId();
  useModal(box, onClose, "h2");

  useLayoutEffect(() => {
    const frame = backdrop.current;
    const panel = box.current;
    if (!frame || !panel) return;
    const search =
      trigger.closest('[aria-modal="true"]') ?? trigger.closest(".cards__found") ?? trigger;
    const view = window.visualViewport;
    const place = () => {
      const top = view?.offsetTop ?? 0;
      const height = view?.height ?? window.innerHeight;
      frame.style.setProperty("--view-top", top + "px");
      frame.style.setProperty("--view-height", height + "px");
      const area = search.getBoundingClientRect();
      const width = frame.clientWidth;
      const center = (start: number, end: number, available: number, size: number) =>
        Math.max(
          size / 2 + 8,
          Math.min(available - size / 2 - 8, (Math.max(0, start) + Math.min(available, end)) / 2),
        );
      frame.style.setProperty(
        "--search-offset-x",
        center(area.left, area.right, width, panel.offsetWidth) - width / 2 + "px",
      );
      frame.style.setProperty(
        "--search-offset-y",
        center(area.top - top, area.bottom - top, height, panel.offsetHeight) - height / 2 + "px",
      );
    };
    place();
    view?.addEventListener("resize", place);
    view?.addEventListener("scroll", place);
    window.addEventListener("resize", place);
    return () => {
      view?.removeEventListener("resize", place);
      view?.removeEventListener("scroll", place);
      window.removeEventListener("resize", place);
    };
  }, [trigger]);

  return createPortal(
    <div
      ref={backdrop}
      className="scrim web-picture-signin"
      onClick={(event) => {
        event.stopPropagation();
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={box}
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={title}
        aria-describedby={body}
        onKeyDown={(event) => {
          if (event.key !== "Escape") return;
          // A portal still bubbles through the underlying mobile Add sheet.
          event.preventDefault();
          event.stopPropagation();
          onClose();
        }}
      >
        <h2 tabIndex={-1} id={title} className="dialog__title">
          {strings.new.webPictureSignIn}
        </h2>
        <p id={body} className="dialog__body">
          {strings.new.webPictureCopy}
        </p>
        <div className="dialog__actions">
          <Button variant="filled" onClick={onSignIn}>
            {strings.nav.signIn}
          </Button>
        </div>
        <button
          type="button"
          className="web-picture-signin__close"
          aria-label={strings.publishWindow.close}
          onClick={onClose}
        >
          <Icon name="close" />
        </button>
      </div>
    </div>,
    document.body,
  );
}

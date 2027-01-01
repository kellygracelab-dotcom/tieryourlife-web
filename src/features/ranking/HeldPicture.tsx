import { useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import { strings } from "../../strings";
import { Icon } from "../../ui/Icon";
import { followHands } from "../../ui/pictureGestures";
import { useModal } from "../../ui/useModal";
import "./held.css";

interface HeldPictureProps {
  url: string;
  title: string;
  /** To be held and saved by hand; otherwise to be looked at, and come closer to. */
  toHold: boolean;
  onClose: () => void;
}

/**
 * The drawn picture over the whole window. To be looked at, two fingers, a
 * double tap or a double click come closer and a swipe down closes it. To be
 * held and saved by hand, or taken as a screenshot, for a browser inside
 * another app (Threads, Instagram), which downloads nothing and does not say
 * so (Coordinator, 26.12.2026), it says how, and leaves the finger to the
 * browser. The cross, Escape and Back close it.
 */
export function HeldPicture({ url, title, toHold, onClose }: HeldPictureProps) {
  const box = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const picture = useRef<HTMLImageElement>(null);
  const close = useRef(onClose);
  useModal(box, onClose);
  useEffect(() => {
    if (toHold || stage.current === null) return;
    return followHands({
      stage: stage.current,
      picture: () => picture.current,
      onSwipe: (way) => {
        if (way === "down") close.current();
      },
    });
  }, [toHold]);
  return (
    <div
      ref={box}
      className={toHold ? "held-picture" : "held-picture held-picture--look"}
      role="dialog"
      aria-modal="true"
      aria-label={toHold ? strings.share.savePicture : strings.look.view}
      onKeyDown={(event) => {
        // Tab goes round inside, by useModal; no other key is for the page underneath.
        if (event.key === "Tab") return;
        event.stopPropagation();
        if (event.key === "Escape") onClose();
      }}
    >
      <button
        type="button"
        className="held-picture__close"
        aria-label={strings.rankings.close}
        onClick={onClose}
      >
        <Icon name="close" />
      </button>
      <div ref={stage} className="held-picture__stage">
        <img
          ref={picture}
          className="held-picture__picture"
          src={url}
          alt={title}
          draggable={toHold}
        />
      </div>
      {toHold && <p className="held-picture__hint">{strings.share.holdToSave}</p>}
    </div>
  );
}

/** The bytes in the address itself: the app around the page cannot read a blob of the page's. */
const dataUrl = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error("the picture could not be read"));
    reader.readAsDataURL(blob);
  });

/** Opened from the code that has the picture, over whichever page asked for it. */
export async function showPicture(
  blob: Blob,
  title: string,
  { toHold }: { toHold: boolean },
): Promise<void> {
  const url = await dataUrl(blob);
  const place = document.createElement("div");
  document.body.append(place);
  const root = createRoot(place);
  const close = () => {
    root.unmount();
    place.remove();
  };
  root.render(<HeldPicture url={url} title={title} toHold={toHold} onClose={close} />);
}

import { useRef } from "react";
import { createRoot } from "react-dom/client";
import { strings } from "../../strings";
import { Icon } from "../../ui/Icon";
import { useModal } from "../../ui/useModal";
import "./held.css";

interface HeldPictureProps {
  url: string;
  title: string;
  onClose: () => void;
}

/**
 * The drawn picture over the whole window, to be held and saved by hand, or
 * taken as a screenshot: for a browser inside another app (Threads,
 * Instagram), which downloads nothing and does not say so (Coordinator,
 * 26.12.2026). The cross, Escape and Back close it.
 */
export function HeldPicture({ url, title, onClose }: HeldPictureProps) {
  const box = useRef<HTMLDivElement>(null);
  useModal(box, onClose);
  return (
    <div
      ref={box}
      className="held-picture"
      role="dialog"
      aria-modal="true"
      aria-label={strings.share.savePicture}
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
      <div className="held-picture__stage">
        <img className="held-picture__picture" src={url} alt={title} />
      </div>
      <p className="held-picture__hint">{strings.share.holdToSave}</p>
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

/** Opened from the code that draws the picture, over whichever page asked for it. */
export async function showHeldPicture(blob: Blob, title: string): Promise<void> {
  const url = await dataUrl(blob);
  const place = document.createElement("div");
  document.body.append(place);
  const root = createRoot(place);
  const close = () => {
    root.unmount();
    place.remove();
  };
  root.render(<HeldPicture url={url} title={title} onClose={close} />);
}

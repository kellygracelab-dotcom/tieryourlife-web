import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { isReadable, mediaSrc } from "../../../functions/src/publicMedia";
import type { Size } from "../../lib/framing";
import { largeCopy } from "../../lib/pictureSize";
import { hasCome, pictureCame, sizeCame } from "../../lib/picturesCome";
import { MediaImage } from "../../ui/MediaImage";
import { aheadFor } from "./pictureAhead";
import { likelyLarge, pixelsWide, wholeSize, type SmallPicture } from "./pictureFit";
import "./picture.css";

/** A little longer than the large copy's fade over the small one (picture.css, 160 ms). */
const FADED_MS = 200;

interface WholePictureProps {
  /** The card's picture, by the address the card keeps. */
  url: string;
  /** What it is, for a screen reader; empty where the words beside it say so. */
  alt: string;
  /** The small copy the board shows already: it stands in until the large one has come. */
  small: SmallPicture | null;
  /** The picture's own box, moved and made larger by the hands. */
  frame?: RefObject<HTMLSpanElement | null>;
  /** The large copy is on the screen, of this many pixels of its own. */
  onCame?: (own: Size) => void;
  /** Neither copy can be shown. */
  onGone?: () => void;
}

/** A picture that has come: the address it came by, and its own pixels. */
interface Came extends Size {
  src: string;
}

/**
 * A card's picture whole in the room it is given, never cut as its tile cuts
 * it and never stretched past 1.25 times its own pixels (Designer, 25.12):
 * where the file is small the room stays empty round it. The copy is picked
 * for the room and the screen's density; until it comes the small one stands
 * there, at the size the large one will have.
 */
export function WholePicture({ url, alt, small, frame, onCame, onGone }: WholePictureProps) {
  const room = useRef<HTMLSpanElement>(null);
  const [box, setBox] = useState<Size | null>(null);
  const [came, setCame] = useState<Came | null>(null);
  // The large copy failed: the address the card keeps is tried, then the small one stays.
  const [failed, setFailed] = useState<readonly string[]>([]);
  useLayoutEffect(() => {
    const element = room.current;
    if (element === null) return;
    const measure = () => {
      const { clientWidth: width, clientHeight: height } = element;
      setBox((was) => (was?.width === width && was.height === height ? was : { width, height }));
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const density = window.devicePixelRatio || 1;
  const pixels = box === null ? null : pixelsWide(box, came ?? small, density);
  const wanted = pixels === null ? null : (aheadFor(url, pixels) ?? largeCopy(url, pixels));
  const src = [wanted, url].find((one) => one !== null && !failed.includes(one)) ?? null;
  // Seen on this visit already, it is drawn at its own size from the first frame.
  const known = src === null ? null : sizeCame(src);
  const own = came?.src === src ? came : known;
  const shape = own ?? came ?? (small === null ? null : likelyLarge(small));
  const size = box === null || shape === null ? null : wholeSize(box, shape, density);
  const drawn = size !== null && size.width > 0 ? size : null;
  const drawnLarge = src !== null && came?.src === src;
  // The one under it stays until the large one has faded in over it, whole.
  const [covered, setCovered] = useState<string | null>(null);
  useEffect(() => {
    if (!drawnLarge) return;
    const timer = setTimeout(() => setCovered(src), FADED_MS);
    return () => clearTimeout(timer);
  }, [drawnLarge, src]);
  const under =
    src !== null && covered === src
      ? null
      : came !== null && came.src !== src
        ? came.src
        : (small?.src ?? null);

  return (
    <span className="whole" ref={room}>
      <span
        className="whole__frame"
        ref={frame}
        style={drawn === null ? undefined : { width: drawn.width, height: drawn.height }}
      >
        {under !== null && (
          // The very address the tile shows, so it is there at once.
          <img
            className="whole__picture"
            src={mediaSrc(under)}
            alt=""
            draggable={false}
            crossOrigin={isReadable(mediaSrc(under)) ? "anonymous" : undefined}
          />
        )}
        {src !== null && box !== null && (
          <MediaImage
            key={src}
            className="whole__picture whole__large"
            src={src}
            alt={alt}
            draggable={false}
            // Come already, asked for ahead or seen before: there from the first frame, with no fade.
            style={drawnLarge || hasCome(src) ? undefined : { opacity: 0 }}
            onLoad={(event) => {
              const { naturalWidth: width, naturalHeight: height } = event.currentTarget;
              if (width > 0 && height > 0) {
                pictureCame(src, { width, height });
                setCame({ src, width, height });
              }
              onCame?.({ width, height });
            }}
            onError={() => {
              setFailed((was) => [...was, src]);
              if (small === null && came === null && (src === url || failed.includes(url))) {
                onGone?.();
              }
            }}
          />
        )}
      </span>
    </span>
  );
}

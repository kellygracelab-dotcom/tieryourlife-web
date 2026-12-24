import { useCallback, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { isCentre, placedBox, shownFocus, type CoverFocus } from "../lib/coverFocus";
import type { Size } from "../lib/framing";
import { zoomedSizes } from "../lib/pictureSize";
import { MediaImage } from "./MediaImage";
import { hasCome, pictureCame, sizeCame } from "../lib/picturesCome";
import "./FocusedPicture.css";

interface FocusedPictureProps {
  src: string;
  preview?: HTMLCanvasElement | undefined;
  /** The same picture at the address it was shown from before: it stays until `src` has come. */
  before?: { src: string; srcSet?: string; sizes?: string } | undefined;
  /** Larger copies for sharper screens, as sizedFor gives them. */
  srcSet?: string;
  /** The width the copy is picked for, as sizedFor gives it; a zoomed focus widens it. */
  sizes?: string;
  focus: CoverFocus | null | undefined;
  className?: string;
  alt?: string;
  loading?: "lazy" | "eager";
  /** A picture the page opens on: asked for before the others. */
  fetchPriority?: "high" | "low" | "auto";
  draggable?: boolean;
  /** Asked for so a canvas may read it ("anonymous"), as a glued collage draws it. */
  crossOrigin?: "anonymous";
  /** It has come, in [image]. */
  onLoad?: (image: HTMLImageElement) => void;
  onError?: () => void;
}

/**
 * A picture filling its box, cropped where its focus says (the SPEC's frame
 * for the box's own shape). Without a focus it shows as its shape has it: a
 * tall one high, where faces and titles sit, any other in the middle, the
 * plain covering picture every cover was before. `className` goes on the box
 * that clips it, so a picture laid out by its class is laid out the same.
 */
export function FocusedPicture(props: FocusedPictureProps) {
  return <Placed {...props} />;
}

function Placed({
  src,
  preview,
  before,
  srcSet,
  sizes,
  focus,
  className,
  alt = "",
  loading,
  fetchPriority,
  draggable,
  crossOrigin,
  onLoad,
  onError,
}: FocusedPictureProps) {
  const box = useRef<HTMLSpanElement>(null);
  const picture = useRef<HTMLImageElement>(null);
  const [aspect, setAspect] = useState<number | null>(null);
  // A picture that has come on this visit is drawn again at once, at the size
  // it came at: a card moved to another row or lifted under the pointer is
  // drawn anew, and went grey until its load event (Danylo, live, 04.12).
  const [size, setSize] = useState<Size | null>(() => sizeCame(src));
  // The address a picture has come for. Until then, and for good when it
  // fails, it is not drawn: the box's own surface shows, never the browser's
  // broken-picture frame, which some tiles wore while loading (Danylo, 29.11).
  const [came, setCame] = useState<string | null>(() => (!preview && hasCome(src) ? src : null));
  const drawPreview = useCallback(
    (node: HTMLCanvasElement | null) => {
      if (node && preview) node.getContext("2d")?.drawImage(preview, 0, 0);
    },
    [preview],
  );
  // Drawn again at an address that has come, it is in the browser already.
  const [cameBefore] = useState(came);
  // Its size is read once for each address: a copy picked by `sizes` reports
  // it divided by the density `sizes` gave it, and a read again after
  // `sizes` moved placed the picture a rounding elsewhere, which moved
  // `sizes` again (Pizza styles, 29.11; coverSizes.ts).
  const sizeRead = useRef<string | null>(size === null ? null : src);
  // The box's shape places nothing before the picture's own is known: kept
  // aside until then, or a board of 2,000 cards drew every picture a second
  // time as it opened, to no change (23.12).
  const boxAspect = useRef<number | null>(null);
  useLayoutEffect(() => {
    const element = box.current;
    if (element === null) return;
    const measure = () => {
      const { width, height } = element.getBoundingClientRect();
      boxAspect.current = width > 0 && height > 0 ? width / height : null;
      if (sizeRead.current !== null) setAspect(boxAspect.current);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const loaded = (image: HTMLImageElement) => {
    const { naturalWidth: width, naturalHeight: height } = image;
    if (width > 0 && height > 0 && sizeRead.current !== src) {
      sizeRead.current = src;
      setSize({ width, height });
      setAspect(boxAspect.current);
      pictureCame(src, { width, height });
    }
    setCame(src);
    onLoad?.(image);
  };
  // A picture already there before React listened (from the cache, ahead of
  // hydration) sends no load event: it counts as loaded at once, or a caller
  // that waits for it to fade in would keep it hidden.
  const loadedRef = useRef(loaded);
  useLayoutEffect(() => {
    loadedRef.current = loaded;
  });
  // On mount only: a later address is a new load, and its event comes.
  useLayoutEffect(() => {
    const image = picture.current;
    if (image !== null && image.complete && image.naturalWidth > 0) loadedRef.current(image);
  }, []);
  // Until the picture's size and the box's shape are known, it covers as before,
  // and the middle needs nothing else.
  const shown = size === null ? null : shownFocus(focus, size);
  const placed: CSSProperties | undefined =
    size === null || aspect === null || shown === null || isCentre(shown)
      ? undefined
      : {
          position: "absolute",
          maxWidth: "none",
          maxHeight: "none",
          objectFit: "fill",
          ...placedBox(size, aspect, shown),
        };
  const style: CSSProperties | undefined =
    // Transparent, not hidden: a screen reader still hears its name.
    came === src ? placed : { ...placed, opacity: 0 };
  const waits = came !== src;
  return (
    <span
      ref={box}
      className={className === undefined ? "focused-picture" : `focused-picture ${className}`}
    >
      {preview && waits && (
        <canvas
          className="focused-picture__preview"
          ref={drawPreview}
          width={preview.width}
          height={preview.height}
          style={placed}
          aria-hidden="true"
        />
      )}
      {/* By its address: the very image that showed it goes on showing it. */}
      {!preview && waits && before !== undefined && before.src !== src && hasCome(before.src) && (
        <MediaImage
          key={before.src}
          className="focused-picture__before"
          {...before}
          alt=""
          draggable={draggable}
          crossOrigin={crossOrigin}
          style={placed}
        />
      )}
      <MediaImage
        key={src}
        src={src}
        srcSet={srcSet}
        sizes={zoomedSizes(sizes, focus?.zoom)}
        alt={alt}
        // One in the browser already is asked for at once, not when a lazy
        // picture's turn comes, which left it empty a frame or more.
        loading={cameBefore === src || preview ? undefined : loading}
        fetchPriority={fetchPriority}
        draggable={draggable}
        crossOrigin={crossOrigin}
        ref={picture}
        onError={() => {
          setCame((was) => (was === src ? null : was));
          onError?.();
        }}
        style={style}
        onLoad={(event) => loaded(event.currentTarget)}
      />
    </span>
  );
}

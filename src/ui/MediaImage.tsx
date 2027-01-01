import {
  useContext,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
} from "react";
import {
  isReadable,
  mediaSrc,
  plainAddress,
  srcSetOnPicturesSite,
} from "../../functions/src/publicMedia";
import { useCoverSizes } from "./coverSizes";
import { isTurnOpen, PictureTurn, screenPictureAsked } from "./pictureTurn";
import { PrivatePictureOwner } from "./privatePictureOwner";
import { privatePicturePath } from "../lib/privatePictureRef";
import { pictureCame, pictureFailed } from "../lib/picturesCome";

type ImageProps = ComponentProps<"img">;

/**
 * One object address for each private picture's bytes while any image shows
 * it, and a moment after: an image drawn again for the same picture (its card
 * moved to another row, its ghost under the pointer) has it at once, the
 * browser holding it already, rather than an empty frame while the bytes are
 * read again and a new address made (Danylo, live, 04.12).
 */
const shared = new Map<
  string,
  { url: string; users: number; drop: ReturnType<typeof setTimeout> | null }
>();
/** How long an address no image shows is kept for one drawn again. */
const SHARED_GRACE_MS = 5_000;

/** The address shown for `path` now, held for one more image; undefined when there is none. */
function holdShared(path: string): string | undefined {
  const entry = shared.get(path);
  if (entry === undefined) return undefined;
  if (entry.drop !== null) clearTimeout(entry.drop);
  entry.drop = null;
  entry.users++;
  return entry.url;
}

/** The address a private picture is on the screen by now, for a canvas to read it again; undefined when it is not. */
export const shownPrivatePicture = (path: string): string | undefined => shared.get(path)?.url;

/** An address for `bytes`, held for one image: the one already shown for `path` if there is one. */
function shareBytes(path: string, bytes: Blob): string {
  const held = holdShared(path);
  if (held !== undefined) return held;
  const url = URL.createObjectURL(bytes);
  shared.set(path, { url, users: 1, drop: null });
  return url;
}

/** One image no longer shows `path`: its address goes a moment after the last one. */
function releaseShared(path: string): void {
  const entry = shared.get(path);
  if (entry === undefined || --entry.users > 0) return;
  entry.drop = setTimeout(() => {
    if (shared.get(path) !== entry || entry.users > 0) return;
    shared.delete(path);
    URL.revokeObjectURL(entry.url);
  }, SHARED_GRACE_MS);
}

function PrivateImage({ path, loading, ref, ...props }: ImageProps & { path: string }) {
  const owner = useContext(PrivatePictureOwner);
  const mine = owner !== null && path.startsWith("users/" + owner + "/pictures/");
  const image = useRef<HTMLImageElement>(null);
  useImperativeHandle(ref, () => image.current!, []);
  // The address already shown for this picture, from the first frame.
  const [src, setSrc] = useState<string | undefined>(() =>
    mine ? shared.get(path)?.url : undefined,
  );
  useEffect(() => {
    if (!mine) return;
    let active = true;
    let held = false;
    const now = holdShared(path);
    if (now !== undefined) {
      held = true;
      // The same address it was drawn with, unless one came since it was.
      void Promise.resolve(now).then((url) => active && setSrc(url));
    }
    async function load() {
      const bytes = await import("../lib/privatePictureBytes")
        .then(({ privatePictureBytes }) => (active ? privatePictureBytes(path) : null))
        .catch(() => null);
      if (active && bytes) {
        held = true;
        setSrc(shareBytes(path, bytes));
      } else if (active) {
        // Without a blob there is no img.src and no native error event.
        image.current?.dispatchEvent(new Event("error"));
      }
    }
    let observer: IntersectionObserver | undefined;
    // Shown already, there is nothing to read.
    if (
      !held &&
      loading === "lazy" &&
      typeof IntersectionObserver !== "undefined" &&
      image.current
    ) {
      observer = new IntersectionObserver(
        (entries) => {
          if (entries.some((entry) => entry.isIntersecting)) {
            observer?.disconnect();
            void load();
          }
        },
        { rootMargin: "400px" },
      );
      observer.observe(image.current);
    } else if (!held) void load();
    return () => {
      active = false;
      observer?.disconnect();
      // The next effect may immediately reacquire the same decoded URL.
      // Clearing it here blanks the next painted frame during that handoff.
      if (held) releaseShared(path);
    };
  }, [mine, path, loading]);
  return (
    <img
      {...props}
      ref={image}
      loading={loading}
      src={mine && shared.get(path)?.url === src ? src : undefined}
      srcSet={undefined}
    />
  );
}

function PublicImage({ ref, sizes, src, srcSet, ...props }: ImageProps) {
  const image = useRef<HTMLImageElement>(null);
  useImperativeHandle(ref, () => image.current!, []);
  // A card's or a tile's below the screen is not asked for until those on it
  // have come; one on it counts until it has come or failed (pictureTurn.ts).
  const turn = useContext(PictureTurn);
  const held = turn === "later";
  useLayoutEffect(() => {
    const element = image.current;
    if (turn !== "now" || src === undefined || element === null || isTurnOpen()) return;
    if (element.complete && element.naturalWidth > 0) return;
    const done = screenPictureAsked();
    element.addEventListener("load", done);
    element.addEventListener("error", done);
    return () => {
      element.removeEventListener("load", done);
      element.removeEventListener("error", done);
      done();
    };
  }, [turn, src]);
  return (
    <img
      {...props}
      ref={image}
      src={held ? undefined : src}
      srcSet={held ? undefined : srcSet}
      sizes={useCoverSizes(image, sizes, src)}
    />
  );
}

export function MediaImage({ src, onLoad, onError, ...props }: ImageProps) {
  const path = privatePicturePath(src);
  // The address that came to nothing asked for readable, and is asked for plainly.
  const [plain, setPlain] = useState<string | null>(null);
  const asked = src === undefined ? undefined : mediaSrc(src);
  const readable =
    props.crossOrigin === undefined && asked !== undefined && asked !== plain && isReadable(asked);
  // Every picture that comes is remembered by the address it was asked by,
  // so one drawn again there shows at once (picturesCome.ts).
  const came: ImageProps["onLoad"] = (event) => {
    if (src !== undefined) pictureCame(src);
    onLoad?.(event);
  };
  const failed: ImageProps["onError"] = (event) => {
    // On the screen all the same, if it may not be read: that matters more than Share.
    if (readable) {
      setPlain(asked);
      return;
    }
    if (src !== undefined) pictureFailed(src);
    onError?.(event);
  };
  if (path)
    return <PrivateImage key={path} {...props} onLoad={came} onError={failed} path={path} />;
  const plainly = asked !== undefined && asked === plain;
  const srcSet = props.srcSet === undefined ? undefined : srcSetOnPicturesSite(props.srcSet);
  return (
    <PublicImage
      // A new element for the plain try: a changed crossorigin on the old one may not fetch again.
      key={plainly ? "plain" : "readable"}
      {...props}
      {...(readable && { crossOrigin: "anonymous" })}
      onLoad={came}
      onError={failed}
      src={plainly ? plainAddress(asked) : asked}
      srcSet={plainly && srcSet !== undefined ? plainAddress(srcSet) : srcSet}
    />
  );
}

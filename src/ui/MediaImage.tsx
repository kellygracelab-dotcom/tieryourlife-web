import {
  useContext,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
} from "react";
import { mediaSrc, srcSetOnPicturesSite } from "../../functions/src/publicMedia";
import { useCoverSizes } from "./coverSizes";
import { isTurnOpen, PictureTurn, screenPictureAsked } from "./pictureTurn";
import { PrivatePictureOwner } from "./privatePictureOwner";
import { privatePicturePath } from "../lib/privatePictureRef";

type ImageProps = ComponentProps<"img">;

function PrivateImage({ path, loading, ref, ...props }: ImageProps & { path: string }) {
  const owner = useContext(PrivatePictureOwner);
  const mine = owner !== null && path.startsWith("users/" + owner + "/pictures/");
  const image = useRef<HTMLImageElement>(null);
  useImperativeHandle(ref, () => image.current!, []);
  const [src, setSrc] = useState<string>();
  useEffect(() => {
    if (!mine) return;
    let active = true;
    let url: string | undefined;
    async function load() {
      const { privatePictureBytes } = await import("../lib/privatePictureBytes");
      if (!active) return;
      const bytes = await privatePictureBytes(path);
      if (active && bytes) {
        url = URL.createObjectURL(bytes);
        setSrc(url);
      }
    }
    let observer: IntersectionObserver | undefined;
    if (loading === "lazy" && typeof IntersectionObserver !== "undefined" && image.current) {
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
    } else void load();
    return () => {
      active = false;
      observer?.disconnect();
      if (url) URL.revokeObjectURL(url);
      setSrc(undefined);
    };
  }, [mine, path, loading]);
  return (
    <img {...props} ref={image} loading={loading} src={mine ? src : undefined} srcSet={undefined} />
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

export function MediaImage({ src, ...props }: ImageProps) {
  const path = privatePicturePath(src);
  if (path) return <PrivateImage key={path} {...props} path={path} />;
  return (
    <PublicImage
      {...props}
      src={src === undefined ? undefined : mediaSrc(src)}
      srcSet={props.srcSet === undefined ? undefined : srcSetOnPicturesSite(props.srcSet)}
    />
  );
}

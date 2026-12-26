import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { CoverFocus } from "../lib/coverFocus";
import { FocusedPicture } from "./FocusedPicture";
import { hasCome } from "../lib/picturesCome";
import { strings } from "../strings";
import "./ListArt.css";
import { painted, shownLight } from "../lib/tierColour";
import { mosaicImage, sizedFor } from "../lib/pictureSize";
import { PICTURE_WAIT_MS } from "../lib/pictureWait";
import { useDensity } from "../lib/useDensity";
import { onceOnScreen } from "./onceOnScreen";
import {
  askReadable,
  cameUnreadable,
  GLUED_MIN,
  gluedBroken,
  gluedKept,
  gluedKey,
  gluedNow,
  gluedScale,
  checkedGlued,
  partialKey,
  glueLater,
  lookCame,
  lookOf,
  type BoardLook,
  type Shape,
} from "../lib/gluedCollage";

interface ListArtProps {
  cover: string | null;
  /** Which part of the cover shows; none for the middle. */
  focus?: CoverFocus | null;
  previews: string[];
  /** Where each collage picture is looked at, by its address, as its card has it; the rest by their default. */
  cellFocus?: ReadonlyMap<string, CoverFocus>;
  /** A published list's: where each preview is cut, by its place (null: its default). */
  previewFocus?: readonly (CoverFocus | null)[] | undefined;
  /**
   * A published list's collage as one picture (its summary's collageUrl):
   * drawn instead of the mosaic when there is no cover, the mosaic again if
   * it fails to load.
   */
  collage?: string | null;
  tierColors: string[];
  /** Drawn on the tile when there is no picture at all. */
  title?: string;
  /**
   * Inside a link named by the list's title: the tile says nothing of its
   * own, or every card without pictures is read as "No picture" and its title.
   */
  decorative?: boolean;
  /**
   * One of the first tiles the page opens on: its pictures are asked for at
   * once and before the rest, not when the browser gets round to lazy ones.
   */
  first?: boolean;
  /**
   * The page's first tile, its largest picture as it opens (LCP): the only
   * one asked for with high priority, so the rest of the first tiles do not
   * share the line with it as equals (audit WB28).
   */
  lead?: boolean;
  /**
   * A board of this browser's, whose (null: made without an account) and
   * which: its mosaic is glued into one picture kept on this device, and
   * shown alone the next time (cover-collage BRIEF, steps 2 and 3).
   */
  glue?: { owner: string | null; board: string };
}

const MOSAIC_MAX = 6;
/*
 * A tile waits for all its pictures (Designer, 15.12; Danylo, 15.12: a first
 * open of Your lists showed rainbow stripes, then the pictures one by one,
 * the mosaic changing its layout with each). Its layout is the final one from
 * the start, by how many pictures the list has. It shimmers until every one
 * has come or failed, then shows them together in one fade; at most
 * PICTURE_WAIT_MS after it was first on the screen (a tile below it has not
 * even asked for its lazy pictures before), it stops shimmering and shows
 * those come, each late one fading into its own place, a missing or failed
 * one an empty place. Tier colours only for a list with no pictures or whose
 * pictures all failed: a slow line is no reason for them. A board's cover or
 * collage not come by then gives way to its cards' pictures, as when it fails.
 */
/**
 * A collage that would not load is asked for once more after this long, before
 * the tile falls back to its pictures one by one: the site's function, woken by
 * a new browser's whole page at once, may answer a few late (Danylo, 27.11:
 * "covers load picture by picture again" on a first visit).
 */
export const COLLAGE_RETRY_MS = 1_500;
/**
 * How wide a list's tile is drawn (feed.css: two to a row on a phone, about
 * 320 px at most on a computer), and a mosaic cell in it, at most half a tile
 * across and the whole tile high: the browser takes the copy or collage that
 * covers this on its screen (Danylo, 28.11: not blurry on any device).
 */
const ART_SIZES = "(max-width: 600px) 50vw, 320px";
/**
 * A cover's box at its largest (feed.css: a card about 320 wide, its picture
 * up to 450 high): its copies are offered, and the page then takes the one
 * that covers the box as it is drawn (coverSizes.ts). The original had come
 * whatever the box: a 314 × 132 cover took 340 KB (Community, live, 28.11).
 */
const COVER_BOX = { width: 320, height: 450 };

/** The collage at twice its size, for a sharp screen (collage.ts, ?s=2). */
const collageTwice = (src: string): string => `${src}${src.includes("?") ? "&" : "?"}s=2`;
/** A collage's offers, the same for it shown and for it under a newer one: one picture, never asked again. */
const collageOffers = (src: string) => ({
  src,
  srcSet: `${src} 480w, ${collageTwice(src)} 960w`,
  sizes: ART_SIZES,
});
/** A little longer than a picture's fade-in (ListArt.css, 200 ms). */
export const FADED_IN_MS = 250;
/** A tile's new size counts once it has stood still this long: a window dragged by its edge draws one collage, not fifty. */
export const RESIZED_MS = 200;

/**
 * The collage each list last showed on this visit, by its address without the
 * version: a tile drawn again after an Update shows it until the new one has
 * come, the server drawing that one when first asked.
 */
const lastCollage = new Map<string, string>();
const collageBase = (url: string): string => url.split("?")[0] ?? url;
const BARS_MAX = 5;

/** A look's key, the same as the key of the picture that draws it on the tile. */
const lookKey = (look: BoardLook): string =>
  "glued" in look ? `glued-${look.glued}` : `${look.single ? "cover" : "collage"}-${look.src}`;

/** What draws a look: a glued key's picture while this visit keeps it. */
function offersOf(look: BoardLook): { src: string; srcSet?: string; sizes?: string } | null {
  if (!("glued" in look)) return look;
  const glued = gluedNow(look.glued);
  return glued === null ? null : { src: glued };
}

// The feed shows the same thing the app does: the cover if there is one,
// otherwise the first few card pictures, otherwise the author's palette.
export function ListArt({
  cover,
  focus,
  previews,
  cellFocus,
  previewFocus,
  collage: published = null,
  tierColors,
  title,
  decorative = false,
  first = false,
  lead = false,
  glue,
}: ListArtProps) {
  // Older browsers and CDNs could keep an incomplete WebP as immutable.
  // Version the image request once, independently of the API's artwork digest.
  const collage = published?.startsWith("/img/collage/")
    ? `${published}${published.includes("?") ? "&" : "?"}render=2`
    : published;
  const asked = lead
    ? ({ loading: "eager", fetchPriority: "high" } as const)
    : first
      ? ({ loading: "eager" } as const)
      : ({ loading: "lazy" } as const);
  const [loaded, setLoaded] = useState<ReadonlySet<string>>(() => new Set());
  const [collageFailed, setCollageFailed] = useState<string | null>(null);
  // The collage asked for once more (after COLLAGE_RETRY_MS), and the one waiting to be.
  const [collageAgain, setCollageAgain] = useState<string | null>(null);
  const [collageMissed, setCollageMissed] = useState<string | null>(null);
  useEffect(() => {
    if (collageMissed === null) return;
    const timer = setTimeout(() => setCollageAgain(collageMissed), COLLAGE_RETRY_MS);
    return () => clearTimeout(timer);
  }, [collageMissed]);
  // The collage last shown: an Update gives the list a new one (its ?v=), drawn
  // by the server when first asked, and until it has come the old one stays,
  // never a grey tile (Designer, background Update, 26.11).
  const [shownCollage, setShownCollage] = useState<string | null>(() =>
    collage === null ? null : (lastCollage.get(collageBase(collage)) ?? null),
  );
  const [broken, setBroken] = useState<ReadonlySet<string>>(() => new Set());
  // A board's own: the cells whose site would not let them be read, asked for once more plainly.
  const [plain, setPlain] = useState<ReadonlySet<string>>(() => new Set());
  // A board's own: the image each cell has come in, which its collage is glued from.
  const images = useRef(new Map<string, HTMLImageElement>());
  // A new address for the collage's second try: the CDN and the browser ask the function anew.
  const collageSrc =
    collage === null
      ? null
      : collageAgain === collage
        ? `${collage}${collage.includes("?") ? "&" : "?"}again=1`
        : collage;
  // The collage a new one has just replaced, kept under it while it fades in.
  const [leaving, setLeaving] = useState<string | null>(null);
  useEffect(() => {
    if (leaving === null) return;
    const timer = setTimeout(() => setLeaving(null), FADED_IN_MS);
    return () => clearTimeout(timer);
  }, [leaving]);
  // A board's own: how its tile last looked whole on this visit, standing in
  // under a new look (its pictures changed: a card added or moved) until that
  // has come and faded in, never the grey surface while it is looked for,
  // glued or loaded (Danylo, live, 04.12).
  const [stand, setStand] = useState<BoardLook | null>(() =>
    glue === undefined ? null : lookOf(glue.owner, glue.board),
  );
  const [cameWhole, setCameWhole] = useState<BoardLook | null>(null);
  useEffect(() => {
    if (cameWhole === null) return;
    const timer = setTimeout(() => setStand(cameWhole), FADED_IN_MS);
    return () => clearTimeout(timer);
  }, [cameWhole]);
  const wholeCame = (look: BoardLook) => {
    if (glue === undefined) return;
    lookCame(glue.owner, glue.board, look);
    setCameWhole((was) => (was !== null && lookKey(was) === lookKey(look) ? was : look));
  };
  /**
   * The look standing in under the one keyed [now], or null: the last that
   * came whole, or while that fades in, the one before it.
   */
  const standIn = (now: string | null) => {
    const look = cameWhole !== null && lookKey(cameWhole) !== now ? cameWhole : stand;
    if (look === null || lookKey(look) === now) return null;
    const offers = offersOf(look);
    return offers === null
      ? null
      : { key: lookKey(look), offers, focus: "focus" in look ? look.focus : null };
  };
  const standing = (stood: NonNullable<ReturnType<typeof standIn>>) => (
    <FocusedPicture
      key={stood.key}
      className="art__picture art__shown art__before"
      {...stood.offers}
      focus={stood.focus ?? null}
      onError={() => {
        setStand(null);
        setCameWhole(null);
      }}
    />
  );
  const add = (set: typeof setLoaded, key: string) => () =>
    set((seen) => (seen.has(key) ? seen : new Set(seen).add(key)));
  // A board's own: its tile's shape once laid out, then the picture kept for
  // its pictures, looked for before any of them is asked for.
  const box = useRef<HTMLDivElement | null>(null);
  const [tile, setTile] = useState<HTMLDivElement | null>(null);
  const place = useCallback((node: HTMLDivElement | null) => {
    box.current = node;
    setTile(node);
  }, []);
  const own = glue !== undefined;
  // The tile has been on the screen: its wait counts from then.
  const [onScreen, setOnScreen] = useState(false);
  useEffect(() => {
    if (onScreen || tile === null) return;
    if (typeof IntersectionObserver === "undefined") {
      setOnScreen(true);
      return;
    }
    return onceOnScreen(tile, () => setOnScreen(true));
  }, [onScreen, tile]);
  const scale = gluedScale(useDensity());
  const [size, setSize] = useState<Shape | null>(null);
  const shape = useMemo(() => (size === null ? null : { ...size, scale }), [size, scale]);
  const gluing =
    glue !== undefined &&
    cover === null &&
    collage === null &&
    Math.min(previews.length, MOSAIC_MAX) >= GLUED_MIN;
  // A board's own pictures are asked for anew at each size and density of its
  // tile: the browser then takes the copies sharp enough for them, and the
  // collage is glued from those, not from the ones a smaller tile had.
  const round = gluing && size !== null ? `${size.width}x${size.height}@${scale}-` : "";
  const cells = previews.slice(0, MOSAIC_MAX).map((url, at) => ({
    url,
    key: `${round}${at}-${url}`,
    focus: cellFocus?.get(url) ?? previewFocus?.[at] ?? null,
  }));
  const gluedAs =
    gluing && shape !== null && shape.width > 0
      ? gluedKey(
          glue.owner,
          glue.board,
          cells.map(({ url, focus: cell }) => ({ url, focus: cell })),
          shape,
        )
      : null;
  const artKey =
    glue === undefined
      ? null
      : JSON.stringify([glue.owner, glue.board, cover, collage, cells.map((cell) => cell.key)]);
  // The artwork waited for PICTURE_WAIT_MS since the tile was first on the screen.
  const waitKey = JSON.stringify([artKey, cover, collage, cells.map((cell) => cell.key)]);
  const [waitedFor, setWaitedFor] = useState<string | null>(null);
  const overdue = waitedFor === waitKey;
  useEffect(() => {
    if (!onScreen || overdue) return;
    const timer = setTimeout(() => setWaitedFor(waitKey), PICTURE_WAIT_MS);
    return () => clearTimeout(timer);
  }, [onScreen, overdue, waitKey]);
  const [found, setFound] = useState<{
    key: string;
    url: string | null;
    partial: string | null;
  } | null>(null);
  const [gluedFailed, setGluedFailed] = useState<string | null>(null);
  useLayoutEffect(() => {
    if (!gluing || size !== null || box.current === null) return;
    const { width, height } = box.current.getBoundingClientRect();
    // Not laid out (a test's page): the mosaic, as before.
    setSize(
      width >= 1 && height >= 1
        ? { width: Math.round(width), height: Math.round(height) }
        : { width: 0, height: 0 },
    );
  }, [gluing, size]);
  // Then as often as it changes: a collage drawn for a narrow window stayed,
  // stretched, in a wide one until the page was loaded again (Danylo, 26.12).
  useEffect(() => {
    if (!gluing || tile === null || typeof ResizeObserver === "undefined") return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const observer = new ResizeObserver(() => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        const { width, height } = tile.getBoundingClientRect();
        // Out of sight for the moment, it keeps the size it had.
        if (width < 1 || height < 1) return;
        const now = { width: Math.round(width), height: Math.round(height) };
        setSize((was) => (was?.width === now.width && was.height === now.height ? was : now));
      }, RESIZED_MS);
    });
    observer.observe(tile);
    return () => {
      clearTimeout(timer);
      observer.disconnect();
    };
  }, [gluing, tile]);
  useLayoutEffect(() => {
    if (gluedAs === null || found?.key === gluedAs) return;
    const now = gluedNow(gluedAs);
    if (now !== null) {
      setFound({ key: gluedAs, url: now, partial: null });
      return;
    }
    let active = true;
    void gluedKept(gluedAs).then(async (url) => {
      if (!active) return;
      const partial = url === null ? await gluedKept(partialKey(gluedAs)) : null;
      if (active) setFound({ key: gluedAs, url, partial });
    });
    return () => {
      active = false;
    };
  }, [gluedAs, found]);
  const glued =
    gluedAs === null || gluedAs === gluedFailed
      ? null
      : found?.key === gluedAs
        ? found.url
        : gluedNow(gluedAs);
  const looking =
    !overdue &&
    gluing &&
    (shape === null || (gluedAs !== null && found?.key !== gluedAs && !checkedGlued(gluedAs)));
  const waiting = (keys: readonly string[]) =>
    keys.some((key) => !loaded.has(key) && !broken.has(key));
  const readyCells = cells.filter(({ key }) => loaded.has(key) && !broken.has(key));
  const coming = waiting(cells.map(({ key }) => key));
  const allIn = readyCells.length === cells.length;
  const mosaicDrawn =
    cover === null &&
    (collage === null || collage === collageFailed) &&
    glued === null &&
    cells.length > 0 &&
    !cells.every(({ key }) => broken.has(key));
  // A stable subset can bridge a later cold open. Its separate cache entry
  // never suppresses requests for any of the preferred pictures.
  const drawAs =
    gluedAs === null || glued !== null || looking || readyCells.length === 0
      ? null
      : allIn
        ? gluedAs
        : !coming || overdue
          ? partialKey(gluedAs)
          : null;
  useEffect(() => {
    if (drawAs === null || shape === null) return;
    glueLater(
      drawAs,
      readyCells.map(({ url, key, focus: cell }) => ({
        url,
        focus: cell,
        image: images.current.get(key) ?? null,
      })),
      shape,
    );
    if (drawAs === gluedAs) wholeCame({ glued: drawAs });
    // Each key names the preferred artwork; a partial is only a stand-in.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drawAs, gluedAs]);
  const named = (label: string) =>
    decorative
      ? ({ "aria-hidden": true } as const)
      : ({ role: "img", "aria-label": label } as const);
  const cellClass = (key: string, base: string, src?: string) =>
    loaded.has(key) || (src !== undefined && hasCome(src)) ? `${base} art__shown` : base;
  const palette = () => {
    // Untitled, the tile is the tier colours themselves, the way the phone draws
    // a board with no pictures; its name stands under it.
    if (title === undefined && tierColors.length > 0) {
      return (
        <div className="art art--stripes" {...named(strings.card.noArt)}>
          {tierColors.slice(0, BARS_MAX).map((color, index) => (
            <span key={`${index}-${color}`} style={painted(shownLight(color))} />
          ))}
        </div>
      );
    }
    // Without a picture the tile carries the title, with the author's palette
    // as a strip along the bottom: a titled tile, never an empty rectangle.
    return (
      <div className="art art--titled" {...named(title ?? strings.card.noArt)}>
        {title !== undefined && <span className="art__title">{title}</span>}
        {tierColors.length > 0 && (
          <span className="art__bars" aria-hidden="true">
            {tierColors.slice(0, BARS_MAX).map((color, index) => (
              <span key={`${index}-${color}`} style={painted(shownLight(color))} />
            ))}
          </span>
        )}
      </div>
    );
  };
  const alternative = (urls: string[]) =>
    glue && (
      <div key="alternative" className="art__fallback">
        <ListArt
          cover={null}
          previews={urls}
          {...(cellFocus && { cellFocus })}
          tierColors={tierColors}
          {...(title !== undefined && { title })}
          decorative={decorative}
          glue={glue}
        />
      </div>
    );
  if (cover !== null) {
    // By the address asked, not as the list names it: the first screen's
    // copy and the live feed's name the same picture in two ways.
    const coverOffers = sizedFor(cover, COVER_BOX);
    const key = `cover-${coverOffers.src}`;
    const stood = standIn(key);
    const fallback = glue !== undefined && !loaded.has(key) && (broken.has(key) || overdue);
    return (
      <div
        ref={place}
        data-shelf={own || undefined}
        className={
          !fallback && !overdue && waiting([key]) && !hasCome(coverOffers.src) && !stood
            ? "art art--cover art--waiting"
            : "art art--cover"
        }
      >
        {fallback && !stood && alternative(previews.filter((url) => url !== cover))}
        {stood && standing(stood)}
        <FocusedPicture
          key={key}
          className={cellClass(key, "art__picture", coverOffers.src)}
          {...coverOffers}
          focus={focus}
          {...asked}
          onLoad={() => {
            add(setLoaded, key)();
            wholeCame({ ...coverOffers, single: true, focus: focus ?? null });
          }}
          onError={add(setBroken, key)}
        />
      </div>
    );
  }
  // One picture for the whole collage, drawn by the site's server, coming in
  // the same way; the pictures one by one only if it will not load.
  if (collage !== null && collage !== collageFailed) {
    const again = collageAgain === collage;
    const src = collageSrc ?? collage;
    const key = `collage-${src}`;
    // The one shown before stays where it is, the same picture, under the new
    // one until that has come and faded in: drawn anew, or taken away as the
    // new one began to fade in, it went grey for a moment (QA W2, 29.11: a
    // phone's first cover blinked when the live feed brought its new ?v=).
    const before =
      shownCollage !== null && shownCollage !== collage && shownCollage !== src
        ? shownCollage
        : leaving !== null && leaving !== src
          ? leaving
          : null;
    // A board's own with no collage of this list shown before: its last look.
    const stood =
      before === null
        ? standIn(key)
        : { key: `collage-${before}`, offers: collageOffers(before), focus: null };
    const fallback = glue !== undefined && overdue && !loaded.has(key) && stood === null;
    const pictures = [
      ...(fallback ? [alternative(previews)] : []),
      ...(stood === null ? [] : [standing(stood)]),
      <FocusedPicture
        key={key}
        className={cellClass(key, "art__picture", src)}
        {...collageOffers(src)}
        focus={null}
        {...asked}
        onLoad={() => {
          add(setLoaded, key)();
          setLeaving(before);
          setShownCollage(src);
          lastCollage.set(collageBase(collage), src);
          wholeCame(collageOffers(src));
        }}
        onError={() => (again ? setCollageFailed(collage) : setCollageMissed(collage))}
      />,
    ];
    return (
      <div
        ref={place}
        data-shelf={own || undefined}
        className={
          !fallback && !overdue && waiting([key]) && !hasCome(src) && stood === null
            ? "art art--collage art--waiting"
            : "art art--collage"
        }
      >
        {pictures}
      </div>
    );
  }
  // A board's mosaic glued on this device: one picture, no other loads.
  if (glued !== null && gluedAs !== null) {
    const shownKey = `glued-${gluedAs}`;
    const stood = standIn(shownKey);
    return (
      <div
        ref={place}
        data-shelf
        data-glued
        className={
          !overdue && waiting([shownKey]) && !hasCome(glued) && stood === null
            ? "art art--collage art--waiting"
            : "art art--collage"
        }
      >
        {[
          ...(stood === null ? [] : [standing(stood)]),
          <FocusedPicture
            key={shownKey}
            className={cellClass(shownKey, "art__picture", glued)}
            src={glued}
            focus={null}
            onLoad={() => {
              add(setLoaded, shownKey)();
              wholeCame({ glued: gluedAs });
            }}
            onError={() => {
              gluedBroken(gluedAs);
              setGluedFailed(gluedAs);
            }}
          />,
        ]}
      </div>
    );
  }
  if (looking) {
    // Looking for it: the board's last look meanwhile, or the quiet surface a
    // moment, so no picture is asked for in vain.
    const stood = standIn(gluedAs === null ? null : `glued-${gluedAs}`);
    return stood === null ? (
      <div ref={place} className="art art--waiting" aria-hidden="true" />
    ) : (
      <div ref={place} className="art art--collage">
        {[standing(stood)]}
      </div>
    );
  }
  if (mosaicDrawn) {
    // A board's last look stays whole until the new mosaic has come whole:
    // its pictures show together, not one by one over the old.
    const stood = glue === undefined ? null : standIn(gluedAs === null ? null : `glued-${gluedAs}`);
    const cachedPartial =
      gluedAs === null
        ? null
        : found?.key === gluedAs
          ? found.partial
          : gluedNow(partialKey(gluedAs));
    // Its pictures show together, once every one has come or failed, or
    // when the wait is over; from then on each late one fades into its place.
    // One come on this visit already shows at once, drawn again (picturesCome.ts).
    const came = ({ key, url }: (typeof cells)[number]) =>
      !broken.has(key) && (loaded.has(key) || hasCome(mosaicImage(url).src));
    const shown = overdue || cells.every((cell) => came(cell) || broken.has(cell.key));
    // A glued partial or the board's last look stands in until then, never
    // under a grid with empty places in it.
    const showPartial = cachedPartial !== null && !shown;
    const under = shown && !allIn && overdue ? null : stood;
    const shimmer = !shown && !showPartial && under === null;
    return (
      <div
        ref={place}
        data-shelf={own || undefined}
        className={shimmer ? "art art--mosaic art--waiting" : "art art--mosaic"}
        data-slots={cells.length}
        data-count={cells.length}
      >
        {[
          ...cells.map((each) => {
            const { url, key, focus: cell } = each;
            // A board's own is asked for readable where its site allows, and
            // its collage glued from this very image: never asked for twice,
            // once to show and once more to glue (QA, 04.12). One its site
            // will not let be read is asked for once more plainly, a new
            // image, and shown: the tile stays a mosaic, never a broken cell.
            const readable = glue !== undefined && !plain.has(key) && askReadable(url);
            return (
              <FocusedPicture
                key={plain.has(key) ? `${key}-plain` : key}
                className={shown && came(each) ? "art__cell art__shown" : "art__cell"}
                // A cell is a sixth of a tile: its card's copy that covers it on this screen, not the original.
                {...mosaicImage(url)}
                focus={cell}
                {...asked}
                crossOrigin={readable ? "anonymous" : undefined}
                onLoad={(image) => {
                  images.current.set(key, image);
                  setBroken((seen) => {
                    if (!seen.has(key)) return seen;
                    const next = new Set(seen);
                    next.delete(key);
                    return next;
                  });
                  if (plain.has(key)) cameUnreadable(url);
                  add(setLoaded, key)();
                }}
                onError={readable ? add(setPlain, key) : add(setBroken, key)}
              />
            );
          }),
          // Last, so the mosaic's places count its pictures only.
          ...(showPartial && gluedAs !== null
            ? [
                <FocusedPicture
                  key={partialKey(gluedAs)}
                  className="art__picture art__shown art__before"
                  src={cachedPartial}
                  focus={null}
                  onError={() => {
                    gluedBroken(partialKey(gluedAs));
                    setFound({ key: gluedAs, url: null, partial: null });
                  }}
                />,
              ]
            : under === null
              ? []
              : [standing(under)]),
        ]}
      </div>
    );
  }
  return palette();
}

import { useEffect, useRef, useState } from "react";
import type { FoundPicture } from "../../api/pictures";
import { sizedFor } from "../../lib/pictureSize";
import { PICTURE_WAIT_MS } from "../../lib/pictureWait";
import { strings } from "../../strings";
import { Icon } from "../../ui/Icon";
import { MediaImage } from "../../ui/MediaImage";
import { rememberTile } from "../../lib/pickedPictures";
import { captionOf } from "./pictureNames";
import { shortCredit } from "./shortCredit";

/**
 * How long a picture in sight may take before its tile goes: a site that
 * never answers leaves no grey square behind (search-quality BRIEF, 25.11).
 */
export const TILE_WAIT_MS = PICTURE_WAIT_MS;

/**
 * A result that is a card of the list: picked just now from these answers, or
 * on the list before (audit D04). Each says so in words on its picture, so a
 * tick is never left to mean "selected" or "added" or "there already".
 */
export type Added = "now" | "before" | null;

/** One picture the catalogues found, to be picked: the add box's and a pasted name's. */
export function PictureTile({
  found,
  added,
  busy,
  opensDialog = false,
  id,
  marked = false,
  onBroken,
  onPick,
}: {
  found: FoundPicture;
  added: Added;
  busy: boolean;
  opensDialog?: boolean;
  /** The element's id, for a field that points at its marked tile. */
  id?: string;
  /** The one Enter in the field adds. */
  marked?: boolean;
  /** Its picture would not load, and the tile is gone. */
  onBroken?: () => void;
  onPick: (trigger: HTMLButtonElement) => void;
}) {
  const [broken, setBroken] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const picture = useRef<HTMLImageElement>(null);
  // Counted from when it is in sight, as a lazy picture is only asked for then.
  useEffect(() => {
    const image = picture.current;
    if (loaded || broken || image === null || typeof IntersectionObserver === "undefined") return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      timer = setTimeout(() => setBroken(true), TILE_WAIT_MS);
    });
    observer.observe(image);
    return () => {
      observer.disconnect();
      clearTimeout(timer);
    };
  }, [loaded, broken]);
  const line = captionOf(found);
  const credit = shortCredit(found);
  const gone = useRef(onBroken);
  useEffect(() => {
    gone.current = onBroken;
  });
  useEffect(() => {
    if (broken) gone.current?.();
  }, [broken]);
  // A picture that will not load leaves no empty tile behind.
  if (broken) return null;
  return (
    // Not disabled when added: a disabled button drops the keyboard's focus to
    // the page, and the person picking several would have to find the grid again.
    <button
      type="button"
      id={id}
      className={marked ? "cards__pick cards__pick--marked" : "cards__pick"}
      aria-current={marked || undefined}
      onClick={(event) => {
        if (added !== null || busy) return;
        if (!opensDialog) rememberTile(found, event.currentTarget);
        onPick(event.currentTarget);
      }}
      aria-disabled={added !== null || busy}
      aria-haspopup={opensDialog && added === null && !busy ? "dialog" : undefined}
      aria-pressed={added !== null}
      aria-busy={busy || undefined}
    >
      {/* A calm shimmer while it comes, then a short fade (as list covers do). */}
      <span
        className={
          loaded
            ? "cards__pick-picture cards__pick-picture--shown"
            : "cards__pick-picture cards__pick-picture--waiting"
        }
      >
        <MediaImage
          ref={picture}
          {...sizedFor(found.thumbUrl ?? found.imageUrl, 120)}
          alt=""
          loading="lazy"
          onLoad={() => setLoaded(true)}
          onError={() => setBroken(true)}
        />
        {marked && (
          <span className="cards__pick-enter" aria-hidden="true">
            ↵
          </span>
        )}
        {added !== null && (
          <span className={`cards__pick-mark cards__pick-mark--${added}`}>
            <Icon name="check" />
            <span className="cards__pick-mark-text">
              {added === "now" ? strings.new.pickedNow : strings.new.pickedBefore}
            </span>
          </span>
        )}
      </span>
      <span className="cards__pick-title">{found.title}</span>
      {line !== "" && <span className="cards__pick-sub">{line}</span>}
      {/* The license asks for the name beside the picture. */}
      {credit !== null && (
        <span className="cards__pick-credit" title={found.credit ?? credit}>
          {credit}
        </span>
      )}
    </button>
  );
}

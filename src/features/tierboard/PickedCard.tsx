import { useSaid } from "../../lib/authorsWords";
import type { PublishedItem } from "../../api/types";
import { cardLabel } from "../../lib/cardText";
import { sizedFor, TILE_BOX } from "../../lib/pictureSize";
import { fill, strings } from "../../strings";
import { FocusedPicture } from "../../ui/FocusedPicture";
import { Icon } from "../../ui/Icon";
import { useBrokenPicture } from "../../ui/useBrokenPicture";
import { ExpandMark } from "./ExpandMark";
import { beforeView } from "./pictureAhead";

/** View picture, or Open on a list of one's own, on a phone's tray and in a computer's dock. */
function ViewPictureButton({
  opens,
  onView,
  onAhead,
}: {
  opens: boolean;
  onView: () => void;
  onAhead: () => void;
}) {
  return (
    <button type="button" className="view-picture" onClick={onView} {...beforeView(onAhead)}>
      <ExpandMark className="view-picture__mark" />
      <span>{opens ? strings.note.open : strings.look.view}</span>
    </button>
  );
}

/**
 * The card picked, over the tray's own first line on a phone (Designer,
 * 25.12): its picture, its name, what to do next, View picture, and last the
 * way to the card's window, where Remove from list is (QA and Designer,
 * 27.12: only a double tap led there). It lies on that line and takes its
 * room, so the tray's height stays and the line is there again the moment
 * nothing is picked.
 */
export function PickedCard({
  card,
  opens = false,
  onView,
  onAhead,
  onMore,
}: {
  card: PublishedItem;
  /** One's own list: the button opens the card's own page, with a picture or without. */
  opens?: boolean;
  onView: () => void;
  onAhead: () => void;
  onMore: () => void;
}) {
  const said = useSaid();
  const [broken, onBroken] = useBrokenPicture(card.imageUrl);
  const url = broken ? null : card.imageUrl;
  return (
    <div className="picked-card">
      {url !== null && (
        <FocusedPicture
          className="picked-card__picture"
          {...sizedFor(url, TILE_BOX)}
          focus={card.pictureFocus}
          draggable={false}
          onError={onBroken}
        />
      )}
      <p className="picked-card__words">
        <bdi className="picked-card__name" {...said(card.title)}>
          {cardLabel(card.title)}
        </bdi>
        <span className="picked-card__hint">{strings.rank.hintPlaceTouch}</span>
      </p>
      {(opens || url !== null) && (
        <ViewPictureButton opens={opens} onView={onView} onAhead={onAhead} />
      )}
      <button
        type="button"
        className="picked-card__more"
        aria-haspopup="dialog"
        aria-label={fill(strings.listMenu.label, { name: cardLabel(card.title) })}
        onClick={onMore}
      >
        <Icon name="more_vert" />
      </button>
    </div>
  );
}

/**
 * The same on a computer (Designer, 25.12): View picture and the keys, in two
 * short lines, in place of the hint while a card with a picture is picked.
 * Unseen and out of reach otherwise, but always laid out, so its room is there.
 * On a list of one's own the button says less: the longer words keep the room
 * there, or the search beside it would stand elsewhere than in Community.
 */
export function PickedWays({
  keys,
  opens = false,
  opened = false,
  onView,
  onAhead,
}: {
  keys: string;
  opens?: boolean;
  /** The card is open beside the board: only what the keys do is left to say. */
  opened?: boolean;
  onView: (() => void) | null;
  onAhead: () => void;
}) {
  const says = (
    <>
      <p className="picked-ways__keys">
        <span>{strings.look.keysRow}</span>
        <span>{fill(strings.look.keysTier, { keys })}</span>
      </p>
      <p className="picked-ways__touch">{strings.rank.hintPlaceTouch}</p>
    </>
  );
  return (
    <>
      {opens && (
        <div className="picked-ways picked-ways--room" aria-hidden="true">
          <span className="view-picture">
            <ExpandMark className="view-picture__mark" />
            <span>{strings.look.view}</span>
          </span>
          {says}
        </div>
      )}
      <div
        className="picked-ways"
        style={onView === null ? { visibility: "hidden" } : undefined}
        aria-hidden={onView === null ? true : undefined}
      >
        {!opened && <ViewPictureButton opens={opens} onView={() => onView?.()} onAhead={onAhead} />}
        {says}
      </div>
    </>
  );
}

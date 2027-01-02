import { useSaid } from "../../lib/authorsWords";
import { letterKept } from "../../lib/translator";
import type { CSSProperties, MouseEvent } from "react";
import type { PublishedItem, PublishedTier } from "../../api/types";
import { forWhiteLetter } from "../../lib/whiteLetter";
import { sizedFor } from "../../lib/pictureSize";
import { fill, strings } from "../../strings";
import "../../ui/Button.css";
import { FocusedPicture } from "../../ui/FocusedPicture";
import { pictureBefore } from "../../lib/pickedPictures";
import { Icon } from "../../ui/Icon";
import { useBrokenPicture } from "../../ui/useBrokenPicture";
import { CardName } from "./CardName";
import { saidCard } from "./cardNotes";
import { FoldedCorner } from "./fold";
import { ExpandMark } from "./ExpandMark";
import { beforeView } from "./pictureAhead";
import type { BoardSize } from "./nameFit";
import { shownLight } from "../../lib/tierColour";
import { cardLabel, isNamed } from "../../lib/cardText";

/** Where the device keeps whether the pool shows one card at a time; it is not synced. */
export const ONE_BY_ONE_KEY = "tyl.board.oneByOne";

/** The big card at its largest drawing (ranking.css, .one__card): 160 × 224 on a wide window. */
const CARD_BOX = { width: 160, height: 224 };

interface OneByOneProps {
  card: PublishedItem;
  item: number;
  tiers: PublishedTier[];
  /** The tier the card is in, or null while it waits in the pool. */
  placedIn: number | null;
  board: BoardSize;
  locked: boolean;
  /** Another card waits in the pool, so a skip has somewhere to go. */
  canSkip: boolean;
  /** How many tiers have a number key: the first nine. */
  keys: number;
  onPlace: (tier: number) => void;
  onSkip: () => void;
  onUnplace: () => void;
  /** One's own list: a press opens the card's own page, with a picture or without. */
  opens?: boolean;
  /** The owner wrote something on it. */
  noted?: boolean;
  /** The card's picture whole, over the window; or its page. */
  onView: () => void;
  /** The view is about to open: its picture is asked for. */
  onAhead: () => void;
}

/**
 * A pointer's press leaves no focus on the panel's buttons: Space would press
 * the same tier again, where the board takes it for a skip.
 */
const pressed = (then: () => void) => (event: MouseEvent<HTMLButtonElement>) => {
  if (event.detail > 0) event.currentTarget.blur();
  then();
};

/**
 * The pool one card at a time, as the phone app has it: the card large, a
 * button for every tier, and Skip. A tier puts the card last in it and the
 * pool's next card comes up; Skip leaves the pool's order alone and comes
 * back round to the skipped cards. A card tapped on the board comes up here
 * too: a tier moves it, and To the pool puts it at the pool's end.
 */
export function OneByOne({
  card,
  item,
  tiers,
  placedIn,
  board,
  locked,
  canSkip,
  keys,
  onPlace,
  onSkip,
  onUnplace,
  opens = false,
  noted = false,
  onView,
  onAhead,
}: OneByOneProps) {
  const said = useSaid();
  const [broken, onBroken] = useBrokenPicture(card.imageUrl);
  const pictured = card.imageUrl !== null && !broken;
  const before = pictureBefore(card.imageUrl);
  const way = opens ? strings.note.open : strings.look.view;
  const wayIn = (
    <button
      type="button"
      className="one__view"
      aria-label={way}
      title={way}
      onClick={pressed(onView)}
      {...beforeView(onAhead)}
    >
      <span className="one__view-mark">
        <ExpandMark />
      </span>
    </button>
  );
  return (
    <div className="one">
      <div
        className={["one__card", !pictured && "one__card--name", noted && "noted"]
          .filter(Boolean)
          .join(" ")}
        data-item={item}
        aria-hidden={pictured || opens ? undefined : true}
      >
        {pictured && card.imageUrl !== null ? (
          <>
            <FocusedPicture
              {...sizedFor(card.imageUrl, CARD_BOX)}
              before={before === undefined ? undefined : sizedFor(before, CARD_BOX)}
              focus={card.pictureFocus}
              draggable={false}
              onError={onBroken}
            />
            {wayIn}
          </>
        ) : (
          <>
            <CardName title={card.title} board={board} />
            {opens && wayIn}
          </>
        )}
        {noted && <FoldedCorner />}
      </div>
      <div className="one__side">
        {/* The name and Skip, a word beside it (artboard 18), over the tiers. */}
        <div className="one__head">
          <p className="one__name" aria-live="polite">
            {isNamed(card.title) && (
              <bdi aria-hidden={noted || undefined} {...said(card.title)}>
                {card.title}
              </bdi>
            )}
            {(noted || !isNamed(card.title)) && (
              // A card with only a picture shows no name; a screen reader still hears one.
              <span className="visually-hidden">{saidCard(card.title, noted)}</span>
            )}
          </p>
          <button
            type="button"
            className="btn btn--text one__skip"
            aria-keyshortcuts={placedIn === null ? "Space" : "Backspace"}
            disabled={locked || (placedIn === null && !canSkip)}
            onClick={pressed(placedIn === null ? onSkip : onUnplace)}
          >
            <span>
              {placedIn === null ? strings.rank.oneByOneSkip : strings.rank.oneByOneToPool}
            </span>
          </button>
        </div>
        <div className="one__tiers">
          {tiers.map((tier, index) => {
            const where =
              tier.caption === null || tier.caption === ""
                ? tier.label
                : `${tier.label} · ${tier.caption}`;
            return (
              <button
                key={`${index}-${tier.label}`}
                type="button"
                className="one__tier band"
                style={
                  {
                    // A white letter reads on it: A's orange and B's ochre a shade darker (artboard 18).
                    "--band-light": forWhiteLetter(shownLight(tier.colorLight)),
                    "--band-dark": tier.colorDark,
                  } as CSSProperties
                }
                aria-label={fill(strings.rank.placeIn, {
                  name: cardLabel(card.title),
                  tier: where,
                })}
                aria-current={placedIn === index ? "true" : undefined}
                aria-keyshortcuts={index < keys ? String(index + 1) : undefined}
                title={where}
                disabled={locked}
                onClick={pressed(() => onPlace(index))}
              >
                <bdi className="one__tier-label" {...said(tier.label)} {...letterKept(tier.label)}>
                  {tier.label}
                </bdi>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

interface OneByOneToggleProps {
  on: boolean;
  onChange: (on: boolean) => void;
}

/** The pool's switch between every card at once and one card at a time. */
export function OneByOneToggle({ on, onChange }: OneByOneToggleProps) {
  return (
    <button
      type="button"
      className={on ? "one-toggle one-toggle--on" : "one-toggle"}
      aria-pressed={on}
      onClick={pressed(() => onChange(!on))}
    >
      <Icon name="view_agenda" />
      <span className="one-toggle__label">{strings.rank.oneByOne}</span>
    </button>
  );
}

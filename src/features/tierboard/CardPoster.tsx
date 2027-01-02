import { useState, type CSSProperties } from "react";
import { useSaid } from "../../lib/authorsWords";
import { shownLight, smallWordsOn } from "../../lib/tierColour";
import { strings } from "../../strings";
import { Icon } from "../../ui/Icon";
import type { OpenCard } from "./cardNotes";
import type { SmallPicture } from "./pictureFit";
import { beforeView } from "./pictureAhead";
import { WholePicture } from "./WholePicture";

/** Most posters' shape, until the card's own is known. */
const POSTER_SHAPE = 2 / 3;

/** A card's picture whole on its page; a press shows it over the window. */
export function CardPoster({
  url,
  small,
  onView,
  onAhead,
  onGone,
}: {
  url: string;
  small: () => SmallPicture | null;
  onView: () => void;
  onAhead: () => void;
  onGone: () => void;
}) {
  // Read off the tile once, as the card opens.
  const [standIn] = useState(small);
  const [came, setCame] = useState<number | null>(null);
  const shape = came ?? (standIn === null ? POSTER_SHAPE : standIn.width / standIn.height);
  return (
    <button
      type="button"
      className="card-poster"
      style={{ "--shape": shape.toFixed(3) } as CSSProperties}
      aria-label={strings.look.view}
      onClick={(event) => {
        // Safari gives a tapped button no focus, and the view gives it back to what had it.
        event.currentTarget.focus({ preventScroll: true });
        onView();
      }}
      {...beforeView(onAhead)}
    >
      <WholePicture
        url={url}
        alt=""
        small={standIn}
        onCame={({ width, height }) => {
          if (width > 0 && height > 0) setCame(width / height);
        }}
        onGone={onGone}
      />
    </button>
  );
}

/** The tier a card is in, in its colours; nothing for a card left unplaced. */
export function TierChip({ tier }: { tier: OpenCard["tier"] }) {
  const said = useSaid();
  if (tier === null) return null;
  return (
    <bdi
      className="tier-chip band"
      {...said(tier.label)}
      style={
        {
          "--band-light": shownLight(tier.colorLight),
          "--band-dark": tier.colorDark,
          ...smallWordsOn(tier.colorLight, tier.colorDark),
        } as CSSProperties
      }
    >
      {tier.label}
    </bdi>
  );
}

/** ‹ and ›: the cards beside this one, in the board's order and no further than its ends. */
export function CardSteps({
  previous,
  next,
  onStep,
}: {
  previous: boolean;
  next: boolean;
  onStep: (by: 1 | -1) => void;
}) {
  const arrow = (by: 1 | -1, there: boolean) => (
    <button
      type="button"
      className={by === 1 ? "card-step" : "card-step card-step--back"}
      aria-label={by === 1 ? strings.note.next : strings.note.previous}
      // Not disabled, which would drop the focus of one who got here by it.
      aria-disabled={!there}
      onClick={() => {
        if (there) onStep(by);
      }}
    >
      <Icon name="chevron_right" />
    </button>
  );
  return (
    <>
      {arrow(-1, previous)}
      {arrow(1, next)}
    </>
  );
}

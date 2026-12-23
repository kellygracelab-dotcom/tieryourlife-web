import { useId } from "react";
import { fill, strings } from "../../strings";
import { Icon } from "../../ui/Icon";
import { tipSeen } from "../../ui/tipMemory";
import { MIN_CARDS } from "./chosen";
import "./play.css";

export interface PlayButtonProps {
  onClick: () => void;
  /** Fewer than 3 cards: the button stays, says why, and does nothing. */
  disabled: boolean;
  /** A game is saved for this board: a dot on the button's corner. */
  saved: boolean;
  /** The board's cards, where the newcomer's Play tip may point here (ui/Tips); null where not. */
  tip?: number | null;
  /** Every card of the board is placed: the tip offers Play for a ranking of one's own. */
  tipRanked?: boolean;
}

/**
 * Play on the board's bar: from 840 an outlined button, play_arrow before the
 * word; narrower, a tonal pill that keeps its word, as a bare ▷ was not found
 * (audit B2). The name it is read by never changes with the window. Disabled it stays focusable
 * (aria-disabled), so the reason reaches a tooltip and a screen reader alike;
 * the dot is said in words as well.
 */
export function PlayButton({
  onClick,
  disabled,
  saved,
  tip = null,
  tipRanked = false,
}: PlayButtonProps) {
  const id = useId();
  const needs = fill(strings.play.needsCards, { n: MIN_CARDS });
  const description = [disabled && needs, saved && strings.play.savedGame]
    .filter(Boolean)
    .join(" ");
  return (
    <>
      <button
        type="button"
        className="btn play-button"
        aria-disabled={disabled || undefined}
        // Enabled, the tooltip names it; a label as well would read "Play" twice, once
        // as the name and once as the description. Disabled, the tooltip is the reason.
        aria-label={disabled ? strings.play.play : undefined}
        aria-describedby={description === "" ? undefined : `${id}-why`}
        title={disabled ? needs : strings.play.play}
        data-tip={tip === null ? undefined : "play"}
        data-tip-n={tip ?? undefined}
        data-tip-ranked={tip !== null && tipRanked ? "true" : undefined}
        onClick={
          disabled
            ? undefined
            : (event) => {
                // Safari does not focus a pressed button, and Play hands the focus back to it.
                event.currentTarget.focus({ preventScroll: true });
                // Opened once, its tip has nothing left to say.
                tipSeen("play");
                onClick();
              }
        }
      >
        <Icon name="play_arrow" className="btn__icon play-button__icon" />
        <span className="play-button__word" aria-hidden="true">
          {strings.play.play}
        </span>
        {saved && <span className="play-button__dot" />}
      </button>
      {/* Beside the button, not in it: inside, it would join the button's name. */}
      {description !== "" && (
        <span id={`${id}-why`} className="play-hidden">
          {description}
        </span>
      )}
    </>
  );
}

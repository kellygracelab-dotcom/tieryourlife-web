import { useSaid } from "../../lib/authorsWords";
import { letterKept } from "../../lib/translator";
import { useEffect, useId, useRef, type CSSProperties } from "react";
import { fill, plural, strings } from "../../strings";
import { shownLight, smallWordsOn } from "../../lib/tierColour";
import type { PlayTier } from "./board";
import { tierInText } from "./labels";
import type { TierRun } from "./placeInto";
import "./play.css";

export interface PlaceInto {
  /** The board's tiers top to bottom, empty ones too; Cards left is none of them. */
  tiers: readonly PlayTier[];
  run: TierRun;
  onPress: (at: number) => void;
  /** Whether what does not make the lowest chosen tier stays in Cards left; null where the run ends at the bottom. */
  leaveRest: boolean | null;
  onLeaveRest: (on: boolean) => void;
  /** It has just taken the place of the button that asked for it, and takes its focus. */
  focused?: boolean;
}

/**
 * "Place into": the board's letters with the chosen run outlined, what the
 * run is, and whether the rest stays in Cards left (design brief of 22.12).
 * The letters are one flat row, the outline drawn by each chosen one, so a
 * letter pressed keeps the focus as the run moves.
 */
export function PlaceIntoRow({
  tiers,
  run,
  onPress,
  leaveRest,
  onLeaveRest,
  focused = false,
}: PlaceInto) {
  const said = useSaid();
  const id = useId();
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (focused) row.current?.querySelector("button")?.focus();
    // On a long board the run may be out of sight along the row.
    const box = row.current?.getBoundingClientRect();
    const edge = row.current?.querySelector(".play-into__cell--first")?.getBoundingClientRect();
    if (row.current !== null && box !== undefined && edge !== undefined) {
      if (edge.right > box.right) row.current.scrollLeft += edge.right - box.right;
      if (edge.left < box.left) row.current.scrollLeft += edge.left - box.left;
    }
    // As it comes, not for a change after it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const first = tierInText(tiers[run.from]?.label ?? "");
  const last = tierInText(tiers[run.to]?.label ?? "");
  const count = run.to - run.from + 1;
  return (
    <div className="play-into">
      <p className="play-into__label" id={`${id}-label`}>
        {strings.play.placeInto}
      </p>
      <div
        ref={row}
        className="play-into__row"
        role="group"
        aria-labelledby={`${id}-label`}
        aria-describedby={`${id}-hint`}
      >
        {tiers.map((tier, at) => {
          const chosen = at >= run.from && at <= run.to;
          const caption = tier.caption?.trim() ?? "";
          const name = fill(strings.play.tierNamed, { tier: tier.label });
          return (
            <span
              key={tier.id}
              className={[
                "play-into__cell",
                chosen && "play-into__cell--in",
                at === run.from && "play-into__cell--first",
                at === run.to && "play-into__cell--last",
              ]
                .filter(Boolean)
                .join(" ")}
            >
              <button
                type="button"
                className="play-into__letter band"
                style={
                  {
                    "--band-light": shownLight(tier.colorLight),
                    "--band-dark": tier.colorDark,
                    ...smallWordsOn(tier.colorLight, tier.colorDark),
                  } as CSSProperties
                }
                aria-pressed={chosen}
                aria-label={caption === "" ? name : `${name} · ${caption}`}
                title={caption === "" ? tier.label : `${tier.label} · ${caption}`}
                onClick={() => onPress(at)}
              >
                <span {...said(tier.label)} {...letterKept(tier.label)}>
                  {tier.label}
                </span>
              </button>
            </span>
          );
        })}
      </div>
      <p className="play-into__hint" id={`${id}-hint`} aria-live="polite">
        {count === 1
          ? fill(strings.play.placeIntoOne, { tier: first })
          : fill(plural(strings.play.placeIntoHint, count), { from: first, to: last })}
      </p>
      {leaveRest !== null && (
        <label className="play-into__rest">
          <input
            type="checkbox"
            role="switch"
            className="play-switch"
            checked={leaveRest}
            onChange={(event) => onLeaveRest(event.target.checked)}
          />
          <span>{fill(strings.play.belowStay, { tier: last })}</span>
        </label>
      )}
    </div>
  );
}

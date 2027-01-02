import type { CSSProperties } from "react";
import { useSaid } from "../../lib/authorsWords";
import { shownLight, smallWordsOn } from "../../lib/tierColour";
import type { OpenCard } from "./cardNotes";
import "./card.css";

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

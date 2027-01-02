import { useId } from "react";
import { plural, strings } from "../../strings";
import type { ThoughtCounts } from "./thoughts";
import type { ThoughtsTrouble } from "./thoughtsKept";
import "./boards.css";
import "./publishing.css";

/** What the switch says under its name: who sees the words of how many cards (DESIGN, 1). */
function said(on: boolean, counts: ThoughtCounts, out: boolean): string {
  const words = strings.thoughts;
  if (!on) return counts.all === 0 ? "" : plural(words.off, counts.all);
  if (!out) return plural(words.first, counts.all);
  return [
    counts.seen > 0 && plural(words.seen, counts.seen),
    counts.next > 0 && plural(words.next, counts.next),
    counts.check > 0 && plural(words.check, counts.check),
    counts.hidden > 0 && plural(words.hiddenCount, counts.hidden),
  ]
    .filter(Boolean)
    .join(" ");
}

const TROUBLE: Record<ThoughtsTrouble, () => string> = {
  stillSeen: () => strings.thoughts.offFailed,
  notSaved: () => strings.thoughts.notSaved,
  changed: () => strings.thoughts.changed,
};

/**
 * «Show my thoughts»: whether everybody sees the words on the cards of this
 * list. The whole row is the switch's. Turned off, it says so once the server
 * does, and until then others may still see them.
 */
export function ThoughtsSwitch({
  on,
  counts,
  out,
  busy = false,
  trouble = null,
  onTurn,
}: {
  on: boolean;
  counts: ThoughtCounts;
  /** The list is published; otherwise the switch waits for Publish beside it. */
  out: boolean;
  busy?: boolean;
  trouble?: ThoughtsTrouble | null;
  onTurn: (on: boolean) => void;
}) {
  const id = useId();
  return (
    <label className="thoughts-switch" aria-busy={busy || undefined}>
      <span className="thoughts-switch__text">
        <span id={`${id}-name`} className="thoughts-switch__name">
          {strings.thoughts.title}
        </span>
        <span id={`${id}-says`} className="thoughts-switch__says" aria-live="polite">
          {said(on, counts, out)}
        </span>
        {trouble !== null && (
          <span className="thoughts-switch__trouble" role="alert">
            {TROUBLE[trouble]()}
          </span>
        )}
      </span>
      <span className="thoughts-switch__control">
        <input
          type="checkbox"
          role="switch"
          className="switch"
          checked={on}
          aria-labelledby={`${id}-name`}
          aria-describedby={`${id}-says`}
          // Kept in the Tab order while the server is asked, so the focus stays where it was.
          aria-disabled={busy || undefined}
          onChange={() => {
            if (!busy) onTurn(!on);
          }}
        />
        {busy && <span className="publish-ring" aria-hidden="true" />}
      </span>
    </label>
  );
}

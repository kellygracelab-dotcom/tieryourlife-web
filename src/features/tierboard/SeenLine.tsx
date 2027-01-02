import { useEffect, useEffectEvent } from "react";
import { cardLabel } from "../../lib/cardText";
import { fill, strings } from "../../strings";
import { Icon } from "../../ui/Icon";
import type { IconName } from "../../ui/icons";
import type { NotesSeen, SeenBy } from "./cardNotes";

/** Who sees the words, as the line under them and the one over the keyboard say it. */
export function seenWords(by: SeenBy): string {
  const words = strings.thoughts;
  switch (by) {
    case "private":
      return strings.note.private;
    case "everyone":
      return words.everyone;
    case "afterUpdate":
      return words.afterUpdate;
    case "older":
      return words.older;
    case "erased":
      return words.erased;
    case "afterCheck":
      return words.afterCheck;
    case "olderCheck":
      return words.olderCheck;
    case "hidden":
      return words.hidden;
  }
}

const ICON: Record<SeenBy, IconName> = {
  private: "lock",
  everyone: "public",
  afterUpdate: "schedule",
  older: "schedule",
  erased: "schedule",
  afterCheck: "schedule",
  olderCheck: "schedule",
  hidden: "visibility_off",
};

/** Others read something of this card now: a Hide that failed has to say so. */
const READ_NOW: readonly SeenBy[] = ["everyone", "older", "olderCheck", "erased"];

/**
 * Who sees the words of a card, under them, and the one thing to do about it
 * (DESIGN «Показать мои мысли», 3). «Hidden» is said once the server did it;
 * one that did not go through says that others still see the words.
 */
export function SeenLine({
  uid,
  title,
  words,
  seen,
  onAct,
}: {
  uid: string;
  title: string;
  /** As the field has them now. */
  words: string;
  /** Undefined for a list nobody else can see. */
  seen: NotesSeen | undefined;
  /** Before a press acts: what is typed is kept first. */
  onAct?: () => void;
}) {
  const left = useEffectEvent((card: string) => seen?.settle(card));
  useEffect(() => () => left(uid), [uid]);
  const by = seen === undefined ? "private" : seen.by(uid, words);
  if (by === null) return null;
  const state = seen?.state(uid) ?? null;
  const empty = words.trim() === "";
  const name = cardLabel(title);
  const failed = state === "stillSeen" && READ_NOW.includes(by);

  const act = (press: (uid: string) => void) => () => {
    onAct?.();
    press(uid);
  };
  const button = ((): { word: string; label: string; press: () => void } | null => {
    if (seen === undefined || state === "busy") return null;
    const hide = fill(strings.thoughts.hideName, { name });
    const show = fill(strings.thoughts.showName, { name });
    if (failed) return { word: strings.thoughts.again, label: hide, press: act(seen.hide) };
    if (by === "hidden") {
      return { word: strings.thoughts.show, label: show, press: act(seen.unhide) };
    }
    if (by === "private") {
      return empty || seen.showOthers === null
        ? null
        : { word: strings.thoughts.showOthers, label: show, press: act(seen.showOthers) };
    }
    // Nothing written yet: the line only says who will read it.
    if (empty && by === "afterUpdate") return null;
    return { word: strings.thoughts.hide, label: hide, press: act(seen.hide) };
  })();

  return (
    <div className={failed ? "seen-line seen-line--failed" : "seen-line"}>
      {state === "busy" ? (
        <span className="seen-line__ring" aria-hidden="true" />
      ) : (
        <Icon name={failed ? "error" : ICON[by]} className="seen-line__icon" />
      )}
      <span className="seen-line__words" aria-live="polite">
        {failed ? strings.thoughts.hideFailed : seenWords(by)}
      </span>
      {button !== null && (
        <button
          type="button"
          className="seen-line__act"
          // The word alone says too little to somebody who does not see the card.
          aria-label={button.label}
          onClick={(event) => {
            event.stopPropagation();
            button.press();
          }}
        >
          {button.word}
        </button>
      )}
      {!failed && state !== null && state !== "busy" && (
        <span className="seen-line__note" role="alert">
          {state === "changed" ? strings.thoughts.changed : strings.thoughts.notSaved}
        </span>
      )}
    </div>
  );
}

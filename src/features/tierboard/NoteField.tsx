import type { KeyboardEvent, RefObject } from "react";
import { cardLabel } from "../../lib/cardText";
import { NOTE_COUNT_FROM, NOTE_LIMIT } from "../../lib/noteText";
import { fill, formatCount, strings } from "../../strings";
import type { NotesSeen } from "./cardNotes";
import { seenWords } from "./SeenLine";
import type { NoteState } from "./useNoteDraft";

/** What a screen reader calls the field, and the way into it. */
export const noteName = (title: string): string =>
  fill(strings.note.name, { name: cardLabel(title) });

/**
 * The words' state under the card's name, and their count once they near the
 * limit. On a list whose words are shown, who will read them matters more than
 * that they are kept: it is said all the while, here or by the line under them.
 */
export function NoteSays({
  state,
  uid,
  words,
  seen,
  lineUnder = false,
}: {
  state: NoteState;
  uid: string;
  words: string;
  seen: NotesSeen | undefined;
  /** The line under the field says who sees them already. */
  lineUnder?: boolean;
}) {
  const by = seen === undefined ? "private" : seen.by(uid, words);
  const says =
    seen?.shown === true
      ? lineUnder || by === null
        ? null
        : seenWords(by)
      : state === "saved"
        ? strings.note.saved
        : by === null
          ? null
          : strings.note.private;
  const { length } = words;
  return (
    <span className="note-says">
      <span role="status">{says}</span>
      {length >= NOTE_COUNT_FROM && (
        <span className={length >= NOTE_LIMIT ? "note-says__full" : undefined}>
          {says === null ? "" : " · "}
          <bdi>{`${formatCount(length)} / ${formatCount(NOTE_LIMIT)}`}</bdi>
        </span>
      )}
    </span>
  );
}

/**
 * The field itself. The browser holds typing and a paste to the limit; words
 * longer than it, two devices' put together, are shown whole and only get shorter.
 */
export function NoteField({
  title,
  draft,
  field,
  onChange,
  onLeave,
  onEscape,
}: {
  title: string;
  draft: string;
  field: RefObject<HTMLTextAreaElement | null>;
  onChange: (value: string) => void;
  onLeave: () => void;
  onEscape: () => void;
}) {
  return (
    <textarea
      ref={field}
      className="note-field"
      aria-label={noteName(title)}
      placeholder={strings.note.empty}
      maxLength={NOTE_LIMIT}
      dir="auto"
      rows={1}
      value={draft}
      onChange={(event) => onChange(event.target.value)}
      onBlur={onLeave}
      onKeyDown={(event: KeyboardEvent) => {
        // Escape that ends an input method's own choice is the method's.
        if (event.key !== "Escape" || event.nativeEvent.isComposing) return;
        event.preventDefault();
        event.stopPropagation();
        onEscape();
      }}
    />
  );
}

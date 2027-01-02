/**
 * The words a person writes on a card of their list, as text alone: how they
 * are kept, how long they may be, how they are shown (CONTRACT and DESIGN of
 * 02.01.2027). What a board does with them is in features/boards/notes.ts.
 */

/** As many as can be typed, in UTF-16 units, as `length` counts them. */
export const NOTE_LIMIT = 4000;
/** As many as the account takes: two devices' words on one card are put together. */
export const NOTE_KEPT_LIMIT = 20_000;
/** From here the count is shown beside the words' state. */
export const NOTE_COUNT_FROM = 3800;
/** Words this long at most, on one line, are drawn large, in the middle. */
const SHORT_LIMIT = 100;

/**
 * The words as they are kept once the person writes them: one kind of line
 * break, no half of a character, nothing empty around them. Words that came
 * from the account stay as they came, or their fingerprint would be another.
 */
export const cleanNote = (text: string): string =>
  text
    .replace(/\r\n?/g, "\n")
    .replace(/\p{Surrogate}/gu, "")
    .trim();

export type NoteKind = "empty" | "short" | "long";

/** How a card's page shows its words when they are read. */
export function noteKind(text: string): NoteKind {
  const words = text.trim();
  if (words === "") return "empty";
  return words.length <= SHORT_LIMIT && !words.includes("\n") ? "short" : "long";
}

/**
 * The paragraphs, each with where it starts in the text: a press in one puts
 * the cursor there. An empty line parts them, as in the app; a line break alone
 * stays inside one, so a list written in a column reads as a list.
 */
export function paragraphsOf(text: string): { from: number; words: string }[] {
  return [...text.matchAll(/\S[^]*?(?=\s*$|\n[^\S\n]*\n)/g)].map((match) => ({
    from: match.index,
    words: match[0],
  }));
}

/**
 * What stands in the field when the kept words changed under it: another
 * device's came down, or another tab's. `draft` was being written over `base`
 * and is not kept yet; what was typed goes in where `base` stood in them, or
 * over them, and neither is dropped.
 */
export function rebasedNote(draft: string, base: string, kept: string): string {
  const mine = cleanNote(draft);
  if (mine === base || mine === kept) return kept;
  if (kept === "") return draft;
  const whole =
    base !== "" && kept.includes(base)
      ? kept.replace(base, () => mine)
      : kept.includes(mine)
        ? kept
        : mine === ""
          ? kept
          : `${mine}\n\n${kept}`;
  return whole.length > NOTE_KEPT_LIMIT ? kept : whole;
}

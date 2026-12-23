/** The keys the duels and Quick sort's cards share. */

/** Takes the last answer back, here and while cards are sorted. */
export const undoKey = (event: KeyboardEvent): boolean =>
  event.key === "Backspace" ||
  /^[uz]$/i.test(event.key) ||
  event.code === "KeyZ" ||
  event.code === "KeyU";

/** Ctrl+Z, or ⌘Z on a Mac, with nothing else held. */
export const undoChord = (event: KeyboardEvent): boolean =>
  (event.ctrlKey || event.metaKey) &&
  !event.altKey &&
  !event.shiftKey &&
  (event.key.toLowerCase() === "z" || event.code === "KeyZ");

/** A field the keys type into, whose own Ctrl+Z is the text's. */
export const typing = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement &&
  (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));

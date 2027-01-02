import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { cleanNote, rebasedNote } from "../../lib/noteText";

/** How long typed words wait to be kept: a tab closed sooner keeps them by `pagehide`. */
export const NOTE_SAVE_MS = 300;

/** What is said of the words under the card's name. */
export type NoteState = "private" | "saved";

/**
 * The words in a card's field, which keep themselves: a moment after they are
 * typed, and at once when the field is left, the card changes, the page is
 * hidden or goes. Words changed meanwhile on another device or in another tab
 * come into the field, and what was typed here stays with them.
 */
export function useNoteDraft(
  /** The card, by the uid its board keeps it under. */
  uid: string,
  /** The words as the board keeps them now. */
  text: string,
  /** False when the browser would not keep them. */
  write: (uid: string, text: string) => boolean,
) {
  const [draft, setDraft] = useState(text);
  // Whose words were kept here: the ones before, kept as their card goes, say nothing of this one.
  const [savedFor, setSavedFor] = useState<string | null>(null);
  const [shownFor, setShownFor] = useState(uid);
  if (shownFor !== uid) {
    setShownFor(uid);
    setDraft(text);
    setSavedFor(null);
  }

  // What the field holds and what the board was last known to, ahead of React's commit.
  const typed = useRef(text);
  const known = useRef(text);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const writeNow = useRef(write);
  useLayoutEffect(() => {
    writeNow.current = write;
  });

  const flush = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = undefined;
    const was = known.current;
    const words = cleanNote(typed.current);
    if (typed.current === was || words === was) return;
    known.current = words;
    // Not kept: the site says so itself (lib/storage.ts), and the words stay in the field.
    if (writeNow.current(uid, words)) setSavedFor(uid);
    else known.current = was;
  }, [uid]);

  // Another card, or the field gone: what was typed for this one is kept first.
  const opensWith = useRef(text);
  useLayoutEffect(() => {
    opensWith.current = text;
  });
  useLayoutEffect(() => {
    typed.current = opensWith.current;
    known.current = opensWith.current;
    return flush;
  }, [flush]);

  useLayoutEffect(() => {
    if (text === known.current) return;
    const next = rebasedNote(typed.current, known.current, text);
    known.current = text;
    typed.current = next;
    setDraft(next);
  }, [text]);

  useEffect(() => {
    const hidden = () => {
      if (document.visibilityState === "hidden") flush();
    };
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", hidden);
    };
  }, [flush]);

  const change = useCallback(
    (value: string) => {
      typed.current = value;
      setDraft(value);
      timer.current ??= setTimeout(flush, NOTE_SAVE_MS);
    },
    [flush],
  );

  const state: NoteState = savedFor === uid ? "saved" : "private";
  return { draft, state, change, flush };
}

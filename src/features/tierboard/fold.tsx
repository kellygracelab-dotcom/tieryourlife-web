import { useEffect, useState } from "react";
import "./fold.css";

/** As long as the corner folds and unfolds (fold.css). */
const FOLDING_MS = 150;

/**
 * The folded corner of a card with its owner's words (DESIGN of 02.01.2027):
 * the classes its card wears, folding as the words come and unfolding as they
 * go; a card drawn with its words already there has it from the first. Null
 * for a card without.
 */
export function useFold(noted: boolean): string | null {
  const [was, setWas] = useState(noted);
  const [moving, setMoving] = useState(false);
  if (was !== noted) {
    setWas(noted);
    setMoving(true);
  }
  useEffect(() => {
    if (!moving) return;
    const timer = setTimeout(() => setMoving(false), FOLDING_MS);
    return () => clearTimeout(timer);
  }, [moving, noted]);
  if (!moving) return noted ? "noted" : null;
  return noted ? "noted noted--folds" : "noted noted--unfolds";
}

/** The turned leaf itself, the last thing in its card. */
export const FoldedCorner = () => <span className="noted__fold" aria-hidden="true" />;

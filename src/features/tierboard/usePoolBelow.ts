import { useEffect, useState, type RefObject } from "react";

/** The pool's first card, the one Pick a card takes the reader to. */
const firstCardIn = (box: HTMLElement | null) =>
  box?.querySelector<HTMLElement>("button[data-item]") ?? null;

/**
 * Whether the pool's cards are all below the window, and a way down to them
 * (audit WU05, designer D01): on a narrow or short window the header and five
 * empty tiers took the screen, the first card started under its foot, and
 * nothing said there was anything to place. The count then offers Pick a
 * card ↓, which scrolls to the pool and gives its first card the focus, for a
 * key or a click to go on from there.
 *
 * `first` is the card first in the pool, looked up again as it changes.
 * Without IntersectionObserver (jsdom) the pool counts as in sight and the
 * count stays a count.
 */
export function usePoolBelow(
  poolBox: RefObject<HTMLElement | null>,
  active: boolean,
  first: number | undefined,
): { below: boolean; goToPool: () => void } {
  const [seenBelow, setSeenBelow] = useState(false);
  useEffect(() => {
    const box = poolBox.current;
    const card = !active
      ? null
      : (box?.querySelector<HTMLElement>(`button[data-item="${first}"]`) ?? firstCardIn(box));
    if (card === null || typeof IntersectionObserver === "undefined") return;
    // Told at once on observing, and again whenever the card crosses the window's edge.
    const observer = new IntersectionObserver((entries) => {
      // Several come oldest first: the last is how it is now.
      const entry = entries.at(-1);
      if (entry === undefined) return;
      const bottom = entry.rootBounds?.bottom ?? window.innerHeight;
      setSeenBelow(!entry.isIntersecting && entry.boundingClientRect.top >= bottom);
    });
    observer.observe(card);
    return () => observer.disconnect();
  }, [poolBox, active, first]);
  const below = active && seenBelow;

  const goToPool = () => {
    const box = poolBox.current;
    const card = firstCardIn(box);
    if (box === null || card === null) return;
    const behavior = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
      ? "auto"
      : "smooth";
    // The whole pool at the window's foot, its title over the cards and the
    // lowest tiers over that. A pool taller than the room under the sticky
    // bars at the top (some 30%) brings its first card to the middle instead.
    const fits = box.getBoundingClientRect().height <= window.innerHeight * 0.7;
    (fits ? box : card).scrollIntoView?.({
      block: fits ? "end" : "center",
      inline: "nearest",
      behavior,
    });
    card.focus({ preventScroll: true });
  };

  return { below, goToPool };
}

import { useEffect, useRef, useState, type RefObject } from "react";

/*
 * The count's bar on a long board (Codex review 22.12, 2): it sticks under
 * the site's bar, or to the window's top when that bar is away, and offers
 * + Add once the pool's own way to add cards is out of sight. It says no
 * tier: the letter that came beside the count as the page scrolled only
 * flickered there (Danylo, 28.12).
 */

/**
 * Whether the bar offers + Add: only where cards may be added, and only once
 * the pool's own Add (or, on a wide window, its field) is known to be out of
 * sight. A tray or a dock fixed to the window's foot always shows its own, so
 * the bar never repeats it; unknown (no way to tell) is not out of sight.
 */
export const barOffersAdd = (canAdd: boolean, addInSight: boolean | null): boolean =>
  canAdd && addInSight === false;

/**
 * Whether the first element under `box` that `selector` names is in the
 * window, half of it at least: null while there is none, or no way to tell.
 * The element is looked up again after every drawing, and watched afresh
 * only when it is another one; the observer tells at once on watching.
 */
export function useInSight(
  box: RefObject<HTMLElement | null>,
  selector: string | null,
): boolean | null {
  const [sight, setSight] = useState<{ element: Element; seen: boolean } | null>(null);
  const watched = useRef<{ element: Element; observer: IntersectionObserver } | null>(null);
  useEffect(() => {
    const element = selector === null ? null : (box.current?.querySelector(selector) ?? null);
    if ((watched.current?.element ?? null) === element) return;
    watched.current?.observer.disconnect();
    watched.current = null;
    if (element === null || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        // A window resized and scrolled at once tells of both together, oldest first: the last is how it is now.
        const entry = entries.at(-1);
        if (entry !== undefined)
          setSight({ element, seen: entry.isIntersecting && entry.intersectionRatio >= 0.5 });
      },
      { threshold: [0, 0.5, 1] },
    );
    observer.observe(element);
    watched.current = { element, observer };
  });
  useEffect(
    () => () => {
      watched.current?.observer.disconnect();
      watched.current = null;
    },
    [],
  );
  // An element since taken out of the page says nothing any more.
  return selector === null || sight === null || !sight.element.isConnected ? null : sight.seen;
}

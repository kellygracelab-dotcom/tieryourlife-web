import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { flushSync } from "react-dom";

/** What of the window a box takes, in CSS px from the window's top. */
export interface Span {
  top: number;
  bottom: number;
}

/**
 * Whether nothing of `box` shows between `from`, the lower edge of what
 * covers the window's top, and `to`, the top of what covers its foot. One
 * not drawn at all (no height) is out of sight too.
 */
export const outOfSight = (box: Span, from: number, to: number): boolean =>
  box.bottom - box.top <= 0 || box.bottom <= from || box.top >= to;

/** The page's own Share, in the list's head. */
const headShare = () => document.querySelector<HTMLElement>(".list-head [data-share]");

/**
 * Whether the head's Share cannot be seen: scrolled away, or under the
 * site's bar, which slides off and back over the page on its own. The folded
 * tray then offers Share itself, so there is one on the screen and never two.
 * Read before the paint as the tray folds, and again as the page scrolls, the
 * bar moves or anything changes size. Where nothing is laid out (jsdom) the
 * head's counts as seen.
 */
export function useHeadShareAway(tray: RefObject<HTMLElement | null>): boolean {
  const [away, setAway] = useState(false);
  const ask = useRef<() => void>(() => undefined);
  useLayoutEffect(() => {
    const bar = document.querySelector<HTMLElement>(".top");
    let frame = 0;
    const read = (): boolean => {
      const box = tray.current;
      const at = box?.getBoundingClientRect();
      if (box === null || at === undefined || at.height === 0) return false;
      const docked = getComputedStyle(box).position === "fixed";
      const share = headShare()?.getBoundingClientRect();
      return (
        share === undefined ||
        outOfSight(
          share,
          Math.max(0, bar?.getBoundingClientRect().bottom ?? 0),
          docked ? at.top : window.innerHeight,
        )
      );
    };
    const later = () => {
      if (frame !== 0) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        // In the frame that moved the page: a frame later there would be two of them, or none.
        flushSync(() => setAway(read()));
        // The bar slides on after the scroll that sent it: followed until it stands.
        if ((bar?.getAnimations?.().length ?? 0) > 0) later();
      });
    };
    // Before the line's first paint.
    later();
    ask.current = later;
    window.addEventListener("scroll", later, { passive: true });
    window.addEventListener("resize", later);
    const moves = new MutationObserver(later);
    if (bar !== null) moves.observe(bar, { attributes: true, attributeFilter: ["class"] });
    const grows = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(later);
    grows?.observe(document.body);
    return () => {
      ask.current = () => undefined;
      window.removeEventListener("scroll", later);
      window.removeEventListener("resize", later);
      moves.disconnect();
      grows?.disconnect();
      if (frame !== 0) cancelAnimationFrame(frame);
    };
  }, [tray]);
  // The head's Share may come or go with the page's own state.
  useEffect(() => ask.current());
  return away;
}

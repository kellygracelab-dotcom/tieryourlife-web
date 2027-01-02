import { useRef, type RefObject, type TouchEvent } from "react";

/** A finger going this far along the line, and mostly along it, is a swipe. */
const SWIPE = 60;
/** From the window's very edge a swipe is the phone's own way back. */
const EDGE = 24;

export const isRtl = (node: Element | null) =>
  node !== null && getComputedStyle(node).direction === "rtl";

/** A card's page read with a finger: a swipe along the line goes to the card beside it. */
export function useCardSwipe(box: RefObject<HTMLElement | null>, step: (by: 1 | -1) => void) {
  const finger = useRef<{ x: number; y: number } | null>(null);
  return {
    onTouchStart: (event: TouchEvent) => {
      const touch = event.touches.length === 1 ? event.touches[0] : undefined;
      const inside =
        touch !== undefined && touch.clientX > EDGE && touch.clientX < window.innerWidth - EDGE;
      finger.current = inside ? { x: touch.clientX, y: touch.clientY } : null;
    },
    onTouchEnd: (event: TouchEvent) => {
      const from = finger.current;
      const to = event.changedTouches[0];
      finger.current = null;
      if (from === null || to === undefined) return;
      if (window.getSelection()?.isCollapsed === false) return;
      const along = to.clientX - from.x;
      if (Math.abs(along) < SWIPE || Math.abs(along) < 2 * Math.abs(to.clientY - from.y)) return;
      step(along < 0 !== isRtl(box.current) ? 1 : -1);
    },
  };
}

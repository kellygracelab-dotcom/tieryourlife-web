import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  type FocusEvent,
  type RefObject,
} from "react";
import { FADE_MS, FLIGHT_EASING, FLIGHT_MS, prefersReducedMotion } from "./flight";

/**
 * The tray opening from its one line: it is uncovered upward, from
 * the height it had. Folding, its line comes in where the cards were. Not as
 * the board opens, and with no such motion for someone who asked for less.
 * `height` is the tray's as last measured, 0 while it never was.
 */
export function useTrayMotion(
  tray: RefObject<HTMLElement | null>,
  folded: boolean,
  height: RefObject<number>,
): void {
  const was = useRef(folded);
  useLayoutEffect(() => {
    if (was.current === folded) return;
    was.current = folded;
    const box = tray.current;
    if (box === null || typeof box.animate !== "function" || height.current === 0) return;
    if (folded) {
      box.firstElementChild?.animate([{ opacity: 0 }, { opacity: 1 }], {
        duration: FADE_MS,
        easing: "ease-out",
      });
      return;
    }
    const gained = box.getBoundingClientRect().height - height.current;
    if (gained <= 0 || getComputedStyle(box).position !== "fixed" || prefersReducedMotion()) return;
    // Uncovered from its foot up, its shadow last, and never moved: the bar's
    // Pick a card, a drag or a press reads where the tray stands from the first frame.
    box.animate(
      [
        { clipPath: `inset(${gained}px -40px 0 -40px round 16px 16px 0 0)` },
        { clipPath: "inset(-40px -40px 0 -40px round 16px 16px 0 0)" },
      ],
      { duration: FLIGHT_MS, easing: FLIGHT_EASING },
    );
  }, [tray, folded, height]);
}

const UNDO = ".ranking__undo:not(:disabled)";
const ADD = ".pool__add, .pool__add-chip";

/**
 * Undo stands in the folded tray's line and in the bar while the tray is
 * open, and the plus is Add in an open one: the button that had the focus
 * goes with the shape it was in. The focus passes to the one that took its
 * place; with nothing left to undo, to the card that came back.
 */
export function useTrayFocus() {
  const held = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const was = held.current;
    if (was === null || was.isConnected) return;
    held.current = null;
    const now = document.activeElement;
    if (now !== null && now !== document.body) return;
    const places = was.matches(".ranking__undo") ? [UNDO, ".pool button[data-item]", ADD] : [ADD];
    for (const place of places) {
      const next = document.querySelector<HTMLElement>(place);
      if (next !== null) return next.focus({ preventScroll: true });
    }
  });
  const onFocus = useCallback((event: FocusEvent<HTMLElement>) => {
    held.current = event.target.matches(`.ranking__undo, ${ADD}`) ? event.target : null;
  }, []);
  const onBlur = useCallback(() => {
    held.current = null;
  }, []);
  return { onFocus, onBlur };
}

/** Says `text` aloud when `folded` comes true on an open board; a board opened so says it on its tray. */
export function useFoldSaid(folded: boolean, text: string): RefObject<HTMLParagraphElement | null> {
  const voice = useRef<HTMLParagraphElement>(null);
  const was = useRef(folded);
  useEffect(() => {
    if (was.current === folded) return;
    was.current = folded;
    if (voice.current !== null) voice.current.textContent = folded ? text : "";
  }, [folded, text]);
  return voice;
}

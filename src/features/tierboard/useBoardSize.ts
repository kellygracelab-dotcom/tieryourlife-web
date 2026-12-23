import { useSyncExternalStore } from "react";
import { boardSizeOf, type BoardSize } from "./nameFit";

/*
 * Kept from one resize to the next, not read off the window each time React
 * asks: reading innerWidth makes the browser lay the page out there and then,
 * and React asks at every draw and once more after it. A board of 2,000 cards
 * was laid out once more for that alone, over a second of a slow phone (23.12).
 */
let known: BoardSize | null = null;
const listeners = new Set<() => void>();

const onResize = () => {
  known = boardSizeOf(window.innerWidth);
  for (const listener of [...listeners]) listener();
};
const subscribe = (onChange: () => void) => {
  listeners.add(onChange);
  return () => listeners.delete(onChange);
};
const sizeNow = (): BoardSize => {
  if (known === null) {
    known = boardSizeOf(window.innerWidth);
    // For good, from the first read: a window turned before React listens is heard too.
    window.addEventListener("resize", onResize);
  }
  return known;
};

/** A window a test sets says no `resize`, and a test is a visit. */
export const forgetBoardSizeForTests = (): void => {
  known = null;
};

/** The board's size for the window as it is now; read once per board, not once per card. */
export const useBoardSize = (): BoardSize => useSyncExternalStore(subscribe, sizeNow, sizeNow);

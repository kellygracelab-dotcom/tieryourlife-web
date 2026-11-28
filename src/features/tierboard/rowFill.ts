import { useLayoutEffect, type RefObject } from "react";

/** The phone's board, as board.css says: under 600 pixels. */
export const PHONE = "(max-width: 599px)";
/** The phone's smallest card and the gap between two, as board.css has them. */
const MIN_WIDTH = 44;
const GAP = 7;
/** A card is 11 wide for 16 high. */
const SHAPE = 16 / 11;

/**
 * The cards on a line of a phone's tier row and their size: as many as fit at
 * 44 pixels, sharing the row's width so a full line ends at its edge
 * (Designer, 28.11.2026: Danylo's 360-pixel phone showed 56 empty pixels on
 * the right of every row). Hundredths of a pixel down, so rounding never
 * pushes the last card to the next line.
 */
export function rowFill(inner: number): { perLine: number; width: number; height: number } {
  const perLine = Math.max(1, Math.floor((inner + GAP) / (MIN_WIDTH + GAP)));
  const width = Math.max(
    MIN_WIDTH,
    Math.floor(((inner - (perLine - 1) * GAP) / perLine) * 100) / 100,
  );
  return { perLine, width, height: Math.round(width * SHAPE * 100) / 100 };
}

/**
 * On a phone, the board's cards take the size that fills its rows: the
 * board's --tile-w and --tile-h, which its rows, an empty one too, follow.
 * Elsewhere, and on a board of single strips, board.css's sizes stand.
 */
export function useRowFill(board: RefObject<HTMLElement | null>, active = true): void {
  useLayoutEffect(() => {
    const element = board.current;
    if (
      element === null ||
      !active ||
      typeof ResizeObserver === "undefined" ||
      typeof window.matchMedia !== "function"
    ) {
      return;
    }
    const phone = window.matchMedia(PHONE);
    const clear = () => {
      element.style.removeProperty("--tile-w");
      element.style.removeProperty("--tile-h");
    };
    const fit = () => {
      const row = element.querySelector<HTMLElement>(".tier__items");
      if (!phone.matches || row === null) return clear();
      const style = getComputedStyle(row);
      const inner =
        row.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      if (!(inner > 0)) return;
      const { width, height } = rowFill(inner);
      element.style.setProperty("--tile-w", `${width}px`);
      element.style.setProperty("--tile-h", `${height}px`);
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(element);
    phone.addEventListener("change", fit);
    return () => {
      observer.disconnect();
      phone.removeEventListener("change", fit);
      clear();
    };
  }, [board, active]);
}

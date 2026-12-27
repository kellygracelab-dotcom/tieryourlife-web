import { useEffect, useRef, useState, type RefObject } from "react";

/*
 * The count's bar on a long board (Codex review 22.12, 2): it sticks under
 * the site's bar, or to the window's top when that bar is away, and says two
 * things a long scroll hides. Which tier the rows under it belong to, as a
 * chip in the tier's colour, once that tier's letter is out of sight; and
 * + Add, once the pool's own way to add cards is out of sight too.
 */

/** A tier's row and its letter, as the window has them (CSS px from the window's top). */
export interface TierBox {
  /** The tier's place on the board, from 0. */
  tier: number;
  top: number;
  bottom: number;
  labelTop: number;
  labelBottom: number;
}

/** A row showing less than this under the bar is a sliver, not the tier being read. */
const READ_FROM_PX = 24;

/**
 * The tier the eye reads at the top: the first whose row shows at least a
 * little under `from`, the bar's lower edge. Its place on the board when its
 * letter is not to be seen between `from` and `to` (the window's foot, or the
 * top of a tray docked there): the letter's middle is behind the bar, above
 * the window or below its foot. Null while the letter shows, or no row is
 * under the bar (above the board, or past its end).
 */
export function tierWithoutLetter(
  tiers: readonly TierBox[],
  from: number,
  to: number,
): number | null {
  const read = tiers.find((box) => box.bottom - Math.max(box.top, from) >= READ_FROM_PX);
  if (read === undefined || read.top >= to) return null;
  const middle = (read.labelTop + read.labelBottom) / 2;
  return middle > from && middle < to ? null : read.tier;
}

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

/**
 * The tier whose rows are read under the bar while its letter is out of
 * sight (tierWithoutLetter), read again as the page scrolls, the window
 * changes size or the board grows; null when `active` is not.
 */
export function useTierWithoutLetter(
  board: RefObject<HTMLElement | null>,
  bar: RefObject<HTMLElement | null>,
  pool: RefObject<HTMLElement | null>,
  active: boolean,
): number | null {
  const [tier, setTier] = useState<number | null>(null);
  useEffect(() => {
    if (!active) return;
    let frame = 0;
    const read = () => {
      frame = 0;
      const rows = board.current?.querySelectorAll<HTMLElement>(":scope > [data-drop^='tier:']");
      // On a wide window the bar stands in the list's sticky header: its foot is the edge.
      const edge = bar.current?.closest<HTMLElement>(".list-head") ?? bar.current;
      if (rows === undefined || edge === null || edge === undefined) {
        setTier(null);
        return;
      }
      const from = edge.getBoundingClientRect().bottom;
      const tray = pool.current;
      const docked = tray !== null && getComputedStyle(tray).position === "fixed";
      const to = docked ? tray.getBoundingClientRect().top : window.innerHeight;
      const boxes = Array.from(rows, (row): TierBox => {
        const box = row.getBoundingClientRect();
        const letter = (row.querySelector(".tier__label") ?? row).getBoundingClientRect();
        return {
          tier: Number(row.dataset.drop?.slice("tier:".length)),
          top: box.top,
          bottom: box.bottom,
          labelTop: letter.top,
          labelBottom: letter.bottom,
        };
      });
      setTier(tierWithoutLetter(boxes, from, to));
    };
    const ask = () => {
      if (frame === 0) frame = requestAnimationFrame(read);
    };
    ask();
    window.addEventListener("scroll", ask, { passive: true });
    window.addEventListener("resize", ask);
    const grows =
      typeof ResizeObserver === "undefined" || board.current === null
        ? null
        : new ResizeObserver(ask);
    if (board.current !== null) grows?.observe(board.current);
    return () => {
      window.removeEventListener("scroll", ask);
      window.removeEventListener("resize", ask);
      grows?.disconnect();
      if (frame !== 0) cancelAnimationFrame(frame);
    };
  }, [board, bar, pool, active]);
  return active ? tier : null;
}

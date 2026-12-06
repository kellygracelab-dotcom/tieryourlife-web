import { useEffect, useState, type RefObject } from "react";
import type { DragState } from "./drag";

import { boardEdges, scrollAt } from "./edgeScroll";
export { EDGE_SPEED, EDGE_ZONE, edgeSpeed } from "./edgeScroll";

/** The browser's pieces the dock watches with; jsdom has none of them, a test hands in fakes. */
export interface DockEnv {
  ResizeObserver?: typeof ResizeObserver;
  IntersectionObserver?: typeof IntersectionObserver;
  requestAnimationFrame?: (tick: FrameRequestCallback) => number;
  cancelAnimationFrame?: (frame: number) => void;
}

// Read once: the effects below depend on these, and a fresh binding every
// render would restart the scroll loop on every pointer move.
const BROWSER: DockEnv = {
  ResizeObserver: globalThis.ResizeObserver,
  IntersectionObserver: globalThis.IntersectionObserver,
  requestAnimationFrame:
    typeof requestAnimationFrame === "function" ? (tick) => requestAnimationFrame(tick) : undefined,
  cancelAnimationFrame:
    typeof cancelAnimationFrame === "function" ? (frame) => cancelAnimationFrame(frame) : undefined,
};

interface FixedDockOptions {
  /** The dock: the pool fixed to the window's foot. */
  poolBox: RefObject<HTMLElement | null>;
  /** A sentinel at the board's end. */
  boardEnd: RefObject<HTMLElement | null>;
  /** Whether the dock is fixed at all; under the board on a wide screen, with cards left. */
  fixed: boolean;
  dragging: boolean;
  returningToEmpty?: boolean;
  /** The drag as it is now, read every frame without waiting for a render. */
  dragNow: () => DragState;
  /** Reads again what is under the pointer after the page moved under it. */
  nudge: () => void;
  env?: DockEnv;
}

/**
 * What a dock fixed to the window's foot owes the page around it: its height
 * as --dock-h on the root, so the page leaves room under the board; whether a
 * row is hidden under it, for its shadow; and a page that scrolls when a card
 * is dragged toward a row the dock covers.
 */
export function useFixedDock({
  poolBox,
  boardEnd,
  fixed,
  dragging,
  returningToEmpty = false,
  dragNow,
  nudge,
  env = BROWSER,
}: FixedDockOptions): { over: boolean } {
  const { ResizeObserver: Resize, IntersectionObserver: Intersection } = env;
  const { requestAnimationFrame: nextFrame, cancelAnimationFrame: cancelFrame } = env;

  // The page's padding, its scroll padding and the snackbar follow --dock-h.
  // Resized while the page is at its end, the last row keeps its place
  // against the dock instead of jumping under it.
  const [dockHeight, setDockHeight] = useState(0);
  useEffect(() => {
    const el = poolBox.current;
    if (!fixed || el === null || Resize === undefined) return;
    const root = document.documentElement;
    let last = 0;
    const observer = new Resize(() => {
      const height = el.getBoundingClientRect().height;
      if (height === last) return;
      const atEnd = window.scrollY + window.innerHeight >= root.scrollHeight - 1;
      root.style.setProperty("--dock-h", `${height}px`);
      if (atEnd && last > 0 && height > last) window.scrollBy(0, height - last);
      last = height;
      setDockHeight(height);
    });
    observer.observe(el);
    return () => {
      observer.disconnect();
      root.style.removeProperty("--dock-h");
    };
  }, [fixed, poolBox, Resize]);

  // The sentinel at the board's end is watched against the window above the
  // dock: hidden, a row is under the dock; showing, the board has ended.
  const [covered, setCovered] = useState(false);
  useEffect(() => {
    const end = boardEnd.current;
    if (!fixed || end === null || Intersection === undefined) return;
    const observer = new Intersection(([entry]) => setCovered(!(entry?.isIntersecting ?? true)), {
      rootMargin: `0px 0px -${dockHeight}px 0px`,
    });
    observer.observe(end);
    return () => observer.disconnect();
  }, [fixed, dockHeight, boardEnd, Intersection]);

  // A band above the dock's edge scrolls down, one under the header scrolls
  // up, faster toward the edge; what is under the pointer is read again after
  // each step so the drop lands where the pointer is. A pool that stays beside
  // the board (sticky) leaves the window's foot as the lower edge.
  useEffect(() => {
    const el = poolBox.current;
    if (!dragging || el === null || nextFrame === undefined || cancelFrame === undefined) return;
    const position = getComputedStyle(el).position;
    if (position !== "fixed" && position !== "sticky") return;
    const edges = boardEdges(el);
    let frame = 0;
    const tick = () => {
      const now = dragNow();
      if (now.phase === "dragging") {
        const { top, bottom } = edges();
        // A short pause just outside the empty tray is part of aiming at it.
        // The scroll band for reaching lower tiers remains above this approach.
        const scrollBottom = returningToEmpty ? bottom - 32 : bottom;
        const speed = now.target?.kind === "pool" ? 0 : scrollAt(now.at.y, top, scrollBottom);
        if (speed !== 0) {
          const before = window.scrollY;
          window.scrollBy(0, speed);
          if (window.scrollY !== before) nudge();
        }
      }
      frame = nextFrame(tick);
    };
    frame = nextFrame(tick);
    return () => cancelFrame(frame);
  }, [dragging, returningToEmpty, dragNow, nudge, poolBox, nextFrame, cancelFrame]);

  return { over: fixed && covered };
}

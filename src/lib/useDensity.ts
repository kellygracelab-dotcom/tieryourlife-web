import { useSyncExternalStore } from "react";

/** Device pixels to a CSS pixel as the page is drawn now. */
export const densityNow = (): number => globalThis.devicePixelRatio || 1;

const listeners = new Set<() => void>();
let said = 1;
let query: MediaQueryList | null = null;

function look() {
  if (densityNow() === said) return;
  watch();
  for (const listener of [...listeners]) listener();
}

/** The query speaks once the density is no longer the one it names, so each new one is asked about anew. */
function watch() {
  said = densityNow();
  query?.removeEventListener?.("change", look);
  query =
    typeof window.matchMedia === "function" ? window.matchMedia(`(resolution: ${said}dppx)`) : null;
  query?.addEventListener?.("change", look);
}

function subscribe(listener: () => void): () => void {
  if (listeners.size === 0) {
    watch();
    // A browser's zoom is a resize too, for one that does not know the query.
    window.addEventListener("resize", look);
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size > 0) return;
    window.removeEventListener("resize", look);
    query?.removeEventListener?.("change", look);
    query = null;
  };
}

/** The screen's density, told again when the page is zoomed or its window goes to another screen. */
export const useDensity = (): number => useSyncExternalStore(subscribe, densityNow, () => 1);

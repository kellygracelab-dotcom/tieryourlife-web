import { useSyncExternalStore } from "react";

const matches = (query: string): boolean =>
  typeof window.matchMedia === "function" && window.matchMedia(query).matches;

/**
 * Whether a media query holds now, followed as the window turns. For the
 * layouts that differ in what they hold, not only in how it is drawn: there
 * the markup has to know, CSS alone cannot move a button between bars.
 */
export function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (onChange) => {
      if (typeof window.matchMedia !== "function") return () => undefined;
      const list = window.matchMedia(query);
      list.addEventListener("change", onChange);
      return () => list.removeEventListener("change", onChange);
    },
    () => matches(query),
    () => false,
  );
}

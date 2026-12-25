import { useLayoutEffect, useRef } from "react";
import { addLayer, setPageLayer } from "../lib/backSteps";

// Only open layers register. Closing or replacing one removes its exact entry.
function useRegistered(open: boolean, close: () => void, register: typeof addLayer) {
  const latest = useRef(close);
  useLayoutEffect(() => {
    latest.current = close;
  });
  useLayoutEffect(() => (open ? register(() => latest.current()) : undefined), [open, register]);
}

/** While `open`, Back closes this before it leaves the page (lib/backSteps.ts). */
export const useBackLayer = (open: boolean, close: () => void): void =>
  useRegistered(open, close, addLayer);

/** The page's own say, for what is open on it without a layer. */
export const usePageLayer = (open: boolean, close: () => void): void =>
  useRegistered(open, close, setPageLayer);

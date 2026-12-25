import { useLayoutEffect, useRef } from "react";
import { addBackStep } from "../lib/backSteps";

/** While `open`, Back closes it and stays on the page, whatever was before the page (lib/backSteps.ts). */
export function useBackStep(open: boolean, close: () => void): void {
  const latest = useRef(close);
  useLayoutEffect(() => {
    latest.current = close;
  });
  useLayoutEffect(() => (open ? addBackStep(() => latest.current()) : undefined), [open]);
}

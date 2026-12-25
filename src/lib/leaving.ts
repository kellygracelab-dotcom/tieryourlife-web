import { onApple } from "./links";

/*
 * The page on its way out while its files are still coming: the person reloads
 * it, or goes to another site. Safari drops the files at once and their imports
 * fail as if the files were gone, and the site's own quiet reload for a missing
 * file would then take the place of where the person was going.
 */

/** Longer than another page takes to begin; past it the way out was called off (Stop, a download). */
const STAYED_MS = 10_000;

/**
 * An iPhone says nothing until the other page has come, and this one's timers
 * end with it: a moment is given for that, and a missing file waits as long.
 */
const SAID_LATE_MS = 1_000;

let leaving = false;
let loads = 0;
const onUnload = (): void => {
  leaving = true;
};

/**
 * Watches while something loads; the answer stops it. Never for the page's
 * whole life: Firefox keeps no page for Back that listens for its end.
 */
export function watchLeaving(): () => void {
  if (loads++ === 0) window.addEventListener("beforeunload", onUnload);
  let watching = true;
  return () => {
    if (!watching) return;
    watching = false;
    if (--loads === 0) window.removeEventListener("beforeunload", onUnload);
  };
}

const later = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** When the page stays: at once, or once it is plain that it has not left after all. */
export async function stillHere(): Promise<void> {
  if (!leaving && onApple()) await later(SAID_LATE_MS);
  if (!leaving) return;
  await later(STAYED_MS);
  leaving = false;
}

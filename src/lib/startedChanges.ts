/**
 * Word that the begun lists changed (Continue), for whatever draws them: the
 * Continue block, and an open board whose draft this tab's sync rewrote
 * (audit WB04: W09). Here in lib so a board hears it without depending on
 * the started feature.
 */
let version = 0;
const listeners = new Set<(here: boolean) => void>();

/** Bumped with every change to the begun lists, for Continue to draw them again. */
export const startedVersion = (): number => version;

export function subscribeStarted(listener: (here: boolean) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * The begun lists changed: here (`here`, a Discard or its Undo), which the
 * account hears at once, or from the account, which Continue draws.
 */
export function startedChanged(here: boolean): void {
  version++;
  for (const listener of listeners) listener(here);
}

import type { TipId } from "./tipMemory";

/**
 * The tip on screen right now and the element it points at, for the page
 * under it: the card ringed by the first one is the board's pick for as long
 * as the tip stands (UX review 23.12, 15). Told by ui/Tips alone.
 */
export interface ShownTip {
  id: TipId;
  at: HTMLElement;
}

let shown: ShownTip | null = null;
const listeners = new Set<() => void>();

export const shownTip = (): ShownTip | null => shown;

export function setShownTip(next: ShownTip | null): void {
  if (next === shown) return;
  shown = next;
  for (const listener of listeners) listener();
}

export function subscribeToShownTip(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

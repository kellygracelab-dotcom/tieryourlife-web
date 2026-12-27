import { reloadAfresh } from "./reloadAfresh";
import { sessionStorageStore, type KeyValueStore } from "./storage";

const KEY = "tyl:shareAgain";

let reloaded = false;

/** This page was already loaded again to share: refused once more, another reload would go round in a circle. */
export const reloadedToShare = (): boolean => reloaded;

/**
 * Loads the page again because the browser's check failed on a press in the
 * Share window: once the page is back, the window opens by itself.
 */
export function reloadToShare(
  store: KeyValueStore = sessionStorageStore,
  reload: () => void = () => void reloadAfresh(),
  path: string = window.location.pathname,
): void {
  store.write(KEY, path);
  reload();
}

/** Whether the page was loaded again to share: said once, and on that page alone. */
export function takeShareAgain(
  store: KeyValueStore = sessionStorageStore,
  path: string = window.location.pathname,
): boolean {
  const asked = store.read(KEY);
  if (asked === null) return false;
  store.remove(KEY);
  reloaded = asked === path;
  return reloaded;
}

import { reloadAfresh } from "./reloadAfresh";
import { sessionStorageStore, type KeyValueStore } from "./storage";

const KEY = "tyl:shareAgain";

let reloaded = false;
let leaving = false;

/** This page was already loaded again to share: refused once more, another reload would go round in a circle. */
export const reloadedToShare = (): boolean => reloaded;

/** The page is on its way to be loaded again: a link made now would go from sight with it. */
export const leavingToShare = (): boolean => leaving;

/**
 * Loads the page again because the browser's check failed on a press in the
 * Share window: once the page is back, the window opens by itself. The list
 * is what is remembered, not the address: a ranking with a link stands at
 * /r/{code}, and comes back at its list's (QA, 27.12.2026).
 */
export function reloadToShare(
  listId: string,
  store: KeyValueStore = sessionStorageStore,
  reload: () => void = () => void reloadAfresh(),
): void {
  store.write(KEY, listId);
  leaving = true;
  reload();
}

/** Whether the page was loaded again to share this list: said once, and of that list alone. */
export function takeShareAgain(
  listId: string,
  store: KeyValueStore = sessionStorageStore,
): boolean {
  const asked = store.read(KEY);
  if (asked === null) return false;
  store.remove(KEY);
  reloaded = asked === listId;
  return reloaded;
}

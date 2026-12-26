/*
 * An address shown in the bar that is not the page's own: one's ranking of a
 * list is made on the list's page or on its copy, and what is worth copying
 * from the bar is the ranking's own address (Danylo, 26.12.2026). The history
 * entry remembers which page it is, so a reload and Back open that page again
 * here, while the same address sent to anybody opens the ranking.
 */

const PAGE = "pageShown";

const listeners = new Set<() => void>();

const pageOf = (state: unknown): string | null => {
  const page = (state as Record<string, unknown> | null)?.[PAGE];
  // A path of this site's, never another host's ("//evil").
  return typeof page === "string" && /^\/(?!\/)/.test(page) ? page : null;
};

/** `address` in the bar for the page at `page`, the entry remembering the page. */
export function showAddress(address: string, page: string): void {
  window.history.replaceState(
    { ...(window.history.state as object | null), [PAGE]: page },
    "",
    address,
  );
}

/** The page's own address back in the bar, before anybody reads it: a reload, Back, a sign-in's redirect. */
export function showOwnAddress(): void {
  const page = pageOf(window.history.state);
  if (page === null) return;
  const { [PAGE]: _, ...state } = window.history.state as Record<string, unknown>;
  window.history.replaceState(state, "", page);
}

/** Told once the browser has moved in the history: the address may be shown again. */
export function onMoved(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

let installed = false;

/** Before the router and the steps of Back are made: they read the page's own address. */
export function installShownAddress(): void {
  if (installed) return;
  installed = true;
  showOwnAddress();
  window.addEventListener(
    "popstate",
    () => {
      showOwnAddress();
      setTimeout(() => [...listeners].forEach((listener) => listener()));
    },
    { capture: true },
  );
}

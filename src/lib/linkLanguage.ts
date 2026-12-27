import { localeOfAddress } from "./homePath";
import { isLocale, LOCALE_PARAM, type Locale } from "./locale";
import { type KeyValueStore, sessionStorageStore } from "./storage";

/*
 * A link's language (`?hl=uk`) is the tab's for as long as the app moves from
 * page to page, but it stands in the first address alone. A page the site
 * loads whole by itself, for a refused read or a missing file, came back in
 * the browser's own language (27.12.2026). So such a load names the language
 * once more, as `?lang=`: the server answers in it, and the app takes it out
 * of the address as it opens (main.tsx).
 *
 * A person's own reload asks nobody, so the tab remembers the language too, and
 * takes it back when it is reloaded or come back to. An address typed anew
 * opens as any other: the link is over.
 */
export const TAB_LANGUAGE_KEY = "tyl:tab-language";

let asked: Locale | null = null;

const loadedAgain = (): boolean => {
  const [entry] = performance.getEntriesByType("navigation") as PerformanceNavigationTiming[];
  return entry?.type === "reload" || entry?.type === "back_forward";
};

/** The language this page opens in for its link: the address's, or the tab's own on a reload; or null. */
export function openedIn(
  named: Locale | null,
  store: KeyValueStore = sessionStorageStore,
  again: () => boolean = loadedAgain,
): Locale | null {
  asked = named;
  try {
    if (asked === null && again()) {
      const kept = store.read(TAB_LANGUAGE_KEY);
      asked = isLocale(kept) ? kept : null;
    }
    if (asked === null) store.remove(TAB_LANGUAGE_KEY);
    else store.write(TAB_LANGUAGE_KEY, asked);
  } catch {
    // A tab that keeps nothing has the address alone.
  }
  return asked;
}

/** A language chosen by the person ends the link's. */
export function forgetTabLanguage(store: KeyValueStore = sessionStorageStore): void {
  asked = null;
  try {
    store.remove(TAB_LANGUAGE_KEY);
  } catch {
    // Nothing was kept.
  }
}

/** The address with the tab's language, where it does not name one itself. */
export function inTabLanguage(address: string): string {
  if (asked === null) return address;
  const url = new URL(address, window.location.origin);
  if (localeOfAddress(url) !== null) return address;
  url.searchParams.set(LOCALE_PARAM, asked);
  return `${url.pathname}${url.search}${url.hash}`;
}

/** Loads this page again in the tab's language; its step in the tab's history stays its own. */
export function reloadPage(): void {
  const { pathname, search, hash } = window.location;
  const here = `${pathname}${search}${hash}`;
  const there = inTabLanguage(here);
  if (there !== here) window.history.replaceState(window.history.state, "", there);
  window.location.reload();
}

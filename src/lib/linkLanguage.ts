import { LOCALE_PARAM, localeInAddress, type Locale } from "./locale";

/*
 * A link's language (`?hl=uk`) is the tab's for as long as the app moves from
 * page to page, but it stands in the first address alone. A page the site
 * loads whole by itself, for a refused read or a missing file, came back in
 * the browser's own language (27.12.2026). So such a load names the language
 * once more, as `?lang=`: the server answers in it, and the app takes it out
 * of the address as it opens (main.tsx).
 */

let asked: Locale | null = null;

/** The language the address of this page asked for, or null. */
export function openedIn(locale: Locale | null): void {
  asked = locale;
}

/** The address with the tab's language, where it does not name one itself. */
export function inTabLanguage(address: string): string {
  if (asked === null) return address;
  const url = new URL(address, window.location.origin);
  if (localeInAddress(url.search) !== null) return address;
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

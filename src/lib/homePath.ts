import { DEFAULT_LOCALE, localeInAddress, LOCALES, type Locale } from "./locale";

/*
 * The home page has an address in each language but English (27.12.2026): /uk
 * and /de are files of their own, their words in their HTML
 * (config/search-pages.ts), where `/?hl=uk` is the English file whatever it
 * asks. To the site such an address is the home page and nothing else, opened
 * in its language as by a link's `?hl=`: never kept as the person's choice.
 */

/** The language whose home page stands at [pathname]; null for any other page, the plain home page too. */
export const localeOfHome = (pathname: string): Locale | null =>
  LOCALES.find(
    (locale) =>
      // Hosting gives the same file with a slash at the end.
      locale !== DEFAULT_LOCALE && (pathname === `/${locale}` || pathname === `/${locale}/`),
  ) ?? null;

/** Which of the site's pages [pathname] is: the home page by any of its addresses is "/". */
export const sitePath = (pathname: string): string =>
  localeOfHome(pathname) === null ? pathname : "/";

/** The language an address asks for: its path's, whose HTML is in it already, else its `?hl=` or `?lang=`. */
export const localeOfAddress = (at: { pathname: string; search: string }): Locale | null =>
  localeOfHome(at.pathname) ?? localeInAddress(at.search);

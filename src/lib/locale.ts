import type { KeyValueStore } from "./storage";
/** The phone app's eleven languages, in the order its picker shows them. */
export const LOCALES = [
  "en",
  "uk",
  "ru",
  "es",
  "pt-BR",
  "de",
  "fr",
  "pl",
  "tr",
  "ja",
  "ar",
] as const;

export type Locale = (typeof LOCALES)[number];

export const DEFAULT_LOCALE: Locale = "en";
export const LOCALE_KEY = "tyl:locale";

/** Each language by its own name: a person looking for theirs may read no other. */
export const LOCALE_NAMES: Record<Locale, string> = {
  en: "English",
  uk: "Українська",
  ru: "Русский",
  es: "Español",
  "pt-BR": "Português (Brasil)",
  de: "Deutsch",
  fr: "Français",
  pl: "Polski",
  tr: "Türkçe",
  ja: "日本語",
  ar: "العربية",
};

const RIGHT_TO_LEFT: readonly Locale[] = ["ar"];

export const isLocale = (value: unknown): value is Locale =>
  typeof value === "string" && (LOCALES as readonly string[]).includes(value);

export const directionOf = (locale: Locale): "ltr" | "rtl" =>
  RIGHT_TO_LEFT.includes(locale) ? "rtl" : "ltr";

/** What the person chose on this device, or nothing: the browser's languages decide then. */
export function readLocale(store: KeyValueStore): Locale | null {
  try {
    const kept = store.read(LOCALE_KEY);
    return isLocale(kept) ? kept : null;
  } catch {
    return null;
  }
}

/** False when the device would not keep the choice: its storage is blocked or full. */
export function keepLocale(store: KeyValueStore, locale: Locale): boolean {
  try {
    return store.write(LOCALE_KEY, locale) !== false;
  } catch {
    return false;
  }
}

/**
 * A language the address asks for (`?lang=de`): how a choice the device
 * would not keep survives the reload that puts it on the page.
 */
export const LOCALE_PARAM = "lang";

export function localeInAddress(search: string): Locale | null {
  const asked = new URLSearchParams(search).get(LOCALE_PARAM);
  return isLocale(asked) ? asked : null;
}

/**
 * The language to open in: the one chosen here, else the first of the
 * browser's that the site speaks, else English. A browser says "pt-PT" or
 * "uk-UA"; the language alone is enough to match, and only among the
 * languages that actually have a dictionary.
 */
export function pickLocale(
  kept: Locale | null,
  wanted: readonly string[],
  available: readonly Locale[],
): Locale {
  if (kept !== null && available.includes(kept)) return kept;
  for (const tag of wanted) {
    const exact = available.find((locale) => locale.toLowerCase() === tag.toLowerCase());
    if (exact !== undefined) return exact;
    const language = tag.split("-")[0]?.toLowerCase();
    const close = available.find((locale) => locale.split("-")[0]?.toLowerCase() === language);
    if (close !== undefined) return close;
  }
  return DEFAULT_LOCALE;
}

/**
 * The tag dates, times and numbers are written in: the browser's own for the
 * language the page is in, with its region and digits, so "en-GB" writes the
 * 1st of December as 01/12/2026 and 17:05, and "ar-EG" its numbers in
 * Arabic-Indic digits, while the words stay the dictionary's. The page's
 * language alone when none of the browser's languages is that one (it was
 * chosen in Settings, or English is the fallback), when it comes without a
 * region, or when Intl does not know the tag (audit WB25).
 */
export function formatLocaleFor(locale: Locale, wanted: readonly string[]): string {
  const language = locale.split("-")[0]?.toLowerCase();
  for (const tag of wanted) {
    if (typeof tag !== "string" || tag.split("-")[0]?.toLowerCase() !== language) continue;
    try {
      const [known] = Intl.DateTimeFormat.supportedLocalesOf(tag);
      const [canonical] = Intl.getCanonicalLocales(tag);
      if (known === undefined || canonical === undefined) continue;
      // Only a tag that keeps the language: one Intl answers in another is no help.
      const resolved = new Intl.DateTimeFormat(canonical).resolvedOptions().locale;
      if (resolved.split("-")[0]?.toLowerCase() !== language) continue;
      // "pt" alone says nothing "pt-BR" does not.
      return canonical.toLowerCase() === language ? locale : canonical;
    } catch {
      // A tag Intl cannot read: the next one, or the page's language.
    }
  }
  return locale;
}

/**
 * Text as a search compares it, in any language: no case, no accents, and
 * Turkish İ and ı as plain i, so "istanbul" finds "İstanbul" and "pokemon"
 * finds "Pokémon". toLowerCase alone turns İ into i and a combining dot.
 */
export const fold = (text: string): string =>
  text.normalize("NFD").replace(/\p{M}/gu, "").replace(/ı/g, "i").toLowerCase();

/** Whether what was typed is somewhere in the text, both folded. */
export const holds = (text: string, typed: string): boolean =>
  fold(text).includes(fold(typed.trim()));

/** The language and the direction go on <html>, where the browser, a reader and the stylesheet look. */
export function applyLocale(locale: Locale, root: HTMLElement = document.documentElement): void {
  root.lang = locale;
  root.dir = directionOf(locale);
}

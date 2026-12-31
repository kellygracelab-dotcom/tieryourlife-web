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

/**
 * The language a link was sent in (`/l/{id}?hl=uk`): its server picks the
 * page's words, preview and picture by it (functions/src/previewWords.ts
 * pageLanguage), and the app opens that page in it too, so the heading and the
 * tab say what the preview said (audit WB29). Only for the page it opens: never
 * kept as the person's choice, and left in the address, which is the link.
 */
export const LINK_LOCALE_PARAM = "hl";

/** One of the site's languages a tag names, as the server reads it: `PT` and `pt-PT` the Brazilian one. */
function localeOfTag(tag: string | null): Locale | null {
  const clean = tag?.trim().toLowerCase() ?? "";
  if (clean === "") return null;
  const language = clean.split("-")[0];
  return (
    LOCALES.find((locale) => locale.toLowerCase() === clean) ??
    LOCALES.find((locale) => locale.split("-")[0]?.toLowerCase() === language) ??
    null
  );
}

/** A choice this device could not keep, in the address (`?lang=`): it leaves the address once read. */
export function choiceInAddress(search: string): Locale | null {
  return localeOfTag(new URLSearchParams(search).get(LOCALE_PARAM));
}

/**
 * The language the address names, as the server picks it for the same
 * address: a link's `?hl=` first, then `?lang=`; null when it names none the
 * site speaks. It wins over the language kept on this device for this page.
 */
export function localeInAddress(search: string): Locale | null {
  return localeOfTag(new URLSearchParams(search).get(LINK_LOCALE_PARAM)) ?? choiceInAddress(search);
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

/** The base of a language's tag, "fa" of "fa-IR"; null for what is no such tag. */
export function baseLanguage(tag: unknown): string | null {
  if (typeof tag !== "string") return null;
  return /^([a-z]{2,3})(?:[-_]|$)/.exec(tag.trim().toLowerCase())?.[1] ?? null;
}

/**
 * The browser's first language by its base tag, when the site does not speak
 * it and nobody chose another, in Settings or by the address; null otherwise.
 * As the page's server reads it (functions/src/previewWords.ts pageLanguage).
 */
export function unspokenLanguage(chosen: Locale | null, wanted: readonly string[]): string | null {
  const first = wanted[0];
  if (chosen !== null || first === undefined || localeOfTag(first) !== null) return null;
  return baseLanguage(first);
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

import { DEFAULT_LOCALE, formatLocaleFor, LOCALES, type Locale } from "../lib/locale";
import { en } from "./en";

/**
 * The forms a count may need. English has two; Ukrainian, Russian and Polish
 * have four and Arabic six. `other` is the one every language has, and the one
 * a missing form falls back to.
 */
export interface PluralForms {
  zero?: string;
  one?: string;
  two?: string;
  few?: string;
  many?: string;
  other: string;
}

/**
 * A group of plural forms is told by ALL its keys being plural categories, not
 * by having an `other`: the categories of a list have an "Other" of their own.
 */
type IsPlural<T> = T extends { other: string }
  ? keyof T extends keyof PluralForms
    ? true
    : false
  : false;

/** The shape of English with its literal texts loosened, so another language fits it. */
type Widen<T> =
  IsPlural<T> extends true
    ? PluralForms
    : T extends string
      ? string
      : { [K in keyof T]: Widen<T[K]> };

export type Strings = Widen<typeof en>;

/** A translation may lag behind English; what it lacks is read from English. */
export type Translation = { [K in keyof Strings]?: PartialDeep<Strings[K]> };

// The same test as in Widen, and for the same reason. `T extends PluralForms`
// looked right and was not: the categories, nine texts one of them `other`,
// satisfy it structurally, and a dictionary could not name a category.
type PartialDeep<T> =
  IsPlural<T> extends true
    ? PluralForms
    : T extends string
      ? string
      : { [K in keyof T]?: PartialDeep<T[K]> };

/**
 * Read where it is used, never copied at import time by anything that loads
 * before the language is known: main.tsx sets it and only then imports the app.
 */
export let strings: Strings = en;

let locale: Locale = DEFAULT_LOCALE;
let formats: string = DEFAULT_LOCALE;
let numbers = new Intl.NumberFormat(DEFAULT_LOCALE);
let rules = new Intl.PluralRules(DEFAULT_LOCALE);

export const currentLocale = (): Locale => locale;

/**
 * The tag dates, times and numbers are written in: the page's language with
 * the browser's region and digits when the browser speaks that language,
 * "en-GB" on an English page in Britain (lib/locale formatLocaleFor). The
 * words, plurals among them, stay currentLocale()'s.
 */
export const formatLocale = (): string => formats;

/** Every language but English is a file of its own, fetched only by the people who read it. */
const files = import.meta.glob<{ default: Translation }>("./locales/*.ts");

const hasFile = (tag: Locale): boolean => `./locales/${tag}.ts` in files;

/**
 * English, and whatever has a dictionary: a language without one is not
 * offered. In the phone app's order, not the order files come off a disk.
 */
export const availableLocales = (): Locale[] =>
  LOCALES.filter((tag) => tag === DEFAULT_LOCALE || hasFile(tag));

const PLURAL_KEYS = new Set(["zero", "one", "two", "few", "many", "other"]);

// The same test as the type above: every key a plural category, `other` among them.
const isPlural = (value: unknown): value is PluralForms =>
  typeof value === "object" &&
  value !== null &&
  typeof (value as PluralForms).other === "string" &&
  Object.keys(value).every((key) => PLURAL_KEYS.has(key));

/** English underneath, the translation on top, leaf by leaf; a plural is taken whole. */
export function overlay<T>(base: T, over: unknown): T {
  if (over === undefined || over === null) return base;
  if (typeof base === "string") return (typeof over === "string" ? over : base) as T;
  if (isPlural(base)) return (isPlural(over) ? over : base) as T;
  if (typeof base !== "object" || base === null || typeof over !== "object") return base;
  const result: Record<string, unknown> = {};
  for (const key of Object.keys(base)) {
    result[key] = overlay(
      (base as Record<string, unknown>)[key],
      (over as Record<string, unknown>)[key],
    );
  }
  return result as T;
}

export function setStrings(
  next: Locale,
  translation: Translation | null,
  formatsIn: string = next,
): void {
  locale = next;
  formats = formatsIn;
  numbers = new Intl.NumberFormat(formatsIn);
  rules = new Intl.PluralRules(next);
  strings = translation === null ? en : overlay<Strings>(en, translation);
}

/**
 * Fetches a language's dictionary and makes it the one in use. English needs
 * no fetching. `wanted`, the browser's languages, lends dates and numbers
 * its region when it speaks the language that loaded.
 */
export async function loadStrings(next: Locale, wanted: readonly string[] = []): Promise<void> {
  const english = () => setStrings(DEFAULT_LOCALE, null, formatLocaleFor(DEFAULT_LOCALE, wanted));
  const load = files[`./locales/${next}.ts`];
  if (next === DEFAULT_LOCALE || load === undefined) return english();
  try {
    setStrings(next, (await load()).default, formatLocaleFor(next, wanted));
  } catch {
    // A dictionary that would not come is no reason to show nothing.
    english();
  }
}

export const formatCount = (n: number): string => numbers.format(n);

/** Numbers come out in the page's language, as plural() writes them: "٣ من ١٥" in Arabic. */
export function fill(template: string, params: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) => {
    const value = params[key];
    if (value === undefined) return match;
    return typeof value === "number" ? formatCount(value) : value;
  });
}

export function plural(forms: PluralForms, n: number): string {
  return fill(forms[rules.select(n)] ?? forms.other, { n: formatCount(n) });
}

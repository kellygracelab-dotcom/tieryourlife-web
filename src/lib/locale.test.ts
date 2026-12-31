import { describe, expect, it } from "vitest";
import {
  applyLocale,
  choiceInAddress,
  directionOf,
  fold,
  formatLocaleFor,
  holds,
  keepLocale,
  LOCALE_KEY,
  LOCALE_NAMES,
  LOCALES,
  localeInAddress,
  pickLocale,
  readLocale,
  type Locale,
  unspokenLanguage,
} from "./locale";
import type { KeyValueStore } from "./storage";

function memoryStore(): KeyValueStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    read: (key) => data.get(key) ?? null,
    write: (key, value) => void data.set(key, value),
    remove: (key) => void data.delete(key),
  };
}

const refusing: KeyValueStore = {
  read: () => {
    throw new Error("no storage");
  },
  write: () => {
    throw new Error("no storage");
  },
  remove: () => undefined,
};

describe("locale", () => {
  it("speaks the phone app's eleven languages and names each in itself", () => {
    expect(LOCALES).toHaveLength(11);
    for (const locale of LOCALES) expect(LOCALE_NAMES[locale].length).toBeGreaterThan(0);
    expect(LOCALE_NAMES.uk).toBe("Українська");
    expect(LOCALE_NAMES.ar).toBe("العربية");
  });

  it("opens in the language chosen here, as long as it has a dictionary", () => {
    const all: Locale[] = ["en", "uk", "ru"];
    expect(pickLocale("ru", ["en-US"], all)).toBe("ru");
    // Chosen once, but its dictionary is gone: the browser decides again.
    expect(pickLocale("ja", ["uk-UA"], all)).toBe("uk");
  });

  it("otherwise takes the first of the browser's languages it can speak, by tag and then by language", () => {
    const all: Locale[] = ["en", "uk", "pt-BR", "ar"];
    expect(pickLocale(null, ["pt-BR", "en"], all)).toBe("pt-BR");
    expect(pickLocale(null, ["pt-PT"], all)).toBe("pt-BR");
    expect(pickLocale(null, ["UK-ua", "ru"], all)).toBe("uk");
    expect(pickLocale(null, ["ko-KR", "ar-EG"], all)).toBe("ar");
    expect(pickLocale(null, ["ko-KR"], all)).toBe("en");
    expect(pickLocale(null, [], all)).toBe("en");
    // A language the site will speak one day, without a dictionary today.
    expect(pickLocale(null, ["de-DE"], ["en"])).toBe("en");
  });

  // Italian has no dictionary: a clean Italian browser opens in English, the
  // fallback; one that also lists a language the site speaks opens in that one
  // (audit WB25, Languages: Italian fallback).
  it("opens an Italian browser in English, or in the next of its languages the site speaks", () => {
    const all: Locale[] = ["en", "uk", "ru", "de", "fr"];
    expect(pickLocale(null, ["it-IT", "it"], all)).toBe("en");
    expect(pickLocale(null, ["it-IT", "it", "de-DE", "en-US"], all)).toBe("de");
    expect(pickLocale(null, ["it-IT", "fr-CH"], all)).toBe("fr");
  });

  // Dates and numbers keep the browser's region and digits for the page's
  // language; the words stay the dictionary's (audit WB25, Languages).
  it("writes dates and numbers with the browser's region when it speaks the page's language", () => {
    const when = new Date(Date.UTC(2026, 11, 1, 17, 5));
    const written = (tag: string) =>
      new Intl.DateTimeFormat(tag, {
        dateStyle: "short",
        timeStyle: "short",
        timeZone: "UTC",
      }).format(when);
    // en-GB: day first and 24 hours, where English alone writes 12/1/26, 5:05 PM.
    expect(formatLocaleFor("en", ["en-GB", "en"])).toBe("en-GB");
    expect(written(formatLocaleFor("en", ["en-GB"]))).toBe(written("en-GB"));
    expect(written("en-GB")).toMatch(/^01\/12\/2026,? 17:05$/);
    // en-US stays as it was.
    expect(formatLocaleFor("en", ["en-US"])).toBe("en-US");
    expect(written(formatLocaleFor("en", ["en-US"]))).toBe(written("en"));
    // ar-EG: Egypt's Arabic-Indic digits, where Intl has them.
    expect(formatLocaleFor("ar", ["ar-EG"])).toBe("ar-EG");
    const egypt = new Intl.NumberFormat("ar-EG").format(12345);
    expect(new Intl.NumberFormat(formatLocaleFor("ar", ["ar-EG"])).format(12345)).toBe(egypt);
    // A Portuguese browser reads the Brazilian dictionary and keeps Portugal's dates.
    expect(formatLocaleFor("pt-BR", ["pt-PT"])).toBe("pt-PT");
    expect(formatLocaleFor("pt-BR", ["pt"])).toBe("pt-BR");
    expect(formatLocaleFor("de", ["de-AT", "en-GB"])).toBe("de-AT");
    // The first of the browser's tags in the page's language, a canonical one.
    expect(formatLocaleFor("en", ["fr-FR", "EN-gb", "en-US"])).toBe("en-GB");
  });

  it("keeps the language chosen in Settings and borrows a region only from the same language", () => {
    // German chosen on an English (British) browser: German dates, no British ones.
    expect(formatLocaleFor("de", ["en-GB", "en"])).toBe("de");
    // English as the fallback for an Italian browser: no Italian dates under English words.
    expect(formatLocaleFor("en", ["it-IT", "it"])).toBe("en");
    // A tag Intl cannot read is passed over.
    expect(formatLocaleFor("en", ["en_GB", "en-AU"])).toBe("en-AU");
    expect(formatLocaleFor("en", ["en_GB"])).toBe("en");
    expect(formatLocaleFor("ru", [])).toBe("ru");
  });

  it("knows the reader's first language when the site does not speak it and nobody chose another", () => {
    expect(unspokenLanguage(null, ["fa-IR", "fa", "en-US"])).toBe("fa");
    expect(unspokenLanguage(null, ["FA"])).toBe("fa");
    // Chosen in Settings, or named by the address.
    expect(unspokenLanguage("en", ["fa-IR"])).toBeNull();
    // Not the first, or one of the site's own.
    expect(unspokenLanguage(null, ["en-US", "fa"])).toBeNull();
    expect(unspokenLanguage(null, ["pt-PT"])).toBeNull();
    for (const wanted of [[], [""], ["*"], ["Persian"]])
      expect(unspokenLanguage(null, wanted)).toBeNull();
  });

  it("keeps the choice on the device and shrugs at what it cannot read", () => {
    const store = memoryStore();
    expect(readLocale(store)).toBeNull();
    keepLocale(store, "pl");
    expect(store.data.get(LOCALE_KEY)).toBe("pl");
    expect(readLocale(store)).toBe("pl");
    store.data.set(LOCALE_KEY, "klingon");
    expect(readLocale(store)).toBeNull();

    expect(readLocale(refusing)).toBeNull();
    expect(keepLocale(refusing, "de")).toBe(false);
    // The site's own stores say no instead of throwing.
    expect(keepLocale({ ...store, write: () => false }, "de")).toBe(false);
    expect(keepLocale(store, "de")).toBe(true);
  });

  it("reads a language the address asks for, and nothing else", () => {
    expect(localeInAddress("?lang=de")).toBe("de");
    expect(localeInAddress("?q=x&lang=pt-BR")).toBe("pt-BR");
    expect(localeInAddress("?lang=klingon")).toBeNull();
    expect(localeInAddress("")).toBeNull();
  });

  // Audit WB29: the same rule as the page's server (functions/src/previewWords.ts pageLanguage).
  it("takes a link's ?hl= first, then ?lang=, read as the server reads them", () => {
    expect(localeInAddress("?hl=uk")).toBe("uk");
    expect(localeInAddress("?hl=uk&lang=de")).toBe("uk");
    expect(localeInAddress("?hl=klingon&lang=de")).toBe("de");
    expect(localeInAddress("?hl=AR")).toBe("ar");
    expect(localeInAddress("?hl=pt")).toBe("pt-BR");
    expect(localeInAddress("?hl=pt-PT")).toBe("pt-BR");
    expect(localeInAddress("?hl=")).toBeNull();
    // Only ?lang= is a choice that leaves the address once read; a link's ?hl= stays.
    expect(choiceInAddress("?hl=uk")).toBeNull();
    expect(choiceInAddress("?hl=uk&lang=de")).toBe("de");
  });

  it("opens a link's page in its language over the one kept here, which stays kept", () => {
    const store = memoryStore();
    keepLocale(store, "en");
    const opened = pickLocale(
      localeInAddress("?hl=uk") ?? readLocale(store),
      ["en-US", "en"],
      [...LOCALES],
    );
    expect(opened).toBe("uk");
    // Nothing was written: the next page without the link opens in English again.
    expect(readLocale(store)).toBe("en");
    expect(pickLocale(localeInAddress("") ?? readLocale(store), ["uk"], [...LOCALES])).toBe("en");
  });

  it("folds case, accents and Turkish İ and ı away for a search", () => {
    expect(holds("İstanbul Hatırası", "istanbul")).toBe(true);
    expect(holds("İzmir Köftesi", "IZMIR")).toBe(true);
    expect(holds("Iğdır Ovası", "ığdır")).toBe(true);
    expect(holds("Pokémon", " pokemon ")).toBe(true);
    expect(holds("Ankara", "izmir")).toBe(false);
    expect(fold("Ёлка")).toBe("елка");
  });

  it("puts the language and its direction on the page, right to left for Arabic alone", () => {
    const root = document.createElement("html");
    applyLocale("ar", root);
    expect(root.lang).toBe("ar");
    expect(root.dir).toBe("rtl");
    applyLocale("ja", root);
    expect(root.lang).toBe("ja");
    expect(root.dir).toBe("ltr");
    expect(LOCALES.filter((locale) => directionOf(locale) === "rtl")).toEqual(["ar"]);
  });
});

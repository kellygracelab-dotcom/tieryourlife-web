import { afterEach, expect, it } from "vitest";
import { forgetTabLanguage, inTabLanguage, openedIn, TAB_LANGUAGE_KEY } from "./linkLanguage";
import type { KeyValueStore } from "./storage";

const tab = (): KeyValueStore & { kept: Map<string, string> } => {
  const kept = new Map<string, string>();
  return {
    kept,
    read: (key) => kept.get(key) ?? null,
    write: (key, value) => void kept.set(key, value),
    remove: (key) => void kept.delete(key),
  };
};

afterEach(() => openedIn(null));

it("names the language a link was opened in, where the address names none", () => {
  expect(inTabLanguage("/l/a?x=1#top")).toBe("/l/a?x=1#top");
  openedIn("uk");
  expect(inTabLanguage("/l/a?x=1#top")).toBe("/l/a?x=1&lang=uk#top");
  expect(inTabLanguage("/l/a?hl=de")).toBe("/l/a?hl=de");
  expect(inTabLanguage("/l/a?lang=de")).toBe("/l/a?lang=de");
  expect(inTabLanguage("/uk")).toBe("/uk");
});

it("keeps the link's language through a person's own reload, and no longer", () => {
  const store = tab();
  expect(openedIn("uk", store, () => false)).toBe("uk");
  expect(openedIn(null, store, () => true)).toBe("uk");
  expect(inTabLanguage("/l/a")).toBe("/l/a?lang=uk");
  // An address typed anew in the same tab.
  expect(openedIn(null, store, () => false)).toBeNull();
  expect(openedIn(null, store, () => true)).toBeNull();
});

it("gives way to a language the person chose, and to one no longer known", () => {
  const store = tab();
  openedIn("uk", store, () => false);
  forgetTabLanguage(store);
  expect(openedIn(null, store, () => true)).toBeNull();
  store.kept.set(TAB_LANGUAGE_KEY, "xx");
  expect(openedIn(null, store, () => true)).toBeNull();
});

it("opens the page all the same where the tab keeps nothing", () => {
  const refuse = () => {
    throw new Error("blocked");
  };
  const store = { read: refuse, write: refuse, remove: refuse };
  expect(openedIn("uk", store, () => true)).toBe("uk");
  expect(openedIn(null, store, () => true)).toBeNull();
  expect(() => forgetTabLanguage(store)).not.toThrow();
});

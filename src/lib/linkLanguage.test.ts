import { afterEach, expect, it } from "vitest";
import { inTabLanguage, openedIn } from "./linkLanguage";

afterEach(() => openedIn(null));

it("names the language a link was opened in, where the address names none", () => {
  expect(inTabLanguage("/l/a?x=1#top")).toBe("/l/a?x=1#top");
  openedIn("uk");
  expect(inTabLanguage("/l/a?x=1#top")).toBe("/l/a?x=1&lang=uk#top");
  expect(inTabLanguage("/l/a?hl=de")).toBe("/l/a?hl=de");
  expect(inTabLanguage("/l/a?lang=de")).toBe("/l/a?lang=de");
});

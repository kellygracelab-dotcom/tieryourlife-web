import { expect, it } from "vitest";
import { localeOfAddress, localeOfHome, sitePath } from "./homePath";

it("knows the home page by its address in each language, and nothing else by it", () => {
  expect(localeOfHome("/uk")).toBe("uk");
  expect(localeOfHome("/pt-BR")).toBe("pt-BR");
  for (const path of ["/", "/en", "/xx", "/UK", "/uk//", "/uk/l/a", "/s/uk"]) {
    expect(localeOfHome(path)).toBeNull();
    expect(sitePath(path)).toBe(path);
  }
  expect(sitePath("/uk")).toBe("/");
  expect(sitePath("/uk/")).toBe("/");
});

it("takes the path's language before the query's, whose words are not in the page", () => {
  const read = (address: string) => localeOfAddress(new URL(address, "https://tieryourlife.com"));
  expect(read("/uk?hl=de")).toBe("uk");
  expect(read("/?hl=de")).toBe("de");
  expect(read("/l/a?lang=de")).toBe("de");
  expect(read("/")).toBeNull();
});

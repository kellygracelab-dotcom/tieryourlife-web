import { describe, expect, it } from "vitest";
import { SIMILAR_HEADING } from "../../functions/src/listEndPaint";
import { LOCALES } from "../../src/lib/locale";
import { loadStrings, strings } from "../../src/strings";

describe("the heading under a house list's board, in the page itself (functions/src/listEndPaint.ts)", () => {
  it.each(LOCALES)("is the app's, in %s", async (locale) => {
    await loadStrings(locale);
    expect(SIMILAR_HEADING[locale]).toBe(strings.list.similar);
  });
});

import { describe, expect, it } from "vitest";
import { aboutPaint, PLAY_URL } from "../../functions/src/aboutPaint";
import { ABOUT_WORDS, TMDB_NOTICE } from "../../functions/src/aboutWords";
import { playUrl } from "../../src/lib/links";
import { LOCALES } from "../../src/lib/locale";
import { loadStrings, strings } from "../../src/strings";

describe("/about in the page itself (functions/src/aboutPaint.ts)", () => {
  it.each(LOCALES)("says what the app says there, in %s", async (locale) => {
    await loadStrings(locale);
    const { about, android, footer } = strings;
    expect(ABOUT_WORDS[locale]).toEqual({
      title: about.title,
      what: about.what,
      app: android.footer,
      appBody: android.aboutBody,
      get: android.get,
      computer: android.aboutComputer,
      creditsTitle: about.creditsTitle,
      catalogue: about.catalogue,
      otherSources: about.otherSources,
      dataTitle: about.dataTitle,
      privacy: footer.privacy,
      deleteAccount: about.deleteAccount,
    });
    expect(TMDB_NOTICE).toBe(about.tmdb);
    const page = new DOMParser().parseFromString(aboutPaint(locale), "text/html");
    expect(page.querySelectorAll("h1")).toHaveLength(1);
    expect(page.body.textContent).toContain(about.what);
    expect(page.body.textContent).not.toMatch(/[{}]/);
    // Every other source by its own name, translated nowhere.
    for (const name of [
      "AniList",
      "Steam",
      "Open Library",
      "iNaturalist",
      "Wikidata",
      "Wikimedia Commons",
    ])
      expect(about.otherSources).toContain(name);
    // IGDB's sentence is its agreement's own, in English everywhere.
    const igdb = page.querySelector('a[href="https://www.igdb.com"]')!;
    expect(igdb.parentElement!.textContent).toBe("Games metadata is powered by IGDB.com");
    expect(igdb.parentElement!.getAttribute("lang")).toBe("en");
  });

  it("leads to the app where the page does", () => {
    expect(PLAY_URL).toBe(playUrl("about"));
  });
});

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  around,
  directionOf,
  fill,
  pageLanguage,
  PREVIEW_LOCALES,
  say,
  translatorFor,
  authorsLanguage,
  saidIn,
  wordsFor,
  wordsLocale,
} from "../src/previewWords";

describe("pageLanguage", () => {
  const pick = (asked: Parameters<typeof pageLanguage>[0]) => pageLanguage(asked);

  it("takes the reader's first language the site speaks, by the weights they give", () => {
    assert.deepEqual(pick({ acceptLanguage: "de-DE,ru;q=0.8,en;q=0.5" }), {
      locale: "de",
      named: false,
    });
    assert.equal(pick({ acceptLanguage: "en;q=0.4,ru;q=0.9" }).locale, "ru");
    assert.equal(pick({ acceptLanguage: "pt-PT,pt;q=0.9" }).locale, "pt-BR");
    assert.equal(pick({ acceptLanguage: "zh-CN,zh;q=0.9,uk;q=0.5" }).locale, "uk");
    assert.equal(pick({ acceptLanguage: "AR-eg" }).locale, "ar");
  });

  it("falls back to English for no language, none the site speaks, and refused ones", () => {
    assert.equal(pick({ acceptLanguage: "zh-CN" }).locale, "en");
    for (const acceptLanguage of [undefined, "", "*", "ru;q=0", "ru;q=0, *;q=0.1"]) {
      assert.deepEqual(
        pick({ acceptLanguage }),
        { locale: "en", named: false },
        String(acceptLanguage),
      );
    }
  });

  it("puts the address's language first, hl before lang, and says it was named", () => {
    assert.deepEqual(pick({ hl: "uk", acceptLanguage: "en-US,en" }), { locale: "uk", named: true });
    assert.deepEqual(pick({ lang: "ar", acceptLanguage: "en" }), { locale: "ar", named: true });
    assert.equal(pick({ hl: "uk", lang: "de" }).locale, "uk");
    assert.equal(pick({ hl: "pt" }).locale, "pt-BR");
    assert.equal(pick({ hl: "EN" }).locale, "en");
    assert.equal(pick({ hl: "en", acceptLanguage: "ru" }).named, true);
  });

  it("passes over an address's language the site does not speak, or one given twice", () => {
    assert.deepEqual(pick({ hl: "xx", acceptLanguage: "ru" }), { locale: "ru", named: false });
    assert.deepEqual(pick({ hl: "xx", lang: "fr" }), { locale: "fr", named: true });
    assert.deepEqual(pick({ hl: ["ru"], acceptLanguage: "en" }), { locale: "en", named: false });
    assert.deepEqual(pick({ hl: "", lang: 5 }), { locale: "en", named: false });
  });
});

// A Persian reader was shown a Persian list in English (Coordinator, 31.12.2026).
describe("wordsLocale", () => {
  const read = (asked: Parameters<typeof pageLanguage>[0], language: unknown) =>
    wordsLocale(pageLanguage(asked), language);

  it("gives the author's words to a reader of their language the site does not speak", () => {
    for (const acceptLanguage of ["fa-IR", "fa", "FA-ir,fa;q=0.9,en-US;q=0.8", "en;q=0.5,fa"])
      assert.equal(read({ acceptLanguage }, "fa"), "", acceptLanguage);
    // The site's own words stay in the page's language.
    assert.equal(pageLanguage({ acceptLanguage: "fa-IR,ru;q=0.5" }).locale, "ru");
    assert.equal(translatorFor({ en: { خوب: "Good" } }, { en: "Films" }, "").word("خوب"), "خوب");
    assert.equal(translatorFor(null, { en: "Films" }, "").title("فیلم‌ها"), "فیلم‌ها");
  });

  it("gives everybody else the page's language, as before", () => {
    assert.equal(read({ acceptLanguage: "en-US,fa;q=0.9" }, "fa"), "en");
    assert.equal(read({ acceptLanguage: "ru" }, "fa"), "ru");
    assert.equal(read({ acceptLanguage: "ar-EG" }, "fa"), "ar");
    assert.equal(read({ acceptLanguage: "it-IT" }, "fa"), "en");
    assert.equal(read({}, "fa"), "en");
    // The address named a language: the person's own is not asked.
    assert.equal(read({ hl: "en", acceptLanguage: "fa-IR" }, "fa"), "en");
    assert.equal(read({ lang: "uk", acceptLanguage: "fa-IR" }, "fa"), "uk");
    // The site speaks it, or the list says no language it can be told by.
    assert.equal(read({ acceptLanguage: "uk" }, "uk"), "uk");
    for (const language of [undefined, null, "", 5, "Persian"])
      assert.equal(read({ acceptLanguage: "fa-IR" }, language), "en", String(language));
  });
});

describe("saidIn", () => {
  it("marks the author's words with their language, and their direction by their letters", () => {
    assert.equal(authorsLanguage("", "fa-IR"), "fa");
    assert.equal(authorsLanguage("en", "fa"), undefined);
    assert.deepEqual(saidIn("fa", "خوب"), { lang: "fa", dir: "rtl" });
    assert.deepEqual(saidIn("fa", "Dune (تلماسه)"), { lang: "fa", dir: "rtl" });
    assert.deepEqual(saidIn("fa", "Dune (2021)"), { lang: "fa", dir: "auto" });
    assert.deepEqual(saidIn("sv", "Bra"), { lang: "sv", dir: "auto" });
    assert.deepEqual(saidIn(undefined, "خوب"), { dir: "auto" });
    // The site's own languages go as they went.
    assert.deepEqual(["ar", "en", "uk"].map(directionOf), ["rtl", "ltr", "ltr"]);
  });
});

describe("fill", () => {
  it("fills every value in one pass, a name's own braces left alone", () => {
    assert.equal(
      fill("en", "{title} by {author}: {n}", { title: "{author} & {n}", author: "Bo", n: 1200 }),
      "{author} & {n} by Bo: 1,200",
    );
    assert.equal(fill("en", "{missing} {n}", { n: 1 }), "{missing} 1");
    assert.equal(fill("en", "{toString}", {}), "{toString}");
  });

  it("writes numbers as the language does, Arabic's as its Intl writes them", () => {
    for (const locale of PREVIEW_LOCALES) {
      assert.equal(fill(locale, "{n}", { n: 12345 }), new Intl.NumberFormat(locale).format(12345));
    }
    assert.equal(fill("uk", "{n}", { n: 12345 }), "12\u00a0345");
    assert.equal(fill("de", "{n}", { n: 12345 }), "12.345");
  });
});

describe("around", () => {
  it("splits a line round its name, wherever the language puts it", () => {
    assert.deepEqual(around("by {name}"), { before: "by ", after: "" });
    assert.deepEqual(around("{name} tarafından"), { before: "", after: " tarafından" });
    assert.deepEqual(around("no name"), { before: "no name", after: "" });
  });
});

describe("translatorFor", () => {
  const translations = {
    ru: { "Best films": "Лучшие фильмы", Alien: "Чужой" },
    de: { "Best films": "  " },
    xx: { "Best films": "?" },
    fr: "not words",
  };

  it("reads a list's words as the site does: translated where it can, as written elsewhere", () => {
    const ru = translatorFor(translations, { ru: "Кино" }, "ru");
    assert.equal(ru.title("Best films"), "Кино");
    assert.equal(ru.word("Alien"), "Чужой");
    assert.equal(ru.word("Arrival"), "Arrival");
    const de = translatorFor(translations, undefined, "de");
    assert.equal(de.title("Best films"), "Best films");
  });
});

describe("say", () => {
  it("picks the language's plural form and writes its numbers", () => {
    assert.equal(say("ru", wordsFor("ru").cards, 1), "1 карточка");
    assert.equal(say("ru", wordsFor("ru").cards, 3), "3 карточки");
    assert.equal(say("ru", wordsFor("ru").cards, 11), "11 карточек");
    assert.equal(say("en", wordsFor("en").cards, 1200), "1,200 cards");
    assert.equal(
      say("de", wordsFor("de").rankedHead, 5, { placed: 2 }),
      wordsFor("de").rankedHead.other.replace("{placed}", "2").replace("{n}", "5"),
    );
  });

  it("has every word in every language the site speaks", () => {
    assert.equal(PREVIEW_LOCALES.length, 11);
    for (const locale of PREVIEW_LOCALES) {
      const words = wordsFor(locale);
      for (const n of [0, 1, 2, 3, 5, 11, 21, 100]) {
        for (const plural of [
          words.toRank,
          words.visitorRanked,
          words.cards,
          words.rankedHead,
          words.moreTiers,
          words.rankedBy,
          words.visitorRankedOn,
          words.rankedCards,
          words.seeAll,
        ]) {
          const said = say(locale, plural, n, { placed: 1, author: "Bo" });
          assert.ok(!said.includes("{"), `${locale} ${n}: ${said}`);
          // The count is written as the language writes numbers.
          assert.ok(said.includes(new Intl.NumberFormat(locale).format(n)) || n < 3, said);
        }
      }
      assert.ok(words.untitled.trim() !== "", locale);
      assert.match(words.ogLocale, /^[a-z]{2}_[A-Z]{2}$/, locale);
      assert.ok(words.someone.trim() !== "", locale);
      // A name stands once in each line around it, and nothing else is left to fill.
      for (const line of [words.by, words.listOf]) {
        assert.equal(line.split("{name}").length, 2, `${locale}: ${line}`);
        assert.ok(!line.replace("{name}", "").includes("{"), `${locale}: ${line}`);
      }
      assert.equal(words.myTier.split("{tier}").length, 2, locale);
      assert.equal(words.yourTier.split("{tier}").length, 2, locale);
      assert.ok(words.rankIt.trim() !== "" && !words.rankIt.includes("{"), locale);
      for (const text of Object.values(words.unavailable)) {
        assert.ok(text.trim() !== "" && !text.includes("{"), locale);
      }
      // Every language's own words, not English's, but for English itself.
      if (locale !== "en") {
        assert.notEqual(words.unavailable.heading, wordsFor("en").unavailable.heading, locale);
        assert.notEqual(words.seeAll.other, wordsFor("en").seeAll.other, locale);
        assert.notEqual(words.myTier, wordsFor("en").myTier, locale);
        assert.notEqual(words.yourTier, wordsFor("en").yourTier, locale);
        assert.notEqual(words.rankIt, wordsFor("en").rankIt, locale);
      }
    }
    assert.equal(directionOf("ar"), "rtl");
    for (const locale of PREVIEW_LOCALES.filter((one) => one !== "ar")) {
      assert.equal(directionOf(locale), "ltr");
    }
  });

  it("matches the app's eleven languages", () => {
    assert.deepEqual([...PREVIEW_LOCALES].sort(), [
      "ar",
      "de",
      "en",
      "es",
      "fr",
      "ja",
      "pl",
      "pt-BR",
      "ru",
      "tr",
      "uk",
    ]);
  });
});

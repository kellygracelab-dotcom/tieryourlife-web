/*
 * Audit WB29: a page by a link speaks one language, picked once for the whole
 * answer, from <html lang dir> through its title, description and OpenGraph
 * tags to its first paint and its picture. A person's words are never
 * translated; the site's own words always are.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { listCard, listMeta, listPageHtml, languageCopies, rankingCard } from "../src/pages";
import { PREVIEW_LOCALES, wordsFor } from "../src/previewWords";
import { rtlRuns, shareCardOf, shareImagePath, stripText, type Node } from "../src/share";
import { discardOlderCopies, type CopyShelf } from "../src/shareImage";
import type { StoredRanking } from "../src/ranking";

const SHELL = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta
      name="description"
      content="Rank anything, or take someone else's list and rank it your way."
    />
    <meta name="robots" content="noindex" />
    <title>TierYourLife</title>
  </head>
  <body>
    <div id="root"></div>
  </body>
</html>
`;

const tiers = [
  { label: "S", caption: "Masterpiece", colorLight: "#b03a32", colorDark: "#f1948c" },
  { label: "A", caption: "", colorLight: "#c06a25" },
];

const person = {
  title: "Frieren characters",
  authorUid: "u1",
  authorName: "Mira",
  category: "anime",
  updatedAt: { toMillis: () => 17 } as never,
  tiers,
  items: [
    { title: "Fern", imageUrl: null, tierIndex: 0 },
    { title: "Stark", imageUrl: null, tierIndex: 1 },
    { title: "Himmel", imageUrl: null, tierIndex: null },
  ],
};

const house = {
  ...person,
  title: "Eurovision winners since 2000",
  authorUid: "tyl-editorial",
  names: { uk: "Переможці Євробачення з 2000 року" },
  translations: { uk: { Fern: "Ферн", Masterpiece: "Шедевр" } },
};

const head = (html: string) => html.slice(0, html.indexOf("</head>"));
const metaOf = (html: string, attr: string, name: string) =>
  new RegExp(`<meta ${attr}="${name}" content="([^"]*)"`).exec(html)?.[1];
const titleOf = (html: string) => /<title>([^<]*)<\/title>/.exec(html)?.[1];
const h1Of = (html: string) =>
  /<h1 class="list-head__title"><bdi[^>]*>([^<]*)<\/bdi><\/h1>/.exec(html)?.[1];

/** Every string inside a card's tree, in order. */
function textOf(node: Node | string): string[] {
  if (typeof node === "string") return [node];
  const children = node.props.children;
  if (children === undefined) return [];
  return (Array.isArray(children) ? children : [children]).flatMap(textOf);
}

describe("a list's page in one language", () => {
  it("names the page's language and direction on <html>, Arabic right to left", () => {
    for (const locale of PREVIEW_LOCALES) {
      const page = listPageHtml(SHELL, "abc12345", person, { hl: locale }, null, "");
      const dir = locale === "ar" ? "rtl" : "ltr";
      assert.ok(page.includes(`<html lang="${locale}" dir="${dir}">`), locale);
      assert.equal(metaOf(page, "property", "og:locale"), wordsFor(locale).ogLocale, locale);
      // Left exactly as it was: indexing is the owner's decision (audit WB30).
      assert.ok(page.includes('<meta name="robots" content="noindex" />'), locale);
    }
  });

  it("keeps a person's title as written in every language, and says the site's words in the page's", () => {
    const uk = listPageHtml(
      SHELL,
      "abc12345",
      person,
      { acceptLanguage: "uk-UA,en;q=0.5" },
      null,
      "",
    );
    assert.ok(uk.includes('<html lang="uk" dir="ltr">'));
    assert.equal(titleOf(uk), "Frieren characters · TierYourLife");
    assert.equal(metaOf(uk, "property", "og:title"), "Frieren characters");
    assert.equal(h1Of(uk), "Frieren characters");
    assert.equal(metaOf(uk, "name", "description"), "3 картки · рейтинг від Mira · Anime");
    assert.equal(metaOf(uk, "property", "og:description"), "3 картки · рейтинг від Mira · Anime");
    assert.equal(
      metaOf(uk, "property", "og:image"),
      "https://tieryourlife.com/og/l/abc12345.png?v=17.16&amp;hl=uk",
    );
    // The reader's languages chose it: the address stays the list's own.
    assert.equal(metaOf(uk, "property", "og:url"), "https://tieryourlife.com/l/abc12345");
  });

  it("gives a house list its own translation where it has one, as written where not", () => {
    const uk = listPageHtml(SHELL, "abc12345", house, { hl: "uk" }, null, "");
    assert.equal(h1Of(uk), "Переможці Євробачення з 2000 року");
    // What a search engine reads says it is a tier list; a chat's words are the list's own (WB30).
    assert.match(
      uk,
      /<title data-page-title>Переможці Євробачення з 2000 року: скласти tier list<\/title>/,
    );
    assert.equal(metaOf(uk, "property", "og:title"), "Переможці Євробачення з 2000 року");
    assert.match(
      metaOf(uk, "name", "description") ?? "",
      /: тір-лист, карток: 3\. Серед них: .*Розкладіть їх від S до D/,
    );
    assert.equal(metaOf(uk, "property", "og:description"), "3 картки, щоб розкласти · Anime");
    assert.ok(uk.includes(">Ферн<") && uk.includes(">Шедевр<"));
    // Named by the address: og:url says which language this preview is.
    assert.equal(metaOf(uk, "property", "og:url"), "https://tieryourlife.com/l/abc12345?hl=uk");

    // A language the house list has no words in: the title as written, the site's words in it.
    const de = listPageHtml(SHELL, "abc12345", house, { acceptLanguage: "de" }, null, "");
    assert.ok(de.includes('<html lang="de" dir="ltr">'));
    assert.equal(h1Of(de), "Eurovision winners since 2000");
    assert.equal(metaOf(de, "property", "og:description"), "3 Karten zum Einstufen · Anime");
    assert.equal(metaOf(de, "property", "og:locale"), "de_DE");
  });

  it("says a list in its author's words to one who speaks their language, the site not", () => {
    const persian = {
      ...person,
      title: "شخصیت‌ها",
      translations: { en: { شخصیت‌ها: "Characters", Fern: "Fern (en)", Masterpiece: "Excellent" } },
      language: "fa",
    };
    const inFa = { acceptLanguage: "fa-IR,fa;q=0.9,en;q=0.5" };
    const fa = listPageHtml(SHELL, "abc12345", persian, inFa, null, "");
    assert.ok(fa.includes('<html lang="en" dir="ltr">'));
    assert.equal(h1Of(fa), "شخصیت‌ها");
    assert.equal(titleOf(fa), "شخصیت‌ها · TierYourLife");
    // Told apart from the page's own language, and read from right to left where it is written so.
    assert.match(fa, /<h1[^>]*><bdi lang="fa" dir="rtl">/);
    assert.match(fa, /<bdi class="tier__caption" lang="fa" dir="auto">Masterpiece</);
    assert.match(fa, /class="tile__(?:name|caption)" lang="fa" dir="auto">Fern</);
    assert.ok(!fa.includes(">Excellent<"));
    // The app reads them by the same rule: the page tells it the list's language.
    assert.match(fa, /"language":"fa"/);

    for (const asked of [{ acceptLanguage: "en" }, {}, { hl: "en", ...inFa }]) {
      const en = listPageHtml(SHELL, "abc12345", persian, asked, null, "");
      assert.equal(h1Of(en), "Characters");
      assert.ok(en.includes(">Excellent<"));
      assert.ok(!en.includes('lang="fa"'));
    }
    // A list nobody marked is read as before.
    const { language: _none, ...unmarked } = persian;
    const before = listPageHtml(SHELL, "abc12345", unmarked, inFa, null, "");
    assert.equal(h1Of(before), "Characters");
    assert.ok(!before.includes('"language":'));
  });

  it("takes ?lang= as the app's word for ?hl=, and ?hl= first", () => {
    const viaLang = listPageHtml(
      SHELL,
      "abc12345",
      house,
      { lang: "uk", acceptLanguage: "en" },
      null,
      "",
    );
    assert.equal(h1Of(viaLang), "Переможці Євробачення з 2000 року");
    assert.equal(
      metaOf(viaLang, "property", "og:url"),
      "https://tieryourlife.com/l/abc12345?hl=uk",
    );
    const both = listPageHtml(SHELL, "abc12345", house, { hl: "ar", lang: "uk" }, null, "");
    assert.ok(both.includes('<html lang="ar" dir="rtl">'));
  });

  it("writes an author's words with markup, quotes, emoji and right-to-left letters as text everywhere", () => {
    const tricky = {
      ...person,
      title: `<script>alert("x")</script> & 'Tom' 😀 שלום $& $'`,
      authorName: `<b>"Ana"</b> & co`,
      items: [{ title: `<img src=x onerror=alert(1)>`, imageUrl: null, tierIndex: 0 }],
    };
    for (const locale of ["en", "ar", "uk"]) {
      const page = listPageHtml(SHELL, "abc12345", tricky, { hl: locale }, null, "");
      const escaped = `&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; 'Tom' 😀 שלום $&amp; $'`;
      assert.equal(titleOf(page), `${escaped} · TierYourLife`, locale);
      assert.equal(metaOf(page, "property", "og:title"), escaped, locale);
      assert.equal(metaOf(page, "property", "og:image:alt"), escaped, locale);
      assert.equal(h1Of(page), escaped, locale);
      assert.ok(
        metaOf(page, "name", "description")?.includes(
          "&lt;b&gt;&quot;Ana&quot;&lt;/b&gt; &amp; co",
        ),
      );
      // Nothing an author wrote opens a tag or leaves the preload's script.
      assert.ok(!page.includes("<script>alert"), locale);
      assert.ok(!page.includes("<img src=x"), locale);
      assert.ok(!page.includes("<b>"), locale);
      assert.equal(page.split("</script>").length - 1, 1, locale);
      // The shell's own lines come through: "$&" in a title pulled nothing in.
      assert.equal(head(page).split("<title>").length, 2);
    }
  });

  it("gives a list's card the page's language: a person's words as written, the site's translated", () => {
    const card = listCard(person, "uk", null);
    assert.equal(card.title, "Frieren characters");
    assert.equal(card.locale, "uk");
    const text = textOf(shareCardOf(card, new Map())).join("|");
    assert.match(text, /від /);
    assert.match(text, /3 картки в рейтингу|2 картки в рейтингу/);
    assert.match(text, /відкрийте список, щоб побачити всі 3/);
    assert.match(text, /Мій рівень S\. А твій\?/);
    assert.ok(!/ranked|open the list|My S tier/.test(text), text);
  });

  it("writes every language's numbers on a person's card as the language does", () => {
    const many = {
      ...person,
      itemCount: 1234,
      items: Array.from({ length: 1234 }, (_, i) => ({
        title: `Card ${i}`,
        imageUrl: null,
        tierIndex: i < 20 ? 0 : 1,
      })),
    };
    for (const locale of PREVIEW_LOCALES) {
      const card = listCard(many, locale, null);
      const text = textOf(shareCardOf(card, new Map())).join("|");
      const number = new Intl.NumberFormat(locale);
      assert.ok(text.includes(number.format(1234)), `${locale}: ${text}`);
      // Twenty in the top row, six drawn, the rest on the +N cell.
      assert.ok(text.includes(`+${number.format(14)}`), `${locale}: ${text}`);
      if (card.kind === "list") {
        assert.ok(
          stripText(card, { tier: 1, items: [20] }).rest.includes(number.format(1234)),
          locale,
        );
      }
    }
  });

  it("lays the site's lines out from the right in Arabic, word by word, Latin runs whole", () => {
    /** Every line laid out from the right, as the words it holds in reading order. */
    const rightToLeft = (node: Node | string): string[][] => {
      if (typeof node === "string") return [];
      const children = node.props.children;
      const list = children === undefined ? [] : Array.isArray(children) ? children : [children];
      return [
        ...(node.props.style?.flexDirection === "row-reverse"
          ? [list.flatMap((child) => textOf(child))]
          : []),
        ...list.flatMap(rightToLeft),
      ];
    };
    const lines = rightToLeft(shareCardOf(listCard(person, "ar", null), new Map()));
    // The byline, the strip and the pill.
    assert.equal(lines.length, 3, JSON.stringify(lines));
    const [byline, strip, pill] = lines as [string[], string[], string[]];
    assert.deepEqual(byline, ["بواسطة", "Mira", "·", "بطاقتان", "مرتّبتان"]);
    assert.deepEqual(strip.slice(0, 2), ["Stark", "—"]);
    assert.equal(strip.at(-1), new Intl.NumberFormat("ar").format(3));
    assert.deepEqual(pill, ["مستواي", "S", ".", "وأنت", "؟"]);
    // Left to right as it always was in every other language.
    for (const locale of PREVIEW_LOCALES.filter((one) => one !== "ar")) {
      assert.deepEqual(rightToLeft(shareCardOf(listCard(person, locale, null), new Map())), []);
    }
  });

  it("keeps a run of left-to-right words whole inside a right-to-left line", () => {
    assert.deepEqual(rtlRuns("بواسطة Mira Lee · 20 بطاقة"), [
      "بواسطة",
      "Mira Lee",
      "·",
      "20",
      "بطاقة",
    ]);
    assert.deepEqual(rtlRuns(" — Card 10, Card 11  افتح"), ["—", "Card 10, Card 11", "افتح"]);
    assert.deepEqual(rtlRuns("وأنت؟"), ["وأنت", "؟"]);
    assert.deepEqual(rtlRuns("…"), ["…"]);
    assert.deepEqual(rtlRuns(""), []);
  });

  it("puts a list published without its author's name down to nobody in particular", () => {
    const missing = { ...person, authorName: "Anonymous", authorNameMissing: true };
    assert.equal(
      listMeta("tieryourlife.com", "abc12345", missing, "uk", null).description,
      "3 картки · рейтинг від когось · Anime",
    );
    assert.equal(listCard(missing, "uk", null).authorName, "");
    // One published without its author at all stands as a list to rank, naming nobody.
    const anonymous = { ...person, anonymous: true };
    assert.equal(listCard(anonymous, "en", null).authorName, "");
    assert.equal(
      listMeta("tieryourlife.com", "abc12345", anonymous, "en", null).description,
      "3 items to rank · Anime",
    );
  });

  it("gives a ranking of a person's list its line in the page's language", () => {
    const stored = {
      listId: "abc12345",
      snapshot: {
        title: "Frieren characters",
        authorName: "Mira",
        authorPhotoUrl: null,
        category: "anime",
        tiers,
        items: person.items,
      },
      rows: [{ items: [0] }],
      createdAt: { toMillis: () => 5 },
    } as unknown as StoredRanking;
    const text = textOf(shareCardOf(rankingCard(stored, stored.snapshot, "uk"), new Map())).join(
      "|",
    );
    assert.match(text, /розклав відвідувач · Розкладено 1 із 3 · список від \|Mira/);
  });
});

describe("a card's copies in every language", () => {
  it("keeps one version's copies in the other languages when it keeps a new one", async () => {
    const names = [
      "share/l/abc/16.16.png",
      "share/l/abc/16-uk.16.png",
      "share/l/abc/17.16.png",
      "share/l/abc/17-ar.16.png",
      "share/l/abc/17-uk.16.png",
    ];
    const deleted: string[] = [];
    const shelf: CopyShelf = {
      getFiles: async ({ prefix }) =>
        [
          names
            .filter((name) => name.startsWith(prefix))
            .map((name) => ({ name, delete: async () => void deleted.push(name) })),
          null,
        ] as const,
    };
    const siblings = languageCopies("l", "abc", 17);
    assert.equal(siblings.length, PREVIEW_LOCALES.length);
    assert.ok(siblings.includes(shareImagePath("l", "abc", 17)));
    assert.ok(siblings.includes("share/l/abc/17-pt-BR.16.png"));
    const removed = await discardOlderCopies(
      shelf,
      "l",
      "abc",
      "share/l/abc/17-uk.16.png",
      siblings,
    );
    assert.equal(removed, 2);
    assert.deepEqual(deleted.sort(), ["share/l/abc/16-uk.16.png", "share/l/abc/16.16.png"]);
    // A ranking's version for a list gone is a version of its own.
    assert.ok(
      languageCopies("r", "abcdefgh", "5-gone").includes("share/r/abcdefgh/5-gone-ar.16.png"),
    );
  });
});

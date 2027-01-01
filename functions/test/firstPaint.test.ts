import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  boardOrder,
  FIRST_PAINT_CARDS,
  FIRST_PAINT_MARK,
  listFirstPaint,
  PRELOAD_SIZES,
  PRELOADED_CARDS,
  shownLight,
  smallTextOn,
  withFirstPaint,
} from "../src/firstPaint";
import { cardPreloads, listPageHtml } from "../src/pages";
import { PICTURES_SITE } from "../src/publicMedia";

const AS_WRITTEN = { title: (title: string) => title, word: (text: string) => text };

const SHELL = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="description" content="Rank anything." />
    <title>TierYourLife</title>
  </head>
  <body>
    <div id="root"></div>
  </body>
</html>
`;

const published = (name: string) =>
  `https://tieryourlife.com/img/original/published/abc12345/${name}`;

const tiers = [
  { label: "S", caption: "Masterpiece", colorLight: "#b03a32", colorDark: "#f1948c" },
  { label: "A", caption: "", colorLight: "#c06a25", colorDark: "#e9a867" },
];

const list = (items: unknown[], more: Record<string, unknown> = {}) => ({
  title: "Every A24 film, ranked",
  authorName: "danylo",
  anonymous: false,
  tiers,
  items,
  basedOn: null,
  ...more,
});

/** The text a reader without styles or scripts gets: tags out, the unseen lines left out. */
function readable(html: string): string {
  const words: string[] = [];
  // How deep inside an unseen element the walk is: 0 outside any.
  let hidden = 0;
  for (const [piece] of html.matchAll(/<[^>]+>|[^<]+/g)) {
    if (!piece.startsWith("<")) {
      if (hidden === 0) words.push(piece.replace(/&nbsp;/g, " "));
    } else if (piece.startsWith("</")) {
      if (hidden > 0) hidden -= 1;
    } else if (!piece.endsWith("/>") && (hidden > 0 || piece.includes('aria-hidden="true"'))) {
      hidden += 1;
    }
    words.push(" ");
  }
  return words.join("").replace(/\s+/g, " ").trim();
}

const count = (html: string, what: RegExp): number => (html.match(what) ?? []).length;

describe("listFirstPaint", () => {
  it("draws the list's title as the page's one heading, and its cards in the author's rows", () => {
    const html = listFirstPaint(
      list([
        { title: "Ex Machina", imageUrl: null, tierIndex: 0 },
        { title: "The Witch", imageUrl: null, tierIndex: 1 },
        { title: "Climax", imageUrl: null, tierIndex: null },
      ]),
      AS_WRITTEN,
      false,
      "",
    );
    assert.equal(count(html, /<h1\b/g), 1);
    assert.match(html, /<h1 class="list-head__title"><bdi>Every A24 film, ranked<\/bdi><\/h1>/);
    // S holds Ex Machina, A The Witch; Climax waits with the cards left over.
    assert.match(html, /aria-label="S">.*Ex Machina.*<\/ul>.*aria-label="A">.*The Witch/);
    assert.match(html, /<ul class="pool__items">.*Climax.*<\/ul>/);
    assert.ok(html.startsWith(`<div class="shell" ${FIRST_PAINT_MARK}="list">`));
    assert.match(html, /<a class="brand" href="\/">/);
    assert.equal(
      readable(html),
      "TierYourLife Every A24 film, ranked S Masterpiece Ex Machina A The Witch Climax",
    );
  });

  it("writes an author's words as text, never as markup", () => {
    const html = listFirstPaint(
      list(
        [
          { title: `<img src=x onerror="alert(1)">`, imageUrl: null, tierIndex: 0 },
          { title: `Tom & "Jerry"`, imageUrl: published("p1"), tierIndex: 0 },
        ],
        {
          title: `</h1><script>alert("x")</script> & 'friends' $& $'`,
          tiers: [
            {
              label: `<b>S</b>`,
              caption: `"quoted" & <i>`,
              colorLight: "red; background: url(https://evil.example/x)",
              colorDark: `#123456" onmouseover="alert(1)`,
            },
          ],
        },
      ),
      AS_WRITTEN,
      false,
      "",
    );
    assert.ok(!html.includes("<script>"));
    assert.ok(!html.includes("<img src=x"));
    assert.ok(!html.includes("<b>S</b>") && !html.includes("<i>"));
    assert.ok(!html.includes("evil.example") && !html.includes("onmouseover"));
    assert.match(
      html,
      /<bdi>&lt;\/h1&gt;&lt;script&gt;alert\(&quot;x&quot;\)&lt;\/script&gt; &amp; 'friends' \$&amp; \$'<\/bdi>/,
    );
    assert.ok(html.includes("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;"));
    assert.ok(html.includes("Tom &amp; &quot;Jerry&quot;"));
    assert.ok(html.includes('aria-label="&lt;b&gt;S&lt;/b&gt;"'));
    // A colour that is not one is drawn as the default grey, and no dark colour is given.
    assert.match(html, /style="--band-light: #5D5C66; --words-light: #FFFFFF; --words-dark: /);
  });

  it("draws the first cards only, and asks for the first pictures at once and the rest when near", () => {
    const items = Array.from({ length: 100 }, (_, i) => ({
      title: `Card ${i}`,
      imageUrl: published(`p${i}`),
      tierIndex: i % 2,
    }));
    const html = listFirstPaint(list(items), AS_WRITTEN, false, "");
    assert.equal(count(html, /<li>/g), FIRST_PAINT_CARDS);
    assert.equal(count(html, /loading="lazy"/g), FIRST_PAINT_CARDS - PRELOADED_CARDS);
    // S's 50 come first, then A's first 10; nothing of the pool, which starts after them.
    assert.ok(html.includes(">Card 98<") && !html.includes(">Card 99<"));
    assert.ok(html.includes(">Card 19<") && !html.includes(">Card 21<"));
    assert.ok(!html.includes("pool__items"));
  });

  it("asks for a published card's copy as its preload does, at the pictures' own site", () => {
    const html = listFirstPaint(
      list([{ title: "Fern", imageUrl: published("w-1"), tierIndex: 0 }]),
      AS_WRITTEN,
      false,
      PICTURES_SITE,
    );
    const srcset = /srcset="([^"]+)"/.exec(html)?.[1];
    const sizes = /sizes="([^"]+)"/.exec(html)?.[1];
    const [preload] = cardPreloads([{ imageUrl: published("w-1") }], PICTURES_SITE);
    assert.ok(preload?.includes(`imagesrcset="${srcset}"`));
    // Asked for alike, or the browser asks twice: preloaded, painted, and by the app's own tile.
    assert.match(preload ?? "", / crossorigin="anonymous"/);
    assert.match(html, /<img alt="" crossorigin="anonymous" src="https:/);
    assert.equal(sizes, PRELOAD_SIZES);
    assert.ok(srcset?.startsWith(`${PICTURES_SITE}/img/200/published/abc12345/w-1?v=3 200w, `));
    assert.match(html, new RegExp(`src="${PICTURES_SITE}/img/400/published/abc12345/w-1\\?v=3"`));
  });

  it("asks for any other picture as the board's tile does, and draws a card without one by its name", () => {
    const html = listFirstPaint(
      list([
        { title: "Poster", imageUrl: "https://image.tmdb.org/t/p/w500/x.jpg", tierIndex: 0 },
        { title: "Local", imageUrl: "blob:https://tieryourlife.com/1", tierIndex: 0 },
      ]),
      AS_WRITTEN,
      false,
      "",
    );
    assert.ok(
      html.includes(
        'srcset="https://image.tmdb.org/t/p/w154/x.jpg?cors=1 1x, https://image.tmdb.org/t/p/w342/x.jpg?cors=1 2x, https://image.tmdb.org/t/p/w500/x.jpg?cors=1 3x"',
      ),
    );
    assert.match(html, /<span class="tile tile--name"><span class="tile__name" dir="auto">Local</);
  });

  it("keeps the room of the app's lines unseen and unread, and names no author for a house list", () => {
    const items = [{ title: "Fern", imageUrl: null, tierIndex: 0 }];
    const person = listFirstPaint(list(items), AS_WRITTEN, false, "");
    const house = listFirstPaint(list(items), AS_WRITTEN, true, "");
    for (const html of [person, house]) {
      for (const [hidden] of html.matchAll(/<[a-z0-9]+ class="[^"]*" aria-hidden="true"[^>]*>/g)) {
        assert.ok(hidden.includes('style="visibility: hidden"'), hidden);
      }
      assert.ok(html.includes('class="list-head__start" aria-hidden="true"'));
      // In the version tabs' row, as ListPage draws it, with Start from scratch where Undo stands.
      assert.ok(
        html.includes('<div class="version-tabs version-tabs--start"><p class="list-head__start"'),
      );
      assert.ok(html.includes("ranking__stand-in"));
    }
    assert.ok(person.includes('class="list-head__lines"'));
    assert.ok(!house.includes('class="list-head__lines"'));
    assert.ok(house.includes("list-head__count--alone"));
  });

  it("adds no start line when the author placed nothing", () => {
    const html = listFirstPaint(
      list([{ title: "Fern", imageUrl: null, tierIndex: null }]),
      AS_WRITTEN,
      false,
      "",
    );
    assert.ok(!html.includes("list-head__start"));
    assert.ok(!html.includes("ranking__stand-in"));
    assert.match(html, /<ul class="tier__items" aria-label="S"><\/ul>/);
  });
});

describe("boardOrder", () => {
  it("puts the author's rows first, in the list's order within each, then what is left", () => {
    const items = [
      { tierIndex: 1 },
      { tierIndex: null },
      { tierIndex: 0 },
      { tierIndex: 7 },
      {},
      { tierIndex: 0 },
    ];
    assert.deepEqual(boardOrder(items, 2), [2, 5, 0, 1, 3, 4]);
  });

  it("orders the page's preloads the same way", () => {
    const links = cardPreloads(
      [
        { imageUrl: published("late"), tierIndex: null },
        { imageUrl: published("first"), tierIndex: 0 },
      ],
      "",
      1,
    );
    assert.match(links[0]!, /published\/abc12345\/first\?v=3 200w/);
    assert.match(links[1]!, /published\/abc12345\/late\?v=3 200w/);
  });
});

describe("withFirstPaint", () => {
  it("puts the markup in the shell's empty #root, once", () => {
    const page = withFirstPaint(SHELL, "<p>first</p>");
    assert.ok(page.includes('<div id="root"><p>first</p></div>'));
    assert.equal(count(page, /id="root"/g), 1);
  });

  it("leaves a shell it does not recognise as it is", () => {
    const other = SHELL.replace('<div id="root"></div>', '<div id="root" class="x"></div>');
    assert.equal(withFirstPaint(other, "<p>first</p>"), other);
    assert.equal(withFirstPaint(SHELL, ""), SHELL);
  });
});

describe("listPageHtml", () => {
  const stored = {
    title: "Frieren characters",
    authorUid: "u1",
    authorName: "Mira",
    category: "anime",
    tiers,
    items: [
      { title: "Fern", imageUrl: published("fern"), tierIndex: 0 },
      { title: "Stark", imageUrl: null, tierIndex: null },
    ],
  };

  it("has the title as its one heading inside #root, and the board's data beside it", () => {
    const page = listPageHtml(SHELL, "abc12345", stored, { acceptLanguage: "en" }, null, "");
    assert.equal(count(page, /<h1\b/g), 1);
    assert.match(page, /<div id="root"><div class="shell" data-first-paint="list">/);
    assert.ok(page.indexOf("<h1") > page.indexOf('<div id="root">'));
    assert.match(page, /<script id="tyl-preload" type="application\/json">\{"kind":"list"/);
    assert.match(page, /<title>Frieren characters · TierYourLife<\/title>/);
    assert.match(
      page,
      /<link rel="preload" as="image" imagesrcset="\/img\/200\/published\/abc12345\/fern/,
    );
    assert.ok(page.includes(">Fern<") && page.includes(">Stark<"));
  });

  it("draws a person's list as written in every language; only the site's own words follow the reader", () => {
    const rootOf = (page: string) => page.slice(page.indexOf('<div id="root">'));
    const en = listPageHtml(SHELL, "abc12345", stored, { acceptLanguage: "en" }, null, "");
    for (const acceptLanguage of ["ru", "uk", "de", "ar", "ja", "pt-BR"]) {
      const page = listPageHtml(SHELL, "abc12345", stored, { acceptLanguage }, null, "");
      assert.equal(rootOf(page), rootOf(en), acceptLanguage);
      assert.match(page, /<title>Frieren characters · TierYourLife<\/title>/);
      assert.ok(page.includes(`<html lang="${acceptLanguage}"`), acceptLanguage);
    }
  });

  it("draws a house list in its reader's language where it has the words, as its preview speaks", () => {
    const house = {
      ...stored,
      authorUid: "tyl-editorial",
      names: { ru: "Персонажи Фрирен" },
      translations: { ru: { Fern: "Ферн", Masterpiece: "Шедевр" } },
    };
    const ru = listPageHtml(SHELL, "abc12345", house, { acceptLanguage: "ru" }, null, "");
    const de = listPageHtml(SHELL, "abc12345", house, { acceptLanguage: "de" }, null, "");
    assert.match(ru, /<h1 class="list-head__title"><bdi>Персонажи Фрирен<\/bdi><\/h1>/);
    assert.ok(ru.includes(">Ферн<") && ru.includes(">Шедевр<"));
    // German has no words of its own here: as written.
    assert.match(de, /<h1 class="list-head__title"><bdi>Frieren characters<\/bdi><\/h1>/);
    assert.equal(count(ru, /<li>/g), count(de, /<li>/g));
  });
});

describe("the pictures a list's page asks for as it opens (audit WB28)", () => {
  const items = Array.from({ length: 178 }, (_, i) => ({
    title: `Card ${i}`,
    imageUrl: published(`p${i}`),
    // The author placed 120 of 178, the rest wait in the tray.
    tierIndex: i < 120 ? i % 2 : null,
  }));
  const stored = { title: "Every anime, ranked", authorUid: "u1", tiers, items };
  const page = listPageHtml(SHELL, "abc12345", stored, { acceptLanguage: "en" }, null, "");
  /** A picture by its first offer: the 200 copy's address, which names it. */
  const firstOffer = (srcset: string) => srcset.split(" ")[0]!;

  it("preloads exactly the cards it draws to be asked at once, at most the first screen's", () => {
    const preloaded = [
      ...page.matchAll(/<link rel="preload" as="image" imagesrcset="([^"]+)"/g),
    ].map((match) => firstOffer(match[1]!));
    const cards = [...page.matchAll(/<span class="focused-picture">(<img [^>]+>)/g)].map(
      (match) => match[1]!,
    );
    const eager = cards
      .filter((img) => !img.includes('loading="lazy"'))
      .map((img) => firstOffer(/srcset="([^"]+)"/.exec(img)![1]!));
    assert.equal(preloaded.length, PRELOADED_CARDS);
    assert.deepEqual(eager, preloaded);
    // The rest of the cards drawn wait for the browser to find them near.
    assert.equal(cards.length - eager.length, FIRST_PAINT_CARDS - PRELOADED_CARDS);
    // In the board's order: the author's first row first.
    assert.match(preloaded[0]!, /\/p0\?v=3$/);
    assert.match(preloaded[1]!, /\/p2\?v=3$/);
  });

  it("asks for no picture with high priority: the list's largest thing as it opens is its title", () => {
    assert.ok(!page.includes("fetchpriority"));
    assert.match(page, /<h1 class="list-head__title">/);
  });
});

describe("band colours", () => {
  // The same answers as src/lib/tierColour.test.ts gives the board's.
  it("draws B's old olive as the new gold, and anything else as it is", () => {
    assert.equal(shownLight("#a98b1f"), "#B88A00");
    assert.equal(shownLight("#b03a32"), "#b03a32");
  });

  it("gives a caption the letter that reads on its band", () => {
    assert.equal(smallTextOn("#F2E36B", "#FFFFFF"), "#121318");
    assert.equal(smallTextOn("#2B3A8C", "#FFFFFF"), "#FFFFFF");
    assert.equal(smallTextOn("#3A2A60", "#121318"), "#FFFFFF");
  });
});

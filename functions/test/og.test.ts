import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
  categoryLabel,
  describeList,
  describeRanking,
  escapeHtml,
  renderPage,
  scriptJson,
  sectionLabelOf,
} from "../src/og";

const shell = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta
      name="description"
      content="Rank anything, or take someone else's list and rank it your way."
    />
    <title>TierYourLife</title>
    <script type="module" src="/assets/index-abc.js"></script>
  </head>
  <body><div id="root"></div></body>
</html>`;

describe("words for a link", () => {
  it("name the category the way the app does, and no other section by a wrong name", () => {
    assert.equal(categoryLabel("film_tv"), "Film & TV");
    assert.equal(categoryLabel("anime"), "Anime");
    assert.equal(categoryLabel("other"), "Other");
    assert.equal(categoryLabel("cars"), null);
    assert.equal(categoryLabel(undefined), null);
    // A section approved after the first nine is left unnamed, not called "Other".
    assert.equal(
      describeList({ itemCount: 4, authorName: "x", category: "cars" }),
      "4 items ranked by x",
    );
    assert.equal(
      describeRanking({ placed: 1, itemCount: 3, authorName: "x", category: "cars" }),
      "A visitor ranked 1 of 3 items on x’s list",
    );
  });

  it("name a newer section as its document does, in the preview's language", () => {
    const cars = { name: "Cars", names: { ru: "Машины" } };
    assert.equal(sectionLabelOf("cars", cars), "Cars");
    assert.equal(sectionLabelOf("cars", cars, "ru"), "Машины");
    assert.equal(sectionLabelOf("cars", cars, "de"), "Cars");
    // Unread, one of the first nine is still known, and a newer one goes unnamed.
    assert.equal(sectionLabelOf("film_tv", null), "Film & TV");
    assert.equal(sectionLabelOf("cars", null), null);
    assert.equal(
      describeList({ itemCount: 4, authorName: "x", category: "cars", section: "Cars" }),
      "4 items ranked by x · Cars",
    );
    assert.equal(
      describeRanking({
        placed: 1,
        itemCount: 3,
        authorName: "x",
        category: "cars",
        section: "Cars",
      }),
      "A visitor ranked 1 of 3 items on x’s list · Cars",
    );
  });

  it("describe a house list in its reader's language", () => {
    const house = { authorName: "", category: "film_tv", editorial: true, locale: "ru" };
    assert.equal(
      describeList({ ...house, itemCount: 34, section: "Кино и сериалы" }),
      "34 карточки, чтобы разложить · Кино и сериалы",
    );
    assert.equal(
      describeRanking({ ...house, placed: 8, itemCount: 25, section: null }),
      "Посетитель разложил 8 из 25 карточек",
    );
    assert.equal(
      describeList({ ...house, itemCount: 1, locale: "de", section: "Film & TV" }),
      "1 Karte zum Einstufen · Film & TV",
    );
  });

  it("describe a list in one line under a hundred characters", () => {
    const line = describeList({ itemCount: 34, authorName: "danylo", category: "film_tv" });
    assert.equal(line, "34 items ranked by danylo · Film & TV");
    assert.ok(line.length < 100);
    assert.equal(
      describeList({ itemCount: 1, authorName: "  ", category: "games" }),
      "1 item ranked by someone · Games",
    );
    // An editorial list stands without an author: nothing is ranked by anybody yet.
    assert.equal(
      describeList({ itemCount: 34, authorName: "danylo", category: "film_tv", editorial: true }),
      "34 items to rank · Film & TV",
    );
  });

  it("describe a ranking as a visitor's take on somebody's list", () => {
    assert.equal(
      describeRanking({ placed: 8, itemCount: 34, authorName: "danylo", category: "anime" }),
      "A visitor ranked 8 of 34 items on danylo’s list · Anime",
    );
    assert.equal(
      describeRanking({
        placed: 8,
        itemCount: 34,
        authorName: "danylo",
        category: "anime",
        editorial: true,
      }),
      "A visitor ranked 8 of 34 items · Anime",
    );
  });
});

describe("escaping", () => {
  it("keeps markup out of attributes", () => {
    assert.equal(
      escapeHtml(`<b>"Tom" & Jerry</b>`),
      "&lt;b&gt;&quot;Tom&quot; &amp; Jerry&lt;/b&gt;",
    );
  });

  it("keeps a script from being closed by its own data", () => {
    const json = scriptJson({ title: "</script><script>alert(1)</script>", sep: "\u2028" });
    assert.equal(json.includes("</script"), false);
    assert.equal(json.includes("\u2028"), false);
    assert.deepEqual(JSON.parse(json), {
      title: "</script><script>alert(1)</script>",
      sep: "\u2028",
    });
  });
});

describe("renderPage", () => {
  const page = {
    title: `Every "A24" film, ranked`,
    description: "34 items ranked by danylo · Film & TV",
    image: "https://img/cover.jpg",
    url: "https://tieryourlife.web.app/l/abc",
  };

  it("sets the title, the description, the OpenGraph tags and the preload", () => {
    const html = renderPage(shell, page, { kind: "list", id: "abc" });
    assert.ok(html.includes(`<title>Every &quot;A24&quot; film, ranked · TierYourLife</title>`));
    assert.ok(
      html.includes(
        `<meta name="description" content="34 items ranked by danylo · Film &amp; TV" />`,
      ),
    );
    assert.ok(
      html.includes(`<meta property="og:title" content="Every &quot;A24&quot; film, ranked" />`),
    );
    assert.ok(html.includes(`<meta property="og:image" content="https://img/cover.jpg" />`));
    assert.ok(html.includes(`<meta name="twitter:card" content="summary_large_image" />`));
    assert.ok(html.includes(`<meta property="og:site_name" content="TierYourLife" />`));
    assert.ok(
      html.includes(`<meta property="og:url" content="https://tieryourlife.web.app/l/abc" />`),
    );
    assert.ok(
      html.includes(
        `<script id="tyl-preload" type="application/json">{"kind":"list","id":"abc"}</script>`,
      ),
    );
    assert.ok(html.includes(`<script type="module" src="/assets/index-abc.js"></script>`));
    assert.equal(html.split("</head>").length, 2);
  });

  it("puts the page's links in its head, before the preload's data", () => {
    const link = `<link rel="preload" as="image" imagesrcset="/img/200/a 200w" imagesizes="64px" />`;
    const html = renderPage(shell, page, null, [link]);
    const head = html.slice(0, html.indexOf("</head>"));
    assert.ok(head.includes(link));
    assert.ok(head.indexOf(link) < head.indexOf(`<script id="tyl-preload"`));
  });

  it("says the language of its words and what the picture shows", () => {
    const html = renderPage(shell, { ...page, locale: "ru_RU" }, null);
    assert.ok(html.includes(`<meta property="og:locale" content="ru_RU" />`));
    assert.ok(
      html.includes(
        `<meta property="og:image:alt" content="Every &quot;A24&quot; film, ranked" />`,
      ),
    );
  });

  it("falls back to a plain summary card without a picture", () => {
    const html = renderPage(shell, { ...page, image: null }, null);
    assert.equal(html.includes("og:image"), false);
    assert.ok(html.includes(`<meta name="twitter:card" content="summary" />`));
  });

  it("takes dollar signs in a title, a description or an item as they are", () => {
    const odd = "Worth $& and $' and $` and $$";
    const preload = { kind: "list", list: { title: odd, items: [{ title: "$'" }] } };
    const html = renderPage(shell, { ...page, title: odd, description: odd }, preload);

    assert.equal(html.match(/<title>/g)?.length, 1);
    assert.ok(html.includes(`<title>${escapeHtml(odd)} · TierYourLife</title>`));
    assert.ok(html.includes(`<meta name="description" content="${escapeHtml(odd)}" />`));
    assert.ok(html.includes(`<meta property="og:title" content="${escapeHtml(odd)}" />`));
    assert.equal(html.match(/<body>/g)?.length, 1);
    const embedded = /<script id="[^"]+" type="application\/json">([^<]*)<\/script>/.exec(html);
    assert.deepEqual(JSON.parse(embedded?.[1] ?? "null"), preload);
  });

  it("fits the site's real index.html: one title, its description replaced", () => {
    const real = readFileSync(join(__dirname, "../../../index.html"), "utf8");
    const html = renderPage(real, page, null);

    assert.equal(html.match(/<title>/g)?.length, 1);
    assert.ok(html.includes(`<title>Every &quot;A24&quot; film, ranked · TierYourLife</title>`));
    assert.ok(
      html.includes(`<meta name="description" content="${escapeHtml(page.description)}" />`),
    );
    assert.equal(html.includes("Rank anything, or take someone else"), false);
    assert.ok(html.indexOf(`property="og:title"`) < html.indexOf("</head>"));
  });
});

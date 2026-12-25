import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { Timestamp, type Firestore } from "firebase-admin/firestore";
import type { Request } from "firebase-functions/https";
import type { Response } from "express";
import { forgetHomeFirstForTests } from "../src/homeFirst";
import { listPageHtml, resetShellForTests } from "../src/pages";
import { PREVIEW_LOCALES } from "../src/previewWords";
import { SEARCH_OPEN } from "../src/searchOpen";
import {
  addressIn,
  DESCRIPTION_LENGTH,
  canonicalLink,
  forSearchEngines,
  listWords,
  sectionWords,
  siteTitle,
  sitemapXml,
  TITLE_LENGTH,
  topicWords,
} from "../src/searchEngines";
import { HOME_WORDS } from "../src/homeWords";
import { listSoughtAs, searchWordsFor } from "../src/searchWords";
import {
  aboutPage,
  forgetShownForTests,
  readShown,
  sectionPage,
  sitemapEntries,
} from "../src/searchPages";
import { route, type WebDeps } from "../src/web";
import { fakeDb, type Data } from "./fakeDb";

const NOW = Date.UTC(2026, 11, 25, 12);
const SHELL = readFileSync(join(__dirname, "../../../index.html"), "utf8");
const at = (ms: number) => Timestamp.fromMillis(ms);

function list(id: string, over: Data = {}): [string, Data] {
  return [
    id,
    {
      title: `List ${id}`,
      authorUid: "tyl-editorial",
      authorName: "",
      anonymous: true,
      category: "games",
      topicId: null,
      itemCount: 2,
      coverImageUrl: null,
      previewImages: [],
      tierColors: ["#f00"],
      tiers: [{ label: "S" }, { label: "A" }],
      items: [
        { title: "Chess", tierIndex: null },
        { title: "Go", tierIndex: 0 },
      ],
      takeCount: 1,
      updatedAt: at(NOW),
      ...over,
    },
  ];
}

const HOUSE = list("house0001", {
  title: "Board games",
  topicId: "classic",
  takeCount: 5,
  translations: { uk: { "Board games": "Настільні ігри", Chess: "Шахи" } },
});

const tables = (): Record<string, [string, Data][]> => ({
  publishedLists: [
    HOUSE,
    list("house0002", { title: "Consoles tier list", topicId: "classic", takeCount: 4 }),
    list("house0004", { title: "Card games", topicId: "classic", takeCount: 3 }),
    list("house0005", { title: "Alone", topicId: "lonely", takeCount: 0 }),
    list("hidden001", { title: "Hidden one", underReview: true }),
    list("waiting01", { title: "Waiting one", awaitingApproval: true }),
    list("person001", { title: "Mine", authorUid: "u1", authorName: "Ann", anonymous: false }),
    list("noname001", { title: "Nameless", authorUid: "u2", topicId: "people-only" }),
    list("person002", { title: "Songs", authorUid: "u1", category: "music" }),
    list("house0003", { title: "Secret", category: "secret" }),
  ],
  sections: [
    [
      "games",
      {
        name: "Games",
        names: { uk: "Ігри" },
        status: "approved",
        tint: { light: "#3D6B58", dark: "#345649" },
      },
    ],
    ["music", { name: "Music", status: "approved" }],
    ["secret", { name: "Secret", status: "approved", hidden: true }],
    ["asked", { name: "Asked", status: "pending" }],
  ],
  topics: [
    [
      "classic",
      {
        name: "Classic & old",
        section: "games",
        status: "approved",
        listCount: 3,
        followerCount: 1,
      },
    ],
    ["people-only", { name: "People's", section: "games", status: "approved", listCount: 9 }],
    ["lonely", { name: "One list only", section: "games", status: "approved", listCount: 1 }],
    ["proposed", { name: "Proposed", section: "games", status: "pending" }],
  ],
});

interface Answer {
  status: number;
  headers: Record<string, string>;
  body: string;
}

const requestOf = (path: string, query: Record<string, unknown>, language?: string) =>
  ({
    path,
    method: "GET",
    query,
    originalUrl: path,
    header: (name: string) => (name.toLowerCase() === "accept-language" ? language : undefined),
  }) as unknown as Request;

function answering(): { response: Response; answer: Answer } {
  const answer: Answer = { status: 0, headers: {}, body: "" };
  const response = {
    setHeader: (name: string, value: string) => (answer.headers[name] = value),
    getHeader: (name: string) => answer.headers[name],
    status(code: number) {
      answer.status = code;
      return this;
    },
    send: (body: string) => (answer.body = body),
    json: (body: unknown) => (answer.body = JSON.stringify(body)),
  } as unknown as Response;
  return { response, answer };
}

async function section(
  id: string,
  topic: string | null,
  {
    open = true,
    hl,
    language,
    db = fakeDb(tables()),
  }: { open?: boolean; hl?: string; language?: string; db?: Firestore } = {},
): Promise<Answer> {
  const { response, answer } = answering();
  const request = requestOf("/s", hl === undefined ? {} : { hl }, language);
  await sectionPage(request, response, id, topic, () => db, NOW, open);
  return answer;
}

const NOINDEX = '<meta name="robots" content="noindex" />';
const dataOf = (html: string): Data[] =>
  [...html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/g)].map(
    ([, json]) => JSON.parse(json!) as Data,
  );
const preloadOf = (html: string) =>
  JSON.parse(/<script id="tyl-preload"[^>]*>(.*?)<\/script>/.exec(html)![1]!) as Data;

const fetched = globalThis.fetch;
beforeEach(() => {
  resetShellForTests();
  forgetShownForTests();
  forgetHomeFirstForTests();
  globalThis.fetch = (async () => new Response(SHELL, { status: 200 })) as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = fetched;
  resetShellForTests();
});

describe("which pages search engines may show (audit WB30)", () => {
  it("names the house's lists, the sections that hold one, the topics that hold a few, home and About", async () => {
    const paths = sitemapEntries(await readShown(fakeDb(tables()))).map((one) => one.path);
    assert.deepEqual(paths, [
      "/",
      "/about",
      "/s/games",
      "/s/games/t/classic",
      "/l/house0001",
      "/l/house0002",
      "/l/house0003",
      "/l/house0004",
      "/l/house0005",
    ]);
  });

  it("reads past one page of house lists", async () => {
    const many = Array.from({ length: 120 }, (_, n) => list(`l${String(n).padStart(8, "0")}`));
    const shown = await readShown(fakeDb({ ...tables(), publishedLists: many }));
    assert.equal(shown.lists.length, 120);
  });

  it("gives each language of a page its address, and a list only those it is translated into", async () => {
    const xml = sitemapXml(sitemapEntries(await readShown(fakeDb(tables()))));
    const urls = [...xml.matchAll(/<loc>(.*?)<\/loc>/g)].map(([, url]) => url);
    assert.equal(new Set(urls).size, urls.length);
    assert.equal(urls.filter((url) => url!.includes("/s/games?")).length, 10);
    assert.deepEqual(
      urls.filter((url) => url!.includes("/l/")),
      [
        "https://tieryourlife.com/l/house0001",
        "https://tieryourlife.com/l/house0001?hl=uk",
        "https://tieryourlife.com/l/house0002",
        "https://tieryourlife.com/l/house0003",
        "https://tieryourlife.com/l/house0004",
        "https://tieryourlife.com/l/house0005",
      ],
    );
    assert.match(xml, /house0001<\/loc><lastmod>2026-12-25<\/lastmod>/);
  });

  it("answers /sitemap.xml through the function, kept at the edge", async () => {
    const { response, answer } = answering();
    const deps = { db: () => fakeDb(tables()), now: () => NOW } as unknown as WebDeps;
    await route(requestOf("/sitemap.xml", {}), response, deps);
    assert.equal(answer.status, 200);
    assert.equal(answer.headers["Content-Type"], "application/xml; charset=utf-8");
    assert.match(answer.body, /<loc>https:\/\/tieryourlife\.com\/<\/loc>/);
    assert.doesNotMatch(answer.body, /person00|noname|hidden|waiting|music|people-only|lonely/);
  });
});

describe("a house list's page", () => {
  const page = (data: Data, hl?: string) =>
    listPageHtml(SHELL, "house0001", data as never, { hl } as never, { name: "Games" });

  it("has its title, its address in each language it has, its cards and where it stands", () => {
    const html = page(HOUSE[1], "uk");
    assert.match(
      html,
      /<title data-page-title>Настільні ігри: скласти tier list · TierYourLife<\/title>/,
    );
    assert.match(html, /<link rel="canonical" href="[^"]*\/l\/house0001\?hl=uk" \/>/);
    assert.deepEqual(
      [...html.matchAll(/hreflang="([^"]+)" href="([^"]+)"/g)].map(([, tag, url]) => [tag, url]),
      [
        ["en", "https://tieryourlife.com/l/house0001"],
        ["uk", "https://tieryourlife.com/l/house0001?hl=uk"],
        ["x-default", "https://tieryourlife.com/l/house0001"],
      ],
    );
    const [crumbs, items] = dataOf(html);
    assert.deepEqual(
      (crumbs!.itemListElement as Data[]).map((one) => one.name),
      ["TierYourLife", "Games", "Настільні ігри"],
    );
    // In the board's order: the author's rows, then the rest.
    assert.deepEqual(
      (items!.itemListElement as Data[]).map((one) => one.name),
      ["Go", "Шахи"],
    );
    // A chat's own words stay the list's.
    assert.match(html, /<meta property="og:title" content="Настільні ігри" \/>/);
  });

  it("is a person's no less for having no name: noindex, no address and no data", () => {
    for (const authorUid of ["u1", "u2"]) {
      const html = page({ ...HOUSE[1], authorUid });
      assert.ok(html.includes(NOINDEX));
      assert.doesNotMatch(html, /rel="canonical"|hreflang|ld\+json|data-page-title/);
    }
    assert.ok(page({ ...HOUSE[1], awaitingApproval: true }).includes(NOINDEX));
  });

  it("says noindex exactly while the switch is closed", () => {
    assert.equal(page(HOUSE[1]).includes(NOINDEX), !SEARCH_OPEN);
  });
});

describe("a section's and a topic's page", () => {
  it("draws the section in the reader's language, with its lists and topics as links and data", async () => {
    const { status, headers, body } = await section("games", null, { hl: "uk" });
    assert.equal(status, 200);
    assert.equal(headers["Cache-Control"], "public, max-age=0, s-maxage=50");
    assert.match(body, /<html lang="uk" dir="ltr">/);
    assert.match(
      body,
      /<title data-page-title>Ігри: готові тір-листи \(tier list\) · TierYourLife<\/title>/,
    );
    assert.match(body, /<h1 class="section-head__name">.*?Ігри<\/h1>/);
    assert.match(body, /name="description" content="Ігри: готові тір-листи\. /);
    assert.match(body, /--tint-light: #3D6B58/);
    assert.match(body, /<a href="\/l\/house0001" dir="auto">Настільні ігри<\/a>/);
    assert.match(body, /<a href="\/s\/games\/t\/classic" dir="auto">Classic &amp; old<\/a>/);
    // The house's alone are linked; the feed is the one everybody sees there.
    assert.doesNotMatch(body, /<a href="\/l\/person001"/);
    const preload = preloadOf(body);
    assert.equal(preload.kind, "section");
    assert.deepEqual(
      (preload.lists as Data[]).map((one) => one.id),
      ["house0001", "house0002", "house0004", "person001", "noname001", "house0005"],
    );
    assert.deepEqual(
      (preload.topics as Data[]).map((one) => one.id),
      ["people-only", "classic", "lonely"],
    );
    assert.equal(preload.topic, null);
  });

  it("draws a topic under its section, with the topic's lists alone", async () => {
    const { body } = await section("games", "classic");
    assert.match(
      body,
      /<title data-page-title>Classic &amp; old tier lists to rank · TierYourLife<\/title>/,
    );
    assert.match(body, /section-head__over">.*?Games<\/span>/);
    assert.match(body, /rel="canonical" href="https:\/\/tieryourlife\.com\/s\/games\/t\/classic"/);
    const preload = preloadOf(body);
    assert.equal(preload.topic, "classic");
    assert.deepEqual(
      (preload.lists as Data[]).map((one) => one.id),
      ["house0001", "house0002", "house0004"],
    );
    assert.deepEqual(
      (dataOf(body)[0]!.itemListElement as Data[]).map((one) => one.item),
      [
        "https://tieryourlife.com/",
        "https://tieryourlife.com/s/games",
        "https://tieryourlife.com/s/games/t/classic",
      ],
    );
  });

  it("goes without noindex once open, and with it while closed", async () => {
    assert.equal((await section("games", null)).body.includes(NOINDEX), false);
    assert.equal((await section("games", "classic")).body.includes(NOINDEX), false);
    assert.equal((await section("games", null, { open: false })).body.includes(NOINDEX), true);
  });

  it("leaves to the app what is hidden, waiting, elsewhere or without a house list", async () => {
    for (const [id, topic] of [
      ["secret", null],
      ["asked", null],
      ["music", null],
      ["nothing", null],
      ["games", "people-only"],
      // One house list: its page would say that list's over again.
      ["games", "lonely"],
      ["games", "proposed"],
      ["music", "classic"],
    ] as const) {
      const { status, body } = await section(id, topic);
      assert.equal(status, 200, id);
      assert.ok(body.includes(NOINDEX), id);
      assert.doesNotMatch(body, /rel="canonical"|tyl-preload"/, id);
    }
  });

  it("gives the site's page when Firestore fails, kept nowhere", async () => {
    const warned = console.warn;
    console.warn = () => undefined;
    try {
      // Every query, however it is made up, is refused when asked, as an outage does.
      const query: object = new Proxy(
        {},
        {
          get: (_, name) =>
            name === "get" ? () => Promise.reject(new Error("Firestore went away")) : () => query,
        },
      );
      const db = { collection: () => query } as unknown as Firestore;
      const { status, headers, body } = await section("games", null, { db });
      assert.equal(status, 200);
      assert.equal(headers["Cache-Control"], "no-store");
      assert.ok(body.includes(NOINDEX));
    } finally {
      console.warn = warned;
    }
  });
});

describe("About", () => {
  it("has its words in the reader's language, and one address a language", async () => {
    const { response, answer } = answering();
    await aboutPage(requestOf("/about", {}, "de-DE,de;q=0.9"), response, true);
    assert.match(answer.body, /<title data-page-title>Über TierYourLife[^<]*<\/title>/);
    // Chosen by the browser's languages, not by the address: the plain address is the page's.
    assert.match(answer.body, /rel="canonical" href="https:\/\/tieryourlife\.com\/about"/);
    assert.equal(answer.headers.Vary, "Accept-Language");
    assert.equal(answer.body.includes(NOINDEX), false);
  });
});

describe("the words and the tags", () => {
  const dogs = (title: string, over: object = {}) => ({
    ...{ id: "l1", title, count: 25, cards: ["Akita", "Beagle", "Collie", "Husky"] },
    ...over,
  });

  it("has every page's words in every language, whole and short enough", () => {
    for (const locale of PREVIEW_LOCALES) {
      assert.ok(locale in HOME_WORDS, locale);
      if (locale !== "en") assert.notDeepEqual(searchWordsFor(locale), searchWordsFor("en"));
      for (const one of [
        HOME_WORDS[locale]!,
        searchWordsFor(locale).about,
        sectionWords(locale, "film_tv", "Film & TV"),
        sectionWords(locale, "other", "Other"),
        topicWords(locale, "Marvel Cinematic Universe", "Film & TV", 12),
        topicWords(locale, "Marvel Cinematic Universe", "Film & TV", 0),
        listWords(locale, dogs("Eurovision winners since 2000")),
        listWords(locale, dogs("Which electric car would you drive?")),
        listWords(locale, dogs("Star Wars: the films")),
        listWords(locale, dogs("Consoles tier list")),
      ]) {
        assert.doesNotMatch(one.title + one.description, /[{}]/, locale);
        assert.ok([...siteTitle(one.title)].length <= TITLE_LENGTH, `${locale}: ${one.title}`);
        assert.ok(
          [...one.description].length <= DESCRIPTION_LENGTH,
          `${locale}: ${one.description}`,
        );
      }
    }
  });

  it("chooses a list's words by its title, and by the length there is", () => {
    const titled = (title: string, over: object = {}) => listWords("en", dogs(title, over));
    assert.deepEqual(titled("Pizza styles", { count: 22 }), {
      title: "Pizza styles tier list maker",
      description:
        "Pizza styles: a tier list, 22 cards. Among them: Akita, Beagle, Collie. Rank them from S to D or settle it in duels. No account needed.",
    });
    assert.equal(titled("Who wins?").title, "Who wins? Tier list");
    assert.match(
      titled("Star Wars: the films").description,
      /^Star Wars: the films — a tier list,/,
    );
    assert.equal(titled("Consoles tier list").title, "Consoles tier list: rank it your way");
    assert.equal(listWords("ru", dogs("Тир-лист: игры")).title, "Тир-лист: игры");
    // Too long for the whole phrase: the short one, then the list's own title.
    const long = "A".repeat(48);
    assert.equal(titled(long).title, `${long} tier list`);
    assert.equal(titled("A".repeat(74)).title, "A".repeat(74));
    // Two cards named where three do not fit, and none where two do not.
    const said = (cards: string[]) => titled("Dogs", { cards }).description;
    assert.match(said(["B".repeat(25), "C".repeat(20), "D".repeat(9)]), /: B{25}, C{20}\. Rank/);
    assert.match(said(["B".repeat(40), "C".repeat(40), "D"]), /25 cards\. Rank them/);
    assert.match(said(["Akita"]), /25 cards\. Rank them/);
  });

  it("calls Other and People by what is in them, and a topic by its section where there is room", () => {
    assert.equal(sectionWords("en", "games", "Games").title, "Games tier lists to rank");
    assert.equal(sectionWords("en", "people", "People").title, "Famous people tier lists to rank");
    assert.match(topicWords("en", "Pixar", "Film & TV", 4).description, /^Pixar tier lists \(Film/);
    assert.match(
      topicWords("en", "Pixar", "Film & TV", 0).description,
      /lists \(Film & TV\)\. Pick/,
    );
    assert.match(
      topicWords("en", "P".repeat(30), "S".repeat(20), 4).description,
      /^P{30} tier lists, 4/,
    );
  });

  it("does not say the site's name twice", () => {
    assert.equal(siteTitle("Rappers"), "Rappers · TierYourLife");
    assert.equal(siteTitle("About TierYourLife"), "About TierYourLife");
    assert.equal(siteTitle("A".repeat(50)), "A".repeat(50));
  });

  it("calls a list by what people look for only where Marketing named it", () => {
    const mcu = "zFO1HnaOZV6cfbJhpU0A";
    assert.equal(listSoughtAs(mcu, "en", "Every MCU film"), "MCU movies");
    assert.equal(listSoughtAs(mcu, "de", "Jeder MCU-Film"), "Jeder MCU-Film");
    assert.equal(listSoughtAs("toString", "en", "Mine"), "Mine");
  });

  it("names the plain address for English, an unnamed language and one the page is not in", () => {
    const own = (locale: string, named: boolean) =>
      canonicalLink("/l/x", { locale, named }, ["en", "uk"]);
    const plain = `<link rel="canonical" href="${addressIn("/l/x", "en")}" />`;
    assert.equal(own("en", true), plain);
    assert.equal(own("uk", false), plain);
    assert.equal(own("de", true), plain);
    assert.equal(own("uk", true), plain.replace('/l/x"', '/l/x?hl=uk"'));
  });

  it("keeps a title's signs out of the markup", () => {
    const html = forSearchEngines(
      SHELL,
      {
        path: "/l/x",
        words: { title: '$& </title><script>"', description: '"><script>' },
        language: { locale: "en", named: false },
        locales: ["en"],
        data: [],
      },
      true,
    );
    assert.ok(html.includes("$&amp; &lt;/title&gt;&lt;script&gt;"));
    assert.ok(html.includes('content="&quot;&gt;&lt;script&gt;"'));
    assert.equal(html.match(/<title/g)!.length, 1);
  });
});

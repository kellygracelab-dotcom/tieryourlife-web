import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { Timestamp, type Firestore } from "firebase-admin/firestore";
import type { Request } from "firebase-functions/https";
import type { Response } from "express";
import { forgetHomeFirstForTests } from "../src/homeFirst";
import { listPage, listPageHtml, resetShellForTests } from "../src/pages";
import { PREVIEW_LOCALES } from "../src/previewWords";
import { SEARCH_OPEN } from "../src/searchOpen";
import {
  addressIn,
  DESCRIPTION_LENGTH,
  canonicalLink,
  forSearchEngines,
  isSearchEngine,
  listWords,
  sectionWords,
  siteTitle,
  sitemapXml,
  TITLE_LENGTH,
  topicWords,
} from "../src/searchEngines";
import { HOME_WORDS } from "../src/homeWords";
import { listSoughtAs, searchWordsFor } from "../src/searchWords";
import { aboutPage, sectionPage, sitemapEntries } from "../src/searchPages";
import { forgetShownForTests, readShown, shownPages, startShown } from "../src/shown";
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

const requestOf = (
  path: string,
  query: Record<string, unknown>,
  language?: string,
  agent = "Mozilla/5.0 (Linux; Android 16) Chrome/143.0 Mobile Safari/537.36",
) =>
  ({
    path,
    method: "GET",
    query,
    originalUrl: path,
    header: (name: string) =>
      ({ "accept-language": language, "user-agent": agent })[name.toLowerCase()],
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
    agent,
    now = NOW,
    warm = true,
  }: {
    open?: boolean;
    hl?: string;
    language?: string;
    db?: Firestore;
    agent?: string;
    now?: number;
    /** The instance has read what may be shown before this request. */
    warm?: boolean;
  } = {},
): Promise<Answer> {
  if (warm) await shownPages(db, now);
  const { response, answer } = answering();
  const request = requestOf("/s", hl === undefined ? {} : { hl }, language, agent);
  await sectionPage(request, response, id, topic, () => db, now, open);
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
    assert.match(xml, /house0001<\/loc><lastmod>2026-12-25T12:00:00\.000Z<\/lastmod>/);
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

/** A database whose house lists are not answered until [answer] is called, or never. */
function slowDb(data = tables()) {
  const db = fakeDb(data) as unknown as { collection: (name: string) => object };
  let answer = () => {};
  const held = new Promise<void>((resolve) => (answer = resolve));
  let asked = 0;
  const slow = (query: object): object =>
    new Proxy(query, {
      get(target, key) {
        const value = Reflect.get(target, key) as unknown;
        if (typeof value !== "function") return value;
        if (key === "get") {
          return () => {
            asked += 1;
            return held.then(() => (value as () => unknown).call(target));
          };
        }
        return (...args: unknown[]) => {
          const next = (value as (...given: unknown[]) => unknown).apply(target, args);
          return next !== null && typeof next === "object" && "get" in next ? slow(next) : next;
        };
      },
    });
  return {
    db: {
      ...db,
      // readShown alone asks for lists by their author first.
      collection: (name: string) => {
        const table = db.collection(name) as { where: (...args: unknown[]) => object };
        if (name !== "publishedLists") return table;
        return new Proxy(table, {
          get: (target, key) =>
            key === "where"
              ? (...args: unknown[]) =>
                  args[0] === "authorUid" ? slow(target.where(...args)) : target.where(...args)
              : (Reflect.get(target, key) as unknown),
        });
      },
    } as unknown as Firestore,
    answer: () => answer(),
    asked: () => asked,
  };
}
describe("the house's lists are read again only where they changed", () => {
  // Every list read whole twice an hour left the function with more memory each time (02.01.2027).
  const LATER = 31 * 60 * 1000;
  it("reads each once, then none while nothing changed", async () => {
    const reads = { whole: [] as string[], masked: [] as string[] };
    const db = fakeDb(tables(), reads);
    const first = await readShown(db, NOW);
    assert.ok(first.lists.length > 3);
    assert.ok(reads.masked.length >= first.lists.length);
    reads.masked.length = 0;
    assert.deepEqual(await readShown(db, NOW + LATER), first);
    assert.deepEqual(reads.masked, []);
  });

  it("gives a changed list anew, drops one taken down, and shows a new one", async () => {
    const data = tables();
    const reads = { whole: [] as string[], masked: [] as string[] };
    const db = fakeDb(data, reads);
    await readShown(db, NOW);
    reads.masked.length = 0;
    data.publishedLists = [
      ...data
        .publishedLists!.filter(([id]) => id !== "house0002")
        .map(([id, one]): [string, Data] =>
          id === "house0001" ? [id, { ...one, title: "Board games anew" }] : [id, one],
        ),
      list("house0009", { title: "New one" }),
    ];
    const { lists } = await readShown(db, NOW + LATER);
    assert.deepEqual(reads.masked.sort(), ["house0001", "house0009"]);
    const titles = new Map(lists.map((one) => [one.id, one.title]));
    assert.equal(titles.get("house0001"), "Board games anew");
    assert.equal(titles.get("house0009"), "New one");
    assert.equal(titles.has("house0002"), false);
  });

  it("follows the owner's choice of the top lists, which no list's own document tells", async () => {
    const data = tables();
    const db = fakeDb(data);
    const featured = async (now: number) =>
      (await readShown(db, now)).lists.filter((one) => one.card.featured).map((one) => one.id);
    data.config = [["feedTop", { lists: [{ id: "house0001", untilMs: null }] }]];
    assert.deepEqual(await featured(NOW), ["house0001"]);
    data.config = [["feedTop", { lists: [{ id: "house0002", untilMs: null }] }]];
    assert.deepEqual(await featured(NOW + LATER), ["house0002"]);
  });
});

/** Every query, however it is made up, is refused when asked, as an outage does. */
function refusing(): Firestore {
  const query: object = new Proxy(
    {},
    {
      get: (_, name) =>
        name === "get" ? () => Promise.reject(new Error("Firestore went away")) : () => query,
    },
  );
  return { collection: () => query } as unknown as Firestore;
}
const settled = () => new Promise((resolve) => setImmediate(resolve));
const GOOGLE = "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)";
/** Googlebot as Firebase Hosting hands it on. */
const BY_HOSTING = "Mozilla/5.0 (compatible; Google-Firebase/2.1; +http://www.google.com/bot.html)";

describe("nobody opening a section waits for the list of what may be shown", () => {
  it("gives a fresh instance's first visitors the plain page at once, kept nowhere", async () => {
    const { db, answer, asked } = slowDb();
    const first = await section("games", null, { db, warm: false });
    assert.equal(first.status, 200);
    assert.equal(first.headers["Cache-Control"], "no-store");
    assert.ok(first.body.includes(NOINDEX));
    assert.doesNotMatch(first.body, /tyl-preload"/);
    await section("games", null, { db, warm: false });
    assert.equal(asked(), 1);
    answer();
    await settled();
    const next = await section("games", null, { db, warm: false });
    assert.equal(next.headers["Cache-Control"], "public, max-age=0, s-maxage=50");
    assert.equal(preloadOf(next.body).kind, "section");
  });

  it("starts the read with an instance's first request, once", async () => {
    const { db, answer, asked } = slowDb();
    startShown(() => db, NOW);
    startShown(() => db, NOW);
    assert.equal(asked(), 1);
    answer();
    await settled();
    startShown(() => db, NOW);
    assert.equal(asked(), 1);
    assert.ok(!(await section("games", null, { db, warm: false })).body.includes(NOINDEX));
  });

  it("answers from what was read a night ago, and reads it again beside", async () => {
    await shownPages(fakeDb(tables()), NOW);
    const { db, answer, asked } = slowDb({
      ...tables(),
      publishedLists: [HOUSE, list("house0009", { title: "New one" })],
    });
    const night = { db, now: NOW + 9 * 60 * 60 * 1000, warm: false };
    const stale = await section("games", null, night);
    assert.match(stale.body, /house0004/);
    assert.equal(asked(), 1);
    answer();
    await settled();
    const read = await section("games", null, night);
    assert.match(read.body, /<a href="\/l\/house0009"/);
    assert.equal(asked(), 1);
  });

  it("has a search engine wait for the whole page, which never says noindex to it", async () => {
    const { db, answer } = slowDb();
    const asked = section("games", null, { db, agent: GOOGLE, warm: false });
    await settled();
    answer();
    const { status, body } = await asked;
    assert.equal(status, 200);
    assert.ok(!body.includes(NOINDEX));
    assert.equal(preloadOf(body).kind, "section");
  });

  it("reads again before a search engine is told that a page is not for it", async () => {
    const before = tables();
    before.topics = before.topics!.filter(([id]) => id !== "classic");
    await shownPages(fakeDb(before), NOW);
    const minutes = (count: number, over: { agent?: string }) =>
      section("games", "classic", { warm: false, now: NOW + count * 60_000, ...over });
    // Read a moment ago: it is believed, or any address made up would have it all read.
    assert.ok((await minutes(1, { agent: GOOGLE })).body.includes(NOINDEX));
    // Older: a person gets the app at once, and nobody after them the same page from the edge.
    const person = await minutes(10, {});
    assert.ok(person.body.includes(NOINDEX));
    assert.equal(person.headers["Cache-Control"], "no-store");
    const engine = await minutes(10, { agent: GOOGLE });
    assert.equal(engine.status, 200);
    assert.ok(!engine.body.includes(NOINDEX));
    assert.equal(preloadOf(engine.body).topic, "classic");
  });

  it("has a search engine come again when that second read fails", async () => {
    const before = tables();
    before.topics = [];
    await shownPages(fakeDb(before), NOW);
    const now = NOW + 10 * 60_000;
    // The lists of the page itself are read; what may be shown is not.
    const whole = fakeDb(tables());
    const down = refusing();
    const { status } = await section("games", "classic", {
      db: {
        ...whole,
        collection: (name: string) => (name === "topics" ? down : whole).collection(name),
      } as unknown as Firestore,
      agent: GOOGLE,
      warm: false,
      now,
    });
    assert.equal(status, 503);
  });

  it("asks a search engine to come again when nothing can be read; a person gets the site", async () => {
    const down = refusing();
    const engine = await section("games", null, { db: down, agent: GOOGLE, warm: false });
    assert.equal(engine.status, 503);
    assert.equal(engine.headers["Retry-After"], "120");
    assert.equal(engine.headers["Cache-Control"], "no-store");
    const person = await section("games", null, { db: down, warm: false });
    assert.equal(person.status, 200);
    assert.equal(person.headers["Cache-Control"], "no-store");
  });

  it("asks Googlebot, by the name Hosting gives it, to come again for a section, a topic and a list", async () => {
    const down = refusing();
    const listOf = async (agent?: string) => {
      const { response, answer } = answering();
      // No app was made here, so Firestore answers nothing.
      await listPage(requestOf("/l/house0001", {}, undefined, agent), response, "house0001");
      return answer;
    };
    const pages: ((agent?: string) => Promise<Answer>)[] = [
      (agent) => section("games", null, { db: down, agent, warm: false }),
      (agent) => section("games", "classic", { db: down, agent, warm: false }),
      listOf,
    ];
    for (const page of pages) {
      const engine = await page(BY_HOSTING);
      assert.equal(engine.status, 503);
      assert.equal(engine.headers["Retry-After"], "120");
      assert.equal(engine.headers["Cache-Control"], "no-store");
      assert.equal((await page()).status, 200);
    }
  });

  it("shows whoever calls themselves a search engine what everybody sees, and no more", async () => {
    for (const [id, topic] of [
      ["games", null],
      ["games", "classic"],
      ["nothing", null],
    ] as const) {
      const person = await section(id, topic);
      assert.deepEqual(await section(id, topic, { agent: BY_HOSTING }), person, `${id} ${topic}`);
    }
  });

  it("knows the search engines, and no chat's preview bot or browser among them", () => {
    for (const agent of [
      GOOGLE,
      BY_HOSTING,
      "Mozilla/5.0 (compatible; bingbot/2.0)",
      "YandexBot/3.0",
    ]) {
      assert.ok(isSearchEngine(agent), agent);
    }
    for (const agent of [
      undefined,
      "",
      "TelegramBot (like TwitterBot)",
      "facebookexternalhit/1.1",
      "Mozilla/5.0 (Linux; Android 15) Chrome/140.0 Mobile Safari/537.36 NAVER(inapp; search; 2000)",
      "Mozilla/5.0 (Windows NT 10.0) Chrome/142.0 YaBrowser/26.1 Yowser/2.5 Safari/537.36",
      "Mozilla/5.0 (Linux; Android 14) YandexSearch/24.1 Mobile Safari/537.36",
    ]) {
      assert.ok(!isSearchEngine(agent), String(agent));
    }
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
      await shownPages(fakeDb(tables()), NOW);
      const { status, headers, body } = await section("games", null, {
        db: refusing(),
        warm: false,
      });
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

  it("ends a sentence once after a card whose name ends with a full stop", () => {
    const words = listWords("en", dogs("Video games", { cards: ["Tetris", "Super Mario Bros."] }));
    assert.match(words.description, /: Tetris, Super Mario Bros\. Rank/);
    // Dots of a name's own stay.
    assert.match(listWords("en", dogs("Wait...")).description, /^Wait\.\.\./);
  });

  it("gives the home page an address of its own in each language, and every other page ?hl=", () => {
    assert.equal(addressIn("/", "en"), "https://tieryourlife.com/");
    assert.equal(addressIn("/", "pt-BR"), "https://tieryourlife.com/pt-BR");
    assert.equal(addressIn("/about", "pt-BR"), "https://tieryourlife.com/about?hl=pt-BR");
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

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { Timestamp } from "firebase-admin/firestore";
import type { Request } from "firebase-functions/https";
import type { Response } from "express";
import { listEnd, similarTo } from "../src/listEnd";
import { listEndPaint, SIMILAR_HEADING } from "../src/listEndPaint";
import { LISTS_ALIKE } from "../src/listsAlike";
import { LIST_TEXTS } from "../src/listTexts";
import { listPage, listPageHtml, resetShellForTests } from "../src/pages";
import { AS_WRITTEN, PREVIEW_LOCALES } from "../src/previewWords";
import { forgetShownForTests, readShown, shownPages, type HouseList } from "../src/shown";
import { route, type WebDeps } from "../src/web";
import { fakeDb, type Data } from "./fakeDb";

const NOW = Date.UTC(2026, 11, 27, 12);
const SHELL = readFileSync(join(__dirname, "../../../index.html"), "utf8");

const house = (id: string, category: string, topicId: string | null = null): HouseList =>
  ({
    id,
    title: id,
    names: {},
    locales: [],
    category,
    topicId,
    changedAt: 0,
    card: { id },
  }) as never;
const idsOf = (lists: readonly HouseList[]) => lists.map((list) => list.id);
const many = (count: number, prefix: string, topicId: string | null = null) =>
  Array.from({ length: count }, (_, at) =>
    house(`${prefix}${String(at).padStart(2, "0")}`, "games", topicId),
  );

describe("lists like a house list", () => {
  it("are its topic's first, then its section's, round from the last to the first", () => {
    const lists = [...many(3, "a"), ...many(3, "t", "topic"), house("other", "music")];
    assert.deepEqual(idsOf(similarTo(lists, "t02")), ["t00", "t01", "a00", "a01", "a02"]);
    assert.deepEqual(idsOf(similarTo(lists, "a01")), ["a02", "t00", "t01", "t02", "a00"]);
    assert.deepEqual(similarTo(lists, "other"), []);
    assert.deepEqual(similarTo(lists, "gone"), []);
  });

  it("are the same whatever order the lists were read in, and eight at most", () => {
    const lists = [...many(9, "a"), ...many(12, "t", "topic")];
    const read = idsOf(similarTo(lists, "t03"));
    assert.equal(read.length, 8);
    assert.ok(!read.includes("t03"));
    assert.deepEqual(idsOf(similarTo([...lists].reverse(), "t03")), read);
  });

  it("begin with those chosen by hand, of any section, and go on round, each once", () => {
    const lists = [...many(3, "a"), ...many(9, "t", "topic"), house("song", "music")];
    const alike = { t03: ["song", "t06", "a01", "t01"], song: ["a00"] };
    assert.deepEqual(idsOf(similarTo(lists, "t03", alike)), [
      ...["song", "t06", "a01", "t01"],
      ...["t04", "t05", "t07", "t08"],
    ]);
    // Alone in its section, it still has those.
    assert.deepEqual(idsOf(similarTo(lists, "song", alike)), ["a00"]);
    // No other list is touched by them.
    assert.deepEqual(similarTo(lists, "t04", alike), similarTo(lists, "t04", {}));
  });

  it("pass over one chosen by hand that is not shown: the next takes its place", () => {
    const lists = [...many(3, "a"), ...many(9, "t", "topic")];
    const alike = { t03: ["gone", "t06", "a01", "hidden"] };
    assert.deepEqual(idsOf(similarTo(lists, "t03", alike)), [
      ...["t06", "a01"],
      ...["t04", "t05", "t07", "t08", "t00", "t01"],
    ]);
  });

  it("are chosen by hand for every list with words of its own: four, and never itself", () => {
    assert.deepEqual(Object.keys(LISTS_ALIKE).sort(), Object.keys(LIST_TEXTS).sort());
    assert.equal(Object.keys(LISTS_ALIKE).length, 20);
    for (const [id, four] of Object.entries(LISTS_ALIKE)) {
      assert.equal(four.length, 4, id);
      assert.equal(new Set([id, ...four]).size, 5, id);
      for (const one of four) assert.match(one, /^[A-Za-z0-9]{20}$/);
    }
  });

  it("lead from any list of a section to every other, by the six a phone shows", () => {
    const lists = [
      ...many(5, "a"),
      ...many(12, "t", "big"),
      ...many(9, "u", "second"),
      ...many(1, "v", "alone"),
    ];
    // Chosen by hand, four of one topic for each: the round still goes on past them.
    const four = ["t00", "t01", "t02", "t03", "t04"];
    const alike = Object.fromEntries(
      lists.map(({ id }) => [id, four.filter((one) => one !== id).slice(0, 4)]),
    );
    for (const byHand of [{}, alike])
      for (const start of lists) {
        const reached = new Set([start.id]);
        for (const id of reached) {
          const six = idsOf(similarTo(lists, id, byHand)).slice(0, 6);
          six.forEach((one) => reached.add(one));
        }
        assert.equal(reached.size, lists.length, start.id);
      }
  });
});

const list = (id: string, over: Data = {}): [string, Data] => [
  id,
  {
    title: `List ${id}`,
    authorUid: "tyl-editorial",
    authorName: "TierYourLife",
    anonymous: false,
    category: "food",
    topicId: null,
    itemCount: 1,
    coverImageUrl: "https://images.example/cover.jpg",
    previewImages: [],
    tierColors: ["#ff0000"],
    tiers: [{ label: "S" }],
    items: [{ title: "Soup", tierIndex: 0 }],
    takeCount: 1,
    updatedAt: Timestamp.fromMillis(NOW),
    ...over,
  },
];
/** Marketing wrote words for this one. */
const TOLD = Object.keys(LIST_TEXTS)[0]!;
const tables = () => ({
  publishedLists: [
    list(TOLD),
    list("house0002", {
      title: "Soups & stews",
      translations: { uk: { "Soups & stews": "Супи" }, de: { "Soups & stews": "Suppen" } },
    }),
    list("house0003"),
    list("person001", { authorUid: "u1", authorName: "Ann" }),
    list("held00001", { underReview: true }),
  ],
  sections: [["food", { name: "Food", status: "approved" }]] as [string, Data][],
  topics: [],
  config: [["feedTop", { lists: [{ id: "house0003", untilMs: null }] }]] as [string, Data][],
});

describe("what stands under a house list's board", () => {
  beforeEach(forgetShownForTests);

  it("has its words only in a language they are written in, and its lists' names in the page's", async () => {
    const shown = await readShown(fakeDb(tables()), NOW);
    const uk = listEnd(shown, TOLD, "uk")!;
    assert.equal(uk.text, LIST_TEXTS[TOLD]!.uk);
    assert.deepEqual(
      uk.lists.map((one) => [one.id, one.names]),
      [
        ["house0002", { uk: "Супи" }],
        ["house0003", {}],
      ],
    );
    assert.equal(listEnd(shown, TOLD, "de")!.text, null);
    assert.equal(listEnd(shown, "person001", "en"), null);
    assert.equal(listEnd(shown, "held00001", "en"), null);
  });

  it("gives each list as the feed's card has it, the owner's top one marked, no cards of its board", async () => {
    const [soups, top] = listEnd(await readShown(fakeDb(tables()), NOW), TOLD, "en")!.lists;
    assert.equal(soups!.coverImageUrl, "https://images.example/cover.jpg");
    assert.equal(soups!.itemCount, 1);
    assert.equal(soups!.featured, undefined);
    assert.equal(top!.featured, true);
    for (const field of ["items", "translations", "tierCounts"])
      assert.ok(!(field in soups!), field);
  });

  it("is in the page: the words, the heading and a link to every list, seen by a search engine too", async () => {
    const end = listEnd(await readShown(fakeDb(tables()), NOW), TOLD, "uk");
    const html = listPageHtml(
      SHELL,
      TOLD,
      list(TOLD)[1] as never,
      { hl: "uk" } as never,
      null,
      "",
      end,
    );
    const block = /<div class="list-end">.*?<\/section><\/div>/s.exec(html)![0];
    assert.ok(block.includes('<h2 class="list-end__heading">Схожі списки</h2>'));
    assert.ok(block.includes('href="/l/house0002?hl=uk"') && block.includes(">Супи<"));
    assert.ok(block.includes('href="/l/house0003?hl=uk"'));
    assert.ok(!block.includes("nosnippet"));
    assert.ok(html.indexOf("list-end") > html.indexOf('class="ranking__side"'));
    const data = JSON.parse(/<script id="tyl-preload"[^>]*>(.*?)<\/script>/s.exec(html)![1]!);
    assert.equal(data.end.locale, "uk");
    assert.equal(data.end.lists.length, 2);
    // Without what was read the page is the one it was.
    assert.ok(
      !listPageHtml(SHELL, TOLD, list(TOLD)[1] as never, {} as never, null).includes("list-end"),
    );
  });

  it("draws no row of one list, and nothing at all of nothing", () => {
    const one = { id: "a", title: "A <b>", names: {} } as never;
    assert.equal(listEndPaint({ locale: "en", text: null, lists: [one] }), "");
    assert.equal(listEndPaint(null), "");
    const words = listEndPaint({ locale: "en", text: "Ours & yours", lists: [one] });
    assert.equal(
      words,
      '<div class="list-end"><p class="list-end__about">Ours &amp; yours</p></div>',
    );
    assert.ok(
      listEndPaint({ locale: "en", text: null, lists: [one, one] }).includes("A &lt;b&gt;"),
    );
  });

  it("has a heading in every language of the site", () => {
    assert.deepEqual(
      Object.keys(SIMILAR_HEADING).sort(),
      [...new Set([AS_WRITTEN, ...PREVIEW_LOCALES])].sort(),
    );
  });
});

describe("a list's page and the edge", () => {
  const fetched = globalThis.fetch;
  beforeEach(() => {
    resetShellForTests();
    forgetShownForTests();
    globalThis.fetch = (async () => new Response(SHELL, { status: 200 })) as typeof fetch;
  });
  afterEach(() => {
    globalThis.fetch = fetched;
    resetShellForTests();
  });
  const PERSON = "Mozilla/5.0 (Linux; Android 16) Chrome/143.0 Mobile Safari/537.36";
  const GOOGLE = "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)";
  const db = fakeDb(tables());
  const page = async (id: string, agent = PERSON) => {
    const headers: Record<string, string> = {};
    let body = "";
    const response = {
      setHeader: (name: string, value: string) => void (headers[name] = value),
      getHeader: (name: string) => headers[name],
      status: () => response,
      send: (html: string) => void (body = html),
    };
    const request = {
      path: `/l/${id}`,
      method: "GET",
      query: {},
      header: (name: string) => (name.toLowerCase() === "user-agent" ? agent : undefined),
    };
    await listPage(request as unknown as Request, response as unknown as Response, id, () => db);
    return { kept: headers["Cache-Control"], links: body.includes('class="list-end"') };
  };
  const EDGE = "public, max-age=0, s-maxage=120";

  it("keeps no house list's page that went without its links, for a search engine would be given it", async () => {
    assert.deepEqual(await page(TOLD), { kept: "no-store", links: false });
    await shownPages(db, Date.now());
    assert.deepEqual(await page(TOLD), { kept: EDGE, links: true });
  });

  it("has a search engine wait for the links, and keeps that page", async () => {
    assert.deepEqual(await page(TOLD, GOOGLE), { kept: EDGE, links: true });
  });

  it("keeps a person's list as before: it has no such links", async () => {
    assert.deepEqual(await page("person001"), { kept: EDGE, links: false });
  });
});

describe("GET /api/similar/{id}", () => {
  beforeEach(forgetShownForTests);
  const get = async (path: string, query: Record<string, string> = {}, method = "GET") => {
    const answer = { status: 200, headers: {} as Record<string, string>, json: null as never };
    const response = {
      setHeader: (name: string, value: string) => void (answer.headers[name.toLowerCase()] = value),
      getHeader: (name: string) => answer.headers[name.toLowerCase()],
      status(code: number) {
        answer.status = code;
        return response;
      },
      json: (body: unknown) => void (answer.json = body as never),
      send: () => undefined,
      end: () => undefined,
      write: () => true,
      on: () => response,
    };
    const request = {
      path,
      method,
      query,
      originalUrl: path,
      header: () => undefined,
      headers: {},
    };
    await route(
      request as unknown as Request,
      response as unknown as Response,
      { db: () => fakeDb(tables()), now: () => NOW } as unknown as WebDeps,
    );
    return answer as { status: number; headers: Record<string, string>; json: Data };
  };

  it("answers anybody with the same, kept ten minutes at the edge", async () => {
    const answer = await get(`/api/similar/${TOLD}`, { hl: "uk" });
    assert.equal(answer.status, 200);
    assert.equal(answer.json.locale, "uk");
    assert.equal((answer.json.lists as unknown[]).length, 2);
    assert.match(answer.headers["cache-control"]!, /s-maxage=600/);
  });

  it("says nothing of a person's list or an unknown one, and takes nothing but a language", async () => {
    for (const id of ["person001", "nosuchlist"]) {
      const other = await get(`/api/similar/${id}`);
      assert.equal(other.status, 200);
      assert.deepEqual(other.json, { locale: "en", text: null, lists: [] });
    }
    assert.equal((await get(`/api/similar/${TOLD}`, { hl: "xx" })).status, 400);
    assert.equal((await get(`/api/similar/${TOLD}`, { any: "1" })).status, 400);
    assert.equal((await get(`/api/similar/${TOLD}`, {}, "POST")).status, 405);
  });
});

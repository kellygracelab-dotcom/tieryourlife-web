import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, beforeEach, describe, it } from "node:test";
import { Timestamp, type Firestore } from "firebase-admin/firestore";
import type { Request } from "firebase-functions/https";
import type { Response } from "express";
import { collagePictures } from "../src/collage";
import { EDITORIAL_UIDS } from "../src/editorial";
import { guestSummary, readHomeFirst } from "../src/homeFirst";
import { listCard, listMeta, listPage, listPageHtml, resetShellForTests } from "../src/pages";
import { PICTURES_ORIGIN } from "../src/publicMedia";
import { snapshotOf } from "../src/ranking";
import { sectionPage, sendSitemap } from "../src/searchPages";
import { shareCardOf } from "../src/share";
import { forgetShownForTests, shownPages } from "../src/shown";
import { fakeDb, type Data } from "./fakeDb";

/*
 * An author may show their words on a published list's cards (Danylo,
 * 02.01.2027). People read them on the list's own page, which asks the proxy
 * for them. Nothing this function answers holds them: no page, data for a
 * search engine, link preview, Share picture, feed, tile or ranking.
 */

const SECRET = "zqxwords";
const NOW = Date.UTC(2027, 0, 2, 12);
const SHELL = readFileSync(join(__dirname, "../../../index.html"), "utf8");

const list = (over: Data = {}): Data => ({
  title: "Films",
  authorUid: "u1",
  authorName: "Ann",
  authorPhotoUrl: null,
  category: "film_tv",
  itemCount: 10,
  coverImageUrl: null,
  previewImages: ["https://img.test/0.webp", "https://img.test/1.webp"],
  tierColors: ["#b03a32"],
  tiers: [{ label: "S", caption: null, colorLight: "#b03a32", colorDark: "#f1948c" }],
  items: Array.from({ length: 10 }, (_, at) => ({
    title: `Film ${at}`,
    imageUrl: `https://img.test/${at}.webp`,
    tierIndex: at < 4 ? 0 : null,
  })),
  takeCount: 3,
  publishedAt: Timestamp.fromMillis(NOW - 1000),
  updatedAt: Timestamp.fromMillis(NOW - 1000),
  ...over,
});
const NOTES = { version: 3, show: true, cards: [0, 4] };

/** The lists with words shown on their cards, or the same lists without. */
const tables = (shown: boolean) => {
  const notes = shown ? { cardNotes: NOTES } : {};
  return {
    publishedLists: [
      ["person0001", list(notes)],
      ["house00001", list({ ...notes, authorUid: EDITORIAL_UIDS[0], authorName: "TierYourLife" })],
    ] as [string, Data][],
    sections: [
      ["film_tv", { names: { en: "Film & TV" }, name: "Film & TV", status: "approved" }],
    ] as [string, Data][],
    // Where the proxy keeps the words: closed, and nothing here may ask for it.
    listNotes: [["person0001", { texts: { 0: SECRET, 4: SECRET } }]] as [string, Data][],
  };
};

const asked = new Set<string>();
const dbOf = (shown: boolean): Firestore => {
  const db = fakeDb(tables(shown));
  return {
    ...db,
    collection: (name: string) => {
      asked.add(name);
      return db.collection(name);
    },
    getAll: db.getAll.bind(db),
  } as unknown as Firestore;
};

/** What [send] answers, as one text: its headers and its body. */
async function answerOf(send: (response: Response) => Promise<unknown>): Promise<string> {
  const headers: Record<string, string> = {};
  const parts: string[] = [];
  const response = {
    setHeader: (name: string, value: string) => void (headers[name] = value),
    getHeader: (name: string) => headers[name],
    status: () => response,
    type: () => response,
    send: (body: string) => void parts.push(body),
    json: (body: unknown) => void parts.push(JSON.stringify(body)),
    end: (body?: string) => void parts.push(body ?? ""),
  };
  await send(response as unknown as Response);
  // How long it took is never the same twice.
  delete headers["Server-Timing"];
  return JSON.stringify(headers) + parts.join("");
}

const requestOf = (path: string, agent: string) =>
  ({
    path,
    method: "GET",
    query: {},
    header: (name: string) => (name.toLowerCase() === "user-agent" ? agent : undefined),
  }) as unknown as Request;
const PERSON = "Mozilla/5.0 (Linux; Android 16) Chrome/143.0 Mobile Safari/537.36";
const GOOGLE = "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)";

describe("the words an author shows on their cards", () => {
  const fetched = globalThis.fetch;
  before(() => {
    globalThis.fetch = (async () => new Response200()) as unknown as typeof fetch;
  });
  after(() => {
    globalThis.fetch = fetched;
    resetShellForTests();
    forgetShownForTests();
    assert.equal(asked.has("publishedLists"), true);
    assert.equal(asked.has("listNotes"), false);
  });
  beforeEach(() => {
    resetShellForTests();
    forgetShownForTests();
  });
  class Response200 extends globalThis.Response {
    constructor() {
      super(SHELL, { status: 200 });
    }
  }

  for (const [who, agent] of [
    ["a person", PERSON],
    ["a search engine", GOOGLE],
  ] as const) {
    for (const id of ["person0001", "house00001"]) {
      it(`leave nothing on ${id}'s page for ${who} but which cards have them`, async () => {
        const page = async (shown: boolean) => {
          forgetShownForTests();
          const db = dbOf(shown);
          await shownPages(db, Date.now());
          return answerOf((response) =>
            listPage(requestOf(`/l/${id}`, agent), response, id, () => db),
          );
        };
        const [with_, without] = [await page(true), await page(false)];
        assert.equal(with_.includes(SECRET), false);
        const places = ',"notes":{"version":3,"cards":[0,4]}';
        assert.equal(with_.split(places).length, 2);
        // Nor in the title, the description, the preview's tags, the first paint or the data for Google.
        assert.equal(with_.replace(places, ""), without);
      });
    }
  }

  /** What else is made of a list's document, by its name. */
  const paths: Record<string, (shown: boolean) => unknown> = {
    "a link's preview": (shown) =>
      listMeta("tieryourlife.com", "person0001", docOf(shown), "en", null),
    "the Share picture": (shown) => shareCardOf(listCard(docOf(shown), "en", null), new Map()),
    "the collage": (shown) => collagePictures(docOf(shown)),
    "a card in the feed": (shown) => guestSummary("person0001", docOf(shown) as never),
    "the home page's first screen": (shown) => readHomeFirst(dbOf(shown), NOW),
    "a ranking and its link": (shown) => snapshotOf(docOf(shown)),
    "a section's page": (shown) =>
      answerOf((response) =>
        sectionPage(
          requestOf("/s/film_tv", GOOGLE),
          response,
          "film_tv",
          null,
          () => dbOf(shown),
          NOW,
        ),
      ),
    "the sitemap": (shown) => answerOf((response) => sendSitemap(response, dbOf(shown), NOW)),
  };
  const docOf = (shown: boolean) => tables(shown).publishedLists[0]![1] as never;
  for (const [name, made] of Object.entries(paths)) {
    it(`change nothing in ${name}`, async () => {
      const first = JSON.stringify(await made(true));
      forgetShownForTests();
      assert.ok(first.length > 2);
      assert.equal(first, JSON.stringify(await made(false)));
      assert.equal(first.includes(SECRET) || first.includes("cardNotes"), false);
    });
  }

  it("are in no page even if a document held them", () => {
    const doc = list({ cardNotes: { ...NOTES, texts: [SECRET] } });
    const html = listPageHtml(
      SHELL,
      "person0001",
      doc as never,
      {} as never,
      null,
      PICTURES_ORIGIN,
    );
    assert.equal(html.includes(SECRET), false);
  });
});

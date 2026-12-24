import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Timestamp, type Firestore } from "firebase-admin/firestore";
import type { Request } from "firebase-functions/https";
import type { Response } from "express";
import {
  FEED_PAGE_SIZE,
  feedTopFor,
  FRESH_DAYS,
  forgetHomeFirstForTests,
  freshRow,
  guestSummary,
  HOME_FIRST_CACHE,
  HOME_FIRST_MS,
  fillVisible,
  homeFirst,
  inFeeds,
  POPULAR_READY_MS,
  popularOrderReady,
  publicMediaJson,
  readHomeFirst,
  type HomeFirst,
} from "../src/homeFirst";
import { activeFeedTop, storedFeedTop } from "../src/feedTop";
import { route, type WebDeps } from "../src/web";

type Data = Record<string, unknown>;
const NOW = Date.UTC(2026, 10, 27, 12);
const DAY = 24 * 60 * 60 * 1000;
const at = (ms: number) => Timestamp.fromMillis(ms);
const valueOf = (value: unknown): unknown =>
  value instanceof Timestamp ? value.toMillis() : value;

/**
 * Enough of Firestore for the first screen's reads: where (==, >=, in),
 * orderBy, startAfter, limit, count, getAll, and only the fields asked for by
 * select or a field mask. Ties keep the order the documents were put in, as
 * document ids would. `reads.whole` names the lists read whole.
 */
function fakeDb(
  tables: Record<string, [string, Data][]>,
  reads: { whole: string[] } = { whole: [] },
) {
  // A document put in place of another is a changed one, as Firestore's update time says.
  const versions = new WeakMap<Data, number>();
  let version = 0;
  const changed = (data: Data) => {
    if (!versions.has(data)) versions.set(data, ++version);
    return { seconds: versions.get(data)!, nanoseconds: 0 };
  };
  const snapshotOf = (id: string, whole: Data | undefined, fields?: readonly string[]) => {
    const data =
      whole === undefined || fields === undefined
        ? whole
        : Object.fromEntries(Object.entries(whole).filter(([field]) => fields.includes(field)));
    return {
      id,
      exists: whole !== undefined,
      updateTime: whole === undefined ? undefined : changed(whole),
      data: () => data,
      get: (field: string) => data?.[field],
    };
  };
  type Snap = ReturnType<typeof snapshotOf>;
  interface Query {
    filters: ((data: Data) => boolean)[];
    orders: [string, "asc" | "desc"][];
    after: string | null;
    max: number;
    fields?: readonly string[];
  }
  const run = (name: string, query: Query): Snap[] => {
    // As Firestore: a document without a field it is ordered by is not in the answer.
    const rows = (tables[name] ?? []).filter(
      ([, data]) =>
        query.filters.every((keep) => keep(data)) &&
        query.orders.every(([field]) => data[field] !== undefined),
    );
    const sorted = rows
      .map((row, index) => ({ row, index }))
      .sort((left, right) => {
        for (const [field, direction] of query.orders) {
          const a = valueOf(left.row[1][field]) as number | string;
          const b = valueOf(right.row[1][field]) as number | string;
          if (a !== b) return (a < b ? -1 : 1) * (direction === "desc" ? -1 : 1);
        }
        return left.index - right.index;
      })
      .map(({ row }) => row);
    const from = query.after === null ? 0 : sorted.findIndex(([id]) => id === query.after) + 1;
    return sorted
      .slice(from, from + query.max)
      .map(([id, data]) => snapshotOf(id, data, query.fields));
  };
  const builder = (name: string, query: Query) => ({
    where: (field: string, op: string, value: unknown) =>
      builder(name, {
        ...query,
        filters: [
          ...query.filters,
          (data: Data) => {
            const have = valueOf(data[field]);
            if (op === "==") return have === valueOf(value);
            if (op === ">=") return typeof have === "number" && have >= (valueOf(value) as number);
            if (op === "in") return (value as unknown[]).includes(have);
            throw new Error(`no ${op}`);
          },
        ],
      }),
    orderBy: (field: string, direction: "asc" | "desc" = "asc") =>
      builder(name, { ...query, orders: [...query.orders, [field, direction]] }),
    startAfter: (doc: Snap) => {
      // As Firestore: the document has to hold what the query is ordered by.
      for (const [field] of query.orders) assert.notEqual(doc.get(field), undefined, field);
      return builder(name, { ...query, after: doc.id });
    },
    select: (...fields: string[]) => builder(name, { ...query, fields }),
    limit: (max: number) => builder(name, { ...query, max }),
    get: async () => ({ docs: run(name, query) }),
    count: () => ({
      get: async () => ({ data: () => ({ count: run(name, { ...query, max: Infinity }).length }) }),
    }),
    doc: (id: string) => ({
      get: async (fields?: readonly string[]) => {
        if (name === "publishedLists" && fields === undefined) reads.whole.push(id);
        return snapshotOf(id, (tables[name] ?? []).find(([one]) => one === id)?.[1], fields);
      },
    }),
  });
  const db = {
    collection: (name: string) =>
      builder(name, { filters: [], orders: [], after: null, max: Infinity }),
    getAll: async (...asked: unknown[]) => {
      const last = asked.at(-1) as { fieldMask?: string[] };
      const refs = (last.fieldMask === undefined ? asked : asked.slice(0, -1)) as {
        get: (fields?: readonly string[]) => Promise<Snap>;
      }[];
      return Promise.all(refs.map((ref) => ref.get(last.fieldMask)));
    },
  };
  return db as unknown as Firestore;
}

const STORAGE = "https://firebasestorage.googleapis.com/v0/b/tieryourlife.firebasestorage.app/o/";
const stored = (path: string) => `${STORAGE}${encodeURIComponent(path)}?alt=media`;
const site = (path: string) => `https://tieryourlife.com/img/original/${path}`;

function list(id: string, over: Data = {}): [string, Data] {
  return [
    id,
    {
      title: `List ${id}`,
      authorUid: "u1",
      authorName: "Ann",
      authorPhotoUrl: null,
      category: "film_tv",
      itemCount: 10,
      coverImageUrl: stored(`published/${id}/cover`),
      previewImages: [],
      tierColors: ["#f00"],
      tiers: [{}, {}],
      items: Array.from({ length: 10 }, (_, n) => ({
        imageUrl: stored(`published/${id}/p${n}`),
        tierIndex: n % 3,
      })),
      takeCount: 0,
      updatedAt: at(NOW - DAY),
      publishedAt: at(NOW - DAY),
      ...over,
    },
  ];
}

describe("Community's first screen", () => {
  it("reads Popular as the feed does: most taken first, then newest, past hidden and waiting lists", async () => {
    const lists = [
      list("a", { takeCount: 1, updatedAt: at(NOW - 3 * DAY) }),
      list("b", { takeCount: 5 }),
      list("c", { takeCount: 1, updatedAt: at(NOW - DAY) }),
      list("held", { takeCount: 9, underReview: true }),
      list("waits", { takeCount: 8, awaitingApproval: true }),
      list("approved", { takeCount: 0, awaitingApproval: false, updatedAt: at(NOW - 9 * DAY) }),
    ];
    const answer = await readHomeFirst(fakeDb({ publishedLists: lists }), NOW);
    assert.deepEqual(
      answer.popular.lists.map((one) => one.id),
      ["b", "c", "a", "approved"],
    );
    assert.equal(answer.popular.nextCursor, null);
  });

  it("fills Popular's page past hidden lists and carries on after its last list", async () => {
    const lists = [
      ...Array.from({ length: 8 }, (_, n) => list(`h${n}`, { takeCount: 100, underReview: true })),
      ...Array.from({ length: 30 }, (_, n) => list(`l${n}`, { takeCount: 50 - n })),
    ];
    const answer = await readHomeFirst(fakeDb({ publishedLists: lists }), NOW);
    assert.equal(answer.popular.lists.length, FEED_PAGE_SIZE);
    assert.equal(answer.popular.lists[0]?.id, "l0");
    assert.equal(answer.popular.nextCursor, `l${FEED_PAGE_SIZE - 1}`);
  });

  it("puts people's newest lists in the row as the proxy does: rules, bans, a turn for each author", async () => {
    const pictures = (id: string, count: number, pictured: number) =>
      Array.from({ length: count }, (_, n) => ({
        imageUrl: n < pictured ? stored(`published/${id}/p${n}`) : null,
      }));
    const lists = [
      list("ann1", { publishedAt: at(NOW - 1000) }),
      list("ann2", { publishedAt: at(NOW - 2000) }),
      list("ann3", { publishedAt: at(NOW - 3000) }),
      list("ann4", { publishedAt: at(NOW - 4000) }),
      list("bob1", { authorUid: "u2", publishedAt: at(NOW - 2500) }),
      list("house", { authorUid: "tyl-editorial", publishedAt: at(NOW - 10) }),
      list("nameless", { anonymous: true, publishedAt: at(NOW - 10) }),
      list("waits", { awaitingApproval: true, publishedAt: at(NOW - 10) }),
      list("held", { underReview: true, publishedAt: at(NOW - 10) }),
      list("short", { items: pictures("short", 7, 7), publishedAt: at(NOW - 10) }),
      list("bare", { items: pictures("bare", 10, 7), publishedAt: at(NOW - 10) }),
      list("collage", {
        coverImageUrl: null,
        previewImages: [1, 2, 3, 4].map((n) => stored(`published/collage/p${n}`)),
        publishedAt: at(NOW - 5000),
      }),
      list("thin", { coverImageUrl: "null", previewImages: [], publishedAt: at(NOW - 10) }),
      list("old", { publishedAt: at(NOW - (FRESH_DAYS + 1) * DAY) }),
      list("banned", { authorUid: "u3", publishedAt: at(NOW - 10) }),
      list("free", { authorUid: "u4", publishedAt: at(NOW - 20) }),
    ];
    const db = fakeDb({
      publishedLists: lists,
      bans: [
        ["u3", { until: null }],
        ["u4", { until: NOW - 1 }],
      ],
    });
    const answer = await readHomeFirst(db, NOW);
    assert.deepEqual(
      answer.fresh.map((one) => one.id),
      ["free", "ann1", "bob1", "ann2", "ann3"],
    );
  });

  describe("the owner's feed top (Proxy e786a18 feedTopFor)", () => {
    const popular = [
      list("p1", { takeCount: 9 }),
      list("p2", { takeCount: 8 }),
      list("p3", { takeCount: 7 }),
      list("t1", { takeCount: 1 }),
      list("t2", { takeCount: 5, category: "anime" }),
      list("t3", { takeCount: 0 }),
    ];
    const top = (lists: Data[]): [string, Data] => ["feedTop", { lists, updatedAtMs: NOW }];
    const ids = (answer: HomeFirst) => answer.popular.lists.map((one) => one.id);

    it("gives the chosen lists first, in the owner's order, marked featured, and not again below", async () => {
      const db = fakeDb({
        publishedLists: popular,
        config: [
          top([
            { id: "t3", untilMs: null },
            { id: "t1", untilMs: NOW + DAY },
          ]),
        ],
      });
      const answer = await readHomeFirst(db, NOW);
      assert.deepEqual(ids(answer), ["t3", "t1", "p1", "p2", "p3", "t2"]);
      assert.deepEqual(
        answer.popular.lists.map((one) => one.featured === true),
        [true, true, false, false, false, false],
      );
      // Absent on every other list, as the proxy sends it.
      assert.equal("featured" in answer.popular.lists[2]!, false);
      // The rest is the proxy's summary, pictures at the site's address.
      assert.deepEqual(answer.popular.lists[0], {
        ...(publicMediaJson(guestSummary("t3", popular[5]![1])) as object),
        featured: true,
      });
    });

    it("fills Popular's page past the chosen lists, so the next page does not repeat them", async () => {
      const lists = Array.from({ length: 25 }, (_, n) => list(`l${n}`, { takeCount: 50 - n }));
      const db = fakeDb({
        publishedLists: lists,
        config: [
          top([
            { id: "l2", untilMs: null },
            { id: "l24", untilMs: null },
          ]),
        ],
      });
      const answer = await readHomeFirst(db, NOW);
      assert.equal(answer.popular.lists.length, FEED_PAGE_SIZE + 2);
      assert.deepEqual(ids(answer).slice(0, 4), ["l2", "l24", "l0", "l1"]);
      assert.equal(ids(answer).filter((id) => id === "l2").length, 1);
      // Twenty below the top, past the chosen l2: the page ends at l20.
      assert.equal(answer.popular.nextCursor, "l20");
    });

    it("leaves out a choice whose time ended, one out of the feed and one gone, until it is back", async () => {
      const db = fakeDb({
        publishedLists: [
          ...popular,
          list("held", { takeCount: 3, underReview: true }),
          list("waits", { takeCount: 3, awaitingApproval: true }),
        ],
        config: [
          top([
            { id: "t1", untilMs: NOW },
            { id: "held", untilMs: null },
            { id: "waits", untilMs: NOW + DAY },
          ]),
        ],
      });
      const answer = await readHomeFirst(db, NOW);
      assert.deepEqual(ids(answer), ["p1", "p2", "p3", "t2", "t1", "t3"]);
      assert.equal(
        answer.popular.lists.some((one) => one.featured === true),
        false,
      );
      const gone = fakeDb({
        publishedLists: popular,
        config: [
          top([
            { id: "missing", untilMs: null },
            { id: "t3", untilMs: null },
          ]),
        ],
      });
      assert.deepEqual(ids(await readHomeFirst(gone, NOW)).slice(0, 2), ["t3", "p1"]);
    });

    it("gives a section's feed only that section's chosen lists", async () => {
      const db = fakeDb({ publishedLists: popular });
      const entries = [
        { id: "t1", untilMs: null },
        { id: "t2", untilMs: null },
      ];
      const ofSection = await feedTopFor(db, entries, "anime", NOW);
      assert.deepEqual(
        ofSection.map((doc) => doc.id),
        ["t2"],
      );
      const everywhere = await feedTopFor(db, entries, null, NOW);
      assert.deepEqual(
        everywhere.map((doc) => doc.id),
        ["t1", "t2"],
      );
    });

    it("leaves the fresh row as it was: a chosen list stays in it", async () => {
      const lists = [list("new1", { publishedAt: at(NOW - 1000) }), ...popular];
      const without = await readHomeFirst(fakeDb({ publishedLists: lists }), NOW);
      const db = fakeDb({ publishedLists: lists, config: [top([{ id: "new1", untilMs: null }])] });
      const answer = await readHomeFirst(db, NOW);
      assert.deepEqual(answer.fresh, without.fresh);
      assert.equal(answer.fresh[0]?.id, "new1");
      assert.equal("featured" in answer.fresh[0]!, false);
      assert.equal(ids(answer)[0], "new1");
    });

    it("reads no choice when there is none or it cannot be read, as the proxy does", async () => {
      const lists = [list("a", { takeCount: 2 }), list("b", { takeCount: 1 })];
      assert.deepEqual(ids(await readHomeFirst(fakeDb({ publishedLists: lists }), NOW)), [
        "a",
        "b",
      ]);
      const broken = fakeDb({ publishedLists: lists });
      const collection = broken.collection.bind(broken);
      (broken as unknown as { collection: (name: string) => unknown }).collection = (name) =>
        name === "config"
          ? {
              doc: () => ({
                get: async () => {
                  throw new Error("unavailable");
                },
              }),
            }
          : collection(name);
      const warn = console.warn;
      console.warn = () => undefined;
      try {
        assert.deepEqual(ids(await readHomeFirst(broken, NOW)), ["a", "b"]);
      } finally {
        console.warn = warn;
      }
    });

    it("reads the stored choice as the proxy does: well-formed, once each, three at most", () => {
      assert.deepEqual(
        storedFeedTop({
          lists: [
            { id: "a1", untilMs: 5 },
            { id: "a1", untilMs: null },
            { id: "bad id", untilMs: null },
            { id: 7 },
            null,
            { id: "b2", untilMs: "soon" },
            { id: "c3" },
            { id: "d4", untilMs: null },
          ],
        }),
        [
          { id: "a1", untilMs: 5 },
          { id: "b2", untilMs: null },
          { id: "c3", untilMs: null },
        ],
      );
      assert.deepEqual(storedFeedTop(undefined), []);
      assert.deepEqual(storedFeedTop({ lists: "a1" }), []);
      assert.deepEqual(
        activeFeedTop(
          [
            { id: "a", untilMs: NOW },
            { id: "b", untilMs: NOW + 1 },
            { id: "c", untilMs: null },
          ],
          NOW,
        ).map((entry) => entry.id),
        ["b", "c"],
      );
    });
  });

  describe("the feed rules of Proxy c863890 (CONTRACT, The Community tab)", () => {
    const pad = (value: number, width: number) => String(value).padStart(width, "0");
    /** feedMarks.ts popularKeyOf's shape: score, group, shelf, first publication in seconds. */
    const key = (score: number, group = 0, publishedSec = 1_000) =>
      `${pad(score, 8)}.${group}.00000.${pad(publishedSec, 11)}`;
    const ready = (value: unknown): [string, Data] => ["popularScore", { ready: value }];
    const ids = (answer: HomeFirst) => answer.popular.lists.map((one) => one.id);
    const fresh = (answer: HomeFirst) => answer.fresh.map((one) => one.id);

    it("orders Popular by the takes until the score has run, then by its key alone", async () => {
      forgetHomeFirstForTests();
      const lists = [
        list("taken", { takeCount: 9, popularKey: key(1) }),
        list("scored", { takeCount: 1, popularKey: key(50) }),
        list("pick", { takeCount: 0, popularKey: key(1, 3) }),
        list("keyless", { takeCount: 5 }),
      ];
      for (const config of [[], [ready(false)], [ready("true")]] as [string, Data][][]) {
        forgetHomeFirstForTests();
        const answer = await readHomeFirst(fakeDb({ publishedLists: lists, config }), NOW);
        assert.deepEqual(
          ids(answer),
          ["taken", "keyless", "scored", "pick"],
          JSON.stringify(config),
        );
      }
      forgetHomeFirstForTests();
      const answer = await readHomeFirst(
        fakeDb({ publishedLists: lists, config: [ready(true)] }),
        NOW,
      );
      // A list the score never keyed is in no answer of the proxy's either.
      assert.deepEqual(ids(answer), ["scored", "pick", "taken"]);
      forgetHomeFirstForTests();
    });

    it("reads whether the score has run at most once a minute, as the proxy does", async () => {
      forgetHomeFirstForTests();
      let reads = 0;
      let flag = false;
      const db = {
        collection: (name: string) => ({
          doc: (id: string) => ({
            get: async () => {
              assert.equal(`${name}/${id}`, "config/popularScore");
              reads += 1;
              return { get: (field: string) => (field === "ready" ? flag : undefined) };
            },
          }),
        }),
      } as unknown as Firestore;
      assert.equal(await popularOrderReady(db, NOW), false);
      flag = true;
      assert.equal(await popularOrderReady(db, NOW + POPULAR_READY_MS - 1), false);
      assert.equal(reads, 1);
      assert.equal(await popularOrderReady(db, NOW + POPULAR_READY_MS), true);
      assert.equal(reads, 2);
      assert.equal(POPULAR_READY_MS, 60_000);
      forgetHomeFirstForTests();
    });

    it("reads the takes' order this once while the score's index is still building", async () => {
      forgetHomeFirstForTests();
      const db = fakeDb({
        publishedLists: [
          list("a", { takeCount: 1, popularKey: key(9) }),
          list("b", { takeCount: 5, popularKey: key(1) }),
        ],
        config: [ready(true)],
      });
      const collection = db.collection.bind(db);
      (db as unknown as { collection: (name: string) => unknown }).collection = (name) => {
        const real = collection(name);
        if (name !== "publishedLists") return real;
        return new Proxy(real, {
          get: (target, field) =>
            field === "orderBy"
              ? (by: string, direction: "asc" | "desc") =>
                  by === "popularKey"
                    ? {
                        select: () => ({
                          limit: () => ({
                            get: async () => {
                              throw Object.assign(new Error("index building"), { code: 9 });
                            },
                          }),
                        }),
                      }
                    : target.orderBy(by, direction)
              : (target as unknown as Record<string | symbol, unknown>)[field],
        });
      };
      const warn = console.warn;
      console.warn = () => undefined;
      try {
        assert.deepEqual(ids(await readHomeFirst(db, NOW)), ["b", "a"]);
      } finally {
        console.warn = warn;
        forgetHomeFirstForTests();
      }
    });

    it("leaves a list kept off the home page out of Popular, Featured and New, and nothing else", async () => {
      forgetHomeFirstForTests();
      const db = fakeDb({
        publishedLists: [
          list("off", { takeCount: 9, offHome: true, publishedAt: at(NOW - 10) }),
          list("offTop", { takeCount: 1, offHome: true }),
          list("outOfNew", { takeCount: 8, offNew: true, publishedAt: at(NOW - 20) }),
          list("shown", { takeCount: 7, publishedAt: at(NOW - 30) }),
          list("top", { takeCount: 0, authorUid: "u2" }),
        ],
        config: [
          [
            "feedTop",
            {
              lists: [
                { id: "offTop", untilMs: null },
                { id: "top", untilMs: null },
              ],
            },
          ],
        ],
      });
      const answer = await readHomeFirst(db, NOW);
      // «Remove from New» leaves Popular as it was; «Keep off the home page» takes it out of both.
      assert.deepEqual(ids(answer), ["top", "outOfNew", "shown"]);
      assert.deepEqual(
        answer.popular.lists.map((one) => one.featured === true),
        [true, false, false],
      );
      assert.deepEqual(fresh(answer), ["shown", "top"]);
      // A section's feed leaves a kept-off list off its top too, as the proxy's feedTopFor does.
      const entries = [{ id: "offTop", untilMs: null }];
      assert.deepEqual(await feedTopFor(db, entries, "film_tv", NOW), []);
      forgetHomeFirstForTests();
    });

    it("looks thirty days back for New", async () => {
      forgetHomeFirstForTests();
      assert.equal(FRESH_DAYS, 30);
      const db = fakeDb({
        publishedLists: [
          list("day20", { publishedAt: at(NOW - 20 * DAY) }),
          list("day29", { publishedAt: at(NOW - 29 * DAY), authorUid: "u2" }),
          list("day31", { publishedAt: at(NOW - 31 * DAY), authorUid: "u3" }),
        ],
      });
      assert.deepEqual(fresh(await readHomeFirst(db, NOW)), ["day20", "day29"]);
      forgetHomeFirstForTests();
    });

    it("says Staff pick on a person's list as the proxy does, never on the house's or one kept off", () => {
      const summary = (over: Data) => guestSummary("L1", list("L1", over)[1]);
      assert.equal(summary({ staffPick: true }).staffPick, true);
      assert.equal(summary({ staffPick: true, anonymous: true }).staffPick, true);
      for (const over of [
        {},
        { staffPick: false },
        { staffPick: "true" },
        { staffPick: true, offHome: true },
        { staffPick: true, authorUid: "tyl-editorial" },
      ]) {
        assert.equal("staffPick" in summary(over), false, JSON.stringify(over));
      }
      // Staff's own marks and the score never go out to a reader.
      const shown = summary({ staffPick: true, offNew: true, popularKey: key(1), popularScore: 4 });
      for (const field of ["offNew", "offHome", "popularKey", "popularScore", "popularPlace"]) {
        assert.equal(field in shown, false, field);
      }
    });

    /**
     * The proxy's readFeed for GET /lists?sort=popular&after= at c863890, as a
     * guest on the home page asks it: the cursor's document read back and
     * resumed from under the same order (the takes' for a cursor without a
     * key), the owner's top left out of every page, a page filled past lists
     * out of the feed or kept off the home page.
     */
    async function proxyPopularPage(db: Firestore, after: string, keyed: boolean) {
      const collection = db.collection("publishedLists");
      const previous = await collection.doc(after).get();
      const byKey = keyed && previous.get("popularKey") !== undefined;
      const ordered = (
        byKey
          ? collection.orderBy("popularKey", "desc")
          : collection.orderBy("takeCount", "desc").orderBy("updatedAt", "desc")
      ).startAfter(previous);
      const top = await feedTopFor(
        db,
        storedFeedTop((await db.collection("config").doc("feedTop").get()).data()),
        null,
        NOW,
      );
      const topIds = new Set(top.map((doc) => doc.id));
      const page = await fillVisible<FirebaseFirestore.QueryDocumentSnapshot>(
        async (last) =>
          (await (last ? ordered.startAfter(last) : ordered).limit(FEED_PAGE_SIZE).get()).docs,
        (doc) => {
          const data = doc.data() as Data;
          return !topIds.has(doc.id) && inFeeds(data) && data.offHome !== true;
        },
        FEED_PAGE_SIZE,
      );
      return { ids: page.rows.map((doc) => doc.id), nextCursor: page.next?.id ?? null };
    }

    it("gives a first page the proxy's next pages go on from, under the score's order, none twice and none skipped", async () => {
      // Put in an order unlike the key's, with lists the home page leaves out scattered through it.
      const lists = Array.from({ length: 70 }, (_, n) => {
        const score = (n * 37) % 71;
        const over: Data = { takeCount: n % 7, popularKey: key(score, n % 4, 1_000 + n) };
        if (n % 11 === 3) over.offHome = true;
        if (n % 13 === 5) over.underReview = true;
        if (n % 17 === 6) over.awaitingApproval = true;
        if (n % 19 === 7) delete over.popularKey;
        return list(`l${pad(n, 2)}`, over);
      });
      const chosen = ["l10", "l40"];
      const config: [string, Data][] = [
        ready(true),
        ["feedTop", { lists: chosen.map((id) => ({ id, untilMs: null })) }],
      ];
      const expected = lists
        .filter(([id, data]) => {
          return (
            typeof data.popularKey === "string" &&
            !chosen.includes(id) &&
            inFeeds(data) &&
            data.offHome !== true
          );
        })
        .sort(([, left], [, right]) =>
          String(left.popularKey) < String(right.popularKey) ? 1 : -1,
        )
        .map(([id]) => id);
      assert.ok(expected.length > 2 * FEED_PAGE_SIZE);

      const shown = async (keyedHome: boolean) => {
        forgetHomeFirstForTests();
        const homeConfig: [string, Data][] = [ready(keyedHome), config[1]!];
        const first = await readHomeFirst(
          fakeDb({ publishedLists: lists, config: homeConfig }),
          NOW,
        );
        const db = fakeDb({ publishedLists: lists, config });
        const seen = first.popular.lists
          .filter((one) => one.featured !== true)
          .map((one) => one.id);
        let cursor = first.popular.nextCursor;
        while (cursor !== null) {
          const page = await proxyPopularPage(db, cursor, true);
          seen.push(...page.ids);
          cursor = page.nextCursor;
        }
        forgetHomeFirstForTests();
        return seen;
      };
      const seen = await shown(true);
      assert.equal(new Set(seen).size, seen.length);
      assert.deepEqual(seen, expected);
      // The check is a real one: a first page in the takes' order is followed by repeats or gaps.
      assert.notDeepEqual(await shown(false), expected);
    });
  });

  describe("what an instance keeps of the lists (Coordinator, 24.12.2026)", () => {
    const lists = () => [
      list("a", { takeCount: 9 }),
      list("b", { takeCount: 8, authorUid: "u2" }),
      list("c", { takeCount: 7, authorUid: "u3", publishedAt: at(NOW - 40 * DAY) }),
      list("waits", { takeCount: 6, authorUid: "u4", awaitingApproval: true }),
    ];
    /** The site over [tables], which a test changes as people and staff do. */
    const site = (tables: Record<string, [string, Data][]>) => {
      forgetHomeFirstForTests();
      const reads = { whole: [] as string[] };
      const db = fakeDb(tables, reads);
      return {
        reads,
        change: (id: string, over: Data | null) => {
          const rows = tables.publishedLists!;
          const row = rows.findIndex(([one]) => one === id);
          if (over === null) rows.splice(row, 1);
          else rows[row] = [id, { ...rows[row]![1], ...over }];
        },
        answer: async (after = 0) => {
          reads.whole = [];
          const { at: _at, ...rest } = await readHomeFirst(db, NOW + after);
          return rest;
        },
        /** The same tables read by an instance that keeps nothing. */
        anew: async (after = 0) => {
          forgetHomeFirstForTests();
          const { at: _at, ...rest } = await readHomeFirst(fakeDb(tables), NOW + after);
          return rest;
        },
      };
    };
    const popular = (answer: Omit<HomeFirst, "at">) => answer.popular.lists.map((one) => one.id);
    const fresh = (answer: Omit<HomeFirst, "at">) => answer.fresh.map((one) => one.id);

    it("answers a visitor hours later without reading any list whole again, and the same", async () => {
      const home = site({ publishedLists: lists() });
      const first = await home.answer();
      assert.ok(home.reads.whole.length > 0);
      const later = await home.answer(3 * 60 * 60 * 1000);
      assert.deepEqual(home.reads.whole, []);
      assert.deepEqual(later, first);
      assert.deepEqual(popular(later), ["a", "b", "c"]);
    });

    it("reads whole only the list that changed, and gives it as it now is", async () => {
      const home = site({ publishedLists: lists() });
      await home.answer();
      home.change("b", { title: "Renamed", takeCount: 20 });
      const answer = await home.answer(DAY / 24);
      assert.deepEqual([...new Set(home.reads.whole)], ["b"]);
      assert.deepEqual(popular(answer), ["b", "a", "c"]);
      assert.equal(answer.popular.lists[0]?.title, "Renamed");
      assert.equal(answer.fresh.find((one) => one.id === "b")?.title, "Renamed");
      assert.deepEqual(answer, await home.anew(DAY / 24));
    });

    it("has no list taken down, held, kept off the home page or deleted, in the very next answer", async () => {
      for (const over of [
        { underReview: true },
        { awaitingApproval: true },
        { offHome: true },
        null,
      ]) {
        const home = site({ publishedLists: lists() });
        assert.ok(popular(await home.answer()).includes("a"));
        home.change("a", over);
        const answer = await home.answer(1);
        assert.equal(JSON.stringify(answer).includes('"a"'), false, JSON.stringify(over));
        assert.deepEqual(popular(answer), ["b", "c"]);
        assert.deepEqual(answer, await home.anew(1));
      }
    });

    it("leaves out a list held between the look at the order and the reading of it", async () => {
      // The score has run, as on the live site: the order is asked for at once, before the hold.
      const tables: Record<string, [string, Data][]> = {
        publishedLists: lists().map(([id, data]) => [
          id,
          { ...data, popularKey: `${data.takeCount}` },
        ]),
        config: [["popularScore", { ready: true }]],
      };
      forgetHomeFirstForTests();
      const db = fakeDb(tables);
      const getAll = db.getAll.bind(db);
      (db as unknown as { getAll: unknown }).getAll = async (...asked: never[]) => {
        const [first] = tables.publishedLists!;
        tables.publishedLists![0] = ["a", { ...first![1], underReview: true }];
        return getAll(...asked);
      };
      const answer = await readHomeFirst(db, NOW);
      assert.deepEqual(popular(answer), ["b", "c"]);
      assert.deepEqual(fresh(answer), ["b"]);
    });

    it("shows what staff and people do in the next answer: approval, a pin, a ban, a new list", async () => {
      const tables: Record<string, [string, Data][]> = {
        publishedLists: lists(),
        config: [],
        bans: [],
      };
      const home = site(tables);
      assert.deepEqual(fresh(await home.answer()), ["a", "b"]);
      home.change("waits", { awaitingApproval: false });
      assert.deepEqual(fresh(await home.answer(1)), ["a", "b", "waits"]);
      tables.config!.push(["feedTop", { lists: [{ id: "c", untilMs: null }] }]);
      const pinned = await home.answer(2);
      assert.deepEqual(popular(pinned), ["c", "a", "b", "waits"]);
      assert.equal(pinned.popular.lists[0]?.featured, true);
      tables.bans!.push(["u2", { until: null }]);
      assert.deepEqual(fresh(await home.answer(3)), ["a", "waits"]);
      tables.publishedLists!.push(list("new", { authorUid: "u9", publishedAt: at(NOW) }));
      const last = await home.answer(4);
      assert.deepEqual(fresh(last), ["new", "a", "waits"]);
      assert.deepEqual(last, await home.anew(4));
    });

    it("waits for a section's count once, then asks for it again beside the answer", async () => {
      forgetHomeFirstForTests();
      const tables: Record<string, [string, Data][]> = {
        sections: [["film_tv", { status: "approved", name: "Film" }]],
        publishedLists: lists(),
      };
      const db = fakeDb(tables);
      const tile = async (after: number) =>
        (await readHomeFirst(db, NOW + after)).sections[0]?.lists30d;
      assert.equal(await tile(0), 4);
      tables.publishedLists!.push(list("more"));
      assert.equal(await tile(9 * 60_000), 4);
      await tile(10 * 60_000);
      await new Promise((done) => setTimeout(done, 5));
      assert.equal(await tile(10 * 60_000 + 1), 5);

      // A count that never comes, or fails, holds no answer up.
      const collection = db.collection.bind(db);
      let asked = 0;
      (db as unknown as { collection: (name: string) => unknown }).collection = (name) => {
        const real = collection(name) as unknown as Record<string, unknown>;
        if (name !== "publishedLists") return real;
        const stuck: Record<string, unknown> = {
          where: () => stuck,
          count: () => ({ get: () => ((asked += 1), new Promise(() => undefined)) }),
        };
        return {
          ...real,
          where: (field: string, op: string, value: unknown) =>
            field === "category"
              ? stuck
              : (real.where as (...of: unknown[]) => unknown)(field, op, value),
        };
      };
      assert.equal(await tile(30 * 60_000), 5);
      assert.ok(asked > 0);
      forgetHomeFirstForTests();
    });
  });

  it("tells a guest nothing of an Update held for staff or a refusal's reason", () => {
    const [, data] = list("L1", {
      title: "Pizza styles",
      pendingUpdate: { revision: 4, submittedAt: 9 },
      updateRefused: { reason: "Secret staff words", at: 9 },
    } as never);
    const summary = guestSummary("L1", data);
    assert.equal(summary.title, "Pizza styles");
    assert.equal("pendingUpdate" in summary, false);
    assert.equal("updateRefused" in summary, false);
    assert.equal(JSON.stringify(summary).includes("Secret staff words"), false);
  });

  it("names a person's list in English too, as the proxy does since 97e3279", () => {
    const data = {
      title: "Кошки",
      category: "film_tv",
      authorUid: "u1",
      translations: { en: { Кошки: "Cats" }, de: { Кошки: "Katzen" } },
    };
    const summary = guestSummary("L9", data as never) as { names: Record<string, string> };
    assert.deepEqual(summary.names, { en: "Cats", de: "Katzen" });
  });

  it("tells a guest each list as the proxy does, pictures at the site's address", () => {
    const [, data] = list("L1", {
      anonymous: true,
      title: "Cats",
      translations: { ru: { Cats: "Кошки" }, xx: { Cats: "?" } },
      collageVersion: 1,
      coverImageUrl: "null",
      previewImages: [stored("published/L1/a"), stored("published/L1/b"), "null"],
      items: [
        {
          imageUrl: stored("published/L1/a"),
          pictureFocus: { x: 0.2, y: 0.3, zoom: 1.5 },
          tierIndex: 0,
        },
        { imageUrl: stored("published/L1/b"), tierIndex: 7 },
      ],
      basedOn: { id: "L0", title: "Dogs", authorUid: "u9" },
    });
    const summary = publicMediaJson(guestSummary("L1", data)) as ReturnType<typeof guestSummary>;
    assert.deepEqual(summary, {
      id: "L1",
      title: "Cats",
      names: { ru: "Кошки" },
      authorUid: "",
      authorName: "",
      authorPhotoUrl: null,
      anonymous: true,
      tierCounts: [1, 0, 1],
      category: "film_tv",
      itemCount: 10,
      coverImageUrl: null,
      previewImages: [site("published/L1/a"), site("published/L1/b")],
      previewFocus: [{ x: 0.2, y: 0.3, zoom: 1.5 }, null],
      collageUrl: "https://tieryourlife.com/img/collage/L1.webp?v=8c8627559693b3c2c5f2df6f93a80531",
      tierColors: ["#f00"],
      topicId: null,
      topicName: null,
      updatedAt: NOW - DAY,
      takeCount: 0,
      rankingCount: 0,
      basedOn: { id: "L0", title: "Dogs", authorUid: "u9", authorName: "" },
    });
    // A named list carries its author; its cover goes out, and no collage.
    const [, named] = list("L2", { authorPhotoUrl: stored("avatars/u1/face") });
    const shown = publicMediaJson(guestSummary("L2", named)) as Record<string, unknown>;
    assert.equal(shown.authorUid, "u1");
    assert.equal(shown.authorPhotoUrl, site("avatars/u1/face"));
    assert.equal(shown.coverImageUrl, site("published/L2/cover"));
    assert.equal("collageUrl" in shown, false);
    assert.equal("mine" in shown || "viewerFollowsAuthor" in shown, false);
    assert.equal("authorNameMissing" in shown, false);
  });

  it("says an author gave no name only when the proxy marked it, as the proxy does", () => {
    // The proxy's stand-in, marked: the site says its own word for it (audit BU12).
    const [, nameless] = list("L3", { authorName: "Anonymous", authorNameMissing: true });
    const missing = guestSummary("L3", nameless) as Record<string, unknown>;
    assert.equal(missing.authorName, "Anonymous");
    assert.equal(missing.authorNameMissing, true);
    // A person who chose the name, and anything stored before the mark: nothing added.
    for (const flag of [undefined, false]) {
      const [, chosen] = list("L4", { authorName: "Anonymous", authorNameMissing: flag });
      const shown = guestSummary("L4", chosen) as Record<string, unknown>;
      assert.equal(shown.authorName, "Anonymous");
      assert.equal("authorNameMissing" in shown, false);
    }
    // Never on an anonymous list, which names nobody.
    const [, hidden] = list("L5", { anonymous: true, authorNameMissing: true });
    assert.equal("authorNameMissing" in guestSummary("L5", hidden), false);
  });

  it("gives the tiles of approved sections that are not hidden, ordered by the last month's lists", async () => {
    const db = fakeDb({
      sections: [
        [
          "film_tv",
          {
            status: "approved",
            name: "Film & TV",
            names: { ru: "Кино" },
            icon: "movie",
            builtIn: true,
            rank: 1,
            picture: { url: stored("sections/film_tv/abc") },
            pictureFocus: { x: 0.5, y: 0.1 },
            approvedAt: at(5),
          },
        ],
        ["games", { status: "approved", name: "Games", rank: null, picture: null }],
        ["secret", { status: "approved", name: "Secret", hidden: true }],
        ["asked", { status: "pending", name: "Asked" }],
      ],
      publishedLists: [
        list("f1", { category: "games" }),
        list("f2", { category: "games", underReview: true }),
        list("f3", { category: "games", updatedAt: at(NOW - 40 * DAY) }),
        list("f4", { category: "games" }),
      ],
    });
    const answer = await readHomeFirst(db, NOW);
    assert.deepEqual(answer.sections, [
      {
        id: "film_tv",
        name: "Film & TV",
        names: { ru: "Кино" },
        icon: "movie",
        pictureUrl: site("sections/film_tv/abc"),
        pictureFocus: { x: 0.5, y: 0.1 },
        status: "approved",
        builtIn: true,
        hidden: false,
        rank: 1,
        approvedAt: 5,
        lists30d: 0,
        following: false,
      },
      {
        id: "games",
        name: "Games",
        names: {},
        pictureUrl: null,
        status: "approved",
        builtIn: false,
        hidden: false,
        rank: null,
        approvedAt: null,
        lists30d: 2,
        following: false,
      },
    ]);
  });

  it("takes turns as the proxy's freshRow does, at most three each and twelve in all", () => {
    const rows = ["a", "a", "a", "a", "b", "c", "b"].map((authorUid, n) => ({ authorUid, n }));
    assert.deepEqual(
      freshRow(rows).map((one) => one.n),
      [0, 4, 5, 1, 6, 2],
    );
    const many = Array.from({ length: 20 }, (_, n) => ({ authorUid: `u${n}` }));
    assert.equal(freshRow(many).length, 12);
  });

  it("answers everybody with one read for ten seconds, and reads again after a failure", async () => {
    forgetHomeFirstForTests();
    const db = fakeDb({});
    let reads = 0;
    const read = async () => {
      reads += 1;
      return { sections: [], fresh: [], popular: { lists: [], nextCursor: null }, at: reads };
    };
    const first = await homeFirst(db, NOW, read);
    assert.equal((await homeFirst(db, NOW + HOME_FIRST_MS - 1, read)).at, first.at);
    assert.equal(reads, 1);
    await homeFirst(db, NOW + HOME_FIRST_MS, read);
    assert.equal(reads, 2);
    forgetHomeFirstForTests();
    await assert.rejects(homeFirst(db, NOW, () => Promise.reject(new Error("down"))));
    await homeFirst(db, NOW + 1, read);
    assert.equal(reads, 3);
    forgetHomeFirstForTests();
  });
});

describe("GET /api/home", () => {
  const answerOf = async (
    deps: WebDeps,
    method: string,
    query: Record<string, string> = {},
    headers: Record<string, string> = {},
  ) => {
    const answer = { status: 0, body: undefined as unknown, headers: {} as Record<string, string> };
    const response = {
      status(code: number) {
        answer.status = code;
        return response;
      },
      json(value: unknown) {
        answer.body = value;
        return response;
      },
      setHeader(name: string, value: string) {
        answer.headers[name] = value;
        return response;
      },
    };
    const lower = Object.fromEntries(
      Object.entries(headers).map(([name, value]) => [name.toLowerCase(), value]),
    );
    const request = {
      method,
      path: "/api/home",
      query,
      headers: lower,
      header: (name: string) => lower[name.toLowerCase()],
    };
    await route(request as unknown as Request, response as unknown as Response, deps);
    return answer;
  };
  const refuse = async () => {
    throw new Error("no token or account is asked for here");
  };
  const empty: HomeFirst = {
    sections: [],
    fresh: [],
    popular: { lists: [], nextCursor: null },
    at: NOW,
  };
  const deps = (read: WebDeps["homeFirst"]): WebDeps => ({
    db: () => fakeDb({}),
    appCheck: refuse,
    freshAppCheck: refuse,
    user: refuse,
    account: refuse,
    viewer: refuse,
    random: () => 0,
    forgetPictures: async () => undefined,
    now: () => NOW,
    homeFirst: read,
  });

  it("answers without App Check or an account, kept at the edge a minute", async () => {
    forgetHomeFirstForTests();
    const answer = await answerOf(
      deps(async () => empty),
      "GET",
    );
    assert.equal(answer.status, 200);
    assert.deepEqual(answer.body, empty);
    assert.equal(answer.headers["Cache-Control"], HOME_FIRST_CACHE);
    // With what is kept in memory, a takedown reaches nobody new within a minute, purge or no
    // purge: no stale-while-revalidate, which would give out a copy as old as the last visit.
    assert.equal(HOME_FIRST_CACHE, "public, max-age=0, s-maxage=50");
    assert.ok(HOME_FIRST_MS + 50_000 <= 60_000);
    assert.match(answer.headers["Server-Timing"] ?? "", /^read;dur=\d+$/);
    assert.equal(
      (
        await answerOf(
          deps(async () => empty),
          "POST",
        )
      ).status,
      405,
    );
    forgetHomeFirstForTests();
  });

  it("gives the site and the Android app one answer, whatever either sends with it", async () => {
    const answers = [];
    for (const headers of [
      {},
      { Origin: "https://tieryourlife.com", Cookie: "a=b" },
      { "User-Agent": "okhttp/4.12.0", Authorization: "Bearer x", "Accept-Language": "ru" },
    ] as Record<string, string>[]) {
      forgetHomeFirstForTests();
      const real = deps(undefined);
      real.db = () => fakeDb({ publishedLists: [list("a"), list("b", { authorUid: "u2" })] });
      answers.push(await answerOf(real, "GET", {}, headers));
    }
    const [plain, site, android] = answers;
    assert.equal((plain!.body as HomeFirst).popular.lists.length, 2);
    assert.deepEqual(site!.body, plain!.body);
    assert.deepEqual(android!.body, plain!.body);
    assert.equal(android!.headers["Cache-Control"], HOME_FIRST_CACHE);
    assert.equal(android!.headers.Vary, plain!.headers.Vary);
    forgetHomeFirstForTests();
  });

  it("refuses an address with parameters, which would pass the edge's one copy, without reading", async () => {
    forgetHomeFirstForTests();
    let reads = 0;
    const counted = deps(async () => {
      reads += 1;
      return empty;
    });
    const answer = await answerOf(counted, "GET", { x: "1" });
    assert.equal(answer.status, 400);
    assert.equal(answer.headers["Cache-Control"], "no-store");
    assert.equal(reads, 0);
    forgetHomeFirstForTests();
  });

  it("keeps no failure at the edge", async () => {
    forgetHomeFirstForTests();
    const answer = await answerOf(
      deps(() => Promise.reject(new Error("Firestore is away"))),
      "GET",
    );
    assert.equal(answer.status, 503);
    assert.equal(answer.headers["Cache-Control"], "no-store");
    forgetHomeFirstForTests();
  });
});

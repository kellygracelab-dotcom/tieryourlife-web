import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, sign, verify } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { FieldValue, type Firestore } from "firebase-admin/firestore";
import type { Request } from "firebase-functions/https";
import type { Response } from "express";
import { requireAppCheck, requireFreshAppCheck, skipsAppCheck } from "../src/appCheck";
import {
  optionalAccount,
  requireAccount,
  requireUser,
  type DecodedToken,
  type Identity,
} from "../src/auth";
import { hashedKey } from "../src/banIdentities";
import {
  appCheckKeyOf,
  claimHashOf,
  CODE_ALPHABET,
  DAILY_CEILING,
  dayKey,
  GUEST_DAILY_CEILING,
  GUEST_RANKINGS_PER_APP_CHECK_TOKEN,
  MAX_BODY_BYTES,
} from "../src/ranking";
import {
  PAGE_POLICY,
  PAGE_OPENER_POLICY,
  PAGE_SCRIPT_POLICY,
  resetShellForTests,
  UNAVAILABLE_HTML,
  unavailableHtml,
} from "../src/pages";
import { withPreload } from "../src/sectionPaint";
import { route, type WebDeps } from "../src/web";

type Data = Record<string, unknown>;

/**
 * Firestore as plain maps, speaking the handful of verbs the handlers use.
 * A server timestamp becomes the clock's "now", so `toMillis()` works on it.
 */
function memoryFirestore(clock = () => 1_000) {
  const collections = new Map<string, Map<string, Data>>();
  const table = (name: string) => {
    let docs = collections.get(name);
    if (docs === undefined) collections.set(name, (docs = new Map()));
    return docs;
  };
  const resolve = (data: Data): Data =>
    Object.fromEntries(
      Object.entries(data).map(([key, value]) => [
        key,
        value instanceof FieldValue
          ? value.isEqual(FieldValue.delete())
            ? undefined
            : { toMillis: clock }
          : value,
      ]),
    );
  /** A field, or one inside a map: "sharedCards.id". */
  const fieldOf = (data: Data, path: string): unknown =>
    path.split(".").reduce<unknown>((at, name) => (at as Data | undefined)?.[name], data);
  const snapshotOf = (id: string, data: Data | undefined) => ({
    id,
    exists: data !== undefined,
    data: () => data,
    get: (field: string) => data?.[field],
  });
  const refOf = (name: string, id: string) => ({
    id,
    get: async () => snapshotOf(id, table(name).get(id)),
    create: async (data: Data) => {
      if (table(name).has(id)) throw Object.assign(new Error("exists"), { code: 6 });
      table(name).set(id, resolve(data));
    },
    set: async (data: Data, options?: { merge?: boolean }) => {
      const before = options?.merge === true ? (table(name).get(id) ?? {}) : {};
      table(name).set(id, { ...before, ...resolve(data) });
    },
    update: async (data: Data) => {
      table(name).set(id, { ...table(name).get(id), ...resolve(data) });
    },
    delete: async () => void table(name).delete(id),
  });
  type Ref = ReturnType<typeof refOf>;
  let queue: Promise<void> = Promise.resolve();
  const db = {
    collection: (name: string) => ({
      doc: (id: string) => refOf(name, id),
      // Documents come back in the order they were put in, standing in for
      // Firestore's order by document id.
      where: (field: string, _op: "==", value: unknown) => {
        const found = async (max = Infinity) => {
          const docs = [...table(name)]
            .filter(([, data]) => fieldOf(data, field) === value)
            .slice(0, max)
            .map(([id, data]) => snapshotOf(id, data));
          return { docs, size: docs.length };
        };
        return {
          limit: (max: number) => ({ get: () => found(max) }),
          // The fields a select leaves out are kept: no handler reads them.
          select: () => ({ get: () => found() }),
          get: () => found(),
        };
      },
    }),
    // All or nothing, as Firestore's: a create that finds its document taken
    // fails the whole commit before anything is written.
    // The options a real getAll takes last (a field mask) are not a reference.
    getAll: async (...refs: unknown[]) =>
      Promise.all(
        refs
          .filter((ref): ref is Ref => typeof (ref as Partial<Ref>).get === "function")
          .map((ref) => ref.get()),
      ),
    batch: () => {
      const writes: { ref: Ref; data: Data; create: boolean; options?: { merge?: boolean } }[] = [];
      return {
        create: (ref: Ref, data: Data) => void writes.push({ ref, data, create: true }),
        set: (ref: Ref, data: Data, options?: { merge?: boolean }) =>
          void writes.push({ ref, data, create: false, options }),
        commit: async () => {
          for (const write of writes) {
            if (write.create && (await write.ref.get()).exists) {
              throw Object.assign(new Error("exists"), { code: 6 });
            }
          }
          for (const write of writes) {
            await (write.create
              ? write.ref.create(write.data)
              : write.ref.set(write.data, write.options));
          }
        },
      };
    },
    // One after another, as Firestore's are in effect when they touch the same
    // documents: the loser of a race runs again and reads what the winner wrote.
    runTransaction: <T>(work: (transaction: unknown) => Promise<T>): Promise<T> => {
      const run = queue.then(() =>
        work({
          get: (ref: Ref) => ref.get(),
          create: (ref: Ref, data: Data) => ref.create(data),
          set: (ref: Ref, data: Data, options?: { merge?: boolean }) => void ref.set(data, options),
          update: (ref: Ref, data: Data) => void ref.update(data),
          delete: (ref: Ref) => void ref.delete(),
        }),
      );
      queue = run.then(
        () => undefined,
        () => undefined,
      );
      return run;
    },
  };
  return { db: db as unknown as Firestore, table };
}

interface Answer {
  status: number;
  body: unknown;
  headers: Record<string, string>;
}

function call(
  deps: WebDeps,
  method: string,
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
  query: Record<string, string> = {},
): Promise<Answer> {
  const answer: Answer = { status: 0, body: undefined, headers: {} };
  const response = {
    status(code: number) {
      answer.status = code;
      return response;
    },
    json(value: unknown) {
      answer.body = value;
      return response;
    },
    send(value: unknown) {
      answer.body = value;
      return response;
    },
    setHeader(name: string, value: string) {
      answer.headers[name] = value;
      return response;
    },
    getHeader(name: string) {
      return Object.entries(answer.headers).find(
        ([key]) => key.toLowerCase() === name.toLowerCase(),
      )?.[1];
    },
    end() {
      return response;
    },
  };
  const lower = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
  const request = {
    method,
    path,
    originalUrl: path,
    query,
    body,
    header: (name: string) => lower[name.toLowerCase()],
  };
  return route(request as unknown as Request, response as unknown as Response, deps).then(
    () => answer,
  );
}

const LIST_ID = "list-0001";
const LIST: Data = {
  title: "Every A24 film, ranked",
  authorUid: "author",
  authorName: "danylo",
  category: "film_tv",
  tiers: [
    { label: "S", caption: null, colorLight: "#f00", colorDark: "#a00" },
    { label: "A", caption: null, colorLight: "#0f0", colorDark: "#0a0" },
  ],
  items: [{ title: "Ex Machina" }, { title: "Moonlight" }, { title: "Lady Bird" }],
};

const GUEST = { uid: "guest", isAnonymous: true, banKeys: [] };
const PERSON = { uid: "person", isAnonymous: false, banKeys: [] };

/** Every check passes as [who]; the code source walks a fixed sequence, then repeats it. */
function setup(who: Identity | null = GUEST, codes: string[] = []) {
  const store = memoryFirestore();
  store.table("publishedLists").set(LIST_ID, LIST);
  let next = 0;
  const forgotten: string[] = [];
  const sequence = codes.join("");
  const deps: WebDeps = {
    db: () => store.db,
    appCheck: async () => true,
    user: async (_request, response) => {
      if (who !== null) return who;
      response.status(401).json({ code: "UNAUTHENTICATED" });
      return null;
    },
    account: async (_request, response) => {
      if (who !== null && !who.isAnonymous) return who;
      response.status(401).json({ code: "NOT_SIGNED_IN" });
      return null;
    },
    viewer: async () => (who !== null && !who.isAnonymous ? who : null),
    forgetPictures: async (code) => void forgotten.push(code),
    random: () =>
      sequence.length === 0 ? 0 : CODE_ALPHABET.indexOf(sequence[next++ % sequence.length] ?? "2"),
  };
  return { deps, table: store.table, forgotten };
}

const ranking = (owner: string | null, anonymous: boolean, claimToken = "token") => ({
  listId: LIST_ID,
  snapshot: {
    title: "Kept",
    authorName: "danylo",
    authorPhotoUrl: null,
    category: "film_tv",
    tiers: LIST.tiers,
    items: LIST.items,
  },
  rows: [{ items: [0] }, { items: [] }],
  ownerUid: owner,
  ownerAnonymous: anonymous,
  claimHash: claimHashOf(claimToken),
  createdAt: { toMillis: () => 500 },
});

describe("POST /api/rank — Finish", () => {
  it("keeps a ranking under a new code and hands back the token that claims it", async () => {
    const { deps, table } = setup();
    const answer = await call(deps, "POST", "/api/rank", { listId: LIST_ID, rows: [[1], [0]] });

    assert.equal(answer.status, 201);
    const { code, claimToken } = answer.body as { code: string; claimToken: string };
    assert.match(code, /^[23456789a-z]{8}$/);
    const kept = table("rankings").get(code);
    if (kept === undefined) throw new Error("nothing was kept");
    assert.deepEqual(kept.rows, [{ items: [1] }, { items: [0] }]);
    assert.equal(kept.ownerUid, "guest");
    assert.equal(kept.ownerAnonymous, true);
    assert.equal(kept.claimHash, claimHashOf(claimToken));
    assert.equal((kept.snapshot as { title: string }).title, "Every A24 film, ranked");
    assert.equal(table("rankUsage").size, 1);
    assert.equal(typeof table("rankQuota").get("guest")?.lastWriteAt, "number");
  });

  it("refuses a banned account as the proxy does, and lets it rank once the ban is over", async () => {
    const { deps, table } = setup(PERSON);
    const week = Date.now() + 7 * 24 * 60 * 60 * 1000;
    table("bans").set("person", { until: week, bannedAt: Date.now(), reason: "spam" });
    const refused = await call(deps, "POST", "/api/rank", { listId: LIST_ID, rows: [[1], [0]] });
    assert.equal(refused.status, 403);
    assert.deepEqual(refused.body, {
      error: "You cannot rank at the moment",
      code: "BANNED",
      until: week,
    });
    assert.equal(table("rankings").size, 0);
    assert.equal(table("rankUsage").size, 0);
    // Forever is null, and still a ban.
    table("bans").set("person", { until: null, bannedAt: Date.now(), reason: null });
    const forever = await call(deps, "POST", "/api/rank", { listId: LIST_ID, rows: [[1], [0]] });
    assert.equal(forever.status, 403);
    assert.equal((forever.body as Data).until, null);
    // An expired document is no ban at all.
    table("bans").set("person", { until: Date.now() - 1, bannedAt: 0, reason: null });
    const after = await call(deps, "POST", "/api/rank", { listId: LIST_ID, rows: [[1], [0]] });
    assert.equal(after.status, 201);
  });

  // QA S12: the person banned on an account they then erased, signed in again with a new uid.
  it("refuses a person whose ban the proxy kept from an erased account", async () => {
    const key = hashedKey("google.com:sub-1");
    const { deps, table } = setup({ uid: "person", isAnonymous: false, banKeys: [key] });
    const until = Date.now() + 60_000;
    table("bannedIdentities").set(key, { until, bannedAt: Date.now() });
    const refused = await call(deps, "POST", "/api/rank", { listId: LIST_ID, rows: [[1], [0]] });
    assert.equal(refused.status, 403);
    assert.deepEqual(refused.body, {
      error: "You cannot rank at the moment",
      code: "BANNED",
      until,
    });
    assert.equal(table("rankings").size, 0);
  });

  it("asks a guest about no ban, as the proxy bans accounts only", async () => {
    const { deps, table } = setup(GUEST);
    table("bans").set("guest", { until: null, bannedAt: 0, reason: null });
    const answer = await call(deps, "POST", "/api/rank", { listId: LIST_ID, rows: [[1], [0]] });
    assert.equal(answer.status, 201);
  });

  it("keeps a reader's tier words with a version started from their placing", async () => {
    const { deps, table } = setup();
    const answer = await call(deps, "POST", "/api/rank", {
      listId: LIST_ID,
      rows: [[1], [0]],
      tierLabels: ["Top", null],
    });
    assert.equal(answer.status, 201);
    const { code } = answer.body as { code: string };
    const tiers = (table("rankings").get(code)!.snapshot as { tiers: { label: string }[] }).tiers;
    assert.deepEqual(
      tiers.map((tier) => tier.label),
      ["Top", "A"],
    );
    const refused = await call(deps, "POST", "/api/rank", {
      listId: LIST_ID,
      rows: [[1], [0]],
      tierLabels: ["Top"],
    });
    assert.equal(refused.status, 400);
  });

  it("keeps the uid of the author it names beside the snapshot, and none for a list without one", async () => {
    const named = setup();
    const kept = await call(named.deps, "POST", "/api/rank", { listId: LIST_ID, rows: [[0], []] });
    const { code } = kept.body as { code: string };
    assert.equal(named.table("rankings").get(code)?.listAuthorUid, "author");

    const nameless = setup();
    nameless.table("publishedLists").set(LIST_ID, { ...LIST, anonymous: true });
    const other = await call(nameless.deps, "POST", "/api/rank", {
      listId: LIST_ID,
      rows: [[0], []],
    });
    const { code: otherCode } = other.body as { code: string };
    assert.equal("listAuthorUid" in (nameless.table("rankings").get(otherCode) ?? {}), false);
  });

  it("counts UTF-8 bytes in the saved snapshot, before writing the ranking or charging its quota", async () => {
    const url = "https://creativecommons.org/licenses/by/4.0/";
    for (const [count, status] of [
      [12, 201],
      [600, 413],
    ] as const) {
      const { deps, table } = setup();
      const credit = "字я".repeat(460) + " " + url;
      const items = Array.from({ length: count }, () => ({
        title: "Панда 熊猫",
        imageUrl: "https://art.example/panda.jpg",
        tierIndex: 0,
        credit,
      }));
      table("publishedLists").set(LIST_ID, { ...LIST, items });
      const answer = await call(deps, "POST", "/api/rank", { listId: LIST_ID, rows: [[0], []] });
      assert.equal(answer.status, status);
      if (status === 413) {
        for (const name of ["rankings", "rankQuota", "rankUsage"])
          assert.equal(table(name).size, 0);
      } else {
        const doc = [...table("rankings").values()][0];
        const snapshot = doc?.snapshot as { items: { credit: string }[] };
        assert.equal(snapshot.items[0]?.credit, credit);
      }
    }
  });

  it("can finish a normal 2000-card list and refuses a legacy list with 160 CJK characters per credit", async () => {
    for (const [credit, expected] of [
      ["© Автор", 201],
      ["画".repeat(160), 413],
    ] as const) {
      const { deps, table } = setup();
      const items = Array.from({ length: 2000 }, (_, i) => ({
        title: `Карточка ${i}`,
        imageUrl: null,
        credit,
      }));
      table("publishedLists").set(LIST_ID, { ...LIST, items });
      const rows = [items.map((_, i) => i), []];
      const body = { listId: LIST_ID, rows };
      assert.ok(Buffer.byteLength(JSON.stringify(body)) < 10000);
      const answer = await call(deps, "POST", "/api/rank", body);
      assert.equal(answer.status, expected);
      if (expected === 413) {
        assert.equal((answer.body as { code: string }).code, "TOO_LARGE");
        for (const name of ["rankings", "rankQuota", "rankUsage"])
          assert.equal(table(name).size, 0);
      }
    }
  });

  it("refuses a body over the limit before reading anything", async () => {
    const { deps, table } = setup();
    const answer = await call(deps, "POST", "/api/rank", {
      listId: LIST_ID,
      rows: [[0]],
      pad: "x".repeat(MAX_BODY_BYTES),
    });
    assert.equal(answer.status, 413);
    assert.equal(table("rankUsage").size, 0);
  });

  it("answers 404 for a list that is gone, malformed or under review", async () => {
    const { deps, table } = setup();
    for (const listId of ["missing-list", "../x", 7]) {
      assert.equal(
        (await call(deps, "POST", "/api/rank", { listId, rows: [[0], []] })).status,
        404,
      );
    }
    table("publishedLists").set(LIST_ID, { ...LIST, underReview: true });
    assert.equal(
      (await call(deps, "POST", "/api/rank", { listId: LIST_ID, rows: [[0], []] })).status,
      404,
    );
  });

  it("refuses a Finish placed on another version of the list, and takes one that names none", async () => {
    const { deps, table } = setup(GUEST, ["22222222", "33333333"]);
    table("publishedLists").set(LIST_ID, { ...LIST, updatedAt: { toMillis: () => 5_000 } });
    const stale = await call(deps, "POST", "/api/rank", {
      listId: LIST_ID,
      rows: [[1], [0]],
      version: 4_000,
    });
    assert.equal(stale.status, 409);
    assert.equal((stale.body as { code: string }).code, "LIST_CHANGED");
    assert.equal(table("rankings").size, 0);
    assert.equal(table("rankUsage").size, 0);

    const fresh = { listId: LIST_ID, rows: [[1], [0]], version: 5_000 };
    assert.equal((await call(deps, "POST", "/api/rank", fresh)).status, 201);
    table("rankQuota").clear();
    const unversioned = { listId: LIST_ID, rows: [[1], [0]] };
    assert.equal((await call(deps, "POST", "/api/rank", unversioned)).status, 201);
  });

  it("refuses rows that do not fit the list, and counts nothing for them", async () => {
    const { deps, table } = setup();
    const answer = await call(deps, "POST", "/api/rank", { listId: LIST_ID, rows: [[0, 0], []] });
    assert.equal(answer.status, 400);
    assert.equal(table("rankUsage").size, 0);
  });

  it("asks a second Finish within two seconds to wait, and does not count it", async () => {
    const { deps, table } = setup();
    table("rankQuota").set("guest", { lastWriteAt: Date.now() });
    const answer = await call(deps, "POST", "/api/rank", { listId: LIST_ID, rows: [[0], []] });
    assert.equal(answer.status, 429);
    assert.equal(answer.headers["Retry-After"], "2");
    assert.equal(table("rankUsage").size, 0);
    assert.equal(table("rankings").size, 0);
  });

  it("lets one of several Finishes sent at once through, and asks the rest to wait (QA S32)", async () => {
    const { deps, table } = setup();
    const body = { listId: LIST_ID, rows: [[0], []] };
    const answers = await Promise.all(
      Array.from({ length: 5 }, () => call(deps, "POST", "/api/rank", body)),
    );
    assert.deepEqual(answers.map((answer) => answer.status).sort(), [201, 429, 429, 429, 429]);
    assert.equal(table("rankings").size, 1);
    assert.equal(table("rankUsage").get(dayKey(Date.now()))?.count, 1);
  });

  it("stops guests short of the daily ceiling and keeps the rest of the day for accounts", async () => {
    const today = dayKey(Date.now());
    const body = { listId: LIST_ID, rows: [[0], []] };
    const guest = setup(GUEST);
    guest.table("rankUsage").set(today, { count: GUEST_DAILY_CEILING });
    assert.equal((await call(guest.deps, "POST", "/api/rank", body)).status, 503);
    assert.equal(guest.table("rankUsage").get(today)?.count, GUEST_DAILY_CEILING);
    const person = setup(PERSON);
    person.table("rankUsage").set(today, { count: GUEST_DAILY_CEILING });
    assert.equal((await call(person.deps, "POST", "/api/rank", body)).status, 201);
    assert.equal(person.table("rankUsage").get(today)?.count, GUEST_DAILY_CEILING + 1);
  });

  it("lets one App Check token keep only so many guest rankings, whatever the guest", async () => {
    const { deps, table } = setup(GUEST);
    const body = { listId: LIST_ID, rows: [[0], []] };
    table("rankTokens").set(appCheckKeyOf("replayed"), {
      count: GUEST_RANKINGS_PER_APP_CHECK_TOKEN,
    });
    const refused = await call(deps, "POST", "/api/rank", body, {
      "X-Firebase-AppCheck": "replayed",
    });
    assert.equal(refused.status, 429);
    assert.deepEqual(refused.body, { error: "Too many rankings", code: "TOO_MANY" });
    assert.equal(table("rankings").size, 0);
    assert.equal(table("rankUsage").size, 0);
    // Another browser's token is its own count; the token itself is never stored.
    const fresh = await call(deps, "POST", "/api/rank", body, { "X-Firebase-AppCheck": "fresh" });
    assert.equal(fresh.status, 201);
    assert.equal(table("rankTokens").get(appCheckKeyOf("fresh"))?.count, 1);
    assert.equal(table("rankTokens").has("fresh"), false);
  });

  it("counts one App Check token once, however the end of its signature is written", () => {
    const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const signed = `${Buffer.from('{"alg":"RS256"}').toString("base64url")}.${Buffer.from('{"sub":"site"}').toString("base64url")}`;
    const token = `${signed}.${sign("sha256", Buffer.from(signed), privateKey).toString("base64url")}`;
    const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    // Every way to write it that still carries a good signature.
    const good = [...letters]
      .map((last) => token.slice(0, -1) + last)
      .filter((one) =>
        verify(
          "sha256",
          Buffer.from(signed),
          publicKey,
          Buffer.from(one.split(".")[2]!, "base64url"),
        ),
      );
    assert.equal(good.length, 16);
    assert.equal(new Set(good.map(appCheckKeyOf)).size, 1);
    const other = `${signed.slice(0, -1)}x.${token.split(".")[2]}`;
    assert.notEqual(appCheckKeyOf(other), appCheckKeyOf(token));
  });

  it("takes the page's own App Check token link after link, thirty from guests, and the app's one-use one", async () => {
    const { deps, table } = setup(GUEST);
    let guest = 0;
    const checked: WebDeps = {
      ...deps,
      // The real check, asked of a list of good tokens instead of Google.
      appCheck: (request, response) =>
        requireAppCheck(
          request,
          response,
          async (token) => {
            if (!["the page's", "the app's one-use"].includes(token)) throw new Error("bad");
          },
          { GCLOUD_PROJECT: "somewhere" },
        ),
      user: async () => ({ ...GUEST, uid: `guest-${++guest}` }),
      random: (max) => Math.floor(Math.random() * max),
    };
    const link = (token?: string) =>
      call(
        checked,
        "POST",
        "/api/rank",
        { listId: LIST_ID, rows: [[0], []] },
        token === undefined ? {} : { "X-Firebase-AppCheck": token },
      );
    for (let made = 1; made <= GUEST_RANKINGS_PER_APP_CHECK_TOKEN; made++)
      assert.equal((await link("the page's")).status, 201, `${made}`);
    const over = await link("the page's");
    assert.deepEqual(
      [over.status, over.body],
      [429, { error: "Too many rankings", code: "TOO_MANY" }],
    );
    assert.equal(table("rankings").size, GUEST_RANKINGS_PER_APP_CHECK_TOKEN);
    // The count outlives the token, which works for seven days.
    const kept = table("rankTokens").get(appCheckKeyOf("the page's"))?.expireAt as {
      toMillis(): number;
    };
    assert.ok(kept.toMillis() > Date.now() + 7 * 24 * 60 * 60 * 1000);
    assert.equal((await link("the app's one-use")).status, 201);
    for (const token of [undefined, "forged"]) {
      const refused = await link(token);
      assert.equal(refused.status, 401);
      assert.equal((refused.body as { code: string }).code, "APP_UNVERIFIED");
    }
    assert.equal(table("rankings").size, GUEST_RANKINGS_PER_APP_CHECK_TOKEN + 1);
  });

  it("stops at the daily ceiling and leaves the count where it was", async () => {
    const { deps, table } = setup();
    const today = dayKey(Date.now());
    table("rankUsage").set(today, { count: DAILY_CEILING });
    const answer = await call(deps, "POST", "/api/rank", { listId: LIST_ID, rows: [[0], []] });
    assert.equal(answer.status, 503);
    assert.deepEqual(answer.body, { error: "Daily limit reached", code: "DAILY_CEILING" });
    assert.equal(answer.headers["Retry-After"], "3600");
    assert.deepEqual(table("rankUsage").get(today), { count: DAILY_CEILING });
    assert.equal(table("rankings").size, 0);
  });

  it("draws another code when the first is taken, and gives up after three", async () => {
    const taken = "22222222";
    const { deps, table } = setup(GUEST, [taken, "33333333"]);
    table("rankings").set(taken, ranking("other", true));
    const answer = await call(deps, "POST", "/api/rank", { listId: LIST_ID, rows: [[0], []] });
    assert.equal(answer.status, 201);
    assert.equal((answer.body as { code: string }).code, "33333333");

    const full = setup(GUEST, [taken]);
    full.table("rankings").set(taken, ranking("other", true));
    const refused = await call(full.deps, "POST", "/api/rank", {
      listId: LIST_ID,
      rows: [[0], []],
    });
    assert.equal(refused.status, 503);
    // Nothing was written, so the person is not told to wait either.
    assert.equal(full.table("rankQuota").size, 0);
  });

  it("asks for a token, and a token check that fails answers before anything is read", async () => {
    const { deps, table } = setup(null);
    assert.equal(
      (await call(deps, "POST", "/api/rank", { listId: LIST_ID, rows: [[0], []] })).status,
      401,
    );
    const refuse = async (
      _request: unknown,
      response: { status(n: number): { json(body: unknown): unknown } },
    ) => {
      response.status(401).json({ code: "APP_UNVERIFIED" });
      return false;
    };
    const blocked: WebDeps = { ...deps, appCheck: refuse };
    const answer = await call(blocked, "POST", "/api/rank", { listId: LIST_ID, rows: [[0], []] });
    assert.deepEqual(answer.body, { code: "APP_UNVERIFIED" });
    assert.equal(table("rankUsage").size, 0);
  });
});

describe("GET /api/rank/{code}", () => {
  it("answers the ranking, says whose it is, and is never cached", async () => {
    const { deps, table } = setup(PERSON);
    table("rankings").set("abcdefgh", ranking("person", false));
    const answer = await call(deps, "GET", "/api/rank/abcdefgh");
    assert.equal(answer.status, 200);
    assert.equal(answer.headers["Cache-Control"], "no-store");
    const body = answer.body as Data;
    assert.equal(body.yours, true);
    assert.equal(body.listAvailable, true);
    assert.deepEqual(body.rows, [[0], []]);
    assert.equal(body.createdAt, 500);
  });

  it("tells a ranking kept before the author was stored whose list it is, once read", async () => {
    const { deps, table } = setup(PERSON);
    table("rankings").set("abcdefgh", ranking("person", false));
    await call(deps, "GET", "/api/rank/abcdefgh");
    assert.equal(table("rankings").get("abcdefgh")?.listAuthorUid, "author");

    // An anonymous list names nobody, so nothing is stored for it.
    table("rankings").set("anonymou", {
      ...ranking("person", false),
      snapshot: { ...ranking("person", false).snapshot, authorName: "" },
    });
    await call(deps, "GET", "/api/rank/anonymou");
    assert.equal(table("rankings").get("anonymou")?.listAuthorUid, undefined);
  });

  it("is nobody's for a guest", async () => {
    const { deps, table } = setup(GUEST);
    table("rankings").set("abcdefgh", ranking("guest", true));
    const body = (await call(deps, "GET", "/api/rank/abcdefgh")).body as Data;
    assert.equal(body.listAvailable, true);
    assert.equal(body.yours, false);
  });

  it("hides a ranking of a list under review, even from its keeper, until the list is left up", async () => {
    const { deps, table } = setup(PERSON);
    table("rankings").set("abcdefgh", ranking("person", false));
    table("publishedLists").set(LIST_ID, { ...LIST, underReview: true });
    const hidden = await call(deps, "GET", "/api/rank/abcdefgh");
    assert.equal(hidden.status, 404);
    assert.equal(JSON.stringify(hidden.body).includes("Moonlight"), false);
    // A moderator left it up: the ranking is there again, nothing was lost.
    table("publishedLists").set(LIST_ID, { ...LIST, underReview: false, reviewed: true });
    assert.equal((await call(deps, "GET", "/api/rank/abcdefgh")).status, 200);
  });

  it("hides a ranking of a list a moderator took down, and keeps one whose author unpublished it", async () => {
    const { deps, table } = setup(GUEST);
    table("rankings").set("abcdefgh", ranking("guest", true));
    table("rankings").set("bcdefghj", { ...ranking("guest", true), listId: "list-0002" });
    table("publishedLists").delete(LIST_ID);
    // The proxy deletes a list taken down as it deletes an unpublished one;
    // only its audit log tells them apart.
    table("auditLog").set("line-1", {
      what: "report.takedown",
      target: `publishedLists/${LIST_ID}`,
    });
    table("auditLog").set("line-2", { what: "list.move", target: "publishedLists/list-0002" });
    assert.equal((await call(deps, "GET", "/api/rank/abcdefgh")).status, 404);
    const unpublished = await call(deps, "GET", "/api/rank/bcdefghj");
    assert.equal(unpublished.status, 200);
    assert.equal((unpublished.body as Data).listAvailable, false);
  });

  it("keeps a ranking hidden when its author withdrew the list while reports were hiding it", async () => {
    const { deps, table } = setup(GUEST);
    table("rankings").set("abcdefgh", ranking("guest", true));
    table("publishedLists").set(LIST_ID, { ...LIST, underReview: true });
    assert.equal((await call(deps, "GET", "/api/rank/abcdefgh")).status, 404);
    // The author deletes it before staff decide; the proxy leaves this line.
    table("publishedLists").delete(LIST_ID);
    table("auditLog").set("line-1", {
      who: "author-uid",
      role: "author",
      what: "list.withdrawn_hidden",
      target: `publishedLists/${LIST_ID}`,
      before: { underReview: true },
      after: null,
    });
    const gone = await call(deps, "GET", "/api/rank/abcdefgh");
    assert.equal(gone.status, 404);
    assert.equal(JSON.stringify(gone.body).includes("Moonlight"), false);
  });

  it("names nobody once the list is gone, as when its author erased their account", async () => {
    const { deps, table } = setup(GUEST);
    table("rankings").set("abcdefgh", {
      ...ranking("guest", true),
      snapshot: { ...ranking("guest", true).snapshot, authorPhotoUrl: "https://faces.test/a.jpg" },
    });
    table("publishedLists").delete(LIST_ID);
    const body = (await call(deps, "GET", "/api/rank/abcdefgh")).body as Data;
    const snapshot = body.snapshot as Data;
    assert.equal(body.listAvailable, false);
    assert.equal(snapshot.authorName, "");
    assert.equal(snapshot.authorPhotoUrl, null);
    assert.equal(snapshot.editorial, true);
    // The visitor's own board stays.
    assert.equal(snapshot.title, "Kept");
    assert.deepEqual(body.rows, [[0], []]);
  });

  it("answers 404 for a code that is malformed or unknown", async () => {
    const { deps } = setup();
    assert.equal((await call(deps, "GET", "/api/rank/NOPE")).status, 404);
    assert.equal((await call(deps, "GET", "/api/rank/abcdefgh")).status, 404);
  });
});

describe("PATCH /api/rank/{code} — claim", () => {
  it("hands a guest's ranking to the account that shows its token", async () => {
    const { deps, table } = setup(PERSON);
    table("rankings").set("abcdefgh", ranking("guest", true, "secret"));
    const answer = await call(deps, "PATCH", "/api/rank/abcdefgh", { claimToken: "secret" });
    assert.equal(answer.status, 200);
    assert.equal(table("rankings").get("abcdefgh")?.ownerUid, "person");
    assert.equal(table("rankings").get("abcdefgh")?.ownerAnonymous, false);
  });

  it("refuses a wrong token and one already kept by another account", async () => {
    const { deps, table } = setup(PERSON);
    table("rankings").set("abcdefgh", ranking("guest", true, "secret"));
    assert.equal(
      (await call(deps, "PATCH", "/api/rank/abcdefgh", { claimToken: "wrong" })).status,
      403,
    );
    table("rankings").set("abcdefgh", ranking("someone", false, "secret"));
    const taken = await call(deps, "PATCH", "/api/rank/abcdefgh", { claimToken: "secret" });
    assert.equal(taken.status, 409);
    assert.equal(table("rankings").get("abcdefgh")?.ownerUid, "someone");
  });

  it("needs an account and a token", async () => {
    const guest = setup(GUEST);
    assert.equal(
      (await call(guest.deps, "PATCH", "/api/rank/abcdefgh", { claimToken: "x" })).status,
      401,
    );
    const person = setup(PERSON);
    assert.equal((await call(person.deps, "PATCH", "/api/rank/abcdefgh", {})).status, 400);
  });
});

describe("PUT and DELETE /api/rank/{code} — the owner's own", () => {
  it("lets the owner re-arrange, and refuses rows that do not fit", async () => {
    const { deps, table } = setup(PERSON);
    table("rankings").set("abcdefgh", ranking("person", false));
    assert.equal(
      (await call(deps, "PUT", "/api/rank/abcdefgh", { rows: [[], [0, 2]] })).status,
      200,
    );
    assert.deepEqual(table("rankings").get("abcdefgh")?.rows, [{ items: [] }, { items: [0, 2] }]);
    assert.equal((await call(deps, "PUT", "/api/rank/abcdefgh", { rows: [[9], []] })).status, 400);
  });

  it("takes a reader's tier words with the rows, and keeps the words when none come", async () => {
    const { deps, table } = setup(PERSON);
    table("rankings").set("abcdefgh", ranking("person", false));
    const labels = () =>
      (table("rankings").get("abcdefgh")!.snapshot as { tiers: { label: string }[] }).tiers.map(
        (tier) => tier.label,
      );
    const body = { rows: [[0], []], tierLabels: [null, "Meh"] };
    assert.equal((await call(deps, "PUT", "/api/rank/abcdefgh", body)).status, 200);
    assert.deepEqual(labels(), ["S", "Meh"]);
    // The /r/ page's Edit sends rows alone; the pause between saves is over.
    table("rankQuota").clear();
    assert.equal((await call(deps, "PUT", "/api/rank/abcdefgh", { rows: [[1], []] })).status, 200);
    assert.deepEqual(labels(), ["S", "Meh"]);
  });

  it("lets one of several changes sent at once through, and asks the rest to wait (QA S32)", async () => {
    const { deps, table } = setup(PERSON);
    table("rankings").set("abcdefgh", ranking("person", false));
    const answers = await Promise.all(
      Array.from({ length: 5 }, (_, n) =>
        call(deps, "PUT", "/api/rank/abcdefgh", { rows: [[n % 3], []] }),
      ),
    );
    assert.deepEqual(answers.map((answer) => answer.status).sort(), [200, 429, 429, 429, 429]);
    const busy = answers.find((answer) => answer.status === 429)!;
    assert.deepEqual(busy.body, { error: "One at a time", code: "BUSY" });
    assert.equal(busy.headers["Retry-After"], "2");
    assert.equal(typeof table("rankQuota").get("person")?.lastWriteAt, "number");
  });

  it("lets a banned owner neither re-arrange nor re-word it, but still delete it", async () => {
    const { deps, table } = setup(PERSON);
    table("rankings").set("abcdefgh", ranking("person", false));
    const until = Date.now() + 60_000;
    table("bans").set("person", { until, bannedAt: Date.now(), reason: null });
    const put = await call(deps, "PUT", "/api/rank/abcdefgh", { rows: [[], [0, 2]] });
    assert.equal(put.status, 403);
    assert.deepEqual(put.body, { error: "You cannot rank at the moment", code: "BANNED", until });
    assert.deepEqual(table("rankings").get("abcdefgh")?.rows, ranking("person", false).rows);
    assert.equal((await call(deps, "DELETE", "/api/rank/abcdefgh")).status, 204);
  });

  it("lets nobody else re-arrange or delete it", async () => {
    const { deps, table } = setup(PERSON);
    table("rankings").set("abcdefgh", ranking("someone", false));
    assert.equal((await call(deps, "PUT", "/api/rank/abcdefgh", { rows: [[0], []] })).status, 403);
    assert.equal((await call(deps, "DELETE", "/api/rank/abcdefgh")).status, 403);
    assert.ok(table("rankings").has("abcdefgh"));
  });

  it("lets the guest who made a ranking re-arrange it, and no other guest or account", async () => {
    const { deps, table } = setup(GUEST);
    table("rankings").set("abcdefgh", ranking("guest", true));
    assert.equal((await call(deps, "PUT", "/api/rank/abcdefgh", { rows: [[2], []] })).status, 200);
    assert.deepEqual(table("rankings").get("abcdefgh")?.rows, [{ items: [2] }, { items: [] }]);
    // Another guest's, one an account claimed, or one released: not this guest's to change.
    table("rankings").set("bbbbbbbb", ranking("someone", true));
    table("rankings").set("cccccccc", ranking("guest", false));
    table("rankings").set("dddddddd", ranking(null, true));
    for (const code of ["bbbbbbbb", "cccccccc", "dddddddd"]) {
      assert.equal((await call(deps, "PUT", `/api/rank/${code}`, { rows: [[0], []] })).status, 403);
    }
    // An account does not change a guest's ranking under the same uid until it claims it.
    const signedIn = setup({ uid: "guest", isAnonymous: false, banKeys: [] });
    signedIn.table("rankings").set("abcdefgh", ranking("guest", true));
    const put = await call(signedIn.deps, "PUT", "/api/rank/abcdefgh", { rows: [[0], []] });
    assert.equal(put.status, 403);
  });

  it("turns the owner's link off for good, with its share pictures, and says so", async () => {
    const { deps, table, forgotten } = setup(PERSON);
    table("rankings").set("abcdefgh", ranking("person", false));
    assert.equal((await call(deps, "DELETE", "/api/rank/abcdefgh")).status, 204);
    assert.deepEqual(Object.keys(table("rankings").get("abcdefgh")!), ["listId", "turnedOffAt"]);
    assert.deepEqual(forgotten, ["abcdefgh"]);
    const off = await call(deps, "GET", "/api/rank/abcdefgh");
    assert.equal(off.status, 410);
    assert.deepEqual(off.body, {
      error: "This link is turned off",
      code: "LINK_OFF",
      listId: LIST_ID,
    });
    for (const method of ["PUT", "PATCH", "DELETE"]) {
      const answer = await call(deps, method, "/api/rank/abcdefgh", {
        claimToken: "token",
        rows: [[0], []],
      });
      assert.equal(answer.status, 410, method);
    }
    const mine = (await call(deps, "GET", "/api/me/rankings")).body as { rankings: unknown[] };
    assert.deepEqual(mine.rankings, []);
    // The way to the list goes with the list.
    table("publishedLists").delete(LIST_ID);
    const gone = (await call(deps, "GET", "/api/rank/abcdefgh")).body as Data;
    assert.equal("listId" in gone, false);
  });
});

describe("/api/rank — the board as the person has it", () => {
  const own = { revision: 3, keys: ["tmdb:603", "wikidata:Q42"] };
  const cards = (extra: Data = {}): Data => ({
    uid: "person",
    listId: LIST_ID,
    folder: "shared-1",
    revision: 3,
    updatedAt: { toMillis: () => 70 },
    addedCards: [
      { key: "tmdb:603", title: "Aftersun", imageUrl: "https://pics.test/a.webp" },
      { key: "wikidata:Q42", title: "Past Lives", imageUrl: null },
    ],
    ...extra,
  });
  const CARDS_ID = `${LIST_ID}_person`;
  const TIERS = [
    { label: "Again", caption: "any day", colorLight: "#112233", colorDark: "#445566" },
    { label: "Fine", caption: "", colorLight: "#112233", colorDark: "#445566" },
    { label: "No", colorLight: "#112233", colorDark: "#445566" },
  ];
  const next = (table: (name: string) => Map<string, Data>) => table("rankQuota").clear();
  const made = async (deps: WebDeps, body: Data) => {
    const answer = await call(deps, "POST", "/api/rank", { listId: LIST_ID, ...body });
    assert.equal(answer.status, 201, JSON.stringify(answer.body));
    return (answer.body as { code: string }).code;
  };
  const read = async (deps: WebDeps, code: string) =>
    (await call(deps, "GET", `/api/rank/${code}`)).body as {
      snapshot: { tiers: Data[]; items: Data[] };
      rows: number[][];
      poolOrder?: number[];
      ownCards?: number;
    };

  it("answers a plain ranking: without what was taken away, one's own cards last", async () => {
    const { deps, table } = setup(PERSON);
    table("sharedCards").set(CARDS_ID, cards());
    // Of the list's 0–2, card 0 is taken away; 3 and 4 are one's own.
    const code = await made(deps, {
      rows: [[4], [2]],
      poolOrder: [3, 1],
      removed: [0],
      ownCards: own,
    });
    assert.deepEqual(table("rankings").get(code)?.sharedCards, { id: CARDS_ID, ...own });
    const shown = await read(deps, code);
    assert.deepEqual(
      shown.snapshot.items.map((item) => item.title),
      ["Moonlight", "Lady Bird", "Aftersun", "Past Lives"],
    );
    assert.deepEqual(shown.rows, [[3], [1]]);
    assert.deepEqual(shown.poolOrder, [2, 0]);
    assert.equal(shown.ownCards, 2);
    // The document's name holds the person's uid.
    assert.equal(JSON.stringify(shown).includes("person"), false);
    const mine = (await call(deps, "GET", "/api/me/rankings")).body as { rankings: Data[] };
    assert.equal(mine.rankings[0]?.itemCount, 4);
  });

  it("takes the keys cards really have, from a new link to the answer that names them", async () => {
    const { deps, table } = setup(PERSON);
    const keys = [
      "tmdb:603",
      "web:1f2e",
      "igdb:119133",
      "wikidata:Q42",
      "steam:620",
      "anilist:21",
      "anilist:c40",
      "openlibrary:OL45883W",
      "inaturalist:41944",
      "0b6f2f0c-5a53-4d0e-9d1c-0c9a8a2f7f11",
      "card17",
      "x".repeat(100),
    ];
    table("sharedCards").set(
      CARDS_ID,
      cards({ addedCards: keys.map((key) => ({ key, title: `Card ${key}`, imageUrl: null })) }),
    );
    const mine = { revision: 3, keys };
    const placed = keys.map((_, k) => 3 + k);
    const titles = keys.map((key) => `Card ${key}`);
    const code = await made(deps, { rows: [placed, []], ownCards: mine });
    const shown = await read(deps, code);
    assert.deepEqual(
      shown.snapshot.items.slice(3).map((item) => item.title),
      titles,
    );
    const put = (body: Data) => {
      next(table);
      return call(deps, "PUT", `/api/rank/${code}`, { version: 0, ...body });
    };
    assert.equal((await put({ rows: [[], placed], ownCards: mine })).status, 200);
    assert.deepEqual((await read(deps, code)).rows, [[], placed]);
    const other = await put({ rows: [[0], []], knownRevision: null });
    assert.equal(other.status, 409);
    assert.deepEqual((other.body as Data).ownCards, mine);
  });

  it("leaves out at once a card that went, and all of them when the set is not the owner's", async () => {
    const { deps, table } = setup(PERSON);
    table("sharedCards").set(CARDS_ID, cards());
    const code = await made(deps, { rows: [[3, 0], [4]], poolOrder: [1, 2], ownCards: own });
    table("sharedCards").set(
      CARDS_ID,
      cards({ addedCards: [{ key: "wikidata:Q42", title: "B" }] }),
    );
    assert.deepEqual((await read(deps, code)).rows, [[0], [3]]);
    for (const instead of [cards({ uid: "someone" }), undefined]) {
      if (instead === undefined) table("sharedCards").delete(CARDS_ID);
      else table("sharedCards").set(CARDS_ID, instead);
      const shown = await read(deps, code);
      assert.equal(shown.snapshot.items.length, 3);
      assert.deepEqual(shown.rows, [[0], []]);
    }
  });

  it("keeps tiers of one's own, and not the author's placing under them", async () => {
    const { deps, table } = setup(GUEST);
    table("publishedLists").set(LIST_ID, {
      ...LIST,
      items: [{ title: "Ex Machina", tierIndex: 1 }, { title: "Moonlight" }],
    });
    const code = await made(deps, { rows: [[], [0], [1]], tiers: TIERS });
    const { snapshot } = await read(deps, code);
    assert.deepEqual(
      snapshot.tiers.map((tier) => [tier.label, tier.caption]),
      [
        ["Again", "any day"],
        ["Fine", null],
        ["No", null],
      ],
    );
    assert.deepEqual(
      snapshot.items.map((item) => item.tierIndex),
      [null, null],
    );
  });

  it("refuses what does not add up, and writes nothing", async () => {
    const { deps, table } = setup(PERSON);
    table("sharedCards").set(CARDS_ID, cards());
    const tier = TIERS[0]!;
    const bodies: [string, Data][] = [
      ["rows for another number of tiers", { rows: [[0]] }],
      ["rows that are not arrays", { rows: [0, 1] }],
      ["a card outside the list", { rows: [[3], []] }],
      ["a negative card", { rows: [[-1], []] }],
      ["a fractional card", { rows: [[0.5], []] }],
      ["a card placed twice", { rows: [[0], [0]] }],
      ["nothing placed", { rows: [[], []] }],
      ["a card placed and taken away", { rows: [[0], []], removed: [0] }],
      ["one's own card taken away", { rows: [[0], []], removed: [3], ownCards: own }],
      ["a pool that misses a card", { rows: [[0], []], poolOrder: [1], removed: [] }],
      ["a key twice", { rows: [[0], []], ownCards: { revision: 3, keys: ["a", "a"] } }],
      ...["", " a", "a ", "x".repeat(101), "a\nb", "a\u0000b", "a\u2028b", "a\ud800b", 7].map(
        (key): [string, Data] => [
          `the key ${JSON.stringify(key)}`,
          { rows: [[0], []], ownCards: { revision: 3, keys: [key] } },
        ],
      ),
      ["no tiers", { rows: [], tiers: [] }],
      ["a tier without a word", { rows: [[0]], tiers: [{ ...tier, label: " " }] }],
      ["too long a word", { rows: [[0]], tiers: [{ ...tier, label: "x".repeat(81) }] }],
      ["too long a caption", { rows: [[0]], tiers: [{ ...tier, caption: "x".repeat(61) }] }],
      ["a colour that is not one", { rows: [[0]], tiers: [{ ...tier, colorDark: "red" }] }],
      ["21 tiers", { rows: [[0], ...Array(20).fill([])], tiers: Array(21).fill(tier) }],
    ];
    for (const [name, body] of bodies) {
      const answer = await call(deps, "POST", "/api/rank", { listId: LIST_ID, ...body });
      assert.equal(answer.status, 400, name);
      assert.equal((answer.body as Data).code, "INVALID", name);
    }
    assert.equal(table("rankings").size, 0);
    assert.equal(table("rankUsage").size, 0);
  });

  it("asks for the cards again when they are not as they were kept, before counting the day", async () => {
    const { deps, table } = setup(PERSON);
    const body = { listId: LIST_ID, rows: [[3], []], ownCards: own };
    for (const kept of [undefined, cards({ revision: 4 }), cards({ uid: "someone" })]) {
      if (kept !== undefined) table("sharedCards").set(CARDS_ID, kept);
      const answer = await call(deps, "POST", "/api/rank", body);
      assert.equal(answer.status, 409);
      assert.equal((answer.body as Data).code, "OWN_CARDS_GONE");
    }
    assert.equal(table("rankUsage").size, 0);
    const guest = await call(setup(GUEST).deps, "POST", "/api/rank", body);
    assert.equal(guest.status, 403);
    assert.equal((guest.body as Data).code, "NOT_SIGNED_IN");
  });

  it("changes the whole arrangement under the same link, against the list as it is now", async () => {
    const { deps, table } = setup(PERSON);
    table("sharedCards").set(CARDS_ID, cards());
    const code = await made(deps, { rows: [[0], []], removed: [1], tiers: undefined });
    table("publishedLists").set(LIST_ID, {
      ...LIST,
      items: [...(LIST.items as Data[]), { title: "Minari" }],
      updatedAt: { toMillis: () => 9 },
    });
    next(table);
    const put = (body: Data) => call(deps, "PUT", `/api/rank/${code}`, body);
    const stale = await put({ version: 8, rows: [[0], []] });
    assert.equal(stale.status, 409);
    assert.equal((stale.body as Data).code, "LIST_CHANGED");
    const whole = { version: 9, rows: [[4], [3], []], tiers: TIERS, ownCards: own };
    assert.equal((await put(whole)).status, 200);
    const shown = await read(deps, code);
    assert.equal(shown.snapshot.items.length, 6);
    assert.deepEqual(shown.rows, [[4], [3], []]);
    assert.equal(table("rankings").get(code)?.removed, undefined);
    table("publishedLists").delete(LIST_ID);
    next(table);
    assert.equal(((await put(whole)).body as Data).code, "LIST_GONE");
  });

  it("tells a device that did not press Share which own cards the link has, and changes nothing", async () => {
    const { deps, table } = setup(PERSON);
    table("sharedCards").set(CARDS_ID, cards());
    // Pressed on one device with cards of one's own; the other knows of an older set, or of none.
    const code = await made(deps, { rows: [[3], [0]], ownCards: own });
    const put = (body: Data) => {
      next(table);
      return call(deps, "PUT", `/api/rank/${code}`, { version: 0, ...body });
    };
    const before = table("rankings").get(code);
    for (const body of [
      { rows: [[0], []], knownRevision: null },
      { rows: [[0], []], knownRevision: 2 },
      { rows: [[3], []], knownRevision: 2, ownCards: { ...own, revision: 2 } },
    ]) {
      const answer = await put(body);
      assert.equal(answer.status, 409);
      assert.equal((answer.body as Data).code, "OWN_CARDS_GONE");
      assert.deepEqual((answer.body as Data).ownCards, own);
      assert.deepEqual(table("rankings").get(code), before);
      assert.ok(table("sharedCards").has(CARDS_ID));
    }
    assert.equal((await put({ rows: [[0], []], knownRevision: "3" })).status, 400);

    // By the set it was told of, the cards stay in the link; with none in common they go.
    const again = {
      rows: [[0], [3]],
      knownRevision: 3,
      ownCards: { revision: 3, keys: ["tmdb:603"] },
    };
    assert.equal((await put(again)).status, 200);
    assert.deepEqual((await read(deps, code)).rows, [[0], [3]]);
    assert.equal((await put({ rows: [[0], []], knownRevision: 3 })).status, 200);
    assert.equal(table("sharedCards").has(CARDS_ID), false);
    assert.equal((await put({ rows: [[1], []], knownRevision: null })).status, 200);
  });

  it("goes on without own cards taken down, and lets a press take the place of any set", async () => {
    const { deps, table } = setup(PERSON);
    table("sharedCards").set(CARDS_ID, cards());
    const code = await made(deps, { rows: [[3], [0]], ownCards: own });
    const put = (body: Data) => {
      next(table);
      return call(deps, "PUT", `/api/rank/${code}`, { version: 0, ...body });
    };
    // Kept anew for a press that is under way: either revision is one the client may know.
    table("sharedCards").set(CARDS_ID, cards({ revision: 4 }));
    assert.equal((await put({ rows: [[0], []], knownRevision: 2 })).status, 409);
    const newer = { rows: [[3], []], knownRevision: 4, ownCards: { ...own, revision: 4 } };
    assert.equal((await put(newer)).status, 200);

    table("sharedCards").delete(CARDS_ID);
    const gone = await put(newer);
    assert.equal(gone.status, 409);
    assert.equal((gone.body as Data).ownCards, undefined);
    assert.equal((await put({ rows: [[0], []], knownRevision: null })).status, 200);

    table("sharedCards").set(CARDS_ID, cards({ revision: 5 }));
    const press = { rows: [[3], []], ownCards: { ...own, revision: 5 } };
    assert.equal((await put(press)).status, 200);
    assert.equal((await put({ rows: [[0], []] })).status, 200);
    assert.equal(table("sharedCards").has(CARDS_ID), false);
  });

  it("takes an edit from the link's own page in the numbers that page shows", async () => {
    const { deps, table } = setup(PERSON);
    table("sharedCards").set(CARDS_ID, cards());
    const code = await made(deps, {
      rows: [[4], [2]],
      poolOrder: [3, 1],
      removed: [0],
      ownCards: own,
    });
    next(table);
    const edit = { rows: [[0], [3]], poolOrder: [2, 1] };
    assert.equal((await call(deps, "PUT", `/api/rank/${code}`, edit)).status, 200);
    assert.deepEqual(table("rankings").get(code)?.rows, [{ items: [1] }, { items: [4] }]);
    const shown = await read(deps, code);
    assert.deepEqual(shown.rows, edit.rows);
    assert.deepEqual(shown.poolOrder, edit.poolOrder);
  });

  it("takes one's own cards away with the last link that shows them", async () => {
    const { deps, table } = setup(PERSON, ["aaaaaaaa", "bbbbbbbb"]);
    table("sharedCards").set(CARDS_ID, cards());
    const body = { rows: [[3], []], ownCards: own };
    const first = await made(deps, body);
    next(table);
    const second = await made(deps, body);
    assert.notEqual(first, second);
    assert.equal((await call(deps, "DELETE", `/api/rank/${first}`)).status, 204);
    assert.ok(table("sharedCards").has(CARDS_ID));
    next(table);
    // Kept again without cards of one's own: the last link lets them go too.
    const put = await call(deps, "PUT", `/api/rank/${second}`, { version: 0, rows: [[0], []] });
    assert.equal(put.status, 200);
    assert.equal(table("sharedCards").has(CARDS_ID), false);
    assert.equal(table("rankings").get(second)?.sharedCards, undefined);
  });

  it("leaves a newer set, being kept for another link, where it is", async () => {
    const { deps, table } = setup(PERSON);
    table("sharedCards").set(CARDS_ID, cards());
    const code = await made(deps, { rows: [[3], []], ownCards: own });
    table("sharedCards").set(CARDS_ID, cards({ revision: 4 }));
    assert.equal((await call(deps, "DELETE", `/api/rank/${code}`)).status, 204);
    assert.ok(table("sharedCards").has(CARDS_ID));
  });

  it("lets a guest turn off their link, by who they are or by its token, until it is claimed", async () => {
    const { deps, table } = setup(GUEST);
    table("rankings").set("aaaaaaaa", ranking("guest", true));
    table("rankings").set("bbbbbbbb", ranking("before", true));
    table("rankings").set("cccccccc", ranking("someone", false));
    const off = async (code: string, body?: Data) =>
      (await call(deps, "DELETE", `/api/rank/${code}`, body)).status;
    assert.equal(await off("aaaaaaaa"), 204);
    assert.equal(await off("bbbbbbbb"), 403);
    assert.equal(await off("bbbbbbbb", { claimToken: "token" }), 204);
    assert.equal(await off("cccccccc", { claimToken: "token" }), 403);
  });
});

describe("GET /api/me/rankings", () => {
  it("lists only the person's own rankings, newest first", async () => {
    const { deps, table } = setup(PERSON);
    table("rankings").set("aaaaaaaa", {
      ...ranking("person", false),
      createdAt: { toMillis: () => 1 },
    });
    table("rankings").set("bbbbbbbb", {
      ...ranking("person", false),
      createdAt: { toMillis: () => 2 },
    });
    table("rankings").set("cccccccc", ranking("someone", false));
    const answer = await call(deps, "GET", "/api/me/rankings");
    const body = answer.body as { rankings: { code: string }[]; more: boolean };
    assert.deepEqual(
      body.rankings.map((r) => r.code),
      ["bbbbbbbb", "aaaaaaaa"],
    );
    assert.equal(body.more, false);
    assert.equal(answer.headers["Cache-Control"], "no-store");
  });

  it("names nobody for a list that went anonymous or is gone, as the ranking's page does", async () => {
    const { deps, table } = setup(PERSON);
    const named = {
      ...ranking("person", false),
      snapshot: {
        ...ranking("person", false).snapshot,
        authorPhotoUrl: "https://faces.test/a.jpg",
      },
    };
    table("rankings").set("aaaaaaaa", named);
    table("rankings").set("bbbbbbbb", { ...named, listId: "list-0002" });
    table("publishedLists").set(LIST_ID, { ...LIST, anonymous: true });
    const answer = await call(deps, "GET", "/api/me/rankings");
    const rows = (answer.body as { rankings: Data[] }).rankings;
    assert.equal(rows.length, 2);
    for (const row of rows) {
      assert.equal(row.authorName, "", String(row.code));
      assert.equal(row.authorPhotoUrl, null, String(row.code));
    }
    const read = (await call(deps, "GET", "/api/rank/aaaaaaaa")).body as { snapshot: Data };
    assert.equal(read.snapshot.authorName, "");
    // A list that still names its author keeps the name on the card.
    table("publishedLists").set(LIST_ID, LIST);
    const again = (await call(deps, "GET", "/api/me/rankings")).body as { rankings: Data[] };
    assert.equal(again.rankings.find((row) => row.code === "aaaaaaaa")?.authorName, "danylo");
  });

  it("keeps the newest 200 of more, though the newest come last by code", async () => {
    const { deps, table } = setup(PERSON);
    for (let at = 1; at <= 201; at++) {
      table("rankings").set(`r${String(at).padStart(7, "0")}`, {
        ...ranking("person", false),
        createdAt: { toMillis: () => at },
      });
    }
    const answer = await call(deps, "GET", "/api/me/rankings");
    const body = answer.body as { rankings: { code: string }[]; more: boolean };
    assert.equal(body.rankings.length, 200);
    assert.equal(body.rankings[0]?.code, "r0000201");
    assert.equal(body.rankings.at(-1)?.code, "r0000002");
    assert.equal(body.more, true);
  });
});

describe("the router", () => {
  it("lets no cache keep an answer of the API, a 404 or an error included", async () => {
    const { deps } = setup(PERSON);
    for (const [method, path] of [
      ["GET", "/api/nope"],
      ["GET", "/api/rank/a/b/c"],
      ["GET", "/api/rank/zzzzzzzz"],
      ["POST", "/api/me/rankings"],
      ["GET", "/api/me/rankings"],
    ] as const) {
      const answer = await call(deps, method, path);
      assert.equal(
        answer.headers["Cache-Control"],
        "no-store",
        `${method} ${path} ${answer.status}`,
      );
    }
    const broken: WebDeps = {
      ...deps,
      db: () => {
        throw new Error("database away");
      },
    };
    const errored = console.error;
    console.error = () => undefined;
    try {
      const failed = await call(broken, "GET", "/api/me/rankings");
      assert.equal(failed.status, 503);
      assert.equal(failed.headers["Cache-Control"], "no-store");
    } finally {
      console.error = errored;
    }
  });

  it("answers unknown addresses and methods plainly", async () => {
    const { deps } = setup(PERSON);
    assert.equal((await call(deps, "GET", "/api/nope")).status, 404);
    assert.equal((await call(deps, "GET", "/api/rank/a/b/c")).status, 404);
    assert.equal((await call(deps, "POST", "/api/me/rankings")).status, 405);
    assert.equal((await call(deps, "DELETE", "/api/rank")).status, 405);
  });

  it("sends /img/… to the pictures, with HEAD as well as GET, and nothing else there", async () => {
    const { deps } = setup(PERSON);
    const asked: string[] = [];
    const withPictures: WebDeps = {
      ...deps,
      pictures: {
        read: async (path) => {
          asked.push(path);
          return Buffer.from("picture");
        },
        shrink: async (bytes) => bytes,
      },
    };
    const get = await call(withPictures, "GET", "/img/480/sections/anime/p-1");
    assert.equal(get.status, 200);
    assert.equal(get.headers["Content-Type"], "image/webp");
    assert.equal((await call(withPictures, "HEAD", "/img/1600/topics/t1/p-2")).status, 200);
    assert.deepEqual(asked, ["sections/anime/p-1", "topics/t1/p-2"]);
    assert.equal((await call(withPictures, "POST", "/img/480/sections/anime/p-1")).status, 404);
  });

  it("draws a published list's collage as one WebP at /img/collage/{id}.webp, HEAD too", async () => {
    const { default: sharp } = await import("sharp");
    const { deps, table } = setup(null);
    const red = await sharp({
      create: { width: 60, height: 90, channels: 3, background: { r: 255, g: 0, b: 0 } },
    })
      .png()
      .toBuffer();
    const asked: string[] = [];
    const withCollage: WebDeps = {
      ...deps,
      collage: {
        load: async (url) => {
          asked.push(url);
          return url.endsWith("broken.jpg") ? null : red;
        },
      },
    };
    const previews = [1, 2, 3].map((n) => `https://image.tmdb.org/t/p/w500/${n}.jpg`);
    table("publishedLists").set(LIST_ID, { ...LIST, coverImageUrl: null, previewImages: previews });

    const get = await call(withCollage, "GET", `/img/collage/${LIST_ID}.webp`);
    assert.equal(get.status, 200);
    assert.equal(get.headers["Content-Type"], "image/webp");
    assert.equal(get.headers["Cache-Control"], "public, max-age=31536000, s-maxage=60, immutable");
    const meta = await sharp(get.body as Buffer).metadata();
    assert.deepEqual([meta.format, meta.width, meta.height], ["webp", 480, 300]);
    assert.deepEqual(asked, previews);

    const head = await call(withCollage, "HEAD", `/img/collage/${LIST_ID}.webp`);
    assert.equal(head.status, 200);
    assert.equal(head.body, undefined);
    assert.equal(head.headers["Content-Type"], "image/webp");
    assert.equal(head.headers["Content-Length"], String((get.body as Buffer).length));

    // A picture that does not load is left out; one that loads is not enough.
    table("publishedLists").set(LIST_ID, {
      ...LIST,
      previewImages: [previews[0], "https://x.example/broken.jpg", previews[1]],
    });
    assert.equal((await call(withCollage, "GET", `/img/collage/${LIST_ID}.webp`)).status, 200);
    table("publishedLists").set(LIST_ID, {
      ...LIST,
      previewImages: [previews[0], "https://x.example/broken.jpg"],
    });
    const short = await call(withCollage, "GET", `/img/collage/${LIST_ID}.webp`);
    assert.equal(short.status, 404);
    assert.equal(short.headers["Cache-Control"], "no-store");
  });

  it("keeps a drawn collage and sends it again without drawing, but not one missing a picture", async () => {
    const { default: sharp } = await import("sharp");
    const { deps, table } = setup(null);
    const red = await sharp({
      create: { width: 60, height: 90, channels: 3, background: { r: 255, g: 0, b: 0 } },
    })
      .png()
      .toBuffer();
    let loads = 0;
    const kept = new Map<string, Buffer>();
    const withCollage: WebDeps = {
      ...deps,
      collage: {
        load: async (url) => {
          loads++;
          return url.endsWith("broken.jpg") ? null : red;
        },
        shelf: {
          read: async (path) => kept.get(path) ?? null,
          keep: async (path, folder, webp, otherScale) => {
            kept.set(path, webp);
            for (const name of [...kept.keys()]) {
              if (name.startsWith(folder) && name !== path && name !== otherScale)
                kept.delete(name);
            }
          },
        },
      },
    };
    const previews = [1, 2, 3].map((n) => `https://image.tmdb.org/t/p/w500/${n}.jpg`);
    table("publishedLists").set(LIST_ID, { ...LIST, coverImageUrl: null, previewImages: previews });
    const first = await call(withCollage, "GET", `/img/collage/${LIST_ID}.webp`);
    assert.equal(first.status, 200);
    assert.equal(loads, 3);
    assert.deepEqual(
      [...kept.keys()].map((path) => path.startsWith(`share/c/${LIST_ID}/`)),
      [true],
    );
    const again = await call(withCollage, "GET", `/img/collage/${LIST_ID}.webp`);
    assert.equal(again.status, 200);
    assert.equal(loads, 3);
    assert.deepEqual(again.body, first.body);
    assert.equal(
      again.headers["Cache-Control"],
      "public, max-age=31536000, s-maxage=60, immutable",
    );

    const url = `/img/collage/${LIST_ID}.webp`;
    await call(withCollage, "GET", url, undefined, {}, { s: "2" });
    assert.equal(loads, 6);
    await call(withCollage, "GET", url);
    assert.equal(loads, 6);
    assert.equal(kept.size, 2);
    const outdated = await call(withCollage, "GET", url, undefined, {}, { v: "0".repeat(32) });
    assert.equal(outdated.status, 200);
    assert.equal(outdated.headers["Cache-Control"], "no-store");
    assert.equal(
      (await call(withCollage, "GET", url, undefined, {}, { v: "1700000000000" })).status,
      200,
    );

    // Other pictures: drawn again and kept in place of the old ones.
    table("publishedLists").set(LIST_ID, { ...LIST, previewImages: previews.slice(0, 2) });
    assert.equal((await call(withCollage, "GET", `/img/collage/${LIST_ID}.webp`)).status, 200);
    assert.equal(loads, 8);
    assert.equal(kept.size, 1);

    // A picture that would not load: sent without it, not kept, tried again next time.
    table("publishedLists").set(LIST_ID, {
      ...LIST,
      previewImages: [...previews, "https://x.example/broken.jpg"],
    });
    const before = [...kept.keys()];
    const partial = await call(withCollage, "GET", url);
    assert.equal(partial.status, 200);
    assert.equal(partial.headers["Cache-Control"], "no-store");
    assert.deepEqual([...kept.keys()], before);

    // Taken for review: the kept one is not sent.
    table("publishedLists").set(LIST_ID, { ...LIST, previewImages: previews, underReview: true });
    assert.equal((await call(withCollage, "GET", `/img/collage/${LIST_ID}.webp`)).status, 404);
  });

  it("reads new pixels at the same URL once when the stored byte hash changes, in both sizes", async () => {
    const { default: sharp } = await import("sharp");
    const { deps, table } = setup(null);
    const a = "https://example.test/a.jpg",
      b = "https://example.test/b.jpg";
    const solid = (background: string) =>
      sharp({ create: { width: 16, height: 16, channels: 3, background } })
        .png()
        .toBuffer();
    const red = await solid("red"),
      green = await solid("lime");
    let first = red,
      loads = 0;
    const files = new Map<string, Buffer>();
    const server: WebDeps = {
      ...deps,
      collage: {
        load: async (url) => {
          loads++;
          return url === a ? first : red;
        },
        shelf: {
          read: async (path) => files.get(path) ?? null,
          keep: async (path, _folder, webp, otherScale) => {
            files.set(path, webp);
            for (const k of files.keys()) if (k !== path && k !== otherScale) files.delete(k);
          },
        },
      },
    };
    const doc = { ...LIST, coverImageUrl: null, previewImages: [a, b], collageVersion: 1 };
    table("publishedLists").set(LIST_ID, doc);
    const get = async (s: string) => {
      const response = await call(
        server,
        "GET",
        `/img/collage/${LIST_ID}.webp`,
        undefined,
        {},
        { s },
      );
      assert.equal(response.status, 200);
      return response.body as Buffer;
    };
    const old = [await get("1"), await get("2")];
    first = green;
    table("publishedLists").set(LIST_ID, { ...doc, collageBytes: { [a]: "a".repeat(64) } });
    for (const [i, s] of ["1", "2"].entries()) {
      const next = await get(s);
      assert.notDeepEqual(next, old[i]);
      const rgb = await sharp(next)
        .extract({ left: 8, top: 8, width: 1, height: 1 })
        .removeAlpha()
        .raw()
        .toBuffer();
      assert.ok(rgb[1]! > rgb[0]! + 100);
      assert.deepEqual(await get(s), next);
    }
    assert.equal(loads, 8);
  });

  it("lets the CDN keep a collage a week while a deletion purges it, a minute otherwise", async () => {
    const { default: sharp } = await import("sharp");
    const { deps, table } = setup(null);
    const red = await sharp({
      create: { width: 60, height: 90, channels: 3, background: { r: 255, g: 0, b: 0 } },
    })
      .png()
      .toBuffer();
    const previews = [1, 2, 3].map((n) => `https://image.tmdb.org/t/p/w500/${n}.jpg`);
    table("publishedLists").set(LIST_ID, { ...LIST, coverImageUrl: null, previewImages: previews });
    const drawing: WebDeps = { ...deps, collage: { load: async () => red } };
    const purged = await call(
      { ...drawing, publishedKept: async () => true },
      "GET",
      `/img/collage/${LIST_ID}.webp`,
    );
    assert.equal(purged.status, 200);
    assert.equal(
      purged.headers["Cache-Control"],
      "public, max-age=31536000, s-maxage=604800, immutable",
    );
    const unpurged = await call(
      { ...drawing, publishedKept: async () => false },
      "GET",
      `/img/collage/${LIST_ID}.webp`,
    );
    assert.equal(
      unpurged.headers["Cache-Control"],
      "public, max-age=31536000, s-maxage=60, immutable",
    );
  });

  it("draws no collage for a list missing, under review, with a cover or with one preview", async () => {
    const { deps, table } = setup(null);
    let loads = 0;
    const withCollage: WebDeps = {
      ...deps,
      collage: {
        load: async () => {
          loads++;
          return null;
        },
      },
    };
    const previews = [
      "https://image.tmdb.org/t/p/w500/1.jpg",
      "https://image.tmdb.org/t/p/w500/2.jpg",
    ];
    const nothing = async (path: string) => {
      const answer = await call(withCollage, "GET", path);
      assert.equal(answer.status, 404, path);
      assert.equal(answer.headers["Cache-Control"], "no-store", path);
    };
    await nothing("/img/collage/missing-list.webp");
    await nothing("/img/collage/bad.webp");
    await nothing(`/img/collage/${LIST_ID}.png`);
    table("publishedLists").set(LIST_ID, { ...LIST, previewImages: previews, underReview: true });
    await nothing(`/img/collage/${LIST_ID}.webp`);
    table("publishedLists").set(LIST_ID, {
      ...LIST,
      previewImages: previews,
      coverImageUrl: "https://image.tmdb.org/t/p/w500/cover.jpg",
    });
    await nothing(`/img/collage/${LIST_ID}.webp`);
    table("publishedLists").set(LIST_ID, { ...LIST, previewImages: previews.slice(0, 1) });
    await nothing(`/img/collage/${LIST_ID}.webp`);
    assert.equal(loads, 0);
    // Only GET and HEAD.
    table("publishedLists").set(LIST_ID, { ...LIST, previewImages: previews });
    assert.equal((await call(withCollage, "POST", `/img/collage/${LIST_ID}.webp`)).status, 404);
    assert.equal(loads, 0);
  });

  it("deletes the ranking even when its pictures cannot be taken off the shelf", async () => {
    const { deps, table } = setup(PERSON);
    table("rankings").set("abcdefgh", ranking("person", false));
    const warned = console.warn;
    console.warn = () => undefined;
    try {
      const shelfDown: WebDeps = {
        ...deps,
        forgetPictures: async () => {
          throw new Error("bucket away");
        },
      };
      assert.equal((await call(shelfDown, "DELETE", "/api/rank/abcdefgh")).status, 204);
      assert.equal(table("rankings").get("abcdefgh")?.rows, undefined);
    } finally {
      console.warn = warned;
    }
  });

  it("answers HEAD on a page's picture the way it answers GET", async () => {
    const { deps } = setup();
    // A malformed id is answered without the database: the picture's own 404, not the router's.
    const head = await call(deps, "HEAD", "/og/l/bad!id.png");
    const get = await call(deps, "GET", "/og/l/bad!id.png");
    assert.equal(head.status, 404);
    assert.deepEqual(head.body, get.body);
    assert.notDeepEqual(head.body, (await call(deps, "HEAD", "/og/x/y.png")).body);
  });

  it("turns a failure inside a handler into one 503", async () => {
    const { deps } = setup(PERSON);
    const broken: WebDeps = {
      ...deps,
      db: () => {
        throw new Error("Firestore went away");
      },
    };
    const logged = console.error;
    console.error = () => undefined;
    try {
      const answer = await call(broken, "GET", "/api/rank/abcdefgh");
      assert.equal(answer.status, 503);
      assert.deepEqual(answer.body, { error: "Unavailable", code: "UNAVAILABLE" });
    } finally {
      console.error = logged;
    }
  });
});

describe("the pages a link opens", () => {
  // As index.html has it, and as every page without a language of its own gets it back.
  const SHELL =
    '<html lang="en" dir="ltr"><head><title>TierYourLife</title></head><body></body></html>';

  /** The shell of a link's address with nothing behind it, which says why. */
  const shellSaying = (why: object): string => withPreload(SHELL, { kind: "noRanking", ...why });

  /** Hosting answering with the shell, or not at all; the logs kept quiet. */
  async function withHosting<T>(up: boolean, work: () => Promise<T>, shell = SHELL): Promise<T> {
    resetShellForTests();
    const fetched = globalThis.fetch;
    const [logged, warned] = [console.error, console.warn];
    globalThis.fetch = (async () => {
      if (!up) throw new Error("hosting went away");
      return new Response(shell, { status: 200 });
    }) as typeof fetch;
    console.error = () => undefined;
    console.warn = () => undefined;
    try {
      return await work();
    } finally {
      globalThis.fetch = fetched;
      [console.error, console.warn] = [logged, warned];
      resetShellForTests();
    }
  }

  it("gives any other address under /l/ and /r/ the site's own page, which says not found", async () => {
    const { deps } = setup();
    for (const path of ["/l/list-0001/extra", "/l/", "/r/abcdefgh/x"]) {
      const answer = await withHosting(true, () => call(deps, "GET", path));
      assert.equal(answer.status, 200, path);
      assert.equal(answer.body, SHELL, path);
    }
  });

  it("sends the bare shell when Firestore fails, so the site loads the list itself", async () => {
    // No Firebase app in the tests: every read of Firestore throws, as an outage does.
    const { deps } = setup();
    const down: WebDeps = {
      ...deps,
      db: () => {
        throw new Error("Firestore went away");
      },
    };
    for (const path of [`/l/${LIST_ID}`, "/r/abcdefgh"]) {
      const answer = await withHosting(true, () => call(down, "GET", path));
      assert.equal(answer.status, 200, path);
      assert.equal(answer.body, SHELL, path);
      assert.equal(answer.headers["Cache-Control"], "no-store", path);
    }
  });

  it("gives a ranking of a list moderation took away neither its words nor its picture", async () => {
    const { deps, table } = setup();
    table("rankings").set("abcdefgh", ranking("guest", true));
    table("rankings").set("bcdefghj", { ...ranking("guest", true), listId: "list-0002" });
    table("publishedLists").set(LIST_ID, { ...LIST, underReview: true });
    table("auditLog").set("line-1", {
      what: "report.takedown",
      target: "publishedLists/list-0002",
    });
    // Withdrawn by its author while reports hid it: as good as taken down.
    table("rankings").set("cdefghjk", { ...ranking("guest", true), listId: "list-0003" });
    table("auditLog").set("line-2", {
      role: "author",
      what: "list.withdrawn_hidden",
      target: "publishedLists/list-0003",
    });
    for (const code of ["abcdefgh", "bcdefghj", "cdefghjk"]) {
      const page = await withHosting(true, () => call(deps, "GET", `/r/${code}`));
      assert.equal(page.status, 200, code);
      assert.equal(page.body, shellSaying({ code }), code);
      const picture = await call(deps, "GET", `/og/r/${code}.png`);
      assert.equal(picture.status, 404, code);
    }
    // A list that stands is drawn into its ranking's page as before.
    table("publishedLists").set(LIST_ID, LIST);
    const shown = await withHosting(true, () => call(deps, "GET", "/r/abcdefgh"));
    assert.match(String(shown.body), /Moonlight/);
  });

  it("names IGDB in a ranking's page and answer where its games are shown, and nowhere else", async () => {
    const shell = SHELL.replace("<body>", '<body><div id="root"></div>');
    const game = { attribution: { source: "igdb", id: "igdb:1" } };
    const kept = ranking("guest", true);
    const LINE =
      /<p class="igdb-credit"><a href="https:\/\/www\.igdb\.com"[^>]*>Games metadata is powered by /;
    const seen = async (snapshot: Data, list: Data | undefined) => {
      const { deps, table } = setup();
      table("rankings").set("abcdefgh", { ...kept, snapshot });
      if (list === undefined) table("publishedLists").delete(LIST_ID);
      else table("publishedLists").set(LIST_ID, list);
      const page = await withHosting(true, () => call(deps, "GET", "/r/abcdefgh"), shell);
      const answer = (await call(deps, "GET", "/api/rank/abcdefgh")).body as Data;
      const html = String(page.body);
      assert.equal(html.includes('"igdb":true'), answer.igdb === true);
      assert.equal(LINE.test(html), answer.igdb === true);
      return answer.igdb;
    };
    const snapshot = kept.snapshot as Data & { items: Data[] };
    const games = {
      ...LIST,
      items: (LIST.items as Data[]).map((item) => ({ ...item, ...game })),
    };
    assert.equal(await seen(snapshot, LIST), undefined);
    // Kept before its cards said where they are from: its list tells.
    assert.equal(await seen(snapshot, games), true);
    assert.equal(await seen(snapshot, undefined), undefined);
    // A new one says it itself, whatever became of its list.
    const sourced = {
      ...snapshot,
      items: snapshot.items.map((item) => ({ ...item, source: "igdb" })),
    };
    assert.equal(await seen(sourced, undefined), true);
  });

  it("lets no other site frame any page it answers with, bare or unavailable", async () => {
    const { deps, table } = setup();
    table("rankings").set("abcdefgh", ranking("guest", true));
    const down: WebDeps = {
      ...deps,
      db: () => {
        throw new Error("Firestore went away");
      },
    };
    const answers = [
      await withHosting(true, () => call(deps, "GET", "/r/abcdefgh")),
      await withHosting(true, () => call(deps, "GET", "/l/list-0001/extra")),
      await withHosting(true, () => call(down, "GET", "/r/abcdefgh")),
      await withHosting(false, () => call(deps, "GET", `/l/${LIST_ID}`)),
    ];
    for (const answer of answers) {
      assert.equal(answer.headers["Content-Security-Policy"], PAGE_POLICY);
      assert.equal(answer.headers["Content-Security-Policy-Report-Only"], PAGE_SCRIPT_POLICY);
      assert.equal(answer.headers["X-Frame-Options"], "SAMEORIGIN");
      assert.equal(answer.headers["Cross-Origin-Opener-Policy"], PAGE_OPENER_POLICY);
    }
    // Never "same-origin": the Google sign-in popup the app opens must stay its own.
    assert.equal(PAGE_OPENER_POLICY, "same-origin-allow-popups");
    assert.match(PAGE_POLICY, /frame-ancestors 'self'/);
  });

  // QA S27: the report-only policy says where it reports, and the site takes the reports.
  it("takes a browser's CSP report with no token, logs what it says, and answers 204", async () => {
    const { deps } = setup();
    const seen: unknown[] = [];
    const reporting: WebDeps = {
      ...deps,
      appCheck: async () => false,
      reportViolation: (violation) => seen.push(violation),
    };
    const report = {
      "csp-report": {
        "document-uri": "https://tieryourlife.web.app/b?x=1",
        "effective-directive": "script-src-elem",
        "blocked-uri": "https://cdn.example/a.js",
      },
    };
    const answer = await call(reporting, "POST", "/api/csp-report", report);
    assert.equal(answer.status, 204);
    assert.deepEqual(seen, [
      {
        directive: "script-src-elem",
        blocked: "https://cdn.example/a.js",
        page: "/b",
        source: null,
        line: null,
      },
    ]);
    assert.equal((await call(reporting, "POST", "/api/csp-report", "junk")).status, 204);
    assert.equal((await call(reporting, "GET", "/api/csp-report")).status, 405);
    assert.ok(PAGE_SCRIPT_POLICY.endsWith("; report-uri /api/csp-report"));
  });

  // 28.11: the Proxy asks for a takedown's CDN purge after it writes the request.
  it("carries out waiting CDN purges on a POST with no token, never on a read, never kept", async () => {
    const { deps } = setup();
    let asked = 0;
    const purging: WebDeps = {
      ...deps,
      appCheck: async () => false,
      purge: async () => {
        asked++;
        return { waiting: 1, result: "run" };
      },
    };
    const answer = await call(purging, "POST", "/api/cdn-purge");
    assert.equal(answer.status, 200);
    assert.deepEqual(answer.body, { waiting: 1, result: "run" });
    assert.equal(answer.headers["Cache-Control"], "no-store");
    assert.equal((await call(purging, "GET", "/api/cdn-purge")).status, 405);
    assert.equal(asked, 1);
  });

  it("names the same policies as hosting does, and every script the shell runs inline", () => {
    // Compiled to functions/lib-test/test: the repository is three folders up.
    const root = join(__dirname, "..", "..", "..");
    const hosting = (
      JSON.parse(readFileSync(join(root, "firebase.json"), "utf8")) as {
        hosting: { headers: { regex?: string; headers: { key: string; value: string }[] }[] }[];
      }
    ).hosting[0]!.headers;
    const everyPage = hosting.find((rule) => rule.regex !== undefined)?.headers ?? [];
    const value = (key: string) => everyPage.find((header) => header.key === key)?.value;
    assert.equal(value("Content-Security-Policy"), PAGE_POLICY);
    assert.equal(value("Content-Security-Policy-Report-Only"), PAGE_SCRIPT_POLICY);
    assert.equal(value("Cross-Origin-Opener-Policy"), PAGE_OPENER_POLICY);
    // The shell is index.html; a script it runs inline needs its hash in the policy.
    const shell = readFileSync(join(root, "index.html"), "utf8");
    const inline = [...shell.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)];
    assert.ok(inline.length > 0);
    for (const [, body] of inline) {
      const hash = createHash("sha256")
        .update(body ?? "")
        .digest("base64");
      assert.ok(PAGE_SCRIPT_POLICY.includes(`'sha256-${hash}'`), `no hash for: ${body}`);
    }
  });

  it("answers a page, not JSON, when even the shell cannot be had", async () => {
    const { deps } = setup();
    const answer = await withHosting(false, () => call(deps, "GET", `/l/${LIST_ID}`));
    assert.equal(answer.status, 503);
    assert.equal(answer.headers["Content-Type"], "text/html; charset=utf-8");
    assert.equal(answer.body, UNAVAILABLE_HTML);
  });

  // Audit WB29: one language per answer, from <html> to the picture's address.
  const htmlOf = (answer: { body: unknown }) => String(answer.body);
  const varies = (answer: { headers: Record<string, string> }) =>
    (answer.headers["Vary"] ?? "")
      .split(",")
      .map((one) => one.trim())
      .includes("Accept-Language");
  const metaOf = (html: string, property: string) =>
    new RegExp(`<meta property="${property}" content="([^"]*)"`).exec(html)?.[1];

  it("speaks the reader's language on a ranking's page, and says so to the caches", async () => {
    const { deps, table } = setup();
    table("rankings").set("abcdefgh", ranking("guest", true));
    const answer = await withHosting(true, () =>
      call(deps, "GET", "/r/abcdefgh", undefined, { "Accept-Language": "uk-UA,uk;q=0.9,en;q=0.5" }),
    );
    const html = htmlOf(answer);
    assert.ok(html.startsWith('<html lang="uk" dir="ltr">'), html.slice(0, 40));
    assert.equal(metaOf(html, "og:locale"), "uk_UA");
    assert.equal(metaOf(html, "og:url"), "https://tieryourlife.com/r/abcdefgh");
    // The author's title as written; the site's words in Ukrainian.
    assert.equal(metaOf(html, "og:title"), "Kept");
    assert.match(
      metaOf(html, "og:description") ?? "",
      /^Відвідувач розклав 1 із 3 карток у списку від danylo/,
    );
    assert.ok(metaOf(html, "og:image")?.endsWith("&amp;hl=uk"));
    assert.ok(varies(answer));
  });

  it("says a ranking in its list's own words to a reader of the author's language", async () => {
    const { deps, table } = setup();
    const link = ranking("guest", true);
    const translations = { en: { Kept: "Kept (en)" } };
    table("rankings").set("abcdefgh", { ...link, snapshot: { ...link.snapshot, translations } });
    const titleFor = async (acceptLanguage: string) =>
      metaOf(
        htmlOf(
          await withHosting(true, () =>
            call(deps, "GET", "/r/abcdefgh", undefined, { "Accept-Language": acceptLanguage }),
          ),
        ),
        "og:title",
      );
    const languageSaid = async () =>
      (
        (await call(deps, "GET", "/api/rank/abcdefgh")).body as {
          snapshot: { language?: string };
        }
      ).snapshot.language;
    assert.equal(await titleFor("fa-IR"), "Kept (en)");
    assert.equal(await languageSaid(), undefined);
    // Kept before the list said its language: the list says it while it stands.
    table("publishedLists").set(LIST_ID, { ...LIST, language: "fa" });
    assert.equal(await titleFor("fa-IR"), "Kept");
    assert.equal(await titleFor("en"), "Kept (en)");
    assert.equal(await languageSaid(), "fa");
    table("publishedLists").delete(LIST_ID);
    assert.equal(await titleFor("fa-IR"), "Kept (en)");
  });

  it("keeps the list's language with a new ranking", async () => {
    const { deps, table } = setup();
    table("publishedLists").set(LIST_ID, { ...LIST, language: "fa" });
    const answer = await call(deps, "POST", "/api/rank", { listId: LIST_ID, rows: [[1], [0]] });
    const { code } = answer.body as { code: string };
    const kept = table("rankings").get(code)?.snapshot as Data | undefined;
    assert.equal(kept?.language, "fa");
  });

  it("draws one's own cards into the link's page, and nothing of a link turned off", async () => {
    const { deps, table } = setup();
    const id = `${LIST_ID}_person`;
    table("rankings").set("abcdefgh", {
      ...ranking("person", false),
      rows: [{ items: [3] }, { items: [1] }],
      removed: [0],
      sharedCards: { id, revision: 2, keys: ["mine", "gone"] },
    });
    table("sharedCards").set(id, {
      uid: "person",
      revision: 2,
      updatedAt: { toMillis: () => 70 },
      addedCards: [{ key: "mine", title: "Aftersun", imageUrl: null }],
    });
    const page = async () =>
      htmlOf(await withHosting(true, () => call(deps, "GET", "/r/abcdefgh")));
    const html = await page();
    assert.match(html, /Aftersun/);
    assert.doesNotMatch(html, /Ex Machina/);
    assert.equal(html.includes(id), false);
    assert.match(metaOf(html, "og:description") ?? "", /2 (of|out of) (the )?3/);
    // A new set of cards is a new picture: the chat asks under a new address.
    const before = metaOf(html, "og:image");
    table("sharedCards").set(id, { ...table("sharedCards").get(id), revision: 3 });
    assert.notEqual(metaOf(await page(), "og:image"), before);

    table("rankings").set("abcdefgh", { listId: LIST_ID, turnedOffAt: { toMillis: () => 1 } });
    assert.equal(await page(), shellSaying({ code: "abcdefgh", off: true, listId: LIST_ID }));
    assert.equal((await call(deps, "GET", "/og/r/abcdefgh.png")).status, 404);
    // The way to the list goes when not everybody may open it.
    table("publishedLists").set(LIST_ID, { ...LIST, underReview: true });
    assert.equal(await page(), shellSaying({ code: "abcdefgh", off: true, listId: null }));
    table("publishedLists").delete(LIST_ID);
    assert.equal(await page(), shellSaying({ code: "abcdefgh", off: true, listId: null }));
  });

  // Proxy #284: a guest cleared away, or a report upheld, takes the cards and leaves the link.
  it("opens a link whose cards were all somebody's own and are gone", async () => {
    const { deps, table } = setup();
    for (const removed of [[], [0, 1, 2]]) {
      table("rankings").set("abcdefgh", {
        ...ranking("person", false),
        rows: [{ items: [3] }, { items: [4] }],
        removed,
        sharedCards: { id: `${LIST_ID}_person`, revision: 2, keys: ["mine", "other"] },
      });
      const answer = await call(deps, "GET", "/api/rank/abcdefgh");
      assert.equal(answer.status, 200);
      const shown = answer.body as {
        rows: unknown;
        ownCards?: number;
        snapshot: { items: Data[] };
      };
      assert.deepEqual(shown.rows, [[], []]);
      assert.equal(shown.ownCards, undefined);
      assert.equal(shown.snapshot.items.length, 3 - removed.length);
      const html = htmlOf(await withHosting(true, () => call(deps, "GET", "/r/abcdefgh")));
      assert.ok(metaOf(html, "og:image"));
      assert.notEqual(html, SHELL);
    }
  });

  it("takes the address's language over the reader's, hl before lang, and keeps it in og:url", async () => {
    const { deps, table } = setup();
    table("rankings").set("abcdefgh", ranking("guest", true));
    const ask = (query: Record<string, string>) =>
      withHosting(true, () =>
        call(deps, "GET", "/r/abcdefgh", undefined, { "Accept-Language": "en-US,en" }, query),
      );
    const arabic = await ask({ hl: "ar" });
    const html = htmlOf(arabic);
    assert.ok(html.startsWith('<html lang="ar" dir="rtl">'));
    assert.equal(metaOf(html, "og:url"), "https://tieryourlife.com/r/abcdefgh?hl=ar");
    assert.equal(metaOf(html, "og:locale"), "ar_AR");
    assert.ok(metaOf(html, "og:image")?.endsWith("&amp;hl=ar"));
    // Named in the address, the page is the same for every reader: the address keeps it apart.
    assert.equal(varies(arabic), false);
    const german = htmlOf(await ask({ lang: "de" }));
    assert.ok(german.startsWith('<html lang="de" dir="ltr">'));
    assert.equal(metaOf(german, "og:url"), "https://tieryourlife.com/r/abcdefgh?hl=de");
    assert.ok(htmlOf(await ask({ hl: "uk", lang: "de" })).startsWith('<html lang="uk"'));
    // A language the site does not speak is passed over for the reader's.
    const unknown = await ask({ hl: "xx" });
    assert.ok(htmlOf(unknown).startsWith('<html lang="en" dir="ltr">'));
    assert.equal(metaOf(htmlOf(unknown), "og:url"), "https://tieryourlife.com/r/abcdefgh");
    assert.ok(varies(unknown));
  });

  it("gives the bare and the not-found shell the page's language too", async () => {
    const { deps } = setup();
    const down: WebDeps = {
      ...deps,
      db: () => {
        throw new Error("Firestore went away");
      },
    };
    const arabic = { "Accept-Language": "ar-EG" };
    for (const [path, through] of [
      [`/l/${LIST_ID}`, down],
      ["/r/abcdefgh", down],
      ["/r/zzzzzzzz", deps],
      ["/l/list-0001/extra", deps],
    ] as const) {
      const answer = await withHosting(true, () => call(through, "GET", path, undefined, arabic));
      assert.equal(answer.status, 200, path);
      assert.equal(
        htmlOf(answer),
        (path === "/r/zzzzzzzz" ? shellSaying({ code: "zzzzzzzz" }) : SHELL).replace(
          'lang="en" dir="ltr"',
          'lang="ar" dir="rtl"',
        ),
        path,
      );
      assert.ok(varies(answer), path);
    }
  });

  it("says it is not answering in the page's language", async () => {
    const { deps } = setup();
    const ukrainian = await withHosting(false, () =>
      call(deps, "GET", `/l/${LIST_ID}`, undefined, { "Accept-Language": "uk" }),
    );
    assert.equal(ukrainian.status, 503);
    assert.equal(ukrainian.body, unavailableHtml("uk"));
    assert.match(htmlOf(ukrainian), /<html lang="uk" dir="ltr">/);
    assert.match(htmlOf(ukrainian), /TierYourLife зараз не відповідає/);
    const arabic = await withHosting(false, () =>
      call(deps, "GET", `/l/${LIST_ID}`, undefined, { "Accept-Language": "uk" }, { hl: "ar" }),
    );
    assert.equal(arabic.body, unavailableHtml("ar"));
    assert.match(htmlOf(arabic), /<html lang="ar" dir="rtl">/);
    assert.equal(arabic.headers["Cache-Control"], "no-store");
  });
});

describe("the token checks", () => {
  // A read: whether the account was erased is asked of writes alone, below.
  const request = (headers: Record<string, string | undefined>) =>
    ({
      method: "GET",
      header: (name: string) =>
        Object.entries(headers).find(([key]) => key.toLowerCase() === name.toLowerCase())?.[1],
    }) as unknown as Request;
  const response = () => {
    const seen = { status: 0, body: undefined as unknown };
    const writer = {
      status(code: number) {
        seen.status = code;
        return writer;
      },
      json(value: unknown) {
        seen.body = value;
        return writer;
      },
    };
    return { seen, writer: writer as unknown as Response };
  };
  const decode =
    (provider: string): ((token: string) => Promise<DecodedToken>) =>
    async (token) => {
      if (token !== "good") throw new Error("bad token");
      return { uid: "u1", firebase: { sign_in_provider: provider } };
    };

  it("requireUser reads a Bearer token and names a guest as one", async () => {
    const out = response();
    assert.deepEqual(
      await requireUser(request({ Authorization: "Bearer good" }), out.writer, decode("anonymous")),
      { uid: "u1", isAnonymous: true, banKeys: [] },
    );
    for (const header of [{}, { Authorization: "Basic good" }, { Authorization: "Bearer bad" }]) {
      const refused = response();
      assert.equal(await requireUser(request(header), refused.writer, decode("google.com")), null);
      assert.equal(refused.seen.status, 401);
      assert.equal((refused.seen.body as { code: string }).code, "UNAUTHENTICATED");
    }
  });

  it("requireUser keeps who a person is to their provider, hashed as the proxy does", async () => {
    const out = response();
    const identity = await requireUser(
      request({ Authorization: "Bearer good" }),
      out.writer,
      async () => ({
        uid: "u1",
        email: "A@B.example",
        email_verified: true,
        firebase: {
          sign_in_provider: "google.com",
          identities: { "google.com": ["sub-1"], email: ["a@b.example"] },
        },
      }),
    );
    assert.deepEqual(identity?.banKeys, [
      hashedKey("email:a@b.example"),
      hashedKey("google.com:sub-1"),
    ]);
    // An address nobody checked is not who somebody is.
    const unchecked = await requireUser(
      request({ Authorization: "Bearer good" }),
      out.writer,
      async () => ({
        uid: "u1",
        email: "a@b.example",
        email_verified: false,
        firebase: { sign_in_provider: "password", identities: { email: ["a@b.example"] } },
      }),
    );
    assert.deepEqual(unchecked?.banKeys, []);
  });

  // QA S8: an erased account's token stays good for up to an hour; its writes are refused.
  it("refuses every write of an erased account with 401 ACCOUNT_ERASED, a guest's token too, and lets reads by", async () => {
    const asked: string[] = [];
    const erased = async (uid: string) => {
      asked.push(uid);
      return true;
    };
    for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
      const out = response();
      const req = { ...request({ Authorization: "Bearer good" }), method } as unknown as Request;
      assert.equal(await requireUser(req, out.writer, decode("google.com"), erased), null);
      assert.equal(out.seen.status, 401);
      assert.deepEqual(out.seen.body, {
        error: "This account was deleted",
        code: "ACCOUNT_ERASED",
      });
      const account = response();
      assert.equal(await requireAccount(req, account.writer, decode("google.com"), erased), null);
      assert.equal((account.seen.body as { code: string }).code, "ACCOUNT_ERASED");
    }
    asked.length = 0;
    const read = {
      ...request({ Authorization: "Bearer good" }),
      method: "GET",
    } as unknown as Request;
    assert.notEqual(
      await requireAccount(read, response().writer, decode("google.com"), erased),
      null,
    );
    assert.deepEqual(asked, []);
    // A token minted while the account was still a guest has the same uid.
    const guest = {
      ...request({ Authorization: "Bearer good" }),
      method: "POST",
    } as unknown as Request;
    const guestOut = response();
    assert.equal(await requireUser(guest, guestOut.writer, decode("anonymous"), erased), null);
    assert.equal((guestOut.seen.body as { code: string }).code, "ACCOUNT_ERASED");
    assert.deepEqual(asked, ["u1"]);
    // When the check cannot be made, nothing is written either.
    const down = response();
    const failing = async () => {
      throw new Error("firestore down");
    };
    const write = {
      ...request({ Authorization: "Bearer good" }),
      method: "POST",
    } as unknown as Request;
    const quiet = console.error;
    console.error = () => undefined;
    try {
      assert.equal(await requireUser(write, down.writer, decode("google.com"), failing), null);
    } finally {
      console.error = quiet;
    }
    assert.equal(down.seen.status, 503);
    assert.deepEqual(down.seen.body, { error: "Unavailable", code: "UNAVAILABLE" });
  });

  it("requireAccount turns a guest away with 401 NOT_SIGNED_IN, a person through", async () => {
    const guest = response();
    assert.equal(
      await requireAccount(
        request({ Authorization: "Bearer good" }),
        guest.writer,
        decode("anonymous"),
      ),
      null,
    );
    assert.equal(guest.seen.status, 401);
    assert.deepEqual(guest.seen.body, { error: "Sign in first", code: "NOT_SIGNED_IN" });
    const person = response();
    assert.deepEqual(
      await requireAccount(
        request({ Authorization: "Bearer good" }),
        person.writer,
        decode("google.com"),
      ),
      { uid: "u1", isAnonymous: false, banKeys: [] },
    );
  });

  it("optionalAccount is nobody for a guest, a stale token or none, and refuses nothing", async () => {
    assert.equal(await optionalAccount(request({}), decode("google.com")), null);
    assert.equal(
      await optionalAccount(request({ authorization: "Bearer bad" }), decode("google.com")),
      null,
    );
    assert.equal(
      await optionalAccount(request({ authorization: "Bearer good" }), decode("anonymous")),
      null,
    );
    assert.deepEqual(
      await optionalAccount(request({ authorization: "Bearer good" }), decode("google.com")),
      {
        uid: "u1",
        isAnonymous: false,
        banKeys: [],
      },
    );
  });

  // QA S25: a new ranking's token is spent as it is checked, so it cannot be sent again.
  it("requireFreshAppCheck lets a token through once, and refuses it spent, missing or bad", async () => {
    const spentOnes = new Set<string>();
    const spend = async (token: string) => {
      if (token !== "fresh") throw new Error("refused");
      const alreadyConsumed = spentOnes.has(token);
      spentOnes.add(token);
      return { alreadyConsumed };
    };
    const verify = async (token: string) => {
      if (token !== "fresh") throw new Error("refused");
    };
    const env = { GCLOUD_PROJECT: "tieryourlife" };
    const quiet = () => undefined;
    const fresh = { "X-Firebase-AppCheck": "fresh" };
    assert.equal(
      await requireFreshAppCheck(request(fresh), response().writer, spend, verify, env, quiet),
      true,
    );
    for (const header of [fresh, {}, { "X-Firebase-AppCheck": "bad" }]) {
      const out = response();
      assert.equal(
        await requireFreshAppCheck(request(header), out.writer, spend, verify, env, quiet),
        false,
      );
      assert.equal(out.seen.status, 401);
      assert.equal((out.seen.body as { code: string }).code, "APP_UNVERIFIED");
    }
  });

  it("requireFreshAppCheck falls back to the ordinary check, and says so, when spending cannot run", async () => {
    const noRole = async () => {
      throw Object.assign(new Error("permission denied"), { code: "app-check/permission-denied" });
    };
    const verify = async (token: string) => {
      if (token !== "good") throw new Error("refused");
    };
    const env = { GCLOUD_PROJECT: "tieryourlife" };
    const logged: unknown[] = [];
    const log = (message: string, detail: unknown) => logged.push([message, detail]);
    assert.equal(
      await requireFreshAppCheck(
        request({ "X-Firebase-AppCheck": "good" }),
        response().writer,
        noRole,
        verify,
        env,
        log,
      ),
      true,
    );
    assert.deepEqual(logged, [
      [
        "App Check replay protection did not run",
        { code: "app-check/permission-denied", message: "permission denied" },
      ],
    ]);
    const out = response();
    assert.equal(
      await requireFreshAppCheck(
        request({ "X-Firebase-AppCheck": "bad" }),
        out.writer,
        noRole,
        verify,
        env,
        log,
      ),
      false,
    );
    assert.equal(out.seen.status, 401);
  });

  it("requireAppCheck answers APP_UNVERIFIED for a missing or a refused token", async () => {
    const verify = async (token: string) => {
      if (token !== "good") throw new Error("refused");
    };
    assert.equal(
      await requireAppCheck(request({ "X-Firebase-AppCheck": "good" }), response().writer, verify),
      true,
    );
    for (const header of [{}, { "X-Firebase-AppCheck": "bad" }]) {
      const out = response();
      assert.equal(await requireAppCheck(request(header), out.writer, verify), false);
      assert.equal(out.seen.status, 401);
      assert.equal((out.seen.body as { code: string }).code, "APP_UNVERIFIED");
    }
  });

  it("skips App Check only in the emulators of a demo- project", async () => {
    const emulated = { FUNCTIONS_EMULATOR: "true", GCLOUD_PROJECT: "demo-tieryourlife" };
    assert.equal(skipsAppCheck(emulated), true);
    assert.equal(
      skipsAppCheck({ FUNCTIONS_EMULATOR: "true", FIREBASE_CONFIG: '{"projectId":"demo-x"}' }),
      true,
    );
    // The real project, in the emulator or deployed, and a demo id outside it.
    assert.equal(
      skipsAppCheck({ FUNCTIONS_EMULATOR: "true", GCLOUD_PROJECT: "tieryourlife" }),
      false,
    );
    assert.equal(skipsAppCheck({ GCLOUD_PROJECT: "demo-tieryourlife" }), false);
    assert.equal(skipsAppCheck({ FUNCTIONS_EMULATOR: "1", GCLOUD_PROJECT: "demo-x" }), false);
    assert.equal(skipsAppCheck({ FUNCTIONS_EMULATOR: "true", FIREBASE_CONFIG: "not json" }), false);
    // Both names must be a demo project's.
    assert.equal(
      skipsAppCheck({
        FUNCTIONS_EMULATOR: "true",
        GCLOUD_PROJECT: "demo-x",
        FIREBASE_CONFIG: '{"projectId":"tieryourlife"}',
      }),
      false,
    );
    assert.equal(skipsAppCheck({}), false);

    const refuse = async () => {
      throw new Error("refused");
    };
    assert.equal(await requireAppCheck(request({}), response().writer, refuse, emulated), true);
    const out = response();
    const deployed = { GCLOUD_PROJECT: "tieryourlife" };
    assert.equal(await requireAppCheck(request({}), out.writer, refuse, deployed), false);
    assert.equal(out.seen.status, 401);
  });
});

// tieryourlife.com is the one address (Danylo, 20.11.2026): a page on
// Firebase's hosts moves there; pictures and the API answer where asked.
describe("Firebase's hosts", () => {
  const old = { "x-forwarded-host": "tieryourlife.web.app" };

  it("move a page for good to the same address on tieryourlife.com", async () => {
    const { deps } = setup();
    for (const path of [`/l/${LIST_ID}?hl=de`, "/r/abcdefgh", "/l/x/y"]) {
      const answer = await call(deps, "GET", path, undefined, old);
      assert.equal(answer.status, 301);
      assert.equal(answer.headers.Location, `https://tieryourlife.com${path}`);
      assert.equal(answer.headers["Cache-Control"], "no-store");
    }
  });

  it("still answer the API and the pictures there, and the site's own host draws the page", async () => {
    const { deps } = setup();
    const api = await call(deps, "GET", "/api/rank", undefined, old);
    assert.equal(api.status, 405);
    const own = await call(deps, "GET", "/og/l/unknown.png", undefined, old);
    assert.notEqual(own.status, 301);
    const post = await call(deps, "POST", `/l/${LIST_ID}`, undefined, old);
    assert.notEqual(post.status, 301);
  });
});

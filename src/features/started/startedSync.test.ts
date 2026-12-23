import { describe, expect, it } from "vitest";
import { ApiFailure, type ApiError } from "../../api/errors";
import {
  isTombstone,
  startedRecordOf,
  type StartedContent,
  type StartedList,
  type StartedRecord,
} from "../../api/started";
import { memoryStore, type KeyValueStore } from "../../lib/storage";
import { EVERYTHING } from "../play/chosen";
import { newGame } from "../play/game";
import { decodeGame, decodeOtherGame, encodeGame, playKey } from "../play/savedGames";
import { KEPT_PREFIX } from "../ranking/kept";
import { draftKey, type Draft } from "../tierboard/draft";
import { listGameBoardKey } from "../../lib/startedKeys";
import { discardStarted, startedLists } from "./started";
import { startedSyncKey, syncStarted, type StartedApi } from "./startedSync";

const UID = "u1";
const NOW = 1_800_000_000_000;

/** The account's side as the contract has it: versions by the server's clock, the later change winning. */
function account() {
  let clock = NOW;
  const records = new Map<string, StartedRecord>();
  const calls: string[] = [];
  let failing: { error: ApiError; on: string | null } | null = null;
  const fail = (on: string) => {
    if (failing !== null && (failing.on === null || failing.on === on)) {
      throw new ApiFailure(failing.error);
    }
  };
  const conflict = (record: StartedRecord) => new ApiFailure({ kind: "conflict", started: record });
  const api: StartedApi = {
    load: (since) => {
      calls.push(`GET ${since ?? ""}`);
      fail("load");
      const fresh = [...records.values()].filter((r) => since === null || r.updatedAt > since);
      return Promise.resolve({
        started: fresh.filter((r) => !isTombstone(r)) as never,
        removed: fresh.filter(isTombstone),
        now: clock,
      });
    },
    keep: (listId, content, basedOn) => {
      calls.push(`PUT ${listId} ${basedOn ?? "null"}`);
      fail("keep");
      const was = records.get(listId);
      if (was !== undefined && basedOn !== was.updatedAt && !(content.changedAt > was.changedAt)) {
        return Promise.reject(conflict(was));
      }
      const updatedAt = ++clock;
      records.set(listId, {
        ...content,
        listId,
        updatedAt,
        placed: content.rows.flat().length,
      });
      return Promise.resolve({ updatedAt });
    },
    forget: (listId, reason, basedOn, changedAt) => {
      calls.push(`DELETE ${listId} ${reason} ${basedOn ?? "null"}`);
      fail("forget");
      const was = records.get(listId);
      if (
        was !== undefined &&
        !isTombstone(was) &&
        basedOn !== was.updatedAt &&
        was.changedAt > changedAt
      ) {
        return Promise.reject(conflict(was));
      }
      const updatedAt = ++clock;
      records.set(listId, { listId, updatedAt, changedAt, removed: reason });
      return Promise.resolve({ updatedAt });
    },
  };
  return {
    api,
    records,
    calls,
    failWith: (error: ApiError | null, on: string | null = null) => {
      failing = error === null ? null : { error, on };
    },
  };
}

/** A list of ten cards in three tiers begun on a device, `placed` of them placed. */
function begin(store: KeyValueStore, id: string, placed: number, at: number, game = false) {
  store.write(
    draftKey(id, UID),
    JSON.stringify({
      listId: id,
      updatedAt: 7,
      itemCount: 10,
      title: `List ${id}`,
      picture: null,
      pictures: [`https://example.com/${id}.jpg`],
      category: "film_tv",
      savedAt: at,
      rows: [Array.from({ length: placed }, (_, i) => i), [], []],
    }),
  );
  if (game) {
    store.write(
      playKey(listGameBoardKey(id, UID)),
      encodeGame(newGame("hill", ["3", "4", "5"], EVERYTHING, 1, at), at, "7:10"),
    );
  }
}

const run = (store: KeyValueStore, api: StartedApi, saved: ReadonlySet<string> = new Set()) =>
  syncStarted({ store, uid: UID, api, saved, now: NOW + 60_000, startedRecordOf });

const shown = (store: KeyValueStore) =>
  startedLists(store, new Set(), NOW + 60_000, UID).map((one) => `${one.listId}:${one.placed}`);

describe("the account's Continue", () => {
  it("sends a list begun here with its game, then nothing while nothing changes", async () => {
    const server = account();
    const phone = memoryStore();
    begin(phone, "a", 3, NOW, true);
    await run(phone, server.api);
    const kept = server.records.get("a") as StartedContent & { placed: number };
    expect(kept).toMatchObject({ placed: 3, tierCount: 3, listVersion: 7, category: "film_tv" });
    expect(kept.play).toMatchObject({ kind: "hill", ids: ["3", "4", "5"] });
    expect(kept.play?.scope).toBeUndefined();
    server.calls.length = 0;
    await run(phone, server.api);
    // `since` is only what a read saw: a write of another device's in between is not skipped.
    expect(server.calls).toEqual(["GET "]);
    await run(phone, server.api);
    expect(server.calls).toEqual(["GET ", `GET ${NOW + 1}`]);
  });

  it("shows here what was begun on another device, the game too, and says nothing of it", async () => {
    const server = account();
    const phone = memoryStore();
    begin(phone, "got", 12 - 9, NOW, true);
    await run(phone, server.api);
    const site = memoryStore();
    const report = await run(site, server.api);
    expect(report).toMatchObject({ replaced: 0, changed: true });
    expect(shown(site)).toEqual(["got:3"]);
    expect(startedLists(site, new Set(), NOW + 60_000, UID)[0]?.game).toBe(true);
    const game = decodeGame(site.read(playKey(listGameBoardKey("got", UID)))!);
    expect(game?.game.ids).toEqual(["3", "4", "5"]);
    expect(game?.snapshot).toBe("7:10");
    // Taken in, not sent back.
    server.calls.length = 0;
    await run(site, server.api);
    expect(server.calls.filter((call) => !call.startsWith("GET"))).toEqual([]);
  });

  /** The phone's list in the account with a game over it, as the server answers it. */
  async function phoneKept(play: Record<string, unknown>) {
    const server = account();
    const phone = memoryStore();
    begin(phone, "got", 3, NOW);
    await run(phone, server.api);
    server.records.set("got", { ...(server.records.get("got") as StartedList), play });
    server.calls.length = 0;
    return server;
  }
  const smart = {
    kind: "smart",
    count: 3,
    seed: 4,
    refine: false,
    ids: ["3", "4", "5"],
    history: [[0, 1, 0]],
    round: 0,
    startedAt: NOW - 5,
    tiers: 3,
  };
  const quick = {
    kind: "quick",
    count: 3,
    seed: 4,
    refine: false,
    ids: ["3", "4", "5"],
    history: [],
    sorted: [0, -1],
    round: 0,
    startedAt: NOW - 5,
    tiers: 2,
    into: ["0", "2"],
  };
  const place = {
    ...{ kind: "place", count: 3, seed: 4, refine: false, ids: ["3", "4", "5"] },
    ...{ history: [[0, 1, 0]], round: 0, startedAt: NOW - 5, tiers: 2, into: ["0", "2"] },
  };
  const edges = {
    ...{ kind: "edges", count: 3, seed: 4, refine: false, ids: ["3", "4", "5"] },
    ...{ history: [], round: 0, startedAt: NOW - 5, tiers: 2, groups: [2, 1], into: ["0", "2"] },
  };
  /** A card more placed here, later: the list goes up again. */
  function placeOne(site: KeyValueStore) {
    const draft = JSON.parse(site.read(draftKey("got", UID))!) as Draft;
    draft.rows[1]!.push(9);
    site.write(draftKey("got", UID), JSON.stringify({ ...draft, savedAt: NOW + 10 }));
  }
  const gameAt = (site: KeyValueStore) => site.read(playKey(listGameBoardKey("got", UID)));

  it("keeps the places a game goes into through this device and back", async () => {
    const play = { ...smart, into: ["0", "2"], leaveRest: true };
    const server = await phoneKept(play);
    const site = memoryStore();
    await run(site, server.api);
    expect(decodeGame(gameAt(site)!)?.game).toMatchObject({ into: ["0", "2"], leaveRest: true });
    await run(site, server.api);
    expect(server.calls.filter((call) => call.startsWith("PUT"))).toEqual([]);
    placeOne(site);
    await run(site, server.api);
    expect(server.records.get("got")).toMatchObject({ placed: 4, play });
  });

  it("sends where a game begun here puts its cards once, to an account that keeps it or not", async () => {
    for (const keeps of [true, false]) {
      const server = account();
      const site = memoryStore();
      begin(site, "got", 3, NOW);
      const target = { into: ["0", "1"], leaveRest: true as const };
      const game = newGame("smart", ["3", "4", "5"], EVERYTHING, 1, NOW, 3, target);
      site.write(
        playKey(listGameBoardKey("got", UID)),
        encodeGame({ ...game, history: [[0, 1, 0]] }, NOW, "7:10"),
      );
      await run(site, server.api);
      const kept = server.records.get("got") as StartedList;
      expect(kept.play).toMatchObject({ tiers: 3, ...target });
      if (!keeps) {
        const { into: _, leaveRest: __, ...play } = kept.play!;
        server.records.set("got", { ...kept, play });
      }
      for (let round = 0; round < 3; round++) await run(site, server.api);
      expect(server.calls.filter((call) => call.startsWith("PUT"))).toHaveLength(1);
      expect(decodeGame(gameAt(site)!)?.game).toMatchObject(target);
    }
  });

  it("reads no game that goes into Cards left or a tier the list has not", async () => {
    for (const into of [["0", "pool"], ["3"], ["00"], ["0", "0"]]) {
      const site = memoryStore();
      await run(site, (await phoneKept({ ...smart, into })).api);
      expect(gameAt(site), into.join()).toBeNull();
      expect(shown(site)).toEqual(["got:3"]);
    }
  });

  it.each<[string, Record<string, unknown>, boolean]>([
    ["of a kind it does not know", { ...quick, kind: "elo", groups: [1, 2] }, false],
    ["over a placed list that does not hold together", { ...edges, groups: [1, 1] }, false],
    ["of Place the new cards", place, true],
    ["of Check the tier edges", edges, true],
    ["that does not hold together", { ...quick, sorted: [0, 2] }, false],
    ["of Quick sort", quick, true],
  ])("sends a game %s back as it came", async (_what, game, offered) => {
    const server = await phoneKept(game);
    const site = memoryStore();
    await run(site, server.api);
    expect(startedLists(site, new Set(), NOW + 60_000, UID)).toMatchObject([
      { listId: "got", placed: 3, game: offered },
    ]);
    await run(site, server.api);
    expect(server.calls.filter((call) => call.startsWith("PUT"))).toEqual([]);
    placeOne(site);
    await run(site, server.api);
    const kept = server.records.get("got") as StartedList;
    expect(kept.placed).toBe(4);
    expect(JSON.stringify(kept.play)).toBe(JSON.stringify(game));
    // Gone on the phone, it goes here too.
    server.records.set("got", { ...kept, play: null, updatedAt: kept.updatedAt + 1 });
    await run(site, server.api);
    expect(gameAt(site)).toBeNull();
  });

  it("agrees about such a game as a tab that reads none does, which would else send none", async () => {
    const server = await phoneKept(quick);
    const site = memoryStore();
    await run(site, server.api);
    const text = gameAt(site)!;
    // An older tab of this browser finds no game in the text.
    site.remove(playKey(listGameBoardKey("got", UID)));
    await run(site, server.api);
    expect(server.calls.filter((call) => call.startsWith("PUT"))).toEqual([]);
    // Kept whole, where such a tab looks for it, and played here all the same.
    expect(decodeOtherGame(text)?.other).toEqual(quick);
    expect(decodeGame(text)?.game).toMatchObject({ sorted: [0, -1], into: ["0", "2"] });
    expect((server.records.get("got") as StartedList).play).toEqual(quick);
  });

  it("sends an answer given here to a game over a placed list, in the account's own form", async () => {
    for (const game of [place, edges]) {
      const server = await phoneKept(game);
      const site = memoryStore();
      await run(site, server.api);
      const read = decodeGame(gameAt(site)!)!;
      const history = [...read.game.history, [0, 2, 2] as const];
      site.write(
        playKey(listGameBoardKey("got", UID)),
        encodeGame({ ...read.game, history }, NOW + 10, read.snapshot!),
      );
      placeOne(site);
      await run(site, server.api);
      const kept = server.records.get("got") as StartedList;
      expect(kept.play).toEqual({ ...game, history });
      // And nothing more after it.
      server.calls.length = 0;
      await run(site, server.api);
      expect(server.calls.filter((call) => call.startsWith("PUT"))).toEqual([]);
    }
  });

  it("discards everywhere, and Undo brings the list and its game back everywhere", async () => {
    const server = account();
    const site = memoryStore();
    const phone = memoryStore();
    begin(site, "a", 3, NOW, true);
    await run(site, server.api);
    await run(phone, server.api);
    const kept = [draftKey("a", UID), playKey(listGameBoardKey("a", UID))].map(
      (key) => [key, site.read(key)!] as const,
    );
    for (const [key] of kept) site.remove(key);
    await run(site, server.api);
    expect(server.calls).toContain(`DELETE a discard ${NOW + 1}`);
    await run(phone, server.api);
    expect(shown(phone)).toEqual([]);
    expect(phone.read(playKey(listGameBoardKey("a", UID)))).toBeNull();
    // Undo: the draft and the game put back here go up over the tombstone.
    for (const [key, text] of kept) site.write(key, text);
    await run(site, server.api);
    expect(server.calls).toContain(`PUT a ${NOW + 2}`);
    await run(phone, server.api);
    expect(shown(phone)).toEqual(["a:3"]);
    expect(phone.read(playKey(listGameBoardKey("a", UID)))).not.toBeNull();
  });

  it("says why a list left Continue: saved to one's own, or every card placed", async () => {
    const server = account();
    const site = memoryStore();
    begin(site, "s", 2, NOW);
    begin(site, "d", 2, NOW);
    begin(site, "k", 2, NOW);
    await run(site, server.api);
    begin(site, "d", 10, NOW + 1);
    site.write(`${KEPT_PREFIX}k`, "{}");
    await run(site, server.api, new Set(["s"]));
    expect(server.calls.filter((call) => call.startsWith("DELETE")).sort()).toEqual([
      `DELETE d done ${NOW + 2}`,
      `DELETE k done ${NOW + 3}`,
      `DELETE s saved ${NOW + 1}`,
    ]);
  });

  it("keeps the later change of two devices, and the one that lost says so", async () => {
    const server = account();
    const site = memoryStore();
    const phone = memoryStore();
    begin(site, "a", 2, NOW);
    await run(site, server.api);
    await run(phone, server.api);
    // Both change it; the phone later, and first to the account.
    begin(site, "a", 4, NOW + 10);
    begin(phone, "a", 5, NOW + 20);
    await run(phone, server.api);
    const report = await run(site, server.api);
    expect(report.replaced).toBe(1);
    expect(shown(site)).toEqual(["a:5"]);
    // The site's later change, sent after: it wins over the phone's.
    begin(site, "a", 6, NOW + 30);
    await run(site, server.api);
    expect((await run(phone, server.api)).replaced).toBe(1);
    expect(shown(phone)).toEqual(["a:6"]);
  });

  it("adds what a guest began to the account's on sign-in, the later version of a list winning", async () => {
    const server = account();
    const phone = memoryStore();
    begin(phone, "both", 2, NOW);
    begin(phone, "theirs", 2, NOW);
    await run(phone, server.api);
    const guest = memoryStore();
    begin(guest, "mine", 1, NOW + 5);
    begin(guest, "both", 3, NOW + 5);
    const report = await run(guest, server.api);
    expect(report.replaced).toBe(0);
    expect(shown(guest).sort()).toEqual(["both:3", "mine:1", "theirs:2"]);
    expect(server.calls).toContain("PUT mine null");
    await run(phone, server.api);
    expect(shown(phone).sort()).toEqual(["both:3", "mine:1", "theirs:2"]);
  });

  it("works on here without the connection, and sends it once there is one", async () => {
    const server = account();
    const site = memoryStore();
    begin(site, "a", 2, NOW);
    server.failWith({ kind: "offline" });
    const report = await run(site, server.api);
    expect(report.stopped).toBe(true);
    expect(shown(site)).toEqual(["a:2"]);
    server.failWith(null);
    await run(site, server.api);
    expect(server.records.get("a")).toMatchObject({ placed: 2 });
  });

  it("leaves a guest's lists on the device: the account says it has none for them", async () => {
    const server = account();
    const site = memoryStore();
    begin(site, "a", 2, NOW);
    server.failWith({ kind: "notSignedIn" });
    expect((await run(site, server.api)).stopped).toBe(true);
    expect(shown(site)).toEqual(["a:2"]);
    expect(site.read(startedSyncKey(UID))).toBe(JSON.stringify({ since: null, lists: {} }));
  });

  it("does not send again what the account refused, until it changes", async () => {
    const server = account();
    const site = memoryStore();
    begin(site, "a", 2, NOW);
    server.failWith({ kind: "invalid", field: "rows" } as ApiError, "keep");
    await run(site, server.api);
    server.failWith(null);
    server.calls.length = 0;
    await run(site, server.api);
    expect(server.calls).toEqual(["GET "]);
    begin(site, "a", 3, NOW + 1);
    await run(site, server.api);
    expect(server.calls).toContain("PUT a null");
  });
});

// Audit WB15/W10 (03.12): a Discard or a completion made offline came back with the connection.
describe("a list taken out of Continue while offline", () => {
  /** The site and the phone with list "a" begun on the site and taken in by the phone. */
  async function bothHave() {
    const server = account();
    const site = memoryStore();
    const phone = memoryStore();
    begin(site, "a", 3, NOW);
    await run(site, server.api);
    await run(phone, server.api);
    return { server, site, phone };
  }

  /** The phone changes the list at `at` while the site is offline, and its change reaches the account. */
  async function phoneEdits(server: ReturnType<typeof account>, phone: KeyValueStore, at: number) {
    server.failWith(null);
    begin(phone, "a", 4, at);
    await run(phone, server.api);
  }

  /** Every way of looking: both devices after the run, a second pass, and a cold open of each store. */
  async function everywhere(server: ReturnType<typeof account>, ...stores: KeyValueStore[]) {
    const seen: string[][] = [];
    for (let pass = 0; pass < 2; pass++) {
      for (const store of stores) {
        await run(store, server.api);
        seen.push(shown(store));
      }
    }
    // A fresh device reading the account, and each store read again by a sync that starts anew.
    const fresh = memoryStore();
    await run(fresh, server.api);
    seen.push(shown(fresh));
    return seen;
  }

  it("offlineDiscardOrCompletionReachesEveryDevice", async () => {
    // Discarded offline at NOW + 20; the phone's change at NOW + 10 is earlier and lands meanwhile.
    {
      const { server, site, phone } = await bothHave();
      server.failWith({ kind: "offline" });
      discardStarted(site, "a", UID, NOW + 20);
      expect((await run(site, server.api)).stopped).toBe(true);
      await phoneEdits(server, phone, NOW + 10);
      await run(site, server.api);
      expect(server.records.get("a")).toMatchObject({ removed: "discard" });
      expect(await everywhere(server, site, phone)).toEqual([[], [], [], [], []]);
    }
    // Completed offline (every card placed at NOW + 20); the same earlier change lands meanwhile.
    {
      const { server, site, phone } = await bothHave();
      server.failWith({ kind: "offline" });
      begin(site, "a", 10, NOW + 20);
      expect((await run(site, server.api)).stopped).toBe(true);
      await phoneEdits(server, phone, NOW + 10);
      await run(site, server.api);
      expect(server.records.get("a")).toMatchObject({ removed: "done" });
      expect(await everywhere(server, site, phone)).toEqual([[], [], [], [], []]);
    }
    // A change on the phone after the Discard is the later one: it stays, on both.
    {
      const { server, site, phone } = await bothHave();
      server.failWith({ kind: "offline" });
      discardStarted(site, "a", UID, NOW + 20);
      await run(site, server.api);
      await phoneEdits(server, phone, NOW + 30);
      await run(site, server.api);
      expect(server.records.get("a")).toMatchObject({ placed: 4 });
      expect(await everywhere(server, site, phone)).toEqual([
        ["a:4"],
        ["a:4"],
        ["a:4"],
        ["a:4"],
        ["a:4"],
      ]);
    }
  });

  it("keeps a list whose offline Discard was undone, and sends nothing of the Discard", async () => {
    const { server, site, phone } = await bothHave();
    server.failWith({ kind: "offline" });
    const undo = discardStarted(site, "a", UID, NOW + 20);
    await run(site, server.api);
    undo();
    server.failWith(null);
    server.calls.length = 0;
    await run(site, server.api);
    expect(server.calls.filter((call) => !call.startsWith("GET"))).toEqual([]);
    expect(await everywhere(server, site, phone)).toEqual([
      ["a:3"],
      ["a:3"],
      ["a:3"],
      ["a:3"],
      ["a:3"],
    ]);
  });
});

// Audit WB03/W02 (03.12): one browser, A then B. What A began is A's alone.
describe("the begun lists of another person on this browser", () => {
  it("are never sent up as this account's, nor shown in its Continue", async () => {
    const server = account();
    const site = memoryStore();
    // A began two lists here; a guest before anybody, one more.
    for (const [owner, id] of [
      ["a1", "theirs"],
      ["a1", "both"],
      [null, "guests"],
    ] as const) {
      site.write(
        draftKey(id, owner),
        JSON.stringify({
          listId: id,
          updatedAt: 7,
          itemCount: 10,
          title: `List ${id}`,
          savedAt: NOW,
          rows: [[0, 1], [], []],
        }),
      );
    }
    begin(site, "both", 3, NOW);
    await run(site, server.api);
    expect([...server.records.keys()]).toEqual(["both"]);
    expect(server.records.get("both")).toMatchObject({ rows: [[0, 1, 2], [], []] });
    expect(shown(site)).toEqual(["both:3"]);
    // A's own stay as they were, for A.
    expect(
      startedLists(site, new Set(), NOW + 60_000, "a1")
        .map((one) => one.listId)
        .sort(),
    ).toEqual(["both", "theirs"]);
  });
});

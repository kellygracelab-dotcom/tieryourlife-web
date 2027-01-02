import { describe, expect, it, vi } from "vitest";
import type { KeepBoardRequest, KeptBoard, KeptBoardEntry, Removal } from "../../api/boards";
import { ApiFailure } from "../../api/errors";
import { memoryStore } from "../../lib/storage";
import {
  addToPool,
  isBehind,
  liveItems,
  newBoard,
  rename,
  setCoverFocus,
  setFavourite,
  setPublishedBase,
  type Board,
} from "./model";
import { boardsRepository } from "./repository";
import { fingerprintOf, withoutSorted } from "./fingerprint";
import { olderBase, syncBoards, type BoardsApi, type PublishedEntry } from "./sync";
import { syncRecords } from "./syncRecords";
import { stampOf } from "../play/syncedGames";

const uids = (prefix = "u") => {
  let n = 0;
  return () => `${prefix}${n++}`;
};

/** A board with two cards in the pool. */
const films = (uid = "films", title = "Films"): Board => {
  const next = uids(`${uid}-`);
  return addToPool(
    newBoard(uid, title, 100, next),
    ["Dune", "Heat"].map((name) => ({ title: name, imageUrl: null })),
    100,
    next,
  );
};

/** A published list by its id alone names no board, as one published before the server kept it. */
const entryOfList = (list: string | PublishedEntry): PublishedEntry =>
  typeof list === "string" ? { id: list, boardUid: null, updatedAt: 0 } : list;

/** The account, in memory: what it keeps, what it was asked, and a way to make it refuse. */
function fakeAccount(published: (string | PublishedEntry)[] | null = []) {
  const kept = new Map<string, KeptBoard>();
  const keeps: { uid: string; request: KeepBoardRequest }[] = [];
  const forgotten: string[] = [];
  const removals: Removal[] = [];
  let conflictWith: KeptBoard | null = null;
  const entryOf = (board: KeptBoard): KeptBoardEntry => ({
    uid: board.uid,
    revision: board.revision,
    updatedAt: board.updatedAt,
    deviceName: board.deviceName,
    deleted: board.deleted,
    ...(board.removal === undefined ? {} : { removal: board.removal }),
    fingerprint: board.fingerprint,
    title: board.title,
    itemCount: board.items.length,
    ...(board.favouriteChangedAt === undefined
      ? {}
      : { favouritedAt: board.favouritedAt ?? null, favouriteChangedAt: board.favouriteChangedAt }),
  });
  const api: BoardsApi = {
    index: () => Promise.resolve({ boards: [...kept.values()].map(entryOf), next: null }),
    board: (uid) => {
      const board = kept.get(uid);
      return board === undefined
        ? Promise.reject(new ApiFailure({ kind: "notFound" }))
        : Promise.resolve(board);
    },
    keep: (uid, request) => {
      keeps.push({ uid, request });
      if (conflictWith !== null) {
        const theirs = conflictWith;
        conflictWith = null;
        return Promise.reject(new ApiFailure({ kind: "conflict", board: theirs }));
      }
      const was = kept.get(uid);
      const revision = (was?.revision ?? 0) + 1;
      // As the server keeps the star (Proxy #194): the later change, the one
      // sent on a tie, and the stored one when a write says nothing of it.
      const { favouritedAt, favouriteChangedAt, ...content } = request;
      const sent =
        favouriteChangedAt !== undefined &&
        (was?.favouriteChangedAt === undefined || favouriteChangedAt >= was.favouriteChangedAt);
      const star = sent
        ? { favouritedAt: favouritedAt ?? null, favouriteChangedAt }
        : was?.favouriteChangedAt === undefined
          ? {}
          : { favouritedAt: was.favouritedAt ?? null, favouriteChangedAt: was.favouriteChangedAt };
      kept.set(uid, {
        ...content,
        ...star,
        uid,
        revision,
        updatedAt: 500 + revision,
        deleted: false,
      });
      return Promise.resolve({ uid, revision });
    },
    forget: (uid, removal) => {
      forgotten.push(uid);
      removals.push(removal);
      const was = kept.get(uid);
      if (was !== undefined) {
        kept.set(uid, { ...was, deleted: true, removal, revision: was.revision + 1 });
      }
      return Promise.resolve();
    },
    published: () => Promise.resolve(published === null ? null : published.map(entryOfList)),
  };
  /** A board the account holds as if another device wrote it. */
  const holds = (board: Board, revision = 1, deviceName = "Pixel 7", fingerprint = "theirs") => {
    kept.set(board.uid, {
      ...board,
      revision,
      updatedAt: 900,
      deviceName,
      deleted: false,
      fingerprint,
    });
  };
  return {
    api,
    kept,
    keeps,
    forgotten,
    removals,
    holds,
    refuseNextWith: (board: KeptBoard) => {
      conflictWith = board;
    },
  };
}

const setUp = (published: (string | PublishedEntry)[] | null = []) => {
  const store = memoryStore();
  const repository = boardsRepository(store);
  const records = syncRecords(store, "me");
  const account = fakeAccount(published);
  const run = (extra: Partial<Parameters<typeof syncBoards>[0]> = {}) =>
    syncBoards({
      repository,
      api: account.api,
      records,
      deviceName: "Chrome on Linux",
      now: () => 1000,
      nextUid: uids("new-"),
      ...extra,
    });
  return { repository, records, account, run };
};

describe("syncBoards", () => {
  function legacyGame() {
    const board = addToPool(
      films(),
      Array.from({ length: 89 }, (_, i) => ({ title: "Member " + i, imageUrl: null })),
      200,
      uids("extra-"),
    );
    const play: NonNullable<Board["play"]> = {
      kind: "swiss",
      count: 91,
      seed: 37,
      refine: false,
      ids: board.items.map((item) => item.uid),
      history: [[0, 1, 1]],
      round: 1,
      startedAt: 201,
      scope: [board.tiers.find((tier) => tier.isPool)!.uid],
    };
    return { board, play };
  }

  it("sends a game of a kind it does not know back as it came, and drops it only for a game started here", async () => {
    const { repository, account, run } = setUp();
    const later = { kind: "elo", count: 2, ids: ["x", "y"], nested: { at: [1, null] } };
    account.holds({ ...films(), play: later } as unknown as Board);
    await run();
    const here = repository.get("films")!;
    expect(here.play).toBeNull();
    expect(here.otherPlay).toEqual(later);
    repository.save(rename(here, "Films, renamed", 1001));
    await run();
    expect(account.keeps.at(-1)?.request.play).toEqual(later);
  });

  it("never sends this device's note of its last game write, nor takes one from the account (QA 22.12, Д1)", async () => {
    const { repository, account, run } = setUp();
    const { board, play } = legacyGame();
    const note = { at: 300, play: "stamp" };
    repository.save({ ...board, play, playSavedAt: note });
    await run();
    const sent = account.keeps.at(-1)?.request;
    expect(sent?.play).toEqual(play);
    expect(sent).not.toHaveProperty("playSavedAt");
    expect(JSON.stringify(sent)).not.toContain("stamp");
    expect(repository.get(board.uid)?.playSavedAt).toEqual(note);

    const other = setUp();
    other.account.holds({ ...board, play, playSavedAt: note });
    await other.run();
    expect(other.repository.get(board.uid)?.play).toEqual(play);
    expect(other.repository.get(board.uid)).not.toHaveProperty("playSavedAt");
  });

  it("recovers a preserved game once even at a known revision, keeps it on rename and clears it on finish", async () => {
    const { repository, records, account, run } = setUp();
    const { board, play } = legacyGame();
    const renamed = rename(board, "Legacy rename", 202);
    repository.save(renamed);
    records.remember({ uid: renamed.uid, revision: 2, fingerprint: await fingerprintOf(renamed) });
    const marker = "game-v1:" + "a".repeat(64);
    account.holds({ ...renamed, play }, 2, "Old phone", marker);
    const get = vi.spyOn(account.api, "board");
    await run();
    expect(repository.get(renamed.uid)?.play).toEqual(play);
    expect(records.all()[0]?.remoteFingerprint).toBe(marker);
    await run();
    expect(get).toHaveBeenCalledTimes(1);
    expect(account.keeps).toHaveLength(0);
    const recovered = rename(repository.get(renamed.uid)!, "Another title", 203);
    repository.save(recovered);
    await run();
    expect(account.keeps.at(-1)?.request.play).toEqual(play);
    expect(records.all()[0]?.remoteFingerprint).toBeUndefined();
    repository.save({ ...recovered, play: null });
    await run();
    expect(account.keeps.at(-1)?.request.play).toBeNull();
    expect(get).toHaveBeenCalledTimes(1);
  });

  it("keeps a changed local board and a playable copy of a previously unseen server game", async () => {
    const { repository, records, account, run } = setUp();
    const { board, play } = legacyGame();
    repository.save(rename(board, "Offline rename", 204));
    records.remember({ uid: board.uid, revision: 2, fingerprint: await fingerprintOf(board) });
    account.holds({ ...board, play }, 2, "Old phone", "game-v1:" + "b".repeat(64));
    await run();
    expect(repository.get(board.uid)?.title).toBe("Offline rename");
    const copy = repository.all().find((b) => b.uid !== board.uid)!;
    expect(copy.play?.ids).toEqual(copy.items.map((item) => item.uid));
    expect(copy.play?.ids[0]).not.toBe(play.ids[0]);
    expect(copy.play?.scope).toEqual([copy.tiers.find((tier) => tier.isPool)!.uid]);
    expect(copy.play?.history).toEqual(play.history);
    await run();
    expect(repository.all()).toHaveLength(2);
    expect(account.kept.get(copy.uid)?.play).toEqual(copy.play);
  });

  it("backs up source positions and a private choice, including a legacy writer's combined state hash", async () => {
    const { repository, records, account, run } = setUp();
    const base = films();
    const source = {
      ...base,
      takenFrom: "SRC",
      origin: { listId: "SRC", version: 33 },
      rankingChoice: "private" as const,
      items: base.items.map((item, sourceIndex) => ({ ...item, sourceIndex })),
    };
    repository.save(base);
    records.remember({ uid: base.uid, revision: 1, fingerprint: await fingerprintOf(base) });
    account.holds(source, 1, "Old device", "state-v1:" + "c".repeat(64));
    await run();
    expect(repository.get(base.uid)).toMatchObject({
      origin: source.origin,
      takenFrom: "SRC",
      rankingChoice: "private",
      items: [{ sourceIndex: 0 }, { sourceIndex: 1 }],
    });
    expect(records.all()[0]?.remoteFingerprint).toMatch(/^state-v1:/);
    const got = repository.get(base.uid)!;
    repository.save({ ...got, rankingChoice: "ranking" });
    await run();
    expect(account.keeps.at(-1)?.request).toMatchObject({
      origin: source.origin,
      rankingChoice: "ranking",
      items: [{ sourceIndex: 0 }, { sourceIndex: 1 }],
    });
  });

  it("sends a board the account has never seen, and writes down the agreement", async () => {
    const { repository, records, account, run } = setUp();
    repository.save(films());
    expect(await run()).toEqual({
      carried: 1,
      refused: 0,
      refusals: [],
      deferred: 0,
      cancelled: false,
    });
    expect(account.keeps).toHaveLength(1);
    const { uid, request } = account.keeps[0]!;
    expect(uid).toBe("films");
    // A first write says nothing of a revision: the key is absent, not null.
    expect(request).not.toHaveProperty("basedOn");
    expect(JSON.stringify(request)).not.toContain("basedOn");
    expect(request.play).toBeNull();
    expect(request.deviceName).toBe("Chrome on Linux");
    expect(request.fingerprint).toMatch(/^[0-9a-f]{64}$/);
    expect(request.items.map((item) => item.title)).toEqual(["Dune", "Heat"]);
    expect(request.tiers.filter((tier) => tier.isPool)).toHaveLength(1);
    // Nothing of this device's travels; a board never starred says nothing of a star.
    expect(request).not.toHaveProperty("editedAt");
    expect(request).not.toHaveProperty("favouritedAt");
    expect(request).not.toHaveProperty("favouriteChangedAt");
    expect(request).not.toHaveProperty("topic");
    expect(request).not.toHaveProperty("takenFrom");
    expect(request).not.toHaveProperty("rankingOf");
    expect(records.all()).toEqual([
      {
        uid: "films",
        revision: 1,
        fingerprint: request.fingerprint,
        // No card has words of the person's own, as agreed at that revision.
        notes: {},
        notesSeen: 1,
      },
    ]);
    expect(records.lastSyncedAt()).toBe(1000);

    // A second run with nothing changed sends nothing: the one step is writing
    // down that both sides still agree.
    expect(await run()).toEqual({
      carried: 1,
      refused: 0,
      refusals: [],
      deferred: 0,
      cancelled: false,
    });
    expect(account.keeps).toHaveLength(1);
  });

  it("sends a picture's credit up and brings it down, and leaves it out where there is none", async () => {
    const { repository, account, run } = setUp();
    const board = films();
    repository.save({
      ...board,
      items: board.items.map((item) =>
        item.title === "Dune"
          ? {
              ...item,
              credit:
                "Commons contributor ".repeat(25) +
                "CC BY 4.0 https://creativecommons.org/licenses/by/4.0/",
            }
          : item,
      ),
    });
    await run();
    const [dune, heat] = account.keeps[0]!.request.items;
    expect(dune).toMatchObject({
      title: "Dune",
      credit:
        "Commons contributor ".repeat(25) +
        "CC BY 4.0 https://creativecommons.org/licenses/by/4.0/",
    });
    expect(heat).not.toHaveProperty("credit");

    const there = setUp();
    const theirs = films("theirs");
    there.account.holds({
      ...theirs,
      items: theirs.items.map((item) =>
        item.title === "Dune"
          ? {
              ...item,
              credit:
                "Commons contributor ".repeat(25) +
                "CC BY 4.0 https://creativecommons.org/licenses/by/4.0/",
            }
          : item,
      ),
    });
    await there.run();
    expect(there.repository.get("theirs")!.items.map((item) => item.credit)).toEqual([
      "Commons contributor ".repeat(25) + "CC BY 4.0 https://creativecommons.org/licenses/by/4.0/",
      null,
    ]);
  });

  it("sends a picture's attribution up and brings it down, and leaves it out where there is none", async () => {
    const tmdb = { source: "tmdb", link: "https://www.themoviedb.org/movie/438631" };
    const withPictures = (board: Board): Board => ({
      ...board,
      items: board.items.map((item) =>
        item.title === "Dune"
          ? { ...item, imageUrl: "https://image.tmdb.org/t/p/w500/d.jpg", attribution: tmdb }
          : { ...item, imageUrl: "https://x/h.jpg" },
      ),
    });
    const { repository, account, run } = setUp();
    repository.save(withPictures(films()));
    await run();
    const [dune, heat] = account.keeps[0]!.request.items;
    expect(dune).toMatchObject({ title: "Dune", attribution: tmdb });
    expect(heat).not.toHaveProperty("attribution");

    const there = setUp();
    there.account.holds(withPictures(films("theirs")));
    await there.run();
    const [down, other] = there.repository.get("theirs")!.items;
    expect(down?.attribution).toEqual(tmdb);
    expect(other).not.toHaveProperty("attribution");
  });

  it("sends a card's focus up, null for a picture at its default, and brings it down", async () => {
    const focus = { x: 0.3, y: 0.15, zoom: 2 };
    const placed = (board: Board): Board => ({
      ...board,
      items: board.items.map((item) =>
        item.title === "Dune"
          ? { ...item, imageUrl: "https://x/d.jpg", pictureFocus: focus }
          : { ...item, imageUrl: "https://x/h.jpg" },
      ),
    });
    const { repository, account, run } = setUp();
    repository.save(placed(films()));
    await run();
    const [dune, heat] = account.keeps[0]!.request.items;
    expect(dune).toMatchObject({ title: "Dune", pictureFocus: focus });
    expect(heat).toMatchObject({ pictureFocus: null });

    const there = setUp();
    there.account.holds(placed(films("theirs")));
    await there.run();
    const [down, other] = there.repository.get("theirs")!.items;
    expect(down?.pictureFocus).toEqual(focus);
    expect(other).not.toHaveProperty("pictureFocus");
  });

  // CONTRACT, Boards (since 14.12.2026): the version of its list a board's content stands on.
  it("sends what a public board knows of its list with its content, null when it knows none", async () => {
    const { repository, account, run } = setUp(["L1", "L2"]);
    repository.save({
      ...films(),
      publishedId: "L1",
      publishedRevision: 4,
      publishedTopicId: "t1",
    });
    repository.save({ ...films("unknown"), publishedId: "L2" });
    repository.save(films("private"));
    await run();
    const sent = (uid: string) => account.keeps.find((keep) => keep.uid === uid)!.request;
    expect(sent("films")).toMatchObject({ publishedRevision: 4, topicId: "t1" });
    expect(sent("unknown")).toHaveProperty("publishedRevision", null);
    expect(sent("unknown")).not.toHaveProperty("topicId");
    expect(sent("private")).not.toHaveProperty("publishedRevision");
    expect(sent("private")).not.toHaveProperty("topicId");
  });

  it("takes the account's version with the version of its list it was learnt for", async () => {
    const { repository, account, run } = setUp(["L1"]);
    repository.save({ ...films(), publishedId: "L1", publishedRevision: 2 });
    await run();
    const theirs = account.kept.get("films")!;
    account.kept.set("films", {
      ...theirs,
      revision: 2,
      title: "Their name",
      fingerprint: "other",
      publishedRevision: 6,
      topicId: "t2",
    });
    await run();
    expect(repository.get("films")).toMatchObject({
      title: "Their name",
      publishedRevision: 6,
      publishedTopicId: "t2",
    });
  });

  // Review 14.12, 1: an Update after the content went up moves only the version.
  it("sends a version learnt after the content went up, though the content is the same", async () => {
    const { repository, account, run } = setUp(["L1"]);
    repository.save({ ...films(), publishedId: "L1", publishedRevision: 3 });
    await run();
    expect(account.keeps).toHaveLength(1);
    // Nothing new: no write.
    await run();
    expect(account.keeps).toHaveLength(1);
    // An Update answered 4: the board stands on it now, its content unchanged.
    repository.save(setPublishedBase(repository.get("films")!, 4, "t1"));
    await run();
    expect(account.keeps).toHaveLength(2);
    expect(account.keeps[1]!.request).toMatchObject({ publishedRevision: 4, topicId: "t1" });
    expect(account.kept.get("films")).toMatchObject({ publishedRevision: 4 });
    // Agreed: the next run sends nothing.
    await run();
    expect(account.keeps).toHaveLength(2);
  });

  it("keeps the account's version as agreed when it brings a board down", async () => {
    const { repository, account, run } = setUp(["L1"]);
    account.holds({ ...films(), publishedId: "L1", publishedRevision: 6, publishedTopicId: null });
    await run();
    expect(repository.get("films")).toMatchObject({ publishedRevision: 6 });
    await run();
    expect(account.keeps).toHaveLength(0);
  });

  it("gives one content made of two copies the older version either knew", () => {
    const here = { ...films(), publishedId: "L1", publishedRevision: 7, publishedTopicId: "a" };
    const there = { ...films(), publishedId: "L1", publishedRevision: 5, publishedTopicId: null };
    expect(olderBase(here, there)).toEqual({ publishedRevision: 5, publishedTopicId: null });
    expect(olderBase(there, here)).toEqual({});
    expect(olderBase(here, { ...there, publishedId: "L2" })).toEqual({});
    expect(olderBase(here, { ...there, publishedRevision: undefined })).toEqual({});
  });

  it("sends a board changed here over the revision it was working from", async () => {
    const { repository, account, run } = setUp();
    repository.save(films());
    await run();
    repository.save(rename(repository.get("films")!, "Films I like", 200));
    expect(await run()).toEqual({
      carried: 1,
      refused: 0,
      refusals: [],
      deferred: 0,
      cancelled: false,
    });
    expect(account.keeps[1]).toMatchObject({
      uid: "films",
      request: { basedOn: 1, title: "Films I like" },
    });
  });

  it("offers Update for a ranking moved on another device, and not for one only renamed", async () => {
    const { repository, account, run } = setUp();
    repository.save(films());
    await run();
    const here = repository.get("films")!;
    repository.save({
      ...here,
      takenFrom: "src",
      rankingOf: "src",
      publishedEditedAt: here.editedAt,
    });
    const arrives = async (change: object) => {
      const theirs = account.kept.get("films")!;
      account.kept.set("films", {
        ...theirs,
        ...change,
        revision: theirs.revision + 1,
        fingerprint: `other${theirs.revision}`,
      });
      await run();
      return isBehind(repository.get("films")!);
    };
    expect(await arrives({ title: "Their name" })).toBe(false);
    const [first, ...rest] = account.kept.get("films")!.items;
    expect(await arrives({ items: [{ ...first!, title: "Moved elsewhere" }, ...rest] })).toBe(true);
    // Renamed once more, it still has the change to send.
    expect(await arrives({ title: "Another name" })).toBe(true);
  });

  it("takes the account's version when only the account moved on, and keeps the star, sent since, and the topic", async () => {
    const { repository, records, account, run } = setUp();
    repository.save(films());
    await run();
    const topic = { id: "t1", name: "Sci-fi" };
    // Where it was saved from, and the ranking it is out as, are this device's too.
    repository.save({
      ...setFavourite(repository.get("films")!, 7, 7),
      topic,
      takenFrom: "src",
      rankingOf: "src",
    });
    // Another device renamed it: revision 2 on the account.
    const theirs = account.kept.get("films")!;
    account.kept.set("films", {
      ...theirs,
      revision: 2,
      title: "Their name",
      fingerprint: "other",
    });
    expect(await run()).toEqual({
      carried: 1,
      refused: 0,
      refusals: [],
      deferred: 0,
      cancelled: false,
    });
    const board = repository.get("films")!;
    expect(board.title).toBe("Their name");
    expect(board.favouritedAt).toBe(7);
    expect(board.topic).toEqual(topic);
    expect(board).toMatchObject({ takenFrom: "src", rankingOf: "src" });
    // Their copy said nothing of a star: ours goes up on the revision just taken.
    expect(account.keeps.at(-1)).toMatchObject({
      uid: "films",
      request: { basedOn: 2, title: "Their name", favouritedAt: 7, favouriteChangedAt: 7 },
    });
    expect(records.all()[0]).toMatchObject({ revision: 3, favouriteChangedAt: 7 });
  });

  it("sends a star given here on its own, once, without making it an edit", async () => {
    const { repository, records, account, run } = setUp(["p1"]);
    const out = { ...films(), publishedId: "p1", publishedEditedAt: 100 };
    repository.save(out);
    await run();
    const fingerprint = account.keeps[0]!.request.fingerprint;
    repository.save(setFavourite(repository.get("films")!, 2000, 2000));
    const starred = repository.get("films")!;
    // Not an edit: the edit time stays, and the published list is not behind for it.
    expect(starred.editedAt).toBe(out.editedAt);
    expect(isBehind(starred)).toBe(false);
    expect(await fingerprintOf(starred)).toBe(fingerprint);

    expect(await run()).toMatchObject({ carried: 1, refused: 0 });
    expect(account.keeps).toHaveLength(2);
    expect(account.keeps[1]).toMatchObject({
      uid: "films",
      request: { basedOn: 1, fingerprint, favouritedAt: 2000, favouriteChangedAt: 2000 },
    });
    expect(account.kept.get("films")).toMatchObject({ favouritedAt: 2000, revision: 2 });
    expect(records.all()).toEqual([
      {
        uid: "films",
        revision: 2,
        fingerprint,
        favouriteChangedAt: 2000,
        notes: {},
        notesSeen: 2,
      },
    ]);
    expect(repository.get("films")).toEqual(starred);

    // Taken off again: that goes up too, as null.
    repository.save(setFavourite(repository.get("films")!, null, 3000));
    await run();
    expect(account.keeps.at(-1)?.request).toMatchObject({
      favouritedAt: null,
      favouriteChangedAt: 3000,
    });
    // Nothing more to say: the next run sends nothing.
    await run();
    expect(account.keeps).toHaveLength(3);
  });

  it("sends a star given before the account kept stars once, from when it was given", async () => {
    const { repository, records, account, run } = setUp();
    repository.save(films());
    await run();
    // Starred by a site that kept the star to itself: no time it changed at.
    repository.save({ ...repository.get("films")!, favouritedAt: 50 });
    await run();
    expect(account.keeps.at(-1)?.request).toMatchObject({
      basedOn: 1,
      favouritedAt: 50,
      favouriteChangedAt: 50,
    });
    expect(records.all()[0]?.favouriteChangedAt).toBe(50);
    await run();
    expect(account.keeps).toHaveLength(2);
  });

  it("takes a star changed later on another device from the index, without reading it as an edit", async () => {
    const { repository, records, account, run } = setUp(["p1"]);
    const out = { ...films(), publishedId: "p1", publishedEditedAt: 100 };
    repository.save(out);
    await run();
    // The phone starred it: a new revision, the same contents.
    const kept = account.kept.get("films")!;
    account.kept.set("films", {
      ...kept,
      revision: 2,
      deviceName: "Pixel 7",
      favouritedAt: 4000,
      favouriteChangedAt: 4000,
    });
    expect(await run()).toMatchObject({ carried: 1, refused: 0 });
    const board = repository.get("films")!;
    expect(board).toEqual({ ...out, favouritedAt: 4000, favouriteChangedAt: 4000 });
    expect(isBehind(board)).toBe(false);
    // Nothing went back: the star was theirs, and nothing else moved.
    expect(account.keeps).toHaveLength(1);
    expect(records.all()[0]).toMatchObject({ revision: 2, favouriteChangedAt: 4000 });

    // Then taken off there.
    account.kept.set("films", {
      ...account.kept.get("films")!,
      revision: 3,
      favouritedAt: null,
      favouriteChangedAt: 5000,
    });
    await run();
    expect(repository.get("films")).toMatchObject({ favouritedAt: null, favouriteChangedAt: 5000 });
    expect(account.keeps).toHaveLength(1);
  });

  it("keeps a star changed here later than the account's, and sends it over theirs", async () => {
    const { repository, account, run } = setUp();
    repository.save(films());
    await run();
    repository.save(setFavourite(repository.get("films")!, 6000, 6000));
    // Meanwhile the phone took off an older star of its own.
    account.kept.set("films", {
      ...account.kept.get("films")!,
      revision: 2,
      favouritedAt: null,
      favouriteChangedAt: 5500,
    });
    await run();
    expect(repository.get("films")?.favouritedAt).toBe(6000);
    expect(account.keeps.at(-1)).toMatchObject({
      request: { basedOn: 2, favouritedAt: 6000, favouriteChangedAt: 6000 },
    });
    expect(account.kept.get("films")).toMatchObject({ favouritedAt: 6000, revision: 3 });
  });

  it("takes the account's version with its star when that changed later", async () => {
    const { repository, account, run } = setUp();
    repository.save(films());
    await run();
    repository.save(setFavourite(repository.get("films")!, 7, 7));
    account.kept.set("films", {
      ...account.kept.get("films")!,
      revision: 2,
      title: "Their name",
      fingerprint: "other",
      favouritedAt: null,
      favouriteChangedAt: 8,
    });
    await run();
    expect(repository.get("films")).toMatchObject({
      title: "Their name",
      favouritedAt: null,
      favouriteChangedAt: 8,
    });
    // Theirs was the later star: nothing goes back.
    expect(account.keeps).toHaveLength(1);
  });

  it("writes again with the later star when the account refuses a write behind it", async () => {
    const { repository, records, account, run } = setUp();
    repository.save(films());
    await run();
    repository.save(setFavourite(repository.get("films")!, 2000, 2000));
    // The index still says revision 1; the write finds revision 5 there, the
    // same contents with an older star taken off.
    const behind: KeptBoard = {
      ...account.kept.get("films")!,
      revision: 5,
      favouritedAt: null,
      favouriteChangedAt: 1500,
    };
    account.refuseNextWith(behind);
    expect(await run()).toMatchObject({ carried: 1, refused: 0 });
    expect(account.keeps.slice(-2).map((keep) => keep.request.basedOn)).toEqual([1, 5]);
    expect(account.keeps.at(-1)?.request).toMatchObject({
      favouritedAt: 2000,
      favouriteChangedAt: 2000,
    });
    expect(repository.all()).toHaveLength(1);
    expect(repository.get("films")?.favouritedAt).toBe(2000);
    expect(records.all()[0]?.favouriteChangedAt).toBe(2000);
  });

  it("takes the later star from a refusal and sends it with the edit made here", async () => {
    const { repository, account, run } = setUp();
    repository.save(films());
    await run();
    const agreed = account.keeps[0]!.request.fingerprint;
    repository.save(rename(setFavourite(repository.get("films")!, 2000, 2000), "Mine", 2100));
    // Written again elsewhere with the contents agreed on, and a later star taken off.
    account.refuseNextWith({
      ...account.kept.get("films")!,
      revision: 2,
      deviceName: "Pixel 7",
      fingerprint: agreed,
      favouritedAt: null,
      favouriteChangedAt: 2500,
    });
    await run();
    expect(account.keeps.at(-1)?.request).toMatchObject({
      basedOn: 2,
      title: "Mine",
      favouritedAt: null,
      favouriteChangedAt: 2500,
    });
    expect(repository.all()).toHaveLength(1);
    expect(repository.get("films")).toMatchObject({
      title: "Mine",
      favouritedAt: null,
      favouriteChangedAt: 2500,
    });
  });

  it("gives a copy kept after a conflict no star: the star stays with the board it was given to", async () => {
    const { repository, account, run } = setUp();
    repository.save(films());
    await run();
    repository.save(rename(repository.get("films")!, "Mine", 200));
    account.kept.set("films", {
      ...account.kept.get("films")!,
      revision: 2,
      title: "Theirs",
      fingerprint: "elsewhere",
      favouritedAt: 300,
      favouriteChangedAt: 300,
    });
    await run();
    const copy = repository.all().find((board) => board.uid !== "films")!;
    expect(copy.favouritedAt).toBeNull();
    expect(copy.favouriteChangedAt).toBeUndefined();
    expect(repository.get("films")).toMatchObject({ title: "Mine", favouritedAt: 300 });
  });

  it("never writes down, nor later takes out of the account, a board the browser would not keep", async () => {
    const store = memoryStore();
    // A browser whose storage is full: the big board does not fit, the small record still does.
    const full = {
      ...store,
      write: (key: string, value: string) =>
        key.endsWith(":big") ? false : store.write(key, value),
    };
    const repository = boardsRepository(full);
    const records = syncRecords(store, "me");
    const account = fakeAccount();
    account.holds(films("big", "Everything I watched"));
    account.holds(films("small", "Snacks"));
    const run = () =>
      syncBoards({
        repository,
        api: account.api,
        records,
        deviceName: "Chrome on Linux",
        now: () => 1000,
        nextUid: uids("new-"),
      }).catch(() => null);
    await run();
    expect(records.all().map((record) => record.uid)).not.toContain("big");
    await run();
    expect(account.forgotten).toEqual([]);
    expect(account.kept.get("big")?.deleted).toBe(false);
  });

  describe("a browser that holds a refused board only for the visit", () => {
    /**
     * As the browser's own store does: a write that does not fit is held in
     * memory, read back for the visit, and gone after a reload.
     */
    const fullFor = (refused: (key: string) => boolean) => {
      const disk = memoryStore();
      const visit = () => {
        const held = new Map<string, string>();
        const store = {
          read: (key: string) => held.get(key) ?? disk.read(key),
          write: (key: string, value: string) => {
            if (refused(key)) {
              held.set(key, value);
              return false;
            }
            held.delete(key);
            return disk.write(key, value);
          },
          remove: (key: string) => {
            held.delete(key);
            disk.remove(key);
          },
          keys: () => [...new Set([...(disk.keys?.() ?? []), ...held.keys()])],
          heldOnly: (key: string) => held.has(key),
        };
        return { repository: boardsRepository(store), records: syncRecords(disk, "me") };
      };
      return { disk, visit };
    };

    const runOn = (
      on: {
        repository: ReturnType<typeof boardsRepository>;
        records: ReturnType<typeof syncRecords>;
      },
      api: BoardsApi,
    ) =>
      syncBoards({
        repository: on.repository,
        api,
        records: on.records,
        deviceName: "Chrome on Linux",
        now: () => 1000,
        nextUid: uids("new-"),
      }).catch(() => null);

    it("never agrees about a board from the account the browser would not keep, and the next visit leaves it in the account", async () => {
      const account = fakeAccount();
      // Sent by another device, with its real fingerprint.
      const first = setUp();
      first.repository.save(films("big", "Everything I watched"));
      await first.run({ api: account.api });

      const full = fullFor((key) => key.endsWith(":big"));
      const today = full.visit();
      await runOn(today, account.api);
      // Held for the visit, so the shelf shows it, and a second run finds it the same as the account's.
      expect(today.repository.get("big")).not.toBeNull();
      await runOn(today, account.api);
      // Agreed on for the visit, never on the disk.
      expect(today.records.all().map((record) => record.uid)).toContain("big");
      expect(
        syncRecords(full.disk, "me")
          .all()
          .map((record) => record.uid),
      ).not.toContain("big");

      await runOn(full.visit(), account.api);
      expect(account.forgotten).toEqual([]);
      expect(account.kept.get("big")?.deleted).toBe(false);
    });

    it("sends edit after edit of a board the browser would not keep, and the account keeps one board", async () => {
      const account = fakeAccount();
      let refusing = false;
      const full = fullFor((key) => refusing && key.endsWith(":films"));
      const today = full.visit();
      today.repository.save(films());
      await runOn(today, account.api);

      refusing = true;
      for (const title of ["One", "Two", "Three"]) {
        today.repository.save(rename(today.repository.get("films")!, title, 2000));
        await runOn(today, account.api);
        await runOn(today, account.api);
      }
      expect(account.kept.size).toBe(1);
      expect(account.kept.get("films")?.title).toBe("Three");
      expect(today.repository.all().filter((board) => board.deletedAt === null)).toHaveLength(1);
    });

    it("leaves one copy of theirs for a conflict on a board the browser would not keep", async () => {
      const account = fakeAccount();
      let refusing = false;
      const full = fullFor((key) => refusing && !key.includes("sync"));
      const today = full.visit();
      today.repository.save(films());
      await runOn(today, account.api);

      // Another device renamed it; here it was renamed too, into a full store.
      const theirs = account.kept.get("films")!;
      account.kept.set("films", { ...theirs, revision: 2, title: "Theirs", fingerprint: "else" });
      refusing = true;
      today.repository.save(rename(today.repository.get("films")!, "Mine", 2000));
      for (let run = 0; run < 4; run += 1) await runOn(today, account.api);

      expect(account.kept.size).toBe(2);
      expect(account.kept.get("films")?.title).toBe("Mine");
      expect(today.repository.all()).toHaveLength(2);
    });

    it("sends theirs up as a copy before ours goes over it when the browser would not keep the copy, so a tab closed at once loses neither (audit WB06: W08)", async () => {
      const account = fakeAccount();
      let refusing = false;
      // Only the copy does not fit: the board itself and the records do.
      const full = fullFor((key) => refusing && key.includes(":new-"));
      const today = full.visit();
      today.repository.save(films());
      await runOn(today, account.api);

      const theirs = account.kept.get("films")!;
      account.kept.set("films", { ...theirs, revision: 2, title: "Theirs", fingerprint: "else" });
      today.repository.save(rename(today.repository.get("films")!, "Mine", 2000));
      refusing = true;
      // One run, and the tab is closed: what was held for the visit is gone.
      await runOn(today, account.api);
      const tomorrow = full.visit();

      const onDisk = tomorrow.repository.all().map((board) => board.title);
      const inAccount = [...account.kept.values()]
        .filter((entry) => !entry.deleted)
        .map((entry) => entry.title);
      expect(account.kept.get("films")?.title).toBe("Mine");
      expect([...onDisk, ...inAccount]).toContain("Theirs");
    });

    it("never agrees about an edit the browser would not keep, so the next visit takes the account's newer version", async () => {
      const account = fakeAccount();
      let refusing = false;
      const full = fullFor((key) => refusing && key.endsWith(":films"));
      const today = full.visit();
      today.repository.save(films());
      await runOn(today, account.api);
      expect(account.kept.get("films")?.revision).toBe(1);

      refusing = true;
      const edited = rename(today.repository.get("films")!, "Films I loved", 2000);
      expect(today.repository.save(edited)).toBe(false);
      await runOn(today, account.api);
      expect(account.kept.get("films")?.title).toBe("Films I loved");

      refusing = false;
      const tomorrow = full.visit();
      await runOn(tomorrow, account.api);
      // The older board left on the disk did not go up over the newer one.
      expect(account.kept.get("films")?.title).toBe("Films I loved");
      expect(tomorrow.repository.get("films")?.title).toBe("Films I loved");
    });
  });

  // QA A13: the phone's cover from its gallery is named by id, and the account kept nothing of it.
  it("brings down a cover of the person's own photo by id, shows it, and sends it back by id alone", async () => {
    const { repository, account, run } = setUp();
    const theirs = films("theirs", "From the phone");
    account.holds({
      ...theirs,
      coverImageUrl: null,
      coverImageUrls: [],
      coverPictureId: "gallery-1",
    });
    const resolvePicture = vi.fn((id: string) => Promise.resolve(`https://pictures/${id}`));
    await run({ resolvePicture });
    const board = repository.get("theirs")!;
    expect(board.coverPictureId).toBe("gallery-1");
    expect(board.coverImageUrl).toBe("https://pictures/gallery-1");
    expect(board.coverImageUrls).toEqual(["https://pictures/gallery-1"]);

    // Its address is this browser's: the id fingerprints, so nothing went back up.
    expect(account.keeps).toEqual([]);
    repository.save(rename(board, "Mine now", 5000));
    await run({ resolvePicture });
    const sent = account.keeps.at(-1)!.request;
    expect(sent.coverPictureId).toBe("gallery-1");
    expect(sent.coverImageUrl).toBeNull();
    expect(sent.coverImageUrls).toEqual([]);
    expect(JSON.stringify(sent)).not.toContain("pictures/gallery-1");
  });

  // Audit WB09 (AVW 3, 03.12): a card's own photo comes from the phone by id
  // alone, its address looked up here; the focus chosen there stays on it,
  // through the lookup and the next write, and goes back to the phone as it was.
  it("keeps the focus of a card's own photo that comes by id alone, there and back", async () => {
    const { repository, account, run } = setUp();
    const focus = { x: 0.2, y: 0.8, zoom: 2 };
    const theirs = films("theirs", "From the phone");
    const [first, ...rest] = theirs.items;
    account.holds({
      ...theirs,
      items: [{ ...first!, pictureId: "photo-test", imageUrl: null, pictureFocus: focus }, ...rest],
    });
    const resolvePicture = vi.fn((id: string) => Promise.resolve(`https://pictures/${id}`));
    await run({ resolvePicture });
    const card = repository.get("theirs")!.items.find((item) => item.uid === first!.uid)!;
    expect(card).toMatchObject({ pictureId: "photo-test", pictureFocus: focus });
    expect(card.imageUrl).toBe("https://pictures/photo-test");

    repository.save(rename(repository.get("theirs")!, "Mine now", 5000));
    await run({ resolvePicture });
    const sent = account.keeps.at(-1)!.request.items.find((item) => item.uid === first!.uid)!;
    expect(sent).toMatchObject({ pictureId: "photo-test", pictureFocus: focus });

    // Put back in the middle here, it goes as null: the phone takes it off too.
    const board = repository.get("theirs")!;
    repository.save({
      ...rename(board, "Mine again", 6000),
      items: board.items.map((item) =>
        item.uid === first!.uid ? { ...item, pictureFocus: undefined } : item,
      ),
    });
    await run({ resolvePicture });
    const cleared = account.keeps.at(-1)!.request.items.find((item) => item.uid === first!.uid)!;
    expect(cleared.pictureFocus).toBeNull();
  });

  // CONTRACT, Cover focus: it travels with the board, null for the middle.
  it("brings down a cover's focus and sends it back, null once it is the middle again", async () => {
    const { repository, account, run } = setUp();
    account.holds({
      ...films("theirs", "From the phone"),
      coverImageUrl: "https://x/p.jpg",
      coverImageUrls: ["https://x/p.jpg"],
      coverFocus: { x: 0.3, y: 0.15, zoom: 2 },
    });
    await run();
    const board = repository.get("theirs")!;
    expect(board.coverFocus).toEqual({ x: 0.3, y: 0.15, zoom: 2 });
    repository.save(rename(board, "Mine now", 5000));
    await run();
    expect(account.keeps.at(-1)!.request.coverFocus).toEqual({ x: 0.3, y: 0.15, zoom: 2 });
    repository.save(setCoverFocus(repository.get("theirs")!, null, 6000));
    await run();
    expect(account.keeps.at(-1)!.request.coverFocus).toBeNull();
  });

  it("says no own-photo cover as null, so the account drops one a cover from the web replaced", async () => {
    const { repository, account, run } = setUp();
    repository.save({
      ...films(),
      coverImageUrl: "https://x/p.jpg",
      coverImageUrls: ["https://x/p.jpg"],
    });
    await run();
    const sent = account.keeps.at(-1)!.request;
    expect(sent.coverPictureId).toBeNull();
    expect(sent.coverImageUrl).toBe("https://x/p.jpg");
  });

  it("brings down a board this device has never had, with its pictures found by id", async () => {
    const { repository, account, run } = setUp();
    const theirs = films("theirs", "From the phone");
    const [dune] = liveItems(theirs);
    account.holds({
      ...theirs,
      items: theirs.items.map((item) =>
        item.uid === dune!.uid ? { ...item, pictureId: "pic-1", imageUrl: null } : item,
      ),
    });
    const resolvePicture = vi.fn((id: string) => Promise.resolve(`https://pictures/${id}`));
    expect(await run({ resolvePicture })).toEqual({
      carried: 1,
      refused: 0,
      refusals: [],
      deferred: 0,
      cancelled: false,
    });
    const board = repository.get("theirs")!;
    expect(board.title).toBe("From the phone");
    expect(board.arrivedFrom).toBeNull();
    expect(board.items.find((item) => item.uid === dune!.uid)?.imageUrl).toBe(
      "https://pictures/pic-1",
    );
    expect(resolvePicture).toHaveBeenCalledWith("pic-1");
    // Known now: the next run leaves it alone.
    expect(await run()).toEqual({
      carried: 0,
      refused: 0,
      refusals: [],
      deferred: 0,
      cancelled: false,
    });
  });

  it("keeps both when both sides changed: theirs as a copy named after their device, ours sent over theirs", async () => {
    const { repository, account, run } = setUp();
    repository.save(films());
    await run();
    repository.save(rename(repository.get("films")!, "Mine", 200));
    const theirs: KeptBoard = {
      ...account.kept.get("films")!,
      revision: 2,
      title: "Theirs",
      deviceName: "Pixel 7",
      fingerprint: "elsewhere",
      publishedId: "p1",
    };
    account.kept.set("films", theirs);
    expect(await run()).toEqual({
      carried: 1,
      refused: 0,
      refusals: [],
      deferred: 0,
      cancelled: false,
    });
    const all = repository.all();
    expect(all).toHaveLength(2);
    const copy = all.find((board) => board.uid !== "films")!;
    expect(copy.title).toBe("Theirs");
    expect(copy.arrivedFrom).toBe("Pixel 7");
    expect(copy.publishedId).toBeNull();
    // Every uid of the copy is new, so the two never meet on the account.
    expect(copy.uid).toMatch(/^new-/);
    expect(copy.tiers.every((tier) => tier.uid.startsWith("new-"))).toBe(true);
    expect(copy.items.every((item) => item.uid.startsWith("new-"))).toBe(true);
    expect(account.keeps.at(-1)).toMatchObject({
      uid: "films",
      request: { basedOn: 2, title: "Mine" },
    });
    expect(repository.get("films")?.title).toBe("Mine");
  });

  it("keeps both as well when the account moved on between the index and the write", async () => {
    const { repository, account, run } = setUp();
    repository.save(films());
    await run();
    repository.save(rename(repository.get("films")!, "Mine", 200));
    // The index still says revision 1; the write finds revision 2 there.
    const theirs: KeptBoard = {
      ...account.kept.get("films")!,
      revision: 2,
      title: "Theirs",
      deviceName: "Pixel 7",
      fingerprint: "elsewhere",
    };
    account.refuseNextWith(theirs);
    expect(await run()).toEqual({
      carried: 1,
      refused: 0,
      refusals: [],
      deferred: 0,
      cancelled: false,
    });
    expect(
      repository
        .all()
        .map((board) => board.title)
        .sort(),
    ).toEqual(["Mine", "Theirs"]);
    expect(account.keeps.slice(-2).map((keep) => keep.request.basedOn)).toEqual([1, 2]);
  });

  // Danylo's board, 29.11: a tab not read for hours began a game over the
  // phone's, and the account kept a second board of 219 cards for it.
  it("sends the tiers a game goes into there and back, and names a copy's by its own", async () => {
    const { repository, account, run } = setUp();
    const { board, play } = legacyGame();
    const [top, second] = board.tiers;
    const placing = { ...play, into: [top!.uid, second!.uid], leaveRest: true as const };
    account.holds({ ...board, play: placing });
    await run();
    const here = repository.get(board.uid)!;
    expect(here.play).toEqual(placing);
    repository.save(rename(here, "Renamed here", 300));
    account.holds({ ...rename(board, "Renamed there", 300), play: placing }, 7, "Phone", "there");
    await run();
    expect(account.keeps.find((one) => one.uid === board.uid)?.request.play).toEqual(placing);
    const copy = repository.all().find((one) => one.uid !== board.uid)!;
    expect(copy.play?.into).toEqual([copy.tiers[0]!.uid, copy.tiers[1]!.uid]);
    expect(copy.play?.leaveRest).toBe(true);
  });

  it("sends the kinds of 23.12.2026 back unchanged with an edit", async () => {
    for (const kind of ["quick", "place", "edges"]) {
      const { repository, account, run } = setUp();
      // They are played here since: these do not hold together, and stay as foreign as they were.
      const play = { kind, count: 2, sorted: [0], groups: [1, 1], into: ["s", "a"], tiers: 2 };
      account.holds({ ...films(), play } as unknown as Board);
      await run();
      repository.save(rename(repository.get("films")!, "Edited", 1001));
      await run();
      expect(JSON.stringify(account.keeps.at(-1)?.request.play)).toBe(JSON.stringify(play));
    }
  });

  describe("Quick sort's game under a tab from before it, in the same browser", () => {
    const quick = (sorted: number[]) => ({
      kind: "quick" as const,
      count: 4,
      seed: 7,
      refine: false,
      ids: ["a", "b", "c", "d"],
      history: [],
      sorted,
      round: 0,
      startedAt: 300,
      tiers: 2,
      into: ["s", "a"],
    });
    /** Answered here, as the board's page writes it. */
    const answer = (site: ReturnType<typeof setUp>, sorted: number[]) => {
      const { otherPlay: _other, ...board } = site.repository.get("films")!;
      const play = quick(sorted);
      site.repository.save({ ...board, play, playSavedAt: { at: 900, play: stampOf(play) } });
    };
    /** The fingerprint such a tab takes: no `sorted` in it. */
    const olderPrint = (board: Board) => fingerprintOf(withoutSorted(board) ?? board);
    function tabs() {
      const site = setUp();
      let revision = 1;
      return {
        ...site,
        tab: () => site.run(),
        olderTab: () => site.run({ fingerprintOf: olderPrint }),
        /** The phone writes the board, its fingerprint with `sorted`. */
        phone: async (sorted: number[], over: Partial<Board> = {}) => {
          const board = { ...films(), ...over, play: null, otherPlay: quick(sorted) } as Board;
          revision = Math.max(revision, site.account.kept.get("films")?.revision ?? 0) + 1;
          const { otherPlay, ...rest } = board;
          site.account.holds(
            { ...rest, play: otherPlay } as unknown as Board,
            revision,
            "Pixel 7",
            await fingerprintOf(board),
          );
        },
      };
    }

    it("sends nothing from either tab, whichever read the phone's answer first", async () => {
      for (const order of [
        ["tab", "olderTab"],
        ["olderTab", "tab"],
      ] as const) {
        const site = tabs();
        for (const sorted of [[], [0], [0, -1], [0, -1, 1]]) {
          await site.phone(sorted);
          for (let round = 0; round < 3; round++) for (const who of order) await site[who]();
          expect(site.repository.get("films")?.play).toEqual(quick(sorted));
        }
        expect(site.account.keeps).toEqual([]);
        expect(site.repository.all()).toHaveLength(1);
      }
    });

    it("sends an edit once, from the tab that ran first, and nothing after it", async () => {
      for (const first of ["tab", "olderTab"] as const) {
        const site = tabs();
        await site.phone([0]);
        await site.tab();
        await site.olderTab();
        site.repository.save(rename(site.repository.get("films")!, "Edited", 1001));
        await site[first]();
        for (let round = 0; round < 3; round++) {
          await site.olderTab();
          await site.tab();
        }
        expect(site.account.keeps).toHaveLength(1);
        expect(site.account.keeps[0]?.request.play).toEqual(quick([0]));
        expect(site.repository.all()).toHaveLength(1);
      }
    });

    it("takes the phone's edit into the one board there is, no copy beside it", async () => {
      for (const first of ["tab", "olderTab"] as const) {
        const site = tabs();
        await site.phone([0]);
        await site.tab();
        await site.phone([0, 1], { title: "Edited on the phone" });
        await site[first]();
        await site.olderTab();
        await site.tab();
        expect(site.repository.all()).toHaveLength(1);
        expect(site.repository.get("films")).toMatchObject({
          title: "Edited on the phone",
          play: quick([0, 1]),
        });
        expect(site.account.keeps).toEqual([]);
      }
    });

    it("reads a board this browser agreed on before the update as unchanged", async () => {
      const site = tabs();
      await site.phone([0]);
      await site.olderTab();
      await site.phone([0, 1], { title: "Edited on the phone" });
      await site.tab();
      expect(site.account.keeps).toEqual([]);
      expect(site.repository.all()).toHaveLength(1);
      expect(site.repository.get("films")?.title).toBe("Edited on the phone");
    });

    it("sends an answer given here once, and nothing after it from either tab", async () => {
      for (const read of ["tab", "olderTab"] as const) {
        const site = tabs();
        await site.phone([0]);
        await site[read]();
        answer(site, [0, 1]);
        // The tab that knows no answers sees nothing new, whenever it runs.
        await site.olderTab();
        expect(site.account.keeps).toEqual([]);
        for (let round = 0; round < 3; round++) {
          await site.tab();
          await site.olderTab();
        }
        expect(site.account.keeps).toHaveLength(1);
        const { fingerprint, play } = site.account.keeps[0]!.request;
        expect(play).toEqual(quick([0, 1]));
        // The phone's fingerprint of the same board, answers and all.
        expect(fingerprint).toBe(await fingerprintOf(site.repository.get("films")!));
        answer(site, [0, 1, -1]);
        for (let round = 0; round < 3; round++) await site.tab();
        expect(site.account.keeps.map((one) => one.request.play)).toEqual([
          quick([0, 1]),
          quick([0, 1, -1]),
        ]);
        expect(site.repository.all()).toHaveLength(1);
      }
    });

    it("sends a game begun here, and its end", async () => {
      const site = tabs();
      const board = films();
      site.repository.save(board);
      await site.tab();
      await site.olderTab();
      answer(site, [0]);
      for (let round = 0; round < 3; round++) {
        await site.olderTab();
        await site.tab();
      }
      // The older tab sees a game begun, though not its answers, and sends it; this one
      // cannot tell which answers those were, and sends them once with the phone's fingerprint.
      const sent = site.account.keeps.map((one) => one.request);
      expect(sent.map((one) => one.play)).toEqual([null, quick([0]), quick([0])]);
      expect(sent[2]?.fingerprint).toBe(await fingerprintOf(site.repository.get("films")!));
      site.repository.save({
        ...site.repository.get("films")!,
        play: null,
        playSavedAt: undefined,
      });
      for (let round = 0; round < 3; round++) {
        await site.tab();
        await site.olderTab();
      }
      expect(site.account.keeps.at(-1)?.request.play).toBeNull();
      expect(site.account.keeps).toHaveLength(4);
      expect(site.repository.all()).toHaveLength(1);
    });

    it("keeps the game further on when the phone answered meanwhile, in the one board there is", async () => {
      const site = tabs();
      await site.phone([0]);
      await site.tab();
      answer(site, [0, 1, 1]);
      await site.phone([0, 1]);
      for (let round = 0; round < 3; round++) {
        await site.tab();
        await site.olderTab();
      }
      expect(site.account.keeps.map((one) => one.request.play)).toEqual([quick([0, 1, 1])]);
      // Further on there: that one comes here.
      answer(site, [0, 1, 1, 0]);
      await site.phone([0, 1, 1, 0].map(() => 1));
      await site.tab();
      expect(site.repository.get("films")?.play).toEqual(quick([1, 1, 1, 1]));
      expect(site.repository.all()).toHaveLength(1);
    });

    it("keeps to itself between two devices, one of them not updated", async () => {
      const site = tabs();
      const other = setUp();
      await site.phone([0]);
      const older = () => other.run({ api: site.account.api, fingerprintOf: olderPrint });
      await site.tab();
      await older();
      other.repository.save(rename(other.repository.get("films")!, "Edited there", 1001));
      for (let round = 0; round < 3; round++) {
        await older();
        await site.tab();
      }
      expect(site.account.keeps).toHaveLength(1);
      expect(site.repository.get("films")?.title).toBe("Edited there");
      expect([site, other].map((one) => one.repository.all().length)).toEqual([1, 1]);
    });
  });

  describe("a game over a placed board under a tab from before it, in the same browser", () => {
    const wire = {
      place: {
        ...{ kind: "place" as const, count: 4, seed: 7, refine: false, ids: ["a", "b", "c", "d"] },
        ...{ history: [], round: 0, startedAt: 300, tiers: 2, into: ["s", "a"] },
      },
      edges: {
        ...{ kind: "edges" as const, count: 4, seed: 7, refine: false, ids: ["a", "b", "c", "d"] },
        ...{ history: [], round: 0, startedAt: 300, tiers: 2, groups: [2, 2], into: ["s", "a"] },
      },
    };
    type Answers = [number, number, number][];
    const first: Answers = [[0, 2, 0]];
    const second: Answers = [...first, [1, 2, 2]];

    for (const kind of ["place", "edges"] as const) {
      const game = (history: Answers) => ({ ...wire[kind], history });
      const tabs = () => {
        const site = setUp();
        // Such a tab (ced3888) keeps the game whole beside the board's own, and writes it back so.
        const whole = (board: Board): Board =>
          board.play === null ? board : { ...board, play: null, otherPlay: { ...board.play } };
        const older = {
          ...site.repository,
          all: () => site.repository.all().map(whole),
          get: (uid: string) => {
            const board = site.repository.get(uid);
            return board === null ? null : whole(board);
          },
        };
        let revision = 1;
        return {
          ...site,
          tab: () => site.run(),
          olderTab: () => site.run({ repository: older }),
          phone: async (history: Answers, over: Partial<Board> = {}) => {
            const board = { ...films(), ...over, play: game(history) } as Board;
            revision = Math.max(revision, site.account.kept.get("films")?.revision ?? 0) + 1;
            site.account.holds(board, revision, "Pixel 7", await fingerprintOf(board));
          },
          /** Answered here, as the board's page writes it. */
          answer: (history: Answers) => {
            const play = game(history);
            site.repository.save({
              ...site.repository.get("films")!,
              play,
              playSavedAt: { at: 900, play: stampOf(play) },
            });
          },
        };
      };

      it(`${kind}: sends nothing of what the phone answered, whichever tab reads it first`, async () => {
        for (const order of [
          ["tab", "olderTab"],
          ["olderTab", "tab"],
        ] as const) {
          const site = tabs();
          for (const history of [[], first, second]) {
            await site.phone(history);
            for (let round = 0; round < 3; round++) for (const who of order) await site[who]();
            expect(site.repository.get("films")?.play).toEqual(game(history));
          }
          expect(site.account.keeps).toEqual([]);
          expect(site.repository.all()).toHaveLength(1);
        }
      });

      it(`${kind}: sends an answer or an edit once, from whichever tab runs, and its end`, async () => {
        for (const who of ["tab", "olderTab"] as const) {
          const site = tabs();
          await site.phone(first);
          await site.tab();
          await site.olderTab();
          const settle = async () => {
            await site[who]();
            for (let round = 0; round < 3; round++) {
              await site.olderTab();
              await site.tab();
            }
          };
          site.answer(second);
          await settle();
          expect(site.account.keeps.map((one) => one.request.play)).toEqual([game(second)]);
          expect(site.account.keeps[0]?.request.fingerprint).toBe(
            await fingerprintOf(site.repository.get("films")!),
          );
          site.repository.save(rename(site.repository.get("films")!, "Edited", 1001));
          await settle();
          expect(site.account.keeps).toHaveLength(2);
          expect(site.account.keeps[1]?.request.play).toEqual(game(second));
          const { playSavedAt: _note, ...ended } = site.repository.get("films")!;
          site.repository.save({ ...ended, play: null });
          await settle();
          expect(site.account.keeps).toHaveLength(3);
          expect(site.account.keeps[2]?.request.play).toBeNull();
          expect(site.repository.all()).toHaveLength(1);
        }
      });
    }

    it("sends nothing more to an account that keeps no such game, nor drops it here", async () => {
      const site = setUp();
      const board = { ...films(), play: { ...wire.edges, history: first } } as Board;
      site.repository.save(board);
      const { keep } = site.account.api;
      // As the server from before #272: the board is kept, the game it does not know is not.
      site.account.api.keep = (uid, request) => keep(uid, { ...request, play: null });
      for (let round = 0; round < 4; round++) await site.run();
      expect(site.account.keeps).toHaveLength(1);
      expect(site.repository.get("films")?.play).toEqual(board.play);
      expect(site.repository.all()).toHaveLength(1);
    });
  });

  describe("a game begun here into S and A, the rest in Cards left (Place into)", () => {
    /** The game as Play writes it, one duel answered; `board` is left as the page leaves it. */
    async function played(board: Board, answers = 1): Promise<Board> {
      const { newGame, currentPair, pick } = await import("../play/game");
      const { toSynced } = await import("../play/syncedGames");
      const ids = board.items.map((item) => item.uid);
      const [s, a] = board.tiers;
      const target = { into: [s!.uid, a!.uid], leaveRest: true as const };
      let game = newGame("smart", ids, { kind: "all" }, 7, 300, 3, target);
      for (let i = 0; i < answers; i++) game = pick(game, currentPair(game)![0]);
      return { ...board, play: toSynced(game, null, 1000) };
    }
    const four = () =>
      addToPool(
        films(),
        ["Alien", "Fargo"].map((title) => ({ title, imageUrl: null })),
        100,
        uids("more-"),
      );
    const targetOf = (board: Board | null | undefined) => {
      const { into, leaveRest } = board?.play ?? {};
      return { into, leaveRest };
    };
    /** The board as a tab, or an account, from before the fields reads it. */
    const without = <T extends { play?: unknown }>(board: T): T => {
      if (board.play === null || board.play === undefined) return board;
      const { into: _, leaveRest: __, ...play } = board.play as NonNullable<Board["play"]>;
      return { ...board, play };
    };

    it("goes up once an answer, with where its cards go, beside a tab that knows nothing of it", async () => {
      for (const first of ["tab", "olderTab"] as const) {
        const site = setUp();
        const older = {
          ...site.repository,
          all: () => site.repository.all().map(without),
          get: (uid: string) => {
            const board = site.repository.get(uid);
            return board === null ? null : without(board);
          },
        };
        const tabs = {
          tab: () => site.run(),
          olderTab: () => site.run({ repository: older }),
        };
        const other = first === "tab" ? "olderTab" : "tab";
        for (const answers of [1, 2, 3]) {
          const board = await played(site.repository.get("films") ?? four(), answers);
          site.repository.save(board);
          for (let round = 0; round < 3; round++) {
            await tabs[first]();
            await tabs[other]();
          }
          expect(site.account.keeps, first).toHaveLength(answers);
          expect(site.repository.all()).toHaveLength(1);
          expect(targetOf(site.repository.get("films"))).toEqual(targetOf(board));
          if (first === "tab") {
            expect(site.account.keeps.at(-1)?.request.play).toEqual(board.play);
          }
        }
      }
    });

    it("is not sent again to an account that keeps none of it, and stays as it is here", async () => {
      const site = setUp();
      const api: BoardsApi = {
        ...site.account.api,
        keep: async (uid, request) => {
          const answer = await site.account.api.keep(uid, request);
          site.account.kept.set(uid, without(site.account.kept.get(uid)!));
          return answer;
        },
      };
      const run = () => site.run({ api });
      const board = await played(four());
      site.repository.save(board);
      for (let round = 0; round < 4; round++) await run();
      expect(site.account.keeps).toHaveLength(1);
      expect(targetOf(site.repository.get("films"))).toEqual(targetOf(board));
      expect(site.account.kept.get("films")?.play).not.toHaveProperty("into");

      // The phone's edit of what the account has comes in as an edit: no second board, nothing sent back.
      const theirs = rename(without(board), "Edited on the phone", 1001);
      site.account.holds(theirs, 2, "Pixel 7", await fingerprintOf(theirs));
      for (let round = 0; round < 3; round++) await run();
      expect(site.repository.all().map((one) => one.title)).toEqual(["Edited on the phone"]);
      expect(site.account.keeps).toHaveLength(1);
    });
  });

  describe("a game changed on two devices", () => {
    const game = (
      board: Board,
      startedAt: number,
      answered: number,
    ): NonNullable<Board["play"]> => ({
      kind: "swiss",
      count: board.items.length,
      seed: 7,
      refine: false,
      ids: board.items.map((item) => item.uid),
      history: Array.from({ length: answered }, () => [0, 1, 0] as [number, number, number]),
      round: 1,
      startedAt,
    });
    /** The phone's version in the account, at revision 2, with its game and nothing else new. */
    async function phonePlayed(
      account: ReturnType<typeof setUp>["account"],
      board: Board,
      play: Board["play"],
    ) {
      const phone = { ...board, play };
      return {
        ...account.kept.get("films")!,
        revision: 2,
        deviceName: "Danylo's Flip6",
        play,
        fingerprint: await fingerprintOf(phone),
      } satisfies KeptBoard;
    }

    it("keeps one board with the game begun here later, and sends it over the phone's", async () => {
      const { repository, account, run } = setUp();
      repository.save(films());
      await run();
      const agreed = repository.get("films")!;
      account.kept.set("films", await phonePlayed(account, agreed, game(agreed, 300, 5)));
      repository.save({ ...agreed, play: game(agreed, 400, 1) });
      await run();
      expect(repository.all()).toHaveLength(1);
      expect(repository.get("films")?.play?.startedAt).toBe(400);
      expect(account.keeps.at(-1)).toMatchObject({ uid: "films", request: { basedOn: 2 } });
      expect(account.keeps.at(-1)?.request.play).toMatchObject({ startedAt: 400 });
      await run();
      expect(repository.all()).toHaveLength(1);
    });

    it("takes the phone's game when it began later, still one board", async () => {
      const { repository, account, run } = setUp();
      repository.save(films());
      await run();
      const agreed = repository.get("films")!;
      account.kept.set("films", await phonePlayed(account, agreed, game(agreed, 400, 5)));
      repository.save({ ...agreed, play: game(agreed, 300, 1) });
      await run();
      expect(repository.all()).toHaveLength(1);
      expect(repository.get("films")?.play).toMatchObject({
        startedAt: 400,
        history: game(agreed, 400, 5).history,
      });
      expect(account.keeps.at(-1)).toMatchObject({ uid: "films", request: { basedOn: 2 } });
    });

    it("keeps one board when the write finds the phone's game there", async () => {
      const { repository, account, run } = setUp();
      repository.save(films());
      await run();
      const agreed = repository.get("films")!;
      repository.save({ ...agreed, play: game(agreed, 400, 1) });
      // The index still says revision 1; the write finds the phone's game at 2.
      account.refuseNextWith(await phonePlayed(account, agreed, game(agreed, 300, 5)));
      await run();
      expect(repository.all()).toHaveLength(1);
      expect(repository.get("films")?.play?.startedAt).toBe(400);
      expect(account.keeps.at(-1)).toMatchObject({ uid: "films", request: { basedOn: 2 } });
    });

    it("still keeps both when the cards differ too", async () => {
      const { repository, account, run } = setUp();
      repository.save(films());
      await run();
      const agreed = repository.get("films")!;
      account.kept.set("films", {
        ...(await phonePlayed(account, agreed, game(agreed, 300, 5))),
        title: "Theirs",
        fingerprint: "elsewhere",
      });
      repository.save({ ...agreed, play: game(agreed, 400, 1) });
      await run();
      expect(repository.all()).toHaveLength(2);
    });
  });

  it("takes a refusal that hands back its own board as the receipt it missed", async () => {
    const { repository, records, account, run } = setUp();
    repository.save(films());
    await run();
    const fingerprint = records.all()[0]!.fingerprint;
    // The account has it at revision 5 with the very same contents.
    const same = { ...account.kept.get("films")!, revision: 5, fingerprint };
    account.kept.set("films", same);
    records.remember({ uid: "films", revision: 1, fingerprint: "stale" });
    account.refuseNextWith(same);
    expect(await run()).toEqual({
      carried: 1,
      refused: 0,
      refusals: [],
      deferred: 0,
      cancelled: false,
    });
    expect(repository.all()).toHaveLength(1);
    expect(records.all()[0]).toEqual({
      uid: "films",
      revision: 5,
      fingerprint,
      notes: {},
      notesSeen: 5,
    });
  });

  it("sends over a refusal that hands back the board as agreed, written again elsewhere, without a copy", async () => {
    const { repository, records, account, run } = setUp();
    repository.save(films());
    await run();
    const agreed = records.all()[0]!.fingerprint;
    repository.save(rename(repository.get("films")!, "Mine", 200));
    // The phone saved what it was sent: revision 2, the contents agreed on.
    const echo: KeptBoard = {
      ...account.kept.get("films")!,
      revision: 2,
      deviceName: "Pixel 7",
      fingerprint: agreed,
    };
    account.refuseNextWith(echo);
    expect(await run()).toEqual({
      carried: 1,
      refused: 0,
      refusals: [],
      deferred: 0,
      cancelled: false,
    });
    expect(repository.all().map((board) => board.title)).toEqual(["Mine"]);
    expect(account.keeps.slice(-2).map((keep) => keep.request.basedOn)).toEqual([1, 2]);
  });

  it("tells the account about a board removed for good here, and puts one removed elsewhere in the trash", async () => {
    const { repository, records, account, run } = setUp();
    repository.saveAll([films("a", "A"), films("b", "B")]);
    await run();
    repository.remove("a");
    const b = account.kept.get("b")!;
    account.kept.set("b", { ...b, deleted: true, revision: 2 });
    expect(await run()).toEqual({
      carried: 2,
      refused: 0,
      refusals: [],
      deferred: 0,
      cancelled: false,
    });
    expect(account.forgotten).toEqual(["a"]);
    // In the trash here, with the agreement on the marker: the next run does nothing.
    expect(repository.get("b")?.deletedAt).toBe(1000);
    expect(records.all().map((record) => [record.uid, record.revision])).toEqual([["b", 2]]);
    expect(await run()).toEqual({
      carried: 0,
      refused: 0,
      refusals: [],
      deferred: 0,
      cancelled: false,
    });
    expect(account.kept.get("b")?.deleted).toBe(true);
    // Emptied out of the trash here: the agreement goes too, and the account is not asked.
    repository.remove("b");
    await run();
    expect(records.all()).toEqual([]);
    expect(account.forgotten).toEqual(["a"]);
  });

  it("says a board emptied from the trash here is gone for good", async () => {
    const { repository, account, run } = setUp();
    repository.save(films("a", "A"));
    await run();
    repository.remove("a");
    await run();
    expect(account.forgotten).toEqual(["a"]);
    expect(account.removals).toEqual(["forever"]);
  });

  it("deletes here a board deleted for good elsewhere, and trashes one changed here since", async () => {
    const { repository, records, account, run } = setUp();
    repository.saveAll([films("a", "A"), films("b", "B"), films("c", "C")]);
    await run();
    repository.save(rename(repository.get("b")!, "B, with my work", 2000));
    for (const [uid, removal] of [
      ["a", "forever"],
      ["b", "forever"],
      ["c", "cloud"],
    ] as const) {
      const was = account.kept.get(uid)!;
      account.kept.set(uid, { ...was, deleted: true, removal, revision: was.revision + 1 });
    }
    await run();
    // Gone from here with its agreement, and the account is not asked again.
    expect(repository.get("a")).toBeNull();
    expect(records.all().some((record) => record.uid === "a")).toBe(false);
    expect(account.forgotten).toEqual([]);
    // Changed here: kept, in the trash, never lost unseen.
    expect(repository.get("b")?.deletedAt).toBe(1000);
    expect(repository.get("b")?.title).toBe("B, with my work");
    // Only the account's copy went: the trash here, as before.
    expect(repository.get("c")?.deletedAt).toBe(1000);
    expect(await run()).toMatchObject({ carried: 0, deferred: 0 });
  });

  it("sends edits nobody else saw back over a marker instead of throwing them away", async () => {
    const { repository, account, run } = setUp();
    repository.save(films("d", "Doomed"));
    await run();
    repository.save(rename(repository.get("d")!, "Doomed, with my work", 2000));
    const d = account.kept.get("d")!;
    account.kept.set("d", { ...d, deleted: true, revision: 2 });
    await run();
    expect(repository.get("d")?.title).toBe("Doomed, with my work");
    expect(repository.get("d")?.deletedAt).toBeNull();
    expect(account.kept.get("d")).toMatchObject({ deleted: false, title: "Doomed, with my work" });
  });

  it("makes one copy of theirs however many times ours is refused after it", async () => {
    const { repository, account, run } = setUp();
    repository.save(films());
    await run();
    // Both sides moved: another device wrote rev 2, and the board here changed.
    account.holds({ ...films(), title: "Their films" }, 2, "Pixel 7", "theirs");
    repository.save(rename(repository.get("films")!, "My films", 2000));
    const keep = account.api.keep;
    account.api.keep = () => Promise.reject(new ApiFailure({ kind: "tooLarge", detail: null }));
    await run();
    await run();
    await run();
    const copies = repository.all().filter((board) => board.title === "Their films");
    expect(copies).toHaveLength(1);
    account.api.keep = keep;
    await run();
    expect(account.kept.get("films")?.title).toBe("My films");
    expect(repository.all().filter((board) => board.title === "Their films")).toHaveLength(1);
  });

  it("counts a step that failed and does not call the run complete", async () => {
    const { repository, records, account, run } = setUp();
    repository.save(films());
    account.api.keep = () => Promise.reject(new ApiFailure({ kind: "unavailable" }));
    expect(await run()).toEqual({
      carried: 0,
      refused: 1,
      refusals: [],
      deferred: 0,
      cancelled: false,
    });
    expect(records.lastSyncedAt()).toBeNull();
  });

  it("names a board the account will go on refusing as it is, and why", async () => {
    const { repository, records, account, run } = setUp();
    repository.save(films());
    repository.save({ ...films(), uid: "more", title: "One too many" });
    account.api.keep = (uid) =>
      Promise.reject(
        new ApiFailure(
          uid === "films"
            ? { kind: "tooLarge", detail: "Too many tiers" }
            : { kind: "tooManyBoards" },
        ),
      );
    const report = await run();
    expect(report.refused).toBe(2);
    expect([...report.refusals].sort((a, b) => a.uid.localeCompare(b.uid))).toEqual([
      { uid: "films", title: "Films", why: "tooManyTiers" },
      { uid: "more", title: "One too many", why: "tooManyBoards" },
    ]);
    expect(records.lastSyncedAt()).toBeNull();
  });

  it("tells a refusal for size by the limit the account names", async () => {
    const said = async (detail: string | null) => {
      const { repository, account, run } = setUp();
      repository.save(films());
      account.api.keep = () => Promise.reject(new ApiFailure({ kind: "tooLarge", detail }));
      return (await run()).refusals.map((refusal) => refusal.why);
    };
    expect(await said("Too many tiers")).toEqual(["tooManyTiers"]);
    expect(await said("Too many items")).toEqual(["tooManyCards"]);
    expect(await said("Too many items in the trash")).toEqual(["tooManyTrashed"]);
    expect(await said("The board is too heavy to keep")).toEqual(["tooLarge"]);
    expect(await said(null)).toEqual(["tooLarge"]);
  });

  it("holds back a board the account would refuse, and says why without sending it", async () => {
    const { repository, account, run } = setUp();
    const board = films();
    const pool = board.tiers.find((tier) => tier.isPool)!;
    // Twenty ranked tiers and the pool: one more than the account keeps.
    const ranked = Array.from({ length: 20 }, (_, n) => ({
      ...pool,
      uid: `t${n}`,
      position: n,
      label: `T${n}`,
      isPool: false,
    }));
    repository.save({ ...board, tiers: [...ranked, { ...pool, position: 20 }] });
    const report = await run();
    expect(report.refusals).toEqual([{ uid: "films", title: "Films", why: "tooManyTiers" }]);
    expect(account.keeps).toHaveLength(0);
  });

  it("counts live cards against the account's 2000, and the trash apart, up to 2000 more", async () => {
    const card = (uid: string, deletedAt: number | null) => ({
      ...films().items[0]!,
      uid,
      deletedAt,
    });
    const cards = (count: number, trashed: number) => [
      ...Array.from({ length: count }, (_, n) => card(`l${n}`, null)),
      ...Array.from({ length: trashed }, (_, n) => card(`t${n}`, 50)),
    ];
    const full = setUp();
    full.repository.save({ ...films(), items: cards(2000, 2000) });
    expect((await full.run()).refusals).toEqual([]);
    expect(full.account.keeps[0]?.request.items).toHaveLength(4000);

    const live = setUp();
    live.repository.save({ ...films(), items: cards(2001, 0) });
    expect((await live.run()).refusals.map((refusal) => refusal.why)).toEqual(["tooManyCards"]);
    expect(live.account.keeps).toHaveLength(0);

    const trash = setUp();
    trash.repository.save({ ...films(), items: cards(10, 2001) });
    expect((await trash.run()).refusals.map((refusal) => refusal.why)).toEqual(["tooManyTrashed"]);
    expect(trash.account.keeps).toHaveLength(0);
  });

  it("drops a published id the account no longer lists, and leaves it when the lists could not be read", async () => {
    const { repository, run } = setUp(["p-still"]);
    repository.saveAll([
      { ...films("a", "A"), publishedId: "p-still" },
      { ...films("b", "B"), publishedId: "p-gone", authorName: "Danylo" },
    ]);
    await run();
    expect(repository.get("a")?.publishedId).toBe("p-still");
    // One's own again, not a copy saved from somebody else.
    expect(repository.get("b")).toMatchObject({ publishedId: null, authorName: null });

    const unsure = setUp(null);
    unsure.repository.save({ ...films("c", "C"), publishedId: "p-unknown" });
    await unsure.run();
    expect(unsure.repository.get("c")?.publishedId).toBe("p-unknown");
  });

  it("brings a board back over the account's marker when nothing here agreed about it", async () => {
    const { repository, records, account, run } = setUp();
    repository.save(films());
    account.holds(films(), 2);
    account.kept.set("films", { ...account.kept.get("films")!, deleted: true });
    expect(await run()).toEqual({
      carried: 1,
      refused: 0,
      refusals: [],
      deferred: 0,
      cancelled: false,
    });
    expect(account.keeps[0]).toMatchObject({ uid: "films", request: { basedOn: 2 } });
    expect(account.kept.get("films")?.deleted).toBe(false);
    expect(records.all()).toHaveLength(1);
    expect(repository.get("films")).not.toBeNull();
  });

  it("leaves a restore for the next run when the board here moved while the copy was on its way", async () => {
    const { repository, records, account, run } = setUp();
    const mine = films();
    repository.save(mine);
    // Agreed at revision 1 with this very content; the account has since moved on.
    const fingerprint = await fingerprintOf(mine);
    records.remember({ uid: "films", revision: 1, fingerprint });
    account.holds({ ...mine, title: "Theirs" }, 2);
    // While the copy is on its way, the person renames the board here.
    const fetch = account.api.board;
    account.api.board = (uid) => {
      repository.save({ ...repository.get("films")!, title: "Mine, edited", editedAt: 2000 });
      return fetch(uid);
    };
    expect(await run()).toEqual({
      carried: 0,
      refused: 0,
      refusals: [],
      deferred: 1,
      cancelled: false,
    });
    expect(repository.get("films")?.title).toBe("Mine, edited");
    expect(records.all()).toEqual([{ uid: "films", revision: 1, fingerprint }]);

    // The next run sees a change on both sides and keeps both.
    account.api.board = fetch;
    expect(await run()).toMatchObject({ carried: 1, refused: 0, refusals: [], deferred: 0 });
    expect(
      repository
        .all()
        .map((board) => board.title)
        .sort(),
    ).toEqual(["Mine, edited", "Theirs"]);
  });

  it("stops at the boundary once no longer wanted, and writes nothing past it", async () => {
    const { repository, records, account, run } = setUp();
    repository.saveAll([films("a", "A"), films("b", "B")]);
    let wanted = true;
    const keep = account.api.keep;
    account.api.keep = async (uid, request) => {
      const answer = await keep(uid, request);
      wanted = false;
      return answer;
    };
    expect(await run({ stillWanted: () => wanted })).toEqual({
      carried: 0,
      refused: 0,
      refusals: [],
      deferred: 0,
      cancelled: true,
    });
    expect(account.keeps).toHaveLength(1);
    expect(records.all()).toEqual([]);
    expect(records.lastSyncedAt()).toBeNull();
  });

  it("defers a restore when the board here is edited while the fingerprints are computed", async () => {
    const { repository, records, account, run } = setUp();
    const mine = films();
    repository.save(mine);
    const fingerprint = await fingerprintOf(mine);
    records.remember({ uid: "films", revision: 1, fingerprint });
    account.holds({ ...mine, title: "Theirs" }, 2);
    // The copy's own fingerprint is the first wait inside the step: the edit lands there.
    const hooked = async (board: Board) => {
      if (board.title === "Theirs") {
        repository.save({ ...repository.get("films")!, title: "Mine, edited", editedAt: 2000 });
      }
      return fingerprintOf(board);
    };
    expect(await run({ fingerprintOf: hooked })).toEqual({
      carried: 0,
      refused: 0,
      refusals: [],
      deferred: 1,
      cancelled: false,
    });
    expect(repository.get("films")?.title).toBe("Mine, edited");
    expect(records.all()).toEqual([{ uid: "films", revision: 1, fingerprint }]);
  });

  it("writes nothing of an adopted board when the run stops while its fingerprint is computed", async () => {
    const { repository, records, account, run } = setUp();
    account.holds(films("theirs", "Theirs"), 1);
    let wanted = true;
    const hooked = async (board: Board) => {
      if (board.uid === "theirs") wanted = false;
      return fingerprintOf(board);
    };
    expect(await run({ fingerprintOf: hooked, stillWanted: () => wanted })).toEqual({
      carried: 0,
      refused: 0,
      refusals: [],
      deferred: 0,
      cancelled: true,
    });
    expect(repository.all()).toEqual([]);
    expect(records.all()).toEqual([]);
  });

  it("drops a published id gone from the account without writing over an edit made meanwhile", async () => {
    const { repository, account, run } = setUp([]);
    repository.saveAll([
      { ...films("a", "A"), publishedId: "p-gone" },
      { ...films("b", "B"), publishedId: "p-old" },
    ]);
    account.api.published = () => {
      // While the account is asked, the person renames one board and republishes the other.
      repository.save({ ...repository.get("a")!, title: "A, edited", editedAt: 2000 });
      repository.save({ ...repository.get("b")!, publishedId: "p-new", editedAt: 2000 });
      return Promise.resolve([]);
    };
    await run();
    expect(repository.get("a")).toMatchObject({ title: "A, edited", publishedId: null });
    // Republished meanwhile: not the id that was asked about, so it is left for the next run.
    expect(repository.get("b")?.publishedId).toBe("p-new");
  });

  it("gives a board back the list its publish made when the answer never came, found by the board's uid", async () => {
    const { repository, run } = setUp([
      { id: "p-lost", boardUid: "a", updatedAt: 800 },
      { id: "p-edited", boardUid: "b", updatedAt: 800 },
      // Two lists for one board: which one is its own cannot be told, so neither.
      { id: "p-one", boardUid: "c", updatedAt: 800 },
      { id: "p-two", boardUid: "c", updatedAt: 800 },
      // Already another board's, and a list of a board in the trash.
      { id: "p-claimed", boardUid: "d", updatedAt: 800 },
      { id: "p-trash", boardUid: "e", updatedAt: 800 },
    ]);
    const inSection = (board: Board, editedAt = 700): Board => ({
      ...board,
      category: "film_tv",
      editedAt,
    });
    repository.saveAll([
      inSection(films("a", "A")),
      inSection(films("b", "B"), 900),
      inSection(films("c", "C")),
      inSection(films("d", "D")),
      { ...inSection(films("e", "E")), deletedAt: 750 },
      { ...inSection(films("f", "F")), publishedId: "p-claimed" },
    ]);
    await run();
    expect(repository.get("a")).toMatchObject({
      publishedId: "p-lost",
      editedAt: 700,
      publishedEditedAt: 700,
    });
    // Changed after the list went out: Update still has that change to send.
    expect(repository.get("b")).toMatchObject({ publishedId: "p-edited", publishedEditedAt: 800 });
    expect(isBehind(repository.get("b")!)).toBe(true);
    expect(repository.get("c")?.publishedId).toBeNull();
    expect(repository.get("d")?.publishedId).toBeNull();
    expect(repository.get("e")?.publishedId).toBeNull();
    expect(repository.get("f")?.publishedId).toBe("p-claimed");
  });

  it("learns an older board's cover from lists/mine even with unsent text, without changing its edit time", async () => {
    const id = "public-123",
      urls = ["https://example.test/a", "https://example.test/b"];
    const url = "/img/collage/public-123.webp?v=stable";
    const { repository, run } = setUp([
      { id, boardUid: "a", updatedAt: 100, art: { previewImages: urls, collageUrl: url } },
    ]);
    const b = films("a", "Edited locally");
    repository.save({
      ...b,
      publishedId: id,
      publishedEditedAt: 100,
      editedAt: 200,
      items: b.items.map((item, i) => ({ ...item, imageUrl: urls[i]! })),
    });
    await run();
    expect(repository.get("a")).toMatchObject({
      editedAt: 200,
      publishedEditedAt: 100,
      publishedCollage: { url, key: JSON.stringify(urls.map((url) => ({ url, focus: null }))) },
    });
  });

  // The hold is said only to the browser that published; every other browser
  // of the account learns it from lists/mine, or shows a link nobody can open.
  it("holds a board whose list the account says waits for a moderator, and lets it go once it does not", async () => {
    const entry = { id: "p-held", boardUid: "a", updatedAt: 800, underReview: true };
    const { repository, account, run } = setUp([entry]);
    account.holds({ ...films("a", "A"), publishedId: "p-held" }, 1, "Chrome on Windows");
    await run();
    expect(repository.get("a")).toMatchObject({ publishedId: "p-held", heldForReview: true });
    // This browser's to know: never sent to the account, and the board still agrees with it.
    const sent = account.keeps.length;
    expect(await run()).toMatchObject({ carried: 0, refused: 0 });
    expect(account.keeps).toHaveLength(sent);
    expect(account.keeps.some(({ request }) => "heldForReview" in request)).toBe(false);
    expect(repository.get("a")?.heldForReview).toBe(true);

    account.api.published = () => Promise.resolve([{ ...entry, underReview: false }]);
    await run();
    expect(repository.get("a")).toMatchObject({ publishedId: "p-held" });
    expect(repository.get("a")?.heldForReview).toBeUndefined();

    account.api.published = () => Promise.resolve([{ ...entry, underReview: true }]);
    await run();
    expect(repository.get("a")?.heldForReview).toBe(true);
    // An entry that does not say it is not held either.
    account.api.published = () =>
      Promise.resolve([{ id: "p-held", boardUid: "a", updatedAt: 800 }]);
    await run();
    expect(repository.get("a")?.heldForReview).toBeUndefined();
    expect(account.keeps).toHaveLength(sent);
  });

  // Waiting for staff's approval before the feed (26.11.2026): each browser of
  // the account learns it from lists/mine, and that staff let it in.
  it("marks a board whose list waits for approval, and clears it once staff approve it", async () => {
    const entry = { id: "p-wait", boardUid: "a", updatedAt: 800, awaitingApproval: true };
    const { repository, account, run } = setUp([entry]);
    account.holds({ ...films("a", "A"), publishedId: "p-wait" }, 1, "Chrome on Windows");
    await run();
    expect(repository.get("a")).toMatchObject({ publishedId: "p-wait", awaitingApproval: true });
    expect(repository.get("a")?.heldForReview).toBeUndefined();
    const sent = account.keeps.length;
    expect(await run()).toMatchObject({ carried: 0, refused: 0 });
    expect(account.keeps.some(({ request }) => "awaitingApproval" in request)).toBe(false);

    account.api.published = () => Promise.resolve([{ ...entry, awaitingApproval: false }]);
    await run();
    expect(repository.get("a")).toMatchObject({ publishedId: "p-wait" });
    expect(repository.get("a")?.awaitingApproval).toBeUndefined();
    expect(account.keeps).toHaveLength(sent);
  });

  // An Update held for staff (29.11.2026): every browser of the account learns
  // it, and the reason once refused, from lists/mine; nothing of it is kept.
  it("marks a board whose Update waits for a moderator, then its refusal, then neither", async () => {
    const entry = { id: "p-upd", boardUid: "a", updatedAt: 800, updateUnderReview: true };
    const { repository, account, run } = setUp([entry]);
    account.holds({ ...films("a", "A"), publishedId: "p-upd" }, 1, "Chrome on Windows");
    await run();
    expect(repository.get("a")).toMatchObject({ publishedId: "p-upd", updateUnderReview: true });
    expect(repository.get("a")?.updateRefused).toBeUndefined();
    const sent = account.keeps.length;
    expect(await run()).toMatchObject({ carried: 0, refused: 0 });
    expect(
      account.keeps.some(
        ({ request }) => "updateUnderReview" in request || "updateRefused" in request,
      ),
    ).toBe(false);

    const refusal = { reason: "Nudity on card 3", at: 900 };
    account.api.published = () =>
      Promise.resolve([{ ...entry, updateUnderReview: false, updateRefused: refusal }]);
    await run();
    expect(repository.get("a")?.updateUnderReview).toBeUndefined();
    expect(repository.get("a")?.updateRefused).toEqual(refusal);

    account.api.published = () => Promise.resolve([{ id: "p-upd", boardUid: "a", updatedAt: 950 }]);
    await run();
    expect(repository.get("a")?.updateUnderReview).toBeUndefined();
    expect(repository.get("a")?.updateRefused).toBeUndefined();
    expect(account.keeps).toHaveLength(sent);
  });

  // A board brought down from the account has its list but not when it went out:
  // the list's own time tells whether a change since is still to send (23.11).
  it("dates the publication of a board from the account by its list, so Update offers a later change", async () => {
    const { repository, run } = setUp([
      { id: "p-games", boardUid: "a", updatedAt: 800 },
      { id: "p-films", boardUid: "b", updatedAt: 800 },
      { id: "p-held", boardUid: "c", updatedAt: 800, underReview: true },
    ]);
    repository.saveAll([
      { ...films("a", "A"), publishedId: "p-games", publishedEditedAt: null, editedAt: 900 },
      { ...films("b", "B"), publishedId: "p-films", publishedEditedAt: null, editedAt: 700 },
      { ...films("c", "C"), publishedId: "p-held", publishedEditedAt: null, editedAt: 900 },
    ]);
    expect(isBehind(repository.get("a")!)).toBe(false);
    await run();
    // Changed after the list went out: Update has that change to send.
    expect(repository.get("a")).toMatchObject({
      editedAt: 900,
      publishedEditedAt: 800,
      publishedEditedAtGuessed: true,
    });
    expect(isBehind(repository.get("a")!)).toBe(true);
    // Not changed since: as sent.
    expect(repository.get("b")).toMatchObject({ editedAt: 700, publishedEditedAt: 700 });
    expect(isBehind(repository.get("b")!)).toBe(false);
    // Held and dated at once.
    expect(repository.get("c")).toMatchObject({ heldForReview: true, publishedEditedAt: 800 });
  });

  it("offers Update for a board from the account whose cards are not the ones that went out, whenever they went", async () => {
    const { repository, run } = setUp([
      // Put out again later from its old cards: newer than the board, and fewer cards.
      { id: "p-games", boardUid: "a", updatedAt: 5000, itemCount: 1 },
      { id: "p-films", boardUid: "b", updatedAt: 5000, itemCount: 2 },
    ]);
    const a = films("a", "A");
    const b = films("b", "B");
    repository.saveAll([
      { ...a, publishedId: "p-games", publishedEditedAt: null, editedAt: 900 },
      { ...b, publishedId: "p-films", publishedEditedAt: null, editedAt: 900 },
    ]);
    expect(liveItems(a)).toHaveLength(2);
    await run();
    // Two cards here, one went out: Update. The same two: as sent.
    expect(isBehind(repository.get("a")!)).toBe(true);
    expect(isBehind(repository.get("b")!)).toBe(false);
    // Only the time taken from the list is a guess, for the board's page to check.
    expect(repository.get("a")?.publishedEditedAtGuessed).toBeUndefined();
    expect(repository.get("b")?.publishedEditedAtGuessed).toBe(true);
  });

  it("holds a board that gets its list back when the account says that list waits", async () => {
    const { repository, run } = setUp([
      { id: "p-lost", boardUid: "a", updatedAt: 800, underReview: true },
    ]);
    repository.save({ ...films("a", "A"), category: "film_tv", editedAt: 700 });
    await run();
    expect(repository.get("a")).toMatchObject({ publishedId: "p-lost", heldForReview: true });
  });

  it("leaves the hold as a publish answered it while the account was asked", async () => {
    const { repository, account, run } = setUp();
    repository.saveAll([
      { ...films("a", "A"), publishedId: "p-a" },
      { ...films("b", "B"), publishedId: "p-b", heldForReview: true },
    ]);
    account.api.published = () => {
      // Meanwhile an Update of each comes back: a is held now, b no longer.
      repository.save({ ...repository.get("a")!, heldForReview: true });
      const { heldForReview: _held, ...b } = repository.get("b")!;
      repository.save(b);
      return Promise.resolve([
        { id: "p-a", boardUid: "a", updatedAt: 800 },
        { id: "p-b", boardUid: "b", updatedAt: 800, underReview: true },
      ]);
    };
    await run();
    expect(repository.get("a")?.heldForReview).toBe(true);
    expect(repository.get("b")?.heldForReview).toBeUndefined();
  });

  it("takes in a board whose cards have the uids of a board here: uids are the board's own", async () => {
    const { repository, account, run } = setUp();
    const here = films("here", "Here");
    repository.save(here);
    account.holds({ ...films("there", "There"), tiers: here.tiers, items: here.items });
    expect(await run()).toMatchObject({ refused: 0 });
    expect(repository.get("there")?.items.map((item) => item.uid)).toEqual(
      here.items.map((item) => item.uid),
    );
    expect(repository.get("here")?.items).toEqual(here.items);
  });
});

it("carries a star from one device to another and back, newest star first on both", async () => {
  const first = setUp();
  const second = setUp();
  first.repository.save(films("a", "A"));
  first.repository.save(films("b", "B"));
  await first.run();
  await second.run({ api: first.account.api });
  first.repository.save(setFavourite(first.repository.get("a")!, 2000, 2000));
  first.repository.save(setFavourite(first.repository.get("b")!, 2100, 2100));
  await first.run();
  await second.run({ api: first.account.api });
  expect(second.repository.get("a")?.favouritedAt).toBe(2000);
  expect(second.repository.get("b")?.favouritedAt).toBe(2100);
  // Taken off on the second device: gone on the first after its next run.
  second.repository.save(setFavourite(second.repository.get("a")!, null, 3000));
  await second.run({ api: first.account.api });
  await first.run();
  expect(first.repository.get("a")?.favouritedAt).toBeNull();
  expect(first.repository.get("b")?.favouritedAt).toBe(2100);
  // Nothing else moved on either: no copies, no edits.
  expect(first.repository.all()).toHaveLength(2);
  expect(second.repository.all()).toHaveLength(2);
  expect(first.repository.get("a")?.editedAt).toBe(100);
});

it("carries the precise next duel to another device and explicitly clears a large game", async () => {
  const { newGame, currentPair, pick } = await import("../play/game");
  const { fromSynced, toSynced } = await import("../play/syncedGames");
  const first = setUp();
  const second = setUp();
  const uid = uids("large");
  const board = addToPool(
    newBoard("big", "Big", 100, uid),
    Array.from({ length: 91 }, (_, i) => ({ title: String(i), imageUrl: null })),
    100,
    uid,
  );
  const game = newGame(
    "bracket",
    board.items.map((i) => i.uid),
    { kind: "all" },
    3,
    100,
  );
  const progressed = pick(game, currentPair(game)![0]);
  first.repository.save({ ...board, play: toSynced(progressed, null, 200) });
  await first.run();
  await second.run({ api: first.account.api });
  const downloaded = second.repository.get(board.uid)!;
  const resumed = fromSynced(downloaded.play!, null);
  expect(resumed.ids).toEqual(progressed.ids);
  expect(resumed.history).toEqual(progressed.history);
  expect(currentPair(resumed)).toEqual(currentPair(progressed));
  second.repository.save({ ...downloaded, play: null });
  await second.run({ api: first.account.api });
  expect(first.account.keeps.at(-1)?.request.play).toBeNull();
  await first.run();
  expect(first.repository.get(board.uid)?.play).toBeNull();
});

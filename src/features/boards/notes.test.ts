import { describe, expect, it } from "vitest";
import type { KeepBoardRequest, KeptBoard } from "../../api/boards";
import { ApiFailure } from "../../api/errors";
import { NOTE_KEPT_LIMIT } from "../../lib/noteText";
import { memoryStore, type KeyValueStore } from "../../lib/storage";
import { fingerprintOf, fingerprintText } from "./fingerprint";
import vectors from "./note-fingerprint-vectors.json";
import {
  addToPool,
  arrangeItems,
  isBehind,
  newBoard,
  putBack,
  removeItem,
  rename,
  renameItem,
  restoreBoard,
  setPicture,
  trashBoard,
  type Board,
} from "./model";
import { mergedNotes, noteMarks, notedCount, setNote, withoutNotes } from "./notes";
import { boardOwners } from "./owners";
import { publishRequestOf } from "./publish";
import { boardsRepository, parseBoard } from "./repository";
import { syncBoards, type BoardsApi } from "./sync";
import { noteRecordsKey, syncKey, syncRecords } from "./syncRecords";

const uids = (prefix = "u") => {
  let n = 0;
  return () => `${prefix}${n++}`;
};

/** A board of three cards, `a`, `b` and `c`, in the pool. */
const films = (): Board => {
  const names = ["a", "b", "c"];
  return addToPool(
    newBoard("films", "Films", 100, uids("t")),
    names.map((title) => ({ title, imageUrl: null })),
    100,
    () => names.shift()!,
  );
};
const textOf = (board: Board | null, uid: string) =>
  board?.items.find((item) => item.uid === uid)?.note?.text ?? null;

describe("a card's own words", () => {
  it("are kept with their times, and no edit of the list", () => {
    const board: Board = { ...films(), publishedId: "p1", publishedEditedAt: 100 };
    const noted = setNote(board, "a", "Loved it", 500);
    expect(noted.items[0]?.note).toEqual({ text: "Loved it", createdAt: 500, updatedAt: 500 });
    expect(noted.editedAt).toBe(board.editedAt);
    expect(isBehind(noted)).toBe(false);
    const again = setNote(noted, "a", "Loved it twice", 900);
    expect(again.items[0]?.note).toEqual({
      text: "Loved it twice",
      createdAt: 500,
      updatedAt: 900,
    });
    expect(setNote(again, "a", "Loved it twice", 999)).toBe(again);
    expect(setNote(again, "b", "  \n", 999)).toBe(again);
    expect(setNote(again, "a", " \n ", 999).items[0]?.note).toBeNull();
  });

  it("stay through a move, another name or picture, the trash, a removal and its Undo", () => {
    let board = setNote(films(), "a", "Mine", 200);
    const tier = board.tiers[0]!.uid;
    board = arrangeItems(board, [["c", "a"]], 300);
    expect(board.items.find((item) => item.uid === "a")?.tierUid).toBe(tier);
    board = renameItem(board, "a", "Another", 301);
    board = setPicture(
      board,
      "a",
      { imageUrl: "https://x/a.jpg", pictureId: null, credit: null, source: "MANUAL" },
      302,
    );
    board = restoreBoard(trashBoard(board, 303));
    const card = board.items.find((item) => item.uid === "a")!;
    const gone = removeItem(board, "a", 304);
    expect(notedCount(gone)).toBe(0);
    expect(textOf(putBack(gone, card, 305), "a")).toBe("Mine");
  });

  it("go neither into a publish nor into an Update", () => {
    const board: Board = { ...films(), category: "movies" };
    const noted = setNote(board, "a", "SECRET", 200);
    expect(JSON.stringify(publishRequestOf(noted))).toBe(JSON.stringify(publishRequestOf(board)));
  });
});

describe("the fingerprint of a board with words, as the phone and the server have it", () => {
  for (const { about, board, boardText, sha256 } of vectors.cases) {
    it(about, async () => {
      const read = parseBoard(board)!;
      expect(fingerprintText(read)).toBe(boardText);
      expect(await fingerprintOf(read)).toBe(sha256);
    });
  }
});

describe("words on one card from two devices", () => {
  const at = (text: string | null, updatedAt = 200): Board => {
    const board = films();
    return text === null
      ? { ...board, items: board.items.map((item) => ({ ...item, note: null })) }
      : setNote(board, "a", text, updatedAt);
  };
  const base = noteMarks(at("was"));
  const merged = (here: Board, there: Board, agreed: typeof base | undefined = base) =>
    mergedNotes(here, there, agreed)?.get("a")?.text ?? null;

  it.each([
    ["changed there", at("was"), at("theirs"), "theirs"],
    ["taken off there", at("was"), at(null), null],
    ["changed here", at("mine"), at("was"), "mine"],
    ["taken off here", at(null), at("was"), null],
    ["taken off here, changed there", at(null), at("theirs"), "theirs"],
    ["changed here, taken off there", at("mine"), at(null), "mine"],
    ["changed on both, later here", at("mine", 300), at("theirs", 200), "mine\n\ntheirs"],
    ["changed on both, later there", at("mine", 200), at("theirs", 300), "theirs\n\nmine"],
    ["changed on both at one time", at("mine", 200), at("theirs", 200), "theirs\n\nmine"],
    ["one within the other", at("mine and theirs"), at("theirs"), "mine and theirs"],
  ])("%s", (_name, here, there, expected) => {
    expect(merged(here, there)).toBe(expected);
  });

  it("with nothing agreed on, both stay", () => {
    expect(mergedNotes(at("mine", 300), at("theirs"), undefined)?.get("a")).toEqual({
      text: "mine\n\ntheirs",
      createdAt: 200,
      updatedAt: 300,
    });
    // What this device does not know of is theirs, not taken off.
    expect(mergedNotes(films(), at("theirs"), undefined)?.get("a")?.text).toBe("theirs");
  });

  it("are never cut: together over the account's limit, neither is taken", () => {
    const long = "x".repeat(NOTE_KEPT_LIMIT - 3);
    expect(mergedNotes(at(long), at("theirs"), undefined)).toBeNull();
  });
});

/** The account as CONTRACT.md has it: words not named stay, null takes them off. */
function account() {
  const kept = new Map<string, KeptBoard>();
  const keeps: KeepBoardRequest[] = [];
  const hooks: { before?: () => void } = {};
  const api: BoardsApi = {
    index: () =>
      Promise.resolve({
        boards: [...kept.values()].map((board) => ({
          uid: board.uid,
          revision: board.revision,
          updatedAt: board.updatedAt,
          deviceName: null,
          deleted: false,
          fingerprint: board.fingerprint,
          title: board.title,
          itemCount: board.items.length,
          ...(board.items.some((item) => item.note)
            ? { notes: board.items.filter((item) => item.note).length }
            : {}),
        })),
        next: null,
      }),
    board: (uid) => Promise.resolve(structuredClone(kept.get(uid)!)),
    keep: (uid, request) => {
      const before = hooks.before;
      delete hooks.before;
      before?.();
      keeps.push(request);
      const was = kept.get(uid);
      if (was !== undefined && request.basedOn !== was.revision) {
        return Promise.reject(new ApiFailure({ kind: "conflict", board: structuredClone(was) }));
      }
      const notes = new Map(was?.items.map((item) => [item.uid, item.note]));
      let preserved = false;
      const items = request.items.map(({ note, ...item }) => {
        if (note === undefined && notes.get(item.uid)) preserved = true;
        const now = note === undefined ? notes.get(item.uid) : note;
        return now ? { ...item, note: now } : item;
      });
      const { basedOn: _on, ...content } = request;
      const revision = (was?.revision ?? 0) + 1;
      kept.set(uid, {
        ...content,
        uid,
        items,
        revision,
        updatedAt: 1000 + revision,
        deleted: false,
        fingerprint: preserved ? `state-v1:${revision}` : request.fingerprint,
      });
      return Promise.resolve({ uid, revision });
    },
    forget: () => Promise.resolve(),
    published: () => Promise.resolve([]),
  };
  return { api, kept, keeps, hooks };
}

function browser(server: ReturnType<typeof account>, name: string) {
  const store = memoryStore();
  const repository = boardsRepository(store);
  const records = syncRecords(store, "me");
  const nextUid = uids(`${name}-`);
  const run = () =>
    syncBoards({
      repository,
      api: server.api,
      records,
      deviceName: name,
      now: () => 5000,
      nextUid,
    });
  const write = (uid: string, text: string, now: number) =>
    repository.save(setNote(repository.get("films")!, uid, text, now));
  return {
    store,
    repository,
    records,
    run,
    write,
    text: (uid: string) => textOf(repository.get("films"), uid),
  };
}

/** A tab of the site from before the words: writes the board whole with the fields it knows. */
function olderTab(store: KeyValueStore, change: (board: Board) => Board) {
  const key = "tyl:board:films";
  const board = JSON.parse(store.read(key)!) as Board;
  store.write(key, JSON.stringify(withoutNotes(change(board))));
}

async function two() {
  const server = account();
  const one = browser(server, "one");
  const other = browser(server, "other");
  one.repository.save(films());
  await one.run();
  await other.run();
  return { server, one, other };
}

describe("words in this browser", () => {
  it("lie beside the board, out of reach of an older tab, and go with the board", () => {
    const store = memoryStore();
    const repository = boardsRepository(store);
    repository.save(setNote(films(), "a", "Mine", 200));
    expect(store.read("tyl:board:films")).not.toContain("Mine");
    olderTab(store, (board) => rename(board, "Renamed", 300));
    const reopened = boardsRepository(store);
    expect(reopened.get("films")?.title).toBe("Renamed");
    expect(textOf(reopened.get("films"), "a")).toBe("Mine");
    // A board written from what knows nothing of them leaves them.
    reopened.save(withoutNotes(reopened.get("films")!));
    expect(textOf(reopened.get("films"), "a")).toBe("Mine");
    reopened.remove("films");
    expect(store.keys!()).toEqual([]);
  });

  it("go into the account with the boards, an older tab's move too, and leave with it", () => {
    const store = memoryStore();
    const owners = boardOwners(store);
    owners.arrived({ owner: null, guestUid: "me" });
    owners.boards.save(setNote(films(), "a", "Mine", 200));
    owners.arrived({ owner: "me", guestUid: null });
    expect(textOf(owners.boards.get("films"), "a")).toBe("Mine");
    expect(store.keys!().some((key) => key === "tyl:note:films")).toBe(false);

    // As an older tab moves a board: its words stay behind, and follow at the next arrival.
    store.write("tyl:note:films", store.read("tyl:note@me:films")!);
    store.remove("tyl:note@me:films");
    const later = boardOwners(store);
    later.arrived({ owner: "me", guestUid: null });
    expect(textOf(later.boards.get("films"), "a")).toBe("Mine");

    later.forget("me");
    expect(store.keys!().filter((key) => key.startsWith("tyl:note"))).toEqual([]);
  });
});

describe("words between two devices of one account", () => {
  it("come over on their own, make no second list, and leave Update alone", async () => {
    const { server, one, other } = await two();
    other.repository.save({
      ...other.repository.get("films")!,
      publishedEditedAt: 777,
      editedAt: 777,
    });
    one.write("a", "Mine", 200);
    await one.run();
    expect(server.keeps.at(-1)?.items[0]).toMatchObject({ note: { text: "Mine" } });
    await other.run();
    expect(other.text("a")).toBe("Mine");
    expect(other.repository.all()).toHaveLength(1);
    expect(other.repository.get("films")).toMatchObject({ editedAt: 777, publishedEditedAt: 777 });
    const sent = server.keeps.length;
    await one.run();
    await other.run();
    await one.run();
    expect(server.keeps).toHaveLength(sent);

    other.write("a", "", 300);
    await other.run();
    await one.run();
    expect(one.text("a")).toBeNull();
    expect(server.kept.get("films")?.items[0]?.note).toBeUndefined();
  });

  it("written on both are put together on one list, and both devices end the same", async () => {
    const { server, one, other } = await two();
    one.write("a", "From one", 200);
    one.write("b", "Only one", 200);
    other.write("a", "From other", 300);
    other.write("c", "Only other", 300);
    await one.run();
    await other.run();
    await one.run();
    for (const device of [one, other]) {
      expect(device.repository.all()).toHaveLength(1);
      expect(device.text("a")).toBe("From other\n\nFrom one");
      expect(device.text("b")).toBe("Only one");
      expect(device.text("c")).toBe("Only other");
    }
    const sent = server.keeps.length;
    await one.run();
    await other.run();
    expect(server.keeps).toHaveLength(sent);
  });

  it("met by a refused write are put together there too", async () => {
    const { server, one, other } = await two();
    other.write("a", "From other", 300);
    server.hooks.before = () => {
      // The other device's write lands while this one's is on its way.
      const was = server.kept.get("films")!;
      server.kept.set("films", {
        ...was,
        revision: was.revision + 1,
        fingerprint: "phone",
        items: was.items.map((item) =>
          item.uid === "a"
            ? { ...item, note: { text: "From one", createdAt: 200, updatedAt: 200 } }
            : item,
        ),
      });
    };
    await other.run();
    expect(other.repository.all()).toHaveLength(1);
    expect(other.text("a")).toBe("From other\n\nFrom one");
    expect(server.kept.get("films")?.items[0]?.note?.text).toBe("From other\n\nFrom one");
    await one.run();
    expect(one.text("a")).toBe("From other\n\nFrom one");
  });

  it("and another change of the list on the other device make one list of both", async () => {
    const { server, one, other } = await two();
    one.repository.save(rename(one.repository.get("films")!, "Renamed", 200));
    await one.run();
    other.write("a", "Mine", 300);
    await other.run();
    await one.run();
    for (const device of [one, other]) {
      expect(device.repository.all()).toHaveLength(1);
      expect(device.repository.get("films")?.title).toBe("Renamed");
      expect(device.text("a")).toBe("Mine");
    }
    expect(server.kept.size).toBe(1);

    // And the other way round: the words first, the change of the list over them.
    other.write("b", "Second", 400);
    await other.run();
    one.repository.save(rename(one.repository.get("films")!, "Renamed again", 500));
    await one.run();
    await other.run();
    for (const device of [one, other]) {
      expect(device.repository.all()).toHaveLength(1);
      expect(device.repository.get("films")?.title).toBe("Renamed again");
      expect(device.text("b")).toBe("Second");
    }
  });

  it("stay on both lists when the lists themselves part", async () => {
    const { one, other } = await two();
    one.write("a", "From one", 200);
    one.repository.save(rename(one.repository.get("films")!, "One's", 200));
    other.write("a", "From other", 300);
    other.repository.save(rename(other.repository.get("films")!, "Other's", 300));
    await one.run();
    await other.run();
    const copy = other.repository.all().find((board) => board.uid !== "films")!;
    expect(other.repository.get("films")?.title).toBe("Other's");
    expect(other.text("a")).toBe("From other\n\nFrom one");
    expect(copy.title).toBe("One's");
    expect(copy.items.map((item) => item.note?.text)).toContain("From one");
  });

  it("too long together keep both lists, neither text cut", async () => {
    const { one, other } = await two();
    const long = "x".repeat(NOTE_KEPT_LIMIT - 3);
    one.write("a", long, 200);
    other.write("a", "From other", 300);
    await one.run();
    await other.run();
    expect(other.text("a")).toBe("From other");
    const copy = other.repository.all().find((board) => board.uid !== "films")!;
    expect(copy.items.map((item) => item.note?.text)).toContain(long);
  });

  it("written on a card taken off the list elsewhere are not dropped unseen", async () => {
    const { one, other } = await two();
    one.repository.save(removeItem(one.repository.get("films")!, "a", 200));
    await one.run();
    other.write("a", "Mine", 300);
    await other.run();
    const words = other.repository
      .all()
      .flatMap((board) => board.items.flatMap((item) => item.note?.text ?? []));
    expect(words).toContain("Mine");
  });
});

describe("a device that knows nothing of the words", () => {
  it("an app from before them leaves them, and they come back to this site", async () => {
    const { server, one, other } = await two();
    one.write("a", "Mine", 200);
    await one.run();
    const was = server.kept.get("films")!;
    const items = was.items.map(({ note: _own, ...item }) => item);
    await server.api.keep("films", {
      ...was,
      title: "Phone's",
      items,
      basedOn: was.revision,
    } as never);
    expect(server.kept.get("films")?.fingerprint).toMatch(/^state-v1:/);
    await one.run();
    await other.run();
    for (const device of [one, other]) {
      expect(device.repository.all()).toHaveLength(1);
      expect(device.repository.get("films")?.title).toBe("Phone's");
      expect(device.text("a")).toBe("Mine");
    }
  });

  it("an older tab that took the board says nothing of them: they are read, not taken off", async () => {
    const { server, one, other } = await two();
    one.write("a", "Mine", 200);
    await one.run();
    // The older tab brings the new revision down, without the words, and writes the records it knows.
    const revision = server.kept.get("films")!.revision;
    const fingerprint = await fingerprintOf(withoutNotes(one.repository.get("films")!));
    other.store.write(
      syncKey("me"),
      JSON.stringify({ records: { films: { revision, fingerprint } }, lastSyncedAt: 1 }),
    );
    const sent = server.keeps.length;
    await other.run();
    expect(other.text("a")).toBe("Mine");
    expect(server.keeps).toHaveLength(sent);
    await other.run();
    expect(server.keeps).toHaveLength(sent);
  });

  it("this site's first run over boards from before asks for them, and takes none off", async () => {
    const { server, one, other } = await two();
    one.write("a", "Mine", 200);
    await one.run();
    other.store.remove(noteRecordsKey("me"));
    other.write("a", "Also", 300);
    await other.run();
    expect(server.kept.get("films")?.items[0]?.note?.text).toBe("Also\n\nMine");
  });

  it("an older tab beside this one reads the agreement as its own, and sends nothing again", async () => {
    const { one } = await two();
    one.write("a", "Mine", 200);
    await one.run();
    const kept = JSON.parse(one.store.read(syncKey("me"))!) as {
      records: Record<string, { fingerprint: string }>;
    };
    expect(kept.records.films?.fingerprint).toBe(
      await fingerprintOf(withoutNotes(one.repository.get("films")!)),
    );
  });
});

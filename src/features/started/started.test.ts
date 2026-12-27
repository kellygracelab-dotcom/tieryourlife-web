import { describe, expect, it } from "vitest";
import { startedGoneKey } from "../../lib/startedKeys";
import { memoryStore, type KeyValueStore } from "../../lib/storage";
import { EVERYTHING } from "../play/chosen";
import { newGame } from "../play/game";
import { EXPIRES_AFTER, encodeGame, playKey } from "../play/savedGames";
import { draftKey, outdatedDraft } from "../tierboard/draft";
import { keepUnsaved, type UnsavedVersion } from "../boards/unsavedVersion";
import { unsavedBoardKey, unsavedGameKey } from "../../lib/unsavedKeys";
import { itemsIn, newBoard, poolTier, rankedTiers, type BoardItem } from "../boards/model";
import { changedNoted, CONTINUE_MAX, discardStarted, noteChanged, startedLists } from "./started";

const NOW = Date.UTC(2026, 10, 16, 12);

/** A draft of list `id` as the list's page keeps it: rows of positions, five tiers. */
function begin(
  store: KeyValueStore,
  id: string,
  placed: number[][],
  extra: Record<string, unknown> = {},
) {
  store.write(
    draftKey(id),
    JSON.stringify({
      listId: id,
      updatedAt: 1,
      itemCount: 5,
      title: `List ${id}`,
      picture: null,
      savedAt: NOW,
      rows: placed,
      ...extra,
    }),
  );
}

/** One's own version of list `id`, not saved: `cards` cards, the first `placed` in the first tier. */
function version(
  store: KeyValueStore,
  id: string,
  placed: number,
  { at = NOW, cards = 5, owner = null as string | null } = {},
) {
  let n = 0;
  const board = newBoard(`b-${id}`, `Version ${id}`, 1, () => `t${n++}`);
  const [first] = rankedTiers(board);
  const items = Array.from({ length: cards }, (_, i): BoardItem => {
    const tierUid = i < placed ? first!.uid : poolTier(board)!.uid;
    return {
      uid: `c${i}`,
      title: `Card ${i}`,
      imageUrl: i === 1 ? null : `https://example.com/${i}.jpg`,
      pictureId: null,
      credit: null,
      tierUid,
      position: i,
      deletedAt: null,
      sourceIndex: i,
    } as BoardItem;
  });
  const kept: UnsavedVersion = {
    board: { ...board, takenFrom: id, category: "food", items },
    seen: { version: 1, cards: items.map(({ title, imageUrl }) => ({ title, imageUrl })) },
    copy: null,
  };
  keepUnsaved(store, id, owner, kept, at);
  expect(itemsIn(kept.board, first!.uid)).toHaveLength(placed);
}

/** A game over it, as the list's page keeps one. */
const playOver = (store: KeyValueStore, id: string, at = NOW) =>
  store.write(
    unsavedGameKey(id, null),
    JSON.stringify({
      at,
      version: 1,
      cards: [],
      tiers: [],
      game: encodeGame(newGame("hill", ["0", "1"], EVERYTHING, 1, at), at),
    }),
  );

describe("one's own version not saved (QA and Designer, 27.12)", () => {
  const ids = (store: KeyValueStore, saved: string[] = [], owner: string | null = null) =>
    startedLists(store, new Set(saved), NOW, owner).map((one) => one.listId);

  it("is among the begun lists, half placed or all of it", () => {
    const store = memoryStore();
    version(store, "half", 2, { at: NOW - 5 });
    version(store, "all", 5);
    playOver(store, "half");
    expect(startedLists(store, new Set(), NOW)).toMatchObject([
      { listId: "all", placed: 5, total: 5, game: false, unsaved: true },
      {
        listId: "half",
        title: "Version half",
        category: "food",
        pictures: [0, 2, 3].map((i) => `https://example.com/${i}.jpg`),
        placed: 2,
        total: 5,
        game: true,
        changed: false,
        savedAt: NOW - 5,
      },
    ]);
  });

  it("is not with nothing placed, a copy of it in one's lists, or another person's", () => {
    const store = memoryStore();
    version(store, "none", 0);
    version(store, "saved", 2);
    version(store, "theirs", 2, { owner: "somebody" });
    store.write(unsavedBoardKey("broken", null), '{"at":1,"board":');
    expect(ids(store, ["saved"])).toEqual([]);
    expect(ids(store, [], "somebody")).toEqual(["theirs"]);
    playOver(store, "game-alone");
    expect(ids(store, ["saved"])).toEqual([]);
  });

  it("offers no game left for over a month", () => {
    const store = memoryStore();
    version(store, "a", 2);
    playOver(store, "a", NOW - EXPIRES_AFTER - 1);
    expect(startedLists(store, new Set(), NOW)[0]?.game).toBe(false);
  });

  it("stands for its list before a draft does, and three are shown in all, the latest", () => {
    const store = memoryStore();
    version(store, "a", 2, { at: NOW - 1 });
    begin(store, "a", [[0]], { savedAt: NOW });
    version(store, "b", 2, { at: NOW - 2 });
    begin(store, "c", [[0]], { savedAt: NOW - 3 });
    version(store, "d", 2, { at: NOW - 4 });
    version(store, "e", 2, { at: NOW - 5 });
    expect(ids(store)).toEqual(["a", "b", "c"]);
    expect(startedLists(store, new Set(), NOW)[0]?.placed).toBe(2);
  });

  it("is discarded with its game and the draft before it, and comes back whole", () => {
    const store = memoryStore();
    version(store, "a", 2);
    playOver(store, "a");
    begin(store, "a", [[0]], { savedAt: NOW - 1 });
    const keys = [unsavedBoardKey("a", null), unsavedGameKey("a", null), draftKey("a")];
    const before = keys.map((key) => store.read(key));
    const undo = discardStarted(store, "a", null, NOW);
    expect(keys.map((key) => store.read(key))).toEqual([null, null, null]);
    undo();
    expect(keys.map((key) => store.read(key))).toEqual(before);
  });

  it("leaves a later draft from another device, which the row did not show", () => {
    const store = memoryStore();
    version(store, "a", 2, { at: NOW - 1, owner: "me" });
    store.write(
      draftKey("a", "me"),
      JSON.stringify({
        ...{ listId: "a", updatedAt: 1, itemCount: 5, title: "List a", picture: null },
        ...{ savedAt: NOW, rows: [[0]] },
      }),
    );
    discardStarted(store, "a", "me", NOW);
    expect(startedLists(store, new Set(), NOW, "me")).toMatchObject([{ listId: "a", placed: 1 }]);
    expect(store.read(startedGoneKey("a", "me"))).toBeNull();
  });
});

describe("the lists begun here (audit B1)", () => {
  it("names each with how far it is placed, latest first", () => {
    const store = memoryStore();
    begin(store, "a", [[0], [1, 2]], { savedAt: NOW - 10 });
    begin(store, "b", [[3]], {
      savedAt: NOW,
      picture: "https://example.com/b.jpg",
      category: "anime",
      pictures: ["https://example.com/1.jpg", "https://example.com/2.jpg"],
    });
    expect(startedLists(store, new Set(), NOW)).toEqual([
      {
        listId: "b",
        title: "List b",
        picture: "https://example.com/b.jpg",
        pictures: ["https://example.com/1.jpg", "https://example.com/2.jpg"],
        category: "anime",
        placed: 1,
        total: 5,
        game: false,
        changed: false,
        savedAt: NOW,
      },
      {
        listId: "a",
        title: "List a",
        picture: null,
        pictures: [],
        category: null,
        placed: 3,
        total: 5,
        game: false,
        changed: false,
        savedAt: NOW - 10,
      },
    ]);
  });

  it("leaves out a list with nothing placed, one with no name, one kept in one's lists, one finished and one fully placed", () => {
    const store = memoryStore();
    begin(store, "empty", [[], []]);
    begin(store, "placed", [
      [0, 1],
      [2, 3, 4],
    ]);
    begin(store, "nameless", [[0]], { title: undefined });
    begin(store, "saved", [[0]]);
    begin(store, "done", [[0]]);
    store.write("tyl:ranking:done", "{}");
    store.write(draftKey("broken"), "{not json");
    store.write(draftKey("other"), JSON.stringify({ listId: "elsewhere", rows: [[0]] }));
    expect(startedLists(store, new Set(["saved"]), NOW)).toEqual([]);
  });

  it("offers at most the latest few", () => {
    const store = memoryStore();
    for (let i = 0; i < CONTINUE_MAX + 2; i++) begin(store, `l${i}`, [[0]], { savedAt: NOW + i });
    const ids = startedLists(store, new Set(), NOW).map((one) => one.listId);
    expect(ids).toEqual(["l4", "l3", "l2"].slice(0, CONTINUE_MAX));
  });

  it("knows a game saved over the list while it is still kept", () => {
    const store = memoryStore();
    begin(store, "g", [[0]]);
    const game = newGame("hill", ["0", "1", "2"], EVERYTHING, 1, NOW);
    store.write(playKey("list:g"), encodeGame(game, NOW));
    expect(startedLists(store, new Set(), NOW)[0]?.game).toBe(true);
    expect(startedLists(store, new Set(), NOW + EXPIRES_AFTER + 1)[0]?.game).toBe(false);
  });

  // Codex review 22.12, 1: a list changed since it was placed offers Review changes, not Continue.
  it("knows a list found changed for the draft it was found in, and not for one placed afresh", () => {
    const store = memoryStore();
    begin(store, "c", [[0]], { itemCount: 229, updatedAt: 7 });
    const scope = { id: "c", updatedAt: 9, itemCount: 265, tierCount: 1 };
    const found = outdatedDraft(store, scope)!;
    expect(found).toEqual({ placed: 1, total: 229, updatedAt: 7 });
    expect(startedLists(store, new Set(), NOW)[0]?.changed).toBe(false);
    const draft = store.read(draftKey("c"));
    noteChanged(store, "c", found);
    // The draft itself is never touched.
    expect(store.read(draftKey("c"))).toBe(draft);
    expect(startedLists(store, new Set(), NOW)[0]).toMatchObject({
      changed: true,
      placed: 1,
      total: 229,
    });
    expect(changedNoted(store, "c", { updatedAt: 7, itemCount: 229 })).toBe(true);
    // Placed again on the list as it is now: that draft is Continue's again.
    begin(store, "c", [[0]], { itemCount: 265, updatedAt: 9 });
    expect(startedLists(store, new Set(), NOW)[0]?.changed).toBe(false);
  });

  it("takes the note away with the begun list, and puts it back with Undo", () => {
    const store = memoryStore();
    begin(store, "c", [[0]], { updatedAt: 7 });
    noteChanged(store, "c", { placed: 1, total: 5, updatedAt: 7 });
    const undo = discardStarted(store, "c", null);
    expect(store.keys?.()).toEqual([]);
    undo();
    expect(startedLists(store, new Set(), NOW)[0]?.changed).toBe(true);
  });
});

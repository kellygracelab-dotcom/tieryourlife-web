import { describe, expect, it } from "vitest";
import { memoryStore } from "../../lib/storage";
import { newGame, type Game } from "./game";
import { withCloseCalls } from "./closeCalls.fixture";
import { newQuickGame, skipCard, sortInto } from "./quickGame";
import {
  decodeGame,
  decodeOtherGame,
  encodeGame,
  encodeOtherGame,
  EXPIRES_AFTER,
  LAST_GAME_KEY,
  lastGame,
  localGames,
  playKey,
  rememberGame,
} from "./savedGames";

const game = (): Game => ({
  ...newGame(
    "hill",
    ["a", "b", "c"],
    { kind: "rows", tiers: ["s"], pool: true, keepTier: false },
    -7,
    100,
  ),
  history: [
    [0, 1, 1],
    [1, 2, null],
  ],
});

describe("a saved game's text", () => {
  it("comes back as the game it was", () => {
    const refining = withCloseCalls(game());
    expect(decodeGame(encodeGame(game(), 5))).toEqual({
      game: game(),
      savedAt: 5,
      snapshot: null,
    });
    expect(decodeGame(encodeGame(game(), 5, "7:3"))?.snapshot).toBe("7:3");
    expect(decodeGame(encodeGame(refining, 5))?.game).toEqual(refining);
  });

  it("keeps the tiers it places into, and is refused when they contradict it", () => {
    const placing: Game = { ...game(), into: ["a", "b"], leaveRest: true };
    expect(decodeGame(encodeGame(placing, 5))?.game).toEqual(placing);
    const kept = (over: object) => decodeGame(encodeGame({ ...placing, ...over }, 5));
    expect(kept({ leaveRest: undefined })?.game).toEqual({ ...game(), into: ["a", "b"] });
    expect(kept({ into: undefined })).toBeNull();
    expect(kept({ into: [] })).toBeNull();
    expect(kept({ into: ["a", "a"] })).toBeNull();
    const chosen = { kind: "rows", tiers: ["s"], pool: false, keepTier: true };
    expect(kept({ chosen })).toBeNull();
  });

  it("keeps a game of a kind it does not know whole, and offers none to play", () => {
    const other = { kind: "elo", groups: [1, 0], into: ["0", "2"], deep: { at: [1, null] } };
    const text = encodeOtherGame(other, 5, "7:3");
    expect(decodeOtherGame(text)).toEqual({ other, savedAt: 5, snapshot: "7:3" });
    expect(decodeGame(text)).toBeNull();
    expect(decodeOtherGame(encodeGame(game(), 5, "7:3"))).toBeNull();
    expect(decodeOtherGame("not json")).toBeNull();
  });

  it("reads a Quick sort, its own and the one an account sent for a list", () => {
    const quick = newQuickGame(["a", "b", "c", "d"], { kind: "all" }, ["s", "a"], 7, 1);
    const begun = skipCard(sortInto(quick, 0));
    expect(decodeGame(encodeGame(begun, 5))?.game).toEqual(begun);
    const sent = {
      ...{ kind: "quick", count: 3, seed: 4, refine: false, ids: ["3", "4", "5"] },
      ...{ history: [], sorted: [0, -1], round: 0, startedAt: 9, tiers: 2, into: ["0", "2"] },
    };
    const read = (over: object) => decodeGame(encodeOtherGame({ ...sent, ...over }, 5, "7:3"));
    expect(read({})).toMatchObject({
      savedAt: 5,
      snapshot: "7:3",
      game: {
        spec: { kind: "quick", count: 3, seed: 4, tiers: 2 },
        sorted: [0, -1],
        into: ["0", "2"],
        chosen: { kind: "all" },
      },
    });
    expect(read({ scope: ["1", "pool"] })?.game.chosen).toEqual({
      ...{ kind: "rows", tiers: ["1"], pool: true, keepTier: false },
    });
    for (const wrong of [
      { sorted: undefined },
      { sorted: [0, 2] },
      { tiers: 3 },
      { refine: true },
      { keepTier: true, scope: ["1"] },
      { history: [[0, 1, 0]] },
      { ids: ["3", "4"] },
    ]) {
      expect(read(wrong), JSON.stringify(wrong)).toBeNull();
    }
  });

  it("reads the games over a placed board, its own and the ones an account sent for a list", () => {
    const sent = {
      place: {
        ...{ kind: "place", count: 4, seed: 4, refine: false, ids: ["7", "8", "1", "3"] },
        ...{ history: [[0, 2, 0]], round: 0, startedAt: 9, tiers: 2, into: ["0", "2"] },
      },
      edges: {
        ...{ kind: "edges", count: 4, seed: 4, refine: false, ids: ["0", "1", "2", "3"] },
        ...{ history: [], round: 0, startedAt: 9, tiers: 2, groups: [2, 2], into: ["0", "2"] },
      },
    };
    for (const [kind, one] of Object.entries(sent)) {
      const read = (over: object) => decodeGame(encodeOtherGame({ ...one, ...over }, 5, "7:3"));
      const { game } = read({})!;
      expect(game).toMatchObject({ ids: one.ids, into: ["0", "2"], chosen: { kind: "all" } });
      expect(game.spec).toEqual({
        ...{ kind, count: 4, seed: 4, tiers: 2 },
        ...(kind === "edges" ? { groups: [2, 2] } : {}),
      });
      // Its own form, once it is answered here.
      expect(decodeGame(encodeGame(game, 5))?.game).toEqual(game);
      for (const wrong of [
        { tiers: 3 },
        { into: undefined },
        { refine: true },
        { leaveRest: true },
        { keepTier: true, scope: ["1"] },
        { count: 2, ids: ["7", "8"] },
        ...(kind === "edges" ? [{ groups: undefined }, { groups: [1, 2] }] : []),
      ]) {
        expect(read(wrong), kind + JSON.stringify(wrong)).toBeNull();
      }
    }
  });

  it("is refused when it is not a game", () => {
    const bad = (change: (value: Record<string, unknown>) => void) => {
      const value = JSON.parse(encodeGame(game(), 5)) as Record<string, unknown>;
      change(value);
      return decodeGame(JSON.stringify(value));
    };
    expect(decodeGame("not json")).toBeNull();
    expect(decodeGame("null")).toBeNull();
    expect(bad((v) => (v.version = 2))).toBeNull();
    expect(bad((v) => ((v.game as Game).spec.kind = "chess" as never))).toBeNull();
    expect(bad((v) => ((v.game as Game).ids = ["a"]))).toBeNull();
    expect(bad((v) => ((v.game as Game).history = [[0, 9, 0]]))).toBeNull();
    expect(bad((v) => ((v.game as Game).history = [[0, 1, 2]]))).toBeNull();
    expect(bad((v) => ((v.game as Game).history = [[0, 0, null]]))).toBeNull();
    expect(bad((v) => ((v.game as Game).chosen = { kind: "some" } as never))).toBeNull();
    expect(bad((v) => ((v.game as Game).refineFixed = { from: 9, pairs: [] }))).toBeNull();
    expect(bad((v) => ((v.game as Game).refineFixed = { from: 1, pairs: [[0, 5]] }))).toBeNull();
    expect(bad((v) => ((v.game as Game).spec.count = 65))).toBeNull();
  });
});

describe("this device's saved games", () => {
  it("keeps a game for the snapshot of the cards it was played over, and drops it after", () => {
    const store = memoryStore();
    localGames(store, () => 1_000, "7:3").save("list:x", game());
    expect(localGames(store, () => 1_000, "7:3").load("list:x")).toEqual(game());
    // Published again: the places in the list are other cards now.
    expect(localGames(store, () => 1_000, "8:4").load("list:x")).toBeNull();
    expect(store.read(playKey("list:x"))).toBeNull();
    // A game kept before snapshots were written cannot say what it was over.
    localGames(store, () => 1_000).save("list:x", game());
    expect(localGames(store, () => 1_000, "7:3").load("list:x")).toBeNull();
  });

  it("says when a game was last answered, and nothing without one", () => {
    const store = memoryStore();
    const games = localGames(store, () => 500);
    expect(games.savedAt("b1")).toBeNull();
    games.save("b1", game());
    expect(games.savedAt("b1")).toBe(500);
  });

  it("keeps one game a board, at play:{board}", () => {
    const store = memoryStore();
    const games = localGames(store, () => 1_000);
    expect(games.load("b1")).toBeNull();
    games.save("b1", game());
    expect(store.read(playKey("b1"))).not.toBeNull();
    expect(games.load("b1")).toEqual(game());
    expect(games.load("b2")).toBeNull();
    games.discard("b1");
    expect(games.load("b1")).toBeNull();
  });

  it("forgets a game left alone for 30 days, silently", () => {
    const store = memoryStore();
    let now = 1_000;
    const games = localGames(store, () => now);
    games.save("b1", game());
    now += EXPIRES_AFTER;
    expect(games.load("b1")).toEqual(game());
    now += 1;
    expect(games.load("b1")).toBeNull();
    expect(store.read(playKey("b1"))).toBeNull();
  });

  describe("over a game of a kind it cannot play", () => {
    const text = encodeOtherGame({ kind: "quick", sorted: [0, -1] }, 1_000, "7:3");
    const holding = () => {
      const store = memoryStore();
      store.write(playKey("list:x"), text);
      return store;
    };

    it("offers none and leaves it there, for its month and its snapshot", () => {
      const store = holding();
      const at = (now: number, snapshot?: string) => localGames(store, () => now, snapshot);
      expect(at(1_000 + EXPIRES_AFTER, "7:3").load("list:x")).toBeNull();
      expect(at(1_000).load("list:x")).toBeNull();
      expect(store.read(playKey("list:x"))).toBe(text);
      expect(at(1_001 + EXPIRES_AFTER, "7:3").load("list:x")).toBeNull();
      expect(store.read(playKey("list:x"))).toBeNull();
      const changed = holding();
      expect(localGames(changed, () => 1_000, "8:4").load("list:x")).toBeNull();
      expect(changed.read(playKey("list:x"))).toBeNull();
    });

    it("gives its place to a game answered here, never to one left unanswered", () => {
      const store = holding();
      const games = localGames(store, () => 1_000, "7:3");
      games.discard("list:x");
      expect(store.read(playKey("list:x"))).toBe(text);
      games.save("list:x", game());
      expect(games.load("list:x")).toEqual(game());
      games.discard("list:x");
      expect(store.read(playKey("list:x"))).toBeNull();
    });
  });

  it("drops what it cannot read", () => {
    const store = memoryStore();
    store.write(playKey("b1"), "{");
    expect(localGames(store).load("b1")).toBeNull();
    expect(store.read(playKey("b1"))).toBeNull();
  });
});

describe("the last game started", () => {
  it("is smart until one is started, then that one; a choice from before smart counts for nothing", () => {
    const store = memoryStore();
    store.write("tyl:playGame", "bracket");
    expect(lastGame(store)).toBe("smart");
    rememberGame(store, "bracket");
    expect(lastGame(store)).toBe("bracket");
    store.write(LAST_GAME_KEY, "chess");
    expect(lastGame(store)).toBe("smart");
  });
});

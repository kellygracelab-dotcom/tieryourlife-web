import { describe, expect, it } from "vitest";
import type { SyncedPlay } from "../../api/boards";
import { canonicalPlay } from "../boards/fingerprint";
import { playOf } from "../boards/repository";
import { nextPair, type GameSpec, type Outcome } from "./engine";
import { newGame, reconcile, type Game } from "./game";
import { withCloseCalls } from "./closeCalls.fixture";
import {
  boardGames,
  fromSynced,
  stampOf,
  toSynced,
  type BoardGame,
  type GameSavedHere,
} from "./syncedGames";

/** Answers a game to its end, the left card winning every duel. */
function played(game: Game): Game {
  const history: Outcome[] = [...game.history];
  for (
    let pair = nextPair(game.spec as GameSpec, history);
    pair !== null;
    pair = nextPair(game.spec as GameSpec, history)
  ) {
    history.push([pair[0], pair[1], pair[0]]);
  }
  return { ...game, history };
}

const example: SyncedPlay = playOf({
  kind: "swiss",
  count: 4,
  seed: 7,
  refine: false,
  ids: ["a", "b", "c", "d"],
  history: [
    [0, 1, 0],
    [2, 3, null],
  ],
  round: 1,
  startedAt: 1793146000000,
  scope: ["t-s"],
  keepTier: true,
})!;

describe("a game kept in the board", () => {
  it("reads the games over a placed board and writes them back key for key", () => {
    const base = { count: 4, seed: 7, refine: false, ids: ["a", "b", "c", "d"] };
    const rest = { history: [[0, 2, 2]], round: 0, startedAt: 9, tiers: 2 };
    for (const wire of [
      { kind: "place", ...base, ...rest, into: ["s", "b"] },
      { kind: "edges", ...base, ...rest, groups: [1, 3], into: ["s", "b"] },
    ]) {
      const game = fromSynced(playOf(wire)!, "pool");
      expect(game).toMatchObject({ into: ["s", "b"], chosen: { kind: "all" } });
      expect(JSON.stringify(toSynced(game, "pool", 10))).toBe(JSON.stringify(wire));
    }
  });

  it("reads the app's shared example and writes it back the same, its round worked out afresh", () => {
    const game = fromSynced(example, "pool");
    // One row comes back as the game's own cards: the synced form cannot say they were picked.
    expect(game.chosen).toEqual({
      kind: "picked",
      tier: "t-s",
      ids: ["a", "b", "c", "d"],
      keepTier: true,
    });
    expect(game.history).toEqual(example.history);
    // The example's round is a placeholder; a writer counts it from the answers.
    expect(canonicalPlay(toSynced(game, "pool", 1793146000001))).toBe(
      canonicalPlay({ ...example, round: 2 }),
    );
  });

  it("resumes a game over cards picked from a big row as it was, after a reload", () => {
    const pool = Array.from({ length: 80 }, (_, n) => `p${n}`);
    const board = {
      cards: new Map(["a", "b", ...pool].map((id) => [id, { id }])),
      tiers: [{ id: "s", cardIds: ["a", "b"] }],
      pool,
      order: ["a", "b", ...pool],
    };
    const picked = pool.slice(0, 10);
    for (const kind of ["hill", "swiss"] as const) {
      const game = newGame(
        kind,
        picked,
        { kind: "picked", tier: null, ids: picked, keepTier: false },
        3,
        10,
      );
      const back = fromSynced(toSynced(game, "pk-pool", 20), "pk-pool");
      const resumed = reconcile(back, board as never);
      expect(resumed.kind).toBe("ready");
      expect(resumed.kind === "ready" && resumed.game.ids).toEqual(picked);
    }
  });

  it("names the pool by its uid in the scope, and the whole board by no scope", () => {
    const rows = newGame(
      "hill",
      ["x", "y", "z"],
      { kind: "rows", tiers: ["t1"], pool: true, keepTier: false },
      3,
      10,
    );
    expect(toSynced(rows, "pool", 20)).toMatchObject({ scope: ["t1", "pool"] });
    expect(toSynced(rows, "pool", 20).keepTier).toBeUndefined();
    const all = newGame("bracket", ["x", "y", "z"], { kind: "all" }, 3, 10);
    expect(toSynced(all, "pool", 20).scope).toBeUndefined();
    expect(fromSynced(toSynced(rows, "pool", 20), "pool").chosen).toEqual(rows.chosen);
  });

  it("never dates a game in the future", () => {
    const game = newGame("hill", ["x", "y", "z"], { kind: "all" }, 3, 500);
    expect(toSynced(game, null, 100).startedAt).toBe(100);
  });

  it("finds where Refine began again from the answers alone", () => {
    const main = played(newGame("hill", ["a", "b", "c", "d", "e"], { kind: "all" }, 11, 1));
    const refining = withCloseCalls(main);
    const back = fromSynced(toSynced(refining, null, 2), null);
    expect(back.refineFixed).toEqual(refining.refineFixed);
    expect(back.spec).toMatchObject({ refine: true });
  });

  it("says the Swiss round being asked, as the app does, and 0 for the other games and once over", () => {
    const swiss = newGame("swiss", ["a", "b", "c", "d"], { kind: "all" }, 7, 1);
    expect(toSynced(swiss, null, 2).round).toBe(1);
    expect(toSynced(played(swiss), null, 2).round).toBe(0);
    expect(
      toSynced(
        {
          ...swiss,
          history: [
            [0, 1, 0],
            [2, 3, 2],
          ],
        },
        null,
        2,
      ).round,
    ).toBe(2);
    expect(toSynced(newGame("hill", ["a", "b", "c"], { kind: "all" }, 1, 1), null, 2).round).toBe(
      0,
    );
  });

  it("keeps a smart game's tiers both ways, at most its cards", () => {
    const game = newGame("smart", ["x", "y", "z"], { kind: "all" }, 3, 10, 5);
    expect(game.spec.tiers).toBe(3);
    const synced = toSynced(game, "pool", 20);
    expect(synced).toMatchObject({ kind: "smart", tiers: 3, round: 0 });
    expect(playOf(JSON.parse(JSON.stringify(synced)))).toEqual(synced);
    expect(fromSynced(synced, "pool").spec).toEqual(game.spec);
    expect(newGame("hill", ["x", "y"], { kind: "all" }, 3, 10, 5).spec).not.toHaveProperty("tiers");
  });

  /** A board's game held as BoardPage holds it: the game, and this device's note of its last write. */
  it("keeps the tiers it places into there and back, and out of this device's note", () => {
    const play = playOf({
      ...example,
      kind: "smart",
      tiers: 3,
      round: 0,
      keepTier: undefined,
      into: ["t-a", "t-c"],
      leaveRest: true,
    })!;
    const game = fromSynced(play, "pool");
    expect(game).toMatchObject({ into: ["t-a", "t-c"], leaveRest: true, spec: { tiers: 3 } });
    expect(toSynced(game, "pool", play.startedAt)).toEqual(play);
    const { into: _into, leaveRest: _rest, ...plain } = play;
    expect(stampOf(play)).toBe(stampOf(plain));
    expect(toSynced(fromSynced(plain, "pool"), "pool", play.startedAt)).toEqual(plain);
  });

  it("recognises a note this device made before games named their tiers", () => {
    // The stamp the site wrote for the shared example up to 23.12.2026.
    expect(stampOf(example)).toBe("cf19zzmsvt");
  });

  function boardWith(play: SyncedPlay | null, savedHere?: GameSavedHere) {
    const slot: BoardGame = { play, ...(savedHere === undefined ? {} : { savedHere }) };
    const writes: (SyncedPlay | null)[] = [];
    let today = 0;
    const games = boardGames(
      () => slot,
      (next, note) => {
        writes.push(next);
        slot.play = next;
        if (note === null) delete slot.savedHere;
        else slot.savedHere = note;
      },
      null,
      () => today,
    );
    return {
      slot,
      writes,
      games,
      on: (at: number) => {
        today = at;
      },
    };
  }

  it("loads, saves and discards through the board, noting when this device wrote", () => {
    const board = boardWith(null);
    board.on(50);
    expect(board.games.load("b")).toBeNull();
    const game = newGame("hill", ["x", "y", "z"], { kind: "all" }, 3, 10);
    board.games.save("b", game);
    expect(board.slot.play).toMatchObject({ kind: "hill", ids: ["x", "y", "z"], startedAt: 10 });
    expect(board.slot.savedHere).toEqual({ at: 50, play: stampOf(board.slot.play!) });
    expect(board.games.load("b")?.ids).toEqual(["x", "y", "z"]);
    board.games.discard("b");
    expect(board.slot.play).toBeNull();
    expect(board.slot.savedHere).toBeUndefined();
  });

  const DAY = 24 * 60 * 60 * 1000;
  const TODAY = 400 * DAY;
  const begun = (at: number) => newGame("hill", ["x", "y", "z"], { kind: "all" }, 3, at);

  it("keeps a game begun 40 days ago and answered yesterday on another device (QA 22.12, Д1)", () => {
    // The account's copy, as the phone wrote it yesterday; this device never wrote it.
    const play: SyncedPlay = {
      ...toSynced(begun(TODAY - 40 * DAY), null, TODAY - DAY),
      history: [[0, 1, 0]],
    };
    const board = boardWith(play);
    board.on(TODAY);
    expect(board.games.load("b")?.history).toEqual([[0, 1, 0]]);
    expect(board.writes).toEqual([]);
    expect(board.slot.play).toEqual(play);
  });

  it("keeps a game this device wrote long ago once another device has answered it since", () => {
    const board = boardWith(null);
    board.on(TODAY - 40 * DAY);
    board.games.save("b", begun(TODAY - 40 * DAY));
    // The phone answers a duel yesterday; the account's copy comes down over this one.
    board.slot.play = { ...board.slot.play!, history: [[0, 1, 0]] };
    board.on(TODAY);
    expect(board.games.load("b")?.history).toEqual([[0, 1, 0]]);
    expect(board.writes).toHaveLength(1);
  });

  it("keeps a game begun long ago that this device answered within thirty days", () => {
    const board = boardWith(null);
    board.on(TODAY - 29 * DAY);
    board.games.save("b", begun(TODAY - 90 * DAY));
    board.on(TODAY);
    expect(board.games.load("b")).not.toBeNull();
    expect(board.writes).toHaveLength(1);
  });

  it("lets its own game go thirty days after this device last wrote it, as the phone and the account do", () => {
    const board = boardWith(null);
    board.on(TODAY - 31 * DAY);
    board.games.save("b", begun(TODAY - 31 * DAY));
    board.on(TODAY);
    expect(board.games.load("b")).toBeNull();
    expect(board.slot.play).toBeNull();
    expect(board.slot.savedHere).toBeUndefined();
  });

  it("dates only the game this device wrote last", () => {
    const board = boardWith(null);
    expect(board.games.savedAt("b")).toBeNull();
    board.on(TODAY);
    board.games.save("b", begun(TODAY - DAY));
    expect(board.games.savedAt("b")).toBe(TODAY);
    // Answered since on the phone: the account's copy says no day.
    board.slot.play = { ...board.slot.play!, history: [[0, 1, 0]] };
    expect(board.games.savedAt("b")).toBeNull();
  });

  it("tells one game, at one answer, from another by its stamp", () => {
    const play = toSynced(begun(5), null, 5);
    expect(stampOf({ ...play })).toBe(stampOf(play));
    expect(stampOf({ ...play, history: [[0, 1, 0]] })).not.toBe(stampOf(play));
    expect(stampOf({ ...play, history: [[0, 1, 1]] })).not.toBe(
      stampOf({ ...play, history: [[0, 1, 0]] }),
    );
    expect(stampOf({ ...play, startedAt: 6 })).not.toBe(stampOf(play));
  });
});

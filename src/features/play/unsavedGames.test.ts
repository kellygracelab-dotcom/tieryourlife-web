import { describe, expect, it } from "vitest";
import { memoryStore } from "../../lib/storage";
import { boardOf } from "./board";
import type { Chosen } from "./chosen";
import { newGame, reconcile, type Game } from "./game";
import { EXPIRES_AFTER, localGames, playKey } from "./savedGames";
import { unsavedGames, type GameBoard, type GameCard } from "./unsavedGames";

const KEY = "tyl:unsaved-game:abc";
const BOARD_KEY = "list:abc";

const cards = (names: string[], visit = ""): GameCard[] =>
  names.map((title, sourceIndex) => ({
    uid: `${visit}${title}`,
    title,
    imageUrl: null,
    sourceIndex,
  }));
const tiers = (visit = "") => ["S", "A"].map((label) => ({ uid: `${visit}${label}`, label }));
const board = (names: string[], visit = "", version = 1): GameBoard => ({
  version,
  cards: cards(names, visit),
  tiers: tiers(visit),
});

/** A game over the four cards with one answer given. */
const played = (chosen: Chosen = { kind: "all" }): Game => ({
  ...newGame("swiss", ["0", "1", "2", "3"], chosen, 7, 100),
  history: [[0, 1, 0]],
});

function shelf(now = () => 1000) {
  const store = memoryStore();
  const old = memoryStore();
  const legacy = localGames(old, now, "1:4");
  return {
    store,
    legacy,
    old,
    over: (over: GameBoard) => unsavedGames(store, KEY, over, legacy, now),
  };
}

const goesOn = (game: Game | null, over: GameBoard) =>
  game !== null &&
  reconcile(
    game,
    boardOf(
      over.cards.map(({ title }, i) => ({ id: String(i), name: title, imageUrl: null })),
      over.tiers.map((tier, i) => ({
        id: String(i),
        label: tier.label,
        caption: null,
        colorLight: "#000000",
        colorDark: "#ffffff",
        cardIds: [],
      })),
    ),
  ).kind === "ready";

describe("a game begun over somebody else's list", () => {
  const four = ["Dog", "Cat", "Fox", "Owl"];

  it("is found again on the next visit, whose cards have other ids", () => {
    const { over } = shelf();
    over(board(four, "one:")).save(BOARD_KEY, played());
    const next = over(board(four, "two:"));
    expect(next.load(BOARD_KEY)).toEqual(played());
    expect(next.savedAt(BOARD_KEY)).toBe(1000);
  });

  it("follows its cards to where they stand on another board", () => {
    const { over } = shelf();
    const game = played({ kind: "rows", tiers: ["1"], pool: true, keepTier: false });
    over(board(four, "one:")).save(BOARD_KEY, { ...game, into: ["1"] });
    const now = board(["New", "Owl", "Fox", "Cat", "Dog"], "two:", 2);
    const moved: GameBoard = { ...now, tiers: [now.tiers[1]!, now.tiers[0]!] };
    const found = over(moved).load(BOARD_KEY)!;
    expect(found.ids).toEqual(["4", "3", "2", "1"]);
    expect(found.chosen).toMatchObject({ tiers: ["0"] });
    expect(found.into).toEqual(["0"]);
    expect(goesOn(found, moved)).toBe(true);
  });

  it("does not go on once one of its cards left the list, and is still there to say so", () => {
    const { over } = shelf();
    over(board(four, "one:")).save(BOARD_KEY, played());
    const without = board(["Dog", "Cat", "Owl"], "two:", 2);
    const found = over(without).load(BOARD_KEY);
    expect(found).not.toBeNull();
    expect(goesOn(found, without)).toBe(false);
    // Its cards back, it goes on: nothing was let go.
    expect(goesOn(over(board(four, "3:", 3)).load(BOARD_KEY), board(four, "3:", 3))).toBe(true);
  });

  it("tells two cards of one name apart while the list is the same", () => {
    const { over } = shelf();
    const twins = ["Dog", "Dog", "Dog"];
    const game = { ...newGame("swiss", ["2", "1"], { kind: "all" }, 7, 100), history: [] };
    over(board(twins, "one:")).save(BOARD_KEY, game);
    expect(over(board(twins, "two:")).load(BOARD_KEY)?.ids).toEqual(["2", "1"]);
  });

  it("keeps a sample's and a pick's cards too", () => {
    const { over } = shelf();
    const chosen: Chosen = {
      kind: "sample",
      source: { kind: "picked", tier: "1", ids: ["3", "2", "1", "0"], keepTier: false },
      ids: ["0", "1", "2", "3"],
    };
    over(board(four, "one:")).save(BOARD_KEY, played(chosen));
    expect(over(board(four, "two:")).load(BOARD_KEY)?.chosen).toEqual(chosen);
  });

  it("goes when it is let go, and thirty days after its last answer", () => {
    let now = 1000;
    const { over, store } = shelf(() => now);
    over(board(four)).save(BOARD_KEY, played());
    now += EXPIRES_AFTER;
    expect(over(board(four)).load(BOARD_KEY)).not.toBeNull();
    now += 1;
    expect(over(board(four)).load(BOARD_KEY)).toBeNull();
    expect(store.read(KEY)).toBeNull();
    over(board(four)).save(BOARD_KEY, played());
    over(board(four)).discard(BOARD_KEY);
    expect(over(board(four)).load(BOARD_KEY)).toBeNull();
    expect(store.keys?.()).toEqual([]);
  });

  it("reads no text it did not write", () => {
    const { over, store } = shelf();
    for (const text of ["{", "null", "[]", '{"game":"{}","cards":[]}', '{"game":7}']) {
      store.write(KEY, text);
      expect(over(board(four)).load(BOARD_KEY)).toBeNull();
      expect(over(board(four)).savedAt(BOARD_KEY)).toBeNull();
    }
  });

  it("plays an older game from Continue's time once, and leaves it where it was", () => {
    const { over, legacy, old } = shelf();
    legacy.save(BOARD_KEY, played());
    const kept = old.read(playKey(BOARD_KEY));
    expect(over(board(four)).load(BOARD_KEY)).toEqual(played());
    // Played to its end here: it is not offered a second time.
    over(board(four)).discard(BOARD_KEY);
    expect(over(board(four)).load(BOARD_KEY)).toBeNull();
    expect(over(board(four)).savedAt(BOARD_KEY)).toBeNull();
    expect(old.read(playKey(BOARD_KEY))).toBe(kept);
    // Nor after a newer one took its place and was let go.
    over(board(four)).save(BOARD_KEY, played());
    over(board(four)).discard(BOARD_KEY);
    expect(over(board(four)).load(BOARD_KEY)).toBeNull();
  });
});

import { describe, expect, it } from "vitest";
import { boardOf } from "./board";
import {
  applied,
  currentPair,
  dashedIds,
  gameProgress,
  hasResult,
  isOver,
  pick,
  reconcile,
  resultOf,
  skip,
  soFar,
  undo,
  type Game,
} from "./game";
import { duelTitle, nameOf, savedLine, secondLine } from "./labels";
import { movedCount, newPlacedGame, offerOf } from "./placedGame";

/** A board as "s:A B|a:C|…|pool:x y" says it. */
function board(text: string) {
  const rows = text.split("|").map((row) => {
    const [id = "", cards = ""] = row.split(":");
    return { id, cardIds: cards.split(" ").filter(Boolean) };
  });
  return boardOf(
    rows.flatMap((row) => row.cardIds.map((id) => ({ id, name: id, imageUrl: null }))),
    rows
      .filter((row) => row.id !== "pool")
      .map((row) => ({
        ...row,
        label: row.id.toUpperCase(),
        ...{ caption: null, colorLight: "#b03a32", colorDark: "#f1948c" },
      })),
  );
}

// B and D are empty: the games leave them alone.
const PLACED = board("s:S1 S2|a:A1 A2 A3|b:|c:C1 C2|d:|pool:n1 n2");
const begin = (kind: "place" | "edges", on = PLACED): Game => newPlacedGame(kind, on, 7, 100)!;

/** Duels to the end: the card earlier in `order` wins. */
function play(game: Game, order: string, duels = Infinity): Game {
  const strength = order.split(" ");
  let next = game;
  for (let n = 0; n < duels && !isOver(next); n++) {
    const [first, second] = currentPair(next)!;
    const at = (card: number) => strength.indexOf(next.ids[card]!);
    next = pick(next, at(first) < at(second) ? first : second);
  }
  return next;
}

const after = (game: Game, on = PLACED) => {
  const rows = resultOf(game, on);
  return applied(on, rows, { ids: rows.flat(), chosen: game.chosen }).map((row) => row.join(" "));
};

describe("what a placed board is offered", () => {
  it("counts what is placed, what waits, and the most duels each game takes", () => {
    expect(offerOf(PLACED)).toEqual({ placed: 7, fresh: 2, placeDuels: 4, edgeDuels: 6 });
    expect(offerOf(board("s:A B|a:C|pool:"))).toMatchObject({ fresh: 0 });
  });

  it("is nothing with one tier filled, or with more waiting than placed", () => {
    expect(offerOf(board("s:A B C|a:|pool:"))).toBeNull();
    expect(offerOf(board("s:A|a:B|pool:n1 n2 n3"))).toBeNull();
    expect(offerOf(board("s:A|a:B|pool:n1 n2"))).not.toBeNull();
    expect(newPlacedGame("place", board("s:A|a:B|pool:"), 7, 1)).toBeNull();
    expect(newPlacedGame("edges", board("s:A B|a:|pool:n1"), 7, 1)).toBeNull();
  });
});

describe("Place the new cards", () => {
  it("is over the new cards and each filled tier's lowest, into those tiers", () => {
    expect(begin("place")).toEqual({
      spec: { kind: "place", count: 5, seed: 7, tiers: 3 },
      ids: ["n1", "n2", "S2", "A3", "C2"],
      history: [],
      startedAt: 100,
      chosen: { kind: "all" },
      into: ["s", "a", "c"],
    });
  });

  it("puts a card above the sample it beat, last in the lowest tier, and moves nothing else", () => {
    const done = play(begin("place"), "n1 S1 S2 A1 A2 A3 C1 C2 n2");
    expect(after(done)).toEqual(["S1 n1 S2", "A1 A2 A3", "", "C1 C2 n2", ""]);
    expect(movedCount(done, PLACED)).toBe(2);
    expect(dashedIds(done).size).toBe(0);
  });

  it("leaves a skipped card and one not met yet in Cards left", () => {
    const met = play(begin("place"), "n1 S2 A3 C2 n2", 2);
    expect(soFar(met, PLACED).rows.map((row) => row.length)).toEqual([3, 3, 0, 2, 0]);
    expect(movedCount(met, PLACED)).toBe(1);
    const skipped = skip(met);
    expect(isOver(skipped)).toBe(true);
    expect(after(skipped)).toEqual(["S1 n1 S2", "A1 A2 A3", "", "C1 C2", ""]);
    expect(hasResult(skip(skip(begin("place"))))).toBe(false);
  });

  it("leaves a card put on the list part way, then undone and skipped, where it stands", () => {
    const met = play(begin("place"), "n1 S2 A3 C2 n2", 2);
    const put = board("s:S1 n1 S2|a:A1 A2 A3|b:|c:C1 C2|d:|pool:n2");
    // Again over the board that has it: the same board, not the card twice.
    expect(after(met, put)).toEqual(["S1 n1 S2", "A1 A2 A3", "", "C1 C2", ""]);
    const skipped = play(skip(undo(met)), "S2 A3 C2 n2");
    expect(after(skipped, put)).toEqual(["S1 n1 S2", "A1 A2 A3", "", "C1 C2 n2", ""]);
    expect(movedCount(skipped, put)).toBe(1);
  });

  it("goes on over a board changed since: moved cards, others gone, and not a sample gone", () => {
    const game = play(begin("place"), "n1 S2 A3 C2 n2", 1);
    // S2 went to B by hand, A1 is gone, and a card came.
    const now = board("s:S1|a:A2 A3|b:S2|c:C1 C2|d:|pool:n1 n2 n3");
    expect(reconcile(game, now).kind).toBe("ready");
    const done = play(game, "n1 S2 A3 C2 n2");
    expect(after(done, now)).toEqual(["S1 n1", "A2 A3", "S2", "C1 C2 n2", ""]);
    expect(reconcile(game, board("s:S1 S2|a:A1|b:|c:C1 C2|d:|pool:n1 n2")).kind).toBe("changed");
    // A tier it goes into has gone.
    expect(reconcile(game, board("s:S1 S2|a:A1 A3|b:C2|pool:n1 n2")).kind).toBe("changed");
  });

  it("is named by its new cards, and counts down from the most it can take", () => {
    let game = begin("place");
    expect([nameOf(game), duelTitle(game), secondLine(game), savedLine(game)]).toEqual([
      "Place the 2 new cards",
      "Duel 1 of 4",
      "Place the 2 new cards",
      "Place the 2 new cards · 0 of 4",
    ]);
    // A skip settles a card at once: the count falls.
    game = skip(game);
    expect(gameProgress(game).overall).toEqual({ asked: 1, total: 3 });
    game = play(game, "n2 S2 A3 C2", 1);
    expect([duelTitle(game), secondLine(game)]).toEqual([
      "Last duel",
      "Place the 2 new cards · duel 3 of 3",
    ]);
    expect(nameOf(newPlacedGame("place", board("s:A|a:B|pool:n"), 1, 1)!)).toBe(
      "Place the new card",
    );
  });
});

describe("Check the tier edges", () => {
  it("is over up to two cards at each end of the filled tiers, and says how many are each's", () => {
    const big = board("s:S1 S2 S3|a:A1 A2 A3 A4 A5|b:B1|pool:n1");
    expect(begin("edges", big)).toMatchObject({
      spec: { kind: "edges", count: 7, seed: 7, tiers: 3, groups: [2, 4, 1] },
      ids: ["S2", "S3", "A1", "A2", "A4", "A5", "B1"],
      into: ["s", "a", "b"],
    });
  });

  it("moves nothing while every card holds its tier", () => {
    const done = play(begin("edges"), "S1 S2 A1 A2 A3 C1 C2");
    expect(after(done)).toEqual(PLACED.tiers.map((tier) => tier.cardIds.join(" ")));
    expect(movedCount(done, PLACED)).toBe(0);
    expect(hasResult(done)).toBe(true);
  });

  it("moves a card that lost to all it met right under them, and none up", () => {
    const done = play(begin("edges"), "A1 A2 S1 S2 C1 A3 C2");
    expect(after(done)).toEqual(["S1", "A1 A2 S2 A3", "", "C1 C2", ""]);
    expect(movedCount(done, PLACED)).toBe(1);
    expect([nameOf(done), secondLine(begin("edges"))]).toEqual([
      "Check the tier edges",
      "Check the tier edges",
    ]);
  });
});

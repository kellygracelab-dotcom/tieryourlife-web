import { afterEach, describe, expect, it } from "vitest";
import { LOCALES } from "../../lib/locale";
import { loadStrings, plural, setStrings, strings } from "../../strings";
import { withCloseCalls } from "./closeCalls.fixture";
import { EVERYTHING } from "./chosen";
import { currentPair, newGame, pick, skip, type Game } from "./game";
import {
  duelTitle,
  gameName,
  minutesText,
  savedLine,
  savedNote,
  secondLine,
  startedText,
  tierInText,
  tierNames,
  tileLine,
} from "./labels";
import { newQuickGame, sortInto } from "./quickGame";
import { fittedSize } from "./useFitText";

const cards = (n: number) => Array.from({ length: n }, (_, card) => `c${card}`);
/** The game with `n` duels answered, now one card winning, now the other. */
const after = (game: Game, n: number): Game => {
  let next = game;
  for (let i = 0; i < n; i++) next = pick(next, currentPair(next)![i % 2 === 0 ? 0 : 1]);
  return next;
};
const smart25 = newGame("smart", cards(25), EVERYTHING, 1, 0, 5);
const bracket25 = newGame("bracket", cards(25), EVERYTHING, 1, 0);

describe("the words of a game", () => {
  it("keeps a tier's letters apart from the numbers after them where the page runs from the right", async () => {
    expect(tierNames(["S", "A", "B"])).toBe("S, A and B");
    expect(tierNames(["S", "A", "B", "C"])).toBe("S–C");
    await loadStrings("ar");
    try {
      expect(tierInText("B")).toBe("\u2068B\u2069");
      expect(tierNames(["S", "A", "B", "C"])).toBe("\u2068S–C\u2069");
      expect(tileLine("smart", 25, tierNames(["B"]))).toContain("\u2068B\u2069 · ");
    } finally {
      setStrings("en", null);
    }
  });

  it("names the games", () => {
    expect(gameName("swiss")).toBe("Losers stay");
    expect(gameName("hill")).toBe("King of the hill");
    expect(gameName("bracket")).toBe("Bracket");
  });

  // Design brief of 22.12: each tile's own words, smart's with its exact count.
  it("says each game's line, smart's count exact and never more", () => {
    expect(tileLine("smart", 25)).toBe("Fills every tier · 63 duels, never more");
    expect(tileLine("smart", 34)).toBe("Fills every tier · 85 duels, never more");
    // Ordering one tier, it fills no other, and names it.
    expect(tileLine("smart", 25, "Films")).toBe("Fills Films · 63 duels");
    expect(tileLine("swiss", 25)).toBe("Everyone plays. Precise tiers.");
    expect(tileLine("hill", 25)).toBe("Winner stays. Rough tiers.");
    expect(tileLine("bracket", 25)).toBe("Knockout to a winner. Rough tiers.");
  });

  it("counts the duel being asked from one, up to the last", () => {
    expect(duelTitle(smart25)).toBe("Duel 1 of 63");
    expect(secondLine(smart25)).toBe("Smart");
    expect(duelTitle(after(smart25, 30))).toBe("Duel 31 of 63");
    expect(duelTitle(after(smart25, 62))).toBe("Last duel");
    expect(secondLine(after(smart25, 62))).toBe("Smart · duel 63 of 63");
  });

  it("calls a bracket's last duel its final", () => {
    expect(duelTitle(after(bracket25, 8))).toBe("Duel 9 of 24");
    expect(secondLine(after(bracket25, 8))).toBe("Bracket");
    expect(duelTitle(after(bracket25, 23))).toBe("Final");
    expect(secondLine(after(bracket25, 23))).toBe("Bracket · duel 24 of 24");
  });

  it("names Quick sort by its first tier, counts its cards, then its duels inside that tier", () => {
    let game: Game = newQuickGame(cards(50), EVERYTHING, ["s", "a"], 1, 0);
    expect(gameName("quick")).toBe("Quick sort");
    expect(tileLine("quick", 50, null, { tiers: 2, first: "Must see" })).toBe(
      "One tap a card: its tier. Then Smart inside Must see.",
    );
    expect(savedLine(game)).toBe("Quick sort · 0 of 50");
    for (let i = 0; i < 50; i++) {
      expect(savedLine(game)).toBe(`Quick sort · ${i} of 50`);
      game = sortInto(game, i < 4 ? 0 : 1);
    }
    expect(duelTitle(game)).toMatch(/^Duel 1 of \d$/);
    expect(secondLine(game, "S")).toBe("Quick sort · Duels inside S");
    expect(savedLine(game)).toMatch(/^Quick sort · 0 of \d$/);
  });

  it("says losers stay's round beside its name", () => {
    const game = newGame("swiss", cards(4), EVERYTHING, 1, 0);
    expect(secondLine(game)).toBe("Losers stay · Round 1 of 4");
  });

  it("counts a kept game's close calls on from its duels", () => {
    let game = newGame("bracket", cards(6), EVERYTHING, 1, 0);
    game = withCloseCalls(after(game, 5));
    const total = 5 + game.refineFixed!.pairs.length;
    expect(total).toBeGreaterThan(6);
    expect(duelTitle(game)).toBe(`Duel 6 of ${total}`);
    while (game.history.length < total - 1) game = skip(game);
    // The bracket had its final already.
    expect(duelTitle(game)).toBe("Last duel");
  });

  it("says how far a saved game got, a bracket by its round", () => {
    expect(savedLine(after(smart25, 12))).toBe("Smart · 12 of 63");
    expect(savedLine(bracket25)).toBe("Bracket · round 1 of 5 · 0 of 12");
    // 25 cards: twelve duels and a bye leave 13, of which six meet.
    expect(savedLine(after(bracket25, 17))).toBe("Bracket · round 2 of 5 · 5 of 6");
  });

  it("says when a game was saved, or started where that is not known, by the calendar", () => {
    const now = new Date(2026, 9, 28, 9, 0).getTime();
    const started = new Date(2026, 9, 20, 9, 0).getTime();
    const at = (day: number, hour: number) => new Date(2026, 9, day, hour, 0).getTime();
    expect(savedNote(at(28, 0), started, now)).toBe("Your game · saved today");
    expect(savedNote(at(27, 23), started, now)).toBe("Your game · saved yesterday");
    expect(savedNote(at(26, 23), started, now)).toBe("Your game · saved 2 days ago");
    expect(savedNote(null, started, now)).toBe("Your game · started 8 days ago");
    expect(startedText(at(28, 0), now)).toBe("started today");
    expect(startedText(at(27, 23), now)).toBe("started yesterday");
    expect(startedText(at(24, 12), now)).toBe("started 4 days ago");
  });
});

describe("a game's time", () => {
  afterEach(() => setStrings("en", null));

  it("is a number and its unit that never part, in every language", async () => {
    expect(minutesText("smart", 25)).toBe("4\u00a0min");
    for (const locale of LOCALES) {
      await loadStrings(locale);
      for (const n of [1, 2, 4, 11, 21, 100]) {
        expect(plural(strings.play.minutes, n), `${locale} ${n}`).not.toMatch(/ /);
      }
    }
  });
});

describe("a name shrunk to fit", () => {
  it("is the largest size that fits, from 22 down to 14", () => {
    expect(fittedSize(() => true)).toBe(22);
    expect(fittedSize((size) => size <= 17)).toBe(17);
    expect(fittedSize(() => false)).toBe(14);
  });
});

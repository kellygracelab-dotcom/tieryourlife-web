import { describe, expect, it } from "vitest";
import {
  duels,
  estimatedDuels,
  expectedDuels,
  firstRound,
  isThin,
  mainGame,
  Mulberry32,
  nextPair,
  result,
  shuffled,
  smartLimit,
  standing,
  tiers,
  type GameKind,
  type GameSpec,
  type Outcome,
} from "./index";
import { refinePairs } from "./games";
import vectorsText from "./play-vectors.json?raw";

/*
 * The app's docs/play-vectors.json, copied byte for byte: the app's
 * SharedVectorsTest checks the same file. When the app regenerates it, copy
 * it again; a vector that fails here is a tier the two platforms disagree on.
 * Version 2 adds the smart games, made here: a smart case's tierCount is also
 * the tiers its spec carries. Version 3 (the app's #575, design brief of
 * 22.12) opens losers stay and smart with the seed's shuffle, stops smart at
 * its count ("smart at its ceiling"), and adds firstRound and stops: a game
 * stopped part way, its tiers, next pair and count from the duels so far.
 */
interface Vectors {
  version: number;
  mulberry32: { seed: number; first: number[] }[];
  shuffle: { count: number; seed: number; order: number[] }[];
  standings: {
    name: string;
    count: number;
    tierCount: number;
    duels: [winner: number, loser: number][];
    expect: {
      order: number[];
      logStrength: number[];
      wins: number[];
      played: number[];
      tiers: number[][];
      thin: boolean;
    };
  }[];
  games: GameCase[];
  refine: { name: string; count: number; history: Outcome[]; expect: { pairs: number[][] } }[];
  firstRound: { count: number; seed: number; pairs: number[][] }[];
  stops: StopCase[];
}

/** A game played by its answer rule, then cut at `after` duels: Put on my list at any point. */
interface StopCase {
  name: string;
  kind: GameKind;
  count: number;
  seed: number;
  tierCount: number;
  answers: GameCase["answers"];
  after: number;
  expect: { history: Outcome[]; tiers: number[][]; next: number[] | null; duels: number };
}

interface GameCase {
  name: string;
  kind: GameKind;
  count: number;
  seed: number;
  refine: boolean;
  tierCount: number;
  answers: "lowerWins" | "higherWins" | "script";
  script?: ("first" | "second" | "skip")[];
  expect: { history: Outcome[]; tiers: number[][]; thin: boolean };
}

const vectors = JSON.parse(vectorsText) as Vectors;

type Playable = Pick<GameCase, "kind" | "count" | "seed" | "tierCount" | "answers" | "script"> & {
  refine?: boolean;
};

const specOf = ({ kind, count, seed, refine = false, tierCount }: Playable): GameSpec => ({
  kind,
  count,
  seed,
  refine,
  ...(kind === "smart" ? { tiers: tierCount } : {}),
});

/** Plays a case to the end with its answer rule, as the app's SharedVectors.play does. */
function play(game: Playable): Outcome[] {
  const spec = specOf(game);
  const history: Outcome[] = [];
  for (let pair = nextPair(spec, history); pair !== null; pair = nextPair(spec, history)) {
    const [first, second] = pair;
    const answer = (): number | null => {
      if (game.answers === "lowerWins") return Math.min(first, second);
      if (game.answers === "higherWins") return Math.max(first, second);
      const step = game.script![history.length % game.script!.length];
      return step === "first" ? first : step === "second" ? second : null;
    };
    history.push([first, second, answer()]);
  }
  return history;
}

describe("the shared vectors", () => {
  it("are the version this engine was ported against, with every kind of vector it checks", () => {
    expect(vectors.version).toBe(3);
    expect(Object.keys(vectors)).toEqual([
      "version",
      "mulberry32",
      "shuffle",
      "standings",
      "games",
      "refine",
      "firstRound",
      "stops",
    ]);
  });

  it.each(vectors.mulberry32)("mulberry32 from seed $seed", ({ seed, first }) => {
    const random = new Mulberry32(seed);
    expect(first.map(() => random.nextUInt())).toEqual(first);
  });

  it.each(vectors.shuffle)("shuffle of $count from seed $seed", ({ count, seed, order }) => {
    expect(shuffled(count, seed)).toEqual(order);
  });

  it.each(vectors.standings)("standing: $name", (vector) => {
    const scored = standing(
      vector.count,
      vector.duels.map(([winner, loser]) => ({ winner, loser })),
    );
    expect({
      ...scored,
      tiers: tiers(scored, vector.tierCount),
      thin: isThin(scored),
    }).toEqual(vector.expect);
  });

  it.each(vectors.games)("game: $name", (game) => {
    const history = play(game);
    expect({
      history,
      tiers: result(specOf(game), history, game.tierCount),
      thin: isThin(standing(game.count, duels(history))),
    }).toEqual(game.expect);
  });

  it.each(vectors.refine)("refine: $name", ({ count, history, expect: wanted }) => {
    expect(refinePairs(count, history)).toEqual(wanted.pairs);
  });

  it.each(vectors.firstRound)(
    "first round of $count from seed $seed",
    ({ count, seed, pairs: wanted }) => {
      expect(firstRound(count, seed)).toEqual(wanted);
    },
  );

  it.each(vectors.stops)("stop: $name", (stop) => {
    const spec = specOf(stop);
    const history = play(stop).slice(0, stop.after);
    expect({
      history,
      tiers: result(spec, history, stop.tierCount),
      next: nextPair(spec, history),
      duels: expectedDuels(spec, history),
    }).toEqual(stop.expect);
  });

  // Design brief of 22.12: the count a game shows never grows, and smart stops at it.
  it.each(vectors.games)("game: $name keeps one count while it runs", (game) => {
    const spec = { ...specOf(game), refine: false };
    const history = play({ ...game, refine: false });
    const said = estimatedDuels(game.kind, game.count);
    for (let asked = 0; asked < history.length; asked++) {
      const sofar = history.slice(0, asked);
      if (mainGame(spec, sofar).next !== null) expect(expectedDuels(spec, sofar)).toBe(said);
    }
    expect(history.length).toBeLessThanOrEqual(said);
    expect(expectedDuels(spec, history)).toBe(history.length);
  });

  it("has smart at its ceiling: thirty cards stop at 75 duels, however the answers go", () => {
    const ceiling = vectors.games.find((game) => game.name.startsWith("smart at its ceiling"));
    expect(ceiling?.count).toBe(30);
    expect(smartLimit(30)).toBe(75);
    expect(ceiling?.expect.history).toHaveLength(75);
  });
});

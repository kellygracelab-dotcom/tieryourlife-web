import { at } from "./arrays";
import type { GameProgress, Outcome, Pair } from "./games";

/*
 * The two games over a board already placed (design brief of 22.12.2026):
 * nothing moves but the new cards, or a card that keeps losing at its tier's
 * edge. The app's Placed.kt does the same; play-vectors.json holds the cases.
 * Neither draws anything from its seed.
 */

/** The answered duels so far, read one at a time; `missing` is the pair to ask once they run out. */
class Answers {
  used = 0;
  missing: Pair | null = null;
  private readonly history: readonly Outcome[];

  constructor(history: readonly Outcome[]) {
    this.history = history;
  }

  of(first: number, second: number): Outcome | null {
    const outcome = this.history[this.used];
    if (outcome === undefined) {
      this.missing = [first, second];
      return null;
    }
    this.used++;
    return outcome;
  }
}

/** The duels asked so far, the next one, and the most there can be in all: what was asked once it is over. */
interface Stand {
  used: number;
  next: Pair | null;
  total: number;
}

const progressOf = ({ used, next, total }: Stand): PlacedProgress => ({
  asked: used,
  total,
  over: next === null,
});

/**
 * How far one of these games has come. The total is the most it can still
 * take, known before the first duel; it only falls, as cards settle early, and
 * is what was asked once the game is over.
 */
export interface PlacedProgress extends GameProgress {
  over: boolean;
}

/**
 * Place the new cards: the game's cards are the new ones, then one a tier, its
 * lowest, top to bottom.
 */
export interface PlaceSpec {
  kind: "place";
  /** The new cards and the tiers' lowest: at least tiers + 1. */
  count: number;
  seed: number;
  /** The tiers with cards in them: 2 or more. */
  tiers: number;
}

/** Duels one new card takes at most to find its tier: ⌈log₂ tiers⌉. */
export const placeDuels = (tiers: number): number => (tiers < 2 ? 0 : 32 - Math.clz32(tiers - 1));

/**
 * Each new card in turn looks for its tier by halves: a win over a tier's
 * lowest card puts it there or higher, a loss lower. A skip ends its search
 * and leaves it where it was.
 */
function placing(
  spec: PlaceSpec,
  history: readonly Outcome[],
): { stand: Stand; tierOf: (number | null)[] } {
  const { tiers } = spec;
  const fresh = spec.count - tiers;
  const answers = new Answers(history);
  const tierOf = new Array<number | null>(fresh).fill(null);
  for (let card = 0; card < fresh; card++) {
    let low = 0;
    let high = tiers - 1;
    let skipped = false;
    while (low < high && !skipped) {
      const middle = Math.floor((low + high) / 2);
      const outcome = answers.of(card, fresh + middle);
      if (outcome === null) {
        const { used, missing: next } = answers;
        const waiting = (fresh - card - 1) * placeDuels(tiers);
        return {
          stand: { used, next, total: used + placeDuels(high - low + 1) + waiting },
          tierOf,
        };
      }
      const winner = outcome[2];
      if (winner === null) skipped = true;
      else if (winner === card) high = middle;
      else low = middle + 1;
    }
    if (!skipped) tierOf[card] = low;
  }
  return { stand: { used: answers.used, next: null, total: answers.used }, tierOf };
}

/** The next duel, the new card first and a tier's lowest second; null once every new card is done. */
export const placePair = (spec: PlaceSpec, history: readonly Outcome[]): Pair | null =>
  placing(spec, history).stand.next;

export const placeProgress = (spec: PlaceSpec, history: readonly Outcome[]): PlacedProgress =>
  progressOf(placing(spec, history).stand);

/** The tier each new card found, by index; null for one skipped or not finished, which stays where it is. */
export const placedTiers = (spec: PlaceSpec, history: readonly Outcome[]): (number | null)[] =>
  placing(spec, history).tierOf;

/** Check the tier edges: the game's cards are those at the tiers' ends, tier after tier. */
export interface EdgesSpec {
  kind: "edges";
  /** The sum of `groups`. */
  count: number;
  seed: number;
  /** The tiers with cards in them, 2 or more: the length of `groups`. */
  tiers: number;
  /** How many of the cards stand in each tier, top to bottom: 1 to 4. */
  groups: readonly number[];
}

/** How many cards of a tier meet the next tier's at their edge. */
export const EDGE_CARDS = 2;

const EDGE_DUELS = 3;

interface Edge {
  /** The lowest cards of the tier above, lowest first. */
  above: number[];
  /** The highest cards of the tier below, highest first. */
  below: number[];
  /** Duels here at most: 3 with two cards on each side. */
  most: number;
}

function edgesOf(groups: readonly number[]): Edge[] {
  const rows = rowsOf(groups);
  return rows.slice(1).map((below, tier) => {
    const above = at(rows, tier).slice(-EDGE_CARDS).reverse();
    const rivals = below.slice(0, EDGE_CARDS);
    return { above, below: rivals, most: rivals.length + above.length - 1 };
  });
}

/** The game's cards by tier: 0..count-1 cut into `groups`. */
export function rowsOf(groups: readonly number[]): number[][] {
  let start = 0;
  return groups.map((size) => {
    const row = Array.from({ length: size }, (_, place) => start + place);
    start += size;
    return row;
  });
}

const mostOf = (edges: readonly Edge[]): number => edges.reduce((sum, { most }) => sum + most, 0);

/** Duels checking these groups' edges takes at most: 12 for five full tiers. */
export const edgeDuels = (groups: readonly number[]): number => mostOf(edgesOf(groups));

/**
 * The edges top to bottom, at most three duels each: the lowest card above
 * meets the highest below until it wins or is skipped, and drops a tier only
 * if it lost to them all; then the next lowest, if the edge has duels left for
 * it to meet them all.
 */
function checking(
  spec: EdgesSpec,
  history: readonly Outcome[],
): { stand: Stand; dropped: number[] } {
  const edges = edgesOf(spec.groups);
  const answers = new Answers(history);
  const dropped: number[] = [];
  for (const [index, { above, below, most }] of edges.entries()) {
    const started = answers.used;
    for (const card of above) {
      if (EDGE_DUELS - (answers.used - started) < below.length) break;
      let lost = true;
      for (const rival of below) {
        const outcome = answers.of(card, rival);
        if (outcome === null) {
          const { used, missing: next } = answers;
          return {
            stand: { used, next, total: started + most + mostOf(edges.slice(index + 1)) },
            dropped,
          };
        }
        if (outcome[2] !== rival) {
          lost = false;
          break;
        }
      }
      if (lost) dropped.push(card);
    }
  }
  return { stand: { used: answers.used, next: null, total: answers.used }, dropped };
}

/** The next duel, the card of the tier above first; null once every edge is checked. */
export const edgesPair = (spec: EdgesSpec, history: readonly Outcome[]): Pair | null =>
  checking(spec, history).stand.next;

export const edgesProgress = (spec: EdgesSpec, history: readonly Outcome[]): PlacedProgress =>
  progressOf(checking(spec, history).stand);

/** The cards that lost to all they met at their edge and go one tier down, in the order they lost. */
export const droppedCards = (spec: EdgesSpec, history: readonly Outcome[]): number[] =>
  checking(spec, history).dropped;

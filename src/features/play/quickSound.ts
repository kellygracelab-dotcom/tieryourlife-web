import { QUICK_MOST_TIERS, QUICK_SKIPPED, topCards } from "./engine";

/** What a kept game says of itself, before anything of it is believed. */
interface QuickClaim {
  /** Whole and at least two, and the seed whole: the caller has read these already. */
  count: number;
  seed: number;
  refine: boolean;
  /** Each answer read already: two different cards of the game, the winner one of them or none. */
  history: readonly (readonly [number, number, number | null])[];
  tiers: unknown;
  into: readonly string[] | undefined;
  leaveRest?: true;
  sorted: unknown;
}

const isInt = (value: unknown): value is number => Number.isInteger(value);

/**
 * The answers of a kept Quick sort, or null when the game does not hold
 * together and the engine must not be asked about it (the app's isSoundGame,
 * the same rules): two to six tiers named and as many said, an answer at most
 * a card and each a tier of those or a skip, and duels only once every card
 * has its answer, between cards sorted into the first tier.
 */
export function quickSortedOf(claim: QuickClaim): number[] | null {
  const { count, seed, refine, history, tiers, into, leaveRest, sorted } = claim;
  if (refine || leaveRest === true || into === undefined || tiers !== into.length) return null;
  const places = into.length;
  if (places < 2 || places > QUICK_MOST_TIERS) return null;
  if (!Array.isArray(sorted) || sorted.length > count) return null;
  const answers: unknown[] = sorted;
  if (!answers.every((tier) => isInt(tier) && tier >= QUICK_SKIPPED && tier < places)) return null;
  const read = answers as number[];
  if (history.length === 0) return read;
  if (read.length < count) return null;
  const top = new Set(topCards({ kind: "quick", count, seed, tiers: places }, read));
  return history.every(([first, second]) => top.has(first) && top.has(second)) ? read : null;
}

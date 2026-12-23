/**
 * "Place into" (design brief of 22.12): the run of the board's tiers a result
 * goes into, and whether the cards that do not make it stay in Cards left.
 * The same rules as the app's.
 */

/** Neighbouring tiers by their places on the board, both ends in. */
export interface TierRun {
  from: number;
  to: number;
}

export const sameRun = (a: TierRun, b: TierRun): boolean => a.from === b.from && a.to === b.to;

/**
 * A press on a tier's letter: outside the run it stretches to it, inside the
 * nearer edge comes to it, the lower one when both are as near. On an edge
 * itself that tier alone is left, so any run is two presses away.
 */
export function pressed(run: TierRun, at: number): TierRun {
  if (at === run.from || at === run.to) return { from: at, to: at };
  if (at < run.from) return { from: at, to: run.to };
  if (at > run.to || run.to - at <= at - run.from) return { from: run.from, to: at };
  return { from: at, to: run.to };
}

/** The run a game's `into` is on this board, from its first tier to its last; null when it names none of them. */
export function runOf(tiers: readonly { id: string }[], into: readonly string[]): TierRun | null {
  const places = into
    .map((id) => tiers.findIndex((tier) => tier.id === id))
    .filter((at) => at >= 0);
  return places.length === 0 ? null : { from: Math.min(...places), to: Math.max(...places) };
}

/**
 * How many tiers smart cuts its cards into, fixed as it starts: those the
 * result goes into, one more where the rest is left in the pool. One tier
 * with nothing left out only orders its cards, each a place of its own.
 * Never more than the cards.
 */
export function smartTiers(
  count: number,
  tiers: number,
  { into, leaveRest = false, keeps }: { into?: number; leaveRest?: boolean; keeps: boolean },
): number {
  const cut = (into ?? tiers) + (leaveRest ? 1 : 0);
  if (keeps || (into !== undefined && cut === 1)) return count;
  return Math.min(cut, count);
}

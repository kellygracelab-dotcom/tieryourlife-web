import { at } from "./arrays";
import { duels, mainGame, smartLimit, type GameProgress, type Outcome, type Pair } from "./games";
import { shuffled } from "./mulberry32";
import { standing } from "./strength";

/*
 * Quick sort (design brief of 22.12.2026, for 50 cards and more): every card
 * is shown once and its tier named, then smart puts the first tier's cards in
 * order. The app's Quick.kt does the same; play-vectors.json holds the cases.
 */

/** From this many cards the picker offers quick sort first. */
export const QUICK_FROM_CARDS = 50;

/** The most tiers a card is sorted into: as many buttons as fit under a thumb. */
export const QUICK_MOST_TIERS = 6;

/** The answer that leaves a card in Cards left. */
export const QUICK_SKIPPED = -1;

/** With fewer cards than this in the first tier there is nothing for duels to sort out there. */
const LEAST_INSIDE = 3;

export interface QuickSpec {
  kind: "quick";
  /** Cards are 0..count-1 in the board's own order, as in every game. */
  count: number;
  /** A signed 32-bit integer: the order the cards are shown in, and smart's inside the first tier. */
  seed: number;
  /** The tiers cards are sorted into: 2 to QUICK_MOST_TIERS. */
  tiers: number;
}

/** Everything answered so far: with the spec, the whole game. */
export interface QuickAnswers {
  /** One a card shown, in the shuffle's order: a tier from 0, or QUICK_SKIPPED. */
  readonly sorted: readonly number[];
  /** The duels between the first tier's cards; none until every card is sorted. */
  readonly history: readonly Outcome[];
}

/** The order the cards are shown in: the next one to sort is at `sorted.length`. */
export const sortingOrder = (spec: QuickSpec): number[] => shuffled(spec.count, spec.seed);

/** The card to sort next, or null once every card has its answer. */
export function nextToSort(spec: QuickSpec, sorted: readonly number[]): number | null {
  return sorted.length < spec.count ? at(sortingOrder(spec), sorted.length) : null;
}

/** Each card's answer by its index; null for a card not shown yet. */
export function sortedTiers(spec: QuickSpec, sorted: readonly number[]): (number | null)[] {
  const answers = new Array<number | null>(spec.count).fill(null);
  sortingOrder(spec).forEach((card, place) => (answers[card] = sorted[place] ?? null));
  return answers;
}

/** The cards sorted into the first tier, in their original order: the ones smart plays between. */
export function topCards(spec: QuickSpec, sorted: readonly number[]): number[] {
  return cardsIn(sortedTiers(spec, sorted), 0);
}

const cardsIn = (answers: readonly (number | null)[], tier: number): number[] =>
  answers.flatMap((answer, card) => (answer === tier ? [card] : []));

/** The duels asked so far, the next one, and how many there are in all. */
interface Inside {
  used: number;
  next: Pair | null;
  total: number;
}

const NO_DUELS: Inside = { used: 0, next: null, total: 0 };

/** The game inside the first tier: smart that gives every card there its own place. */
function insideTop(spec: QuickSpec, { sorted, history }: QuickAnswers): Inside {
  if (sorted.length < spec.count) return NO_DUELS;
  const top = topCards(spec, sorted);
  const count = top.length;
  if (count < LEAST_INSIDE) return NO_DUELS;
  const { used, next } = mainGame(
    { kind: "smart", count, seed: spec.seed, refine: false, tiers: count },
    among(top, history),
  );
  if (next === null) return { used, next, total: used };
  // Smart's own count, which stands until it is over: what it still plans can grow.
  return { used, next: [at(top, next[0]), at(top, next[1])], total: smartLimit(count) };
}

/** The game's duels as the first tier's cards number them: each card by its place in `cards`. */
function among(cards: readonly number[], history: readonly Outcome[]): Outcome[] {
  const places = new Map(cards.map((card, place) => [card, place]));
  const placeOf = (card: number): number => {
    const place = places.get(card);
    if (place === undefined) throw new RangeError(`Card ${card} is not in the first tier`);
    return place;
  };
  return history.map(([first, second, winner]) => [
    placeOf(first),
    placeOf(second),
    winner === null ? null : placeOf(winner),
  ]);
}

/**
 * The next duel, inside the first tier: null while cards are still being
 * sorted (nextToSort has one then), and once the game is over. No duels at
 * all when fewer than three cards made the first tier.
 */
export function quickPair(spec: QuickSpec, answers: QuickAnswers): Pair | null {
  return insideTop(spec, answers).next;
}

/** How far a quick sort has come: cards while they are sorted, then duels, each out of its own count. */
export interface QuickProgress extends GameProgress {
  phase: "sort" | "duels";
  /** Nothing is left to ask: every card sorted and the first tier in order. */
  over: boolean;
}

/**
 * The duels' total is smart's count for the first tier and never grows; once
 * the game is over it is what was played, which may be less (0 when there was
 * nothing to play).
 */
export function quickProgress(spec: QuickSpec, answers: QuickAnswers): QuickProgress {
  const asked = answers.sorted.length;
  if (asked < spec.count) return { phase: "sort", asked, total: spec.count, over: false };
  const { used, next, total } = insideTop(spec, answers);
  return { phase: "duels", asked: used, total, over: next === null };
}

/** The last answer taken back: a duel while there is one, then the card sorted last. */
export function undoQuick({ sorted, history }: QuickAnswers): QuickAnswers {
  return history.length > 0
    ? { sorted, history: history.slice(0, -1) }
    : { sorted: sorted.slice(0, -1), history };
}

/**
 * Where quick sort leaves its cards, stopped anywhere: a row a tier, the first
 * by its duels so far, the others in their original order. A skipped card, or
 * one not shown yet, is in none: it stays in Cards left.
 */
export function quickResult(spec: QuickSpec, { sorted, history }: QuickAnswers): number[][] {
  const answers = sortedTiers(spec, sorted);
  const rows = Array.from({ length: spec.tiers }, (_, tier) => cardsIn(answers, tier));
  const top = at(rows, 0);
  rows[0] = standing(top.length, duels(among(top, history))).order.map((place) => at(top, place));
  return rows;
}

/** Tenths of a second: 1.2 seconds a card to sort, 4 a duel. */
const TENTHS_PER_CARD = 12;
const TENTHS_PER_DUEL = 40;
const TENTHS_PER_MINUTE = 600;

/** The picker's estimate, the first tier taken to hold its even share: whole minutes, never under one. */
export function quickMinutes(count: number, tiers: number): number {
  const top = Math.ceil(count / tiers);
  const asked = top < LEAST_INSIDE ? 0 : smartLimit(top);
  const tenths = count * TENTHS_PER_CARD + asked * TENTHS_PER_DUEL;
  return Math.max(1, Math.floor((tenths + TENTHS_PER_MINUTE / 2) / TENTHS_PER_MINUTE));
}

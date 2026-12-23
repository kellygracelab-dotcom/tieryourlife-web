import type { PlayBoard } from "./board";
import { chosenIds, EVERYTHING, type Chosen } from "./chosen";

/** All of `cards` let go when every one is picked, else every one picked: a card, a tier and Select all alike. */
export function toggled(
  picked: ReadonlySet<string>,
  cards: readonly string[],
): ReadonlySet<string> {
  const next = new Set(picked);
  const whole = cards.length > 0 && cards.every((card) => picked.has(card));
  for (const card of cards) {
    if (whole) next.delete(card);
    else next.add(card);
  }
  return next;
}

/** The cards from one to another as the board reads, both ends among them; just `to` when `from` is gone. */
export function rangeOf(order: readonly string[], from: string, to: string): readonly string[] {
  const a = order.indexOf(from);
  const b = order.indexOf(to);
  if (a === -1 || b === -1) return [to];
  return order.slice(Math.min(a, b), Math.max(a, b) + 1);
}

/**
 * What picking starts from: the cards chosen before. The whole board as the
 * window opens with it is no choice yet, and nothing is picked then; picked
 * whole here (`byHand`), it is.
 */
export const startOf = (board: PlayBoard, chosen: Chosen, byHand: boolean): ReadonlySet<string> =>
  new Set(chosen.kind === "all" && !byHand ? [] : chosenIds(board, chosen));

/**
 * The picked cards as a choice, in the forms a game is kept in already: the
 * whole board, whole rows as ticking them gives, a part of one row (a tier's
 * stay in it), or a part of the board by its cards.
 */
export function choiceOf(board: PlayBoard, picked: ReadonlySet<string>): Chosen {
  const has = (id: string) => picked.has(id);
  const ids = board.order.filter(has);
  if (ids.length === board.order.length) return EVERYTHING;
  const tiers = board.tiers.filter((tier) => tier.cardIds.some(has));
  const pool = board.pool.some(has);
  const only = tiers.length + (pool ? 1 : 0) === 1;
  if (tiers.every((tier) => tier.cardIds.every(has)) && (!pool || board.pool.every(has))) {
    return { kind: "rows", tiers: tiers.map((tier) => tier.id), pool, keepTier: only && !pool };
  }
  if (only) return { kind: "picked", tier: tiers[0]?.id ?? null, ids, keepTier: !pool };
  return { kind: "sample", source: { kind: "all" }, ids };
}

/**
 * Where an arrow takes the focus from card `at`: along the cards, or to the
 * nearest one in the line above or below; Home and End to the ends. Null for
 * any other key, and where there is no card that way.
 */
export function cardFrom(
  key: string,
  at: number,
  count: number,
  box: (index: number) => { left: number; top: number; bottom: number },
  rtl: boolean,
): number | null {
  const within = (index: number) => (index >= 0 && index < count ? index : null);
  if (key === "ArrowLeft") return within(at + (rtl ? 1 : -1));
  if (key === "ArrowRight") return within(at + (rtl ? -1 : 1));
  if (key === "Home") return within(0);
  if (key === "End") return within(count - 1);
  if (key !== "ArrowUp" && key !== "ArrowDown") return null;
  const step = key === "ArrowUp" ? -1 : 1;
  const from = box(at);
  let best: { index: number; top: number; off: number } | null = null;
  for (let index = at + step; index >= 0 && index < count; index += step) {
    const to = box(index);
    if (step === 1 ? to.top < from.bottom : to.bottom > from.top) continue;
    // Past the nearest line: no card there is nearer.
    if (best !== null && Math.abs(to.top - best.top) > 1) break;
    const off = Math.abs(to.left - from.left);
    if (best === null || off < best.off) best = { index, top: to.top, off };
  }
  return best?.index ?? null;
}

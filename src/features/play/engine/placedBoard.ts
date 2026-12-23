import { at } from "./arrays";
import type { Outcome } from "./games";
import {
  droppedCards,
  EDGE_CARDS,
  edgeDuels,
  placedTiers,
  placeDuels,
  rowsOf,
  type EdgesSpec,
  type PlaceSpec,
} from "./placed";

/*
 * A placed board going into Place the new cards and Check the tier edges, and
 * coming out: which cards play, and where in its tier a moved card stands. The
 * vectors do not hold this part, but both platforms must agree on it: it is
 * the app's PlacedBoard.kt. Cards are whatever the board names them by.
 */

/** A game over a placed board, before its seed: the cards it numbers, and the board's tiers it goes into. */
export interface PlacedStart<Spec, Card> {
  spec: Omit<Spec, "seed">;
  /** Card i of the game is ids[i]. */
  ids: Card[];
  /** The tiers with cards in them, by their place on the board, top to bottom. */
  into: number[];
}

/** What a board already placed is offered before a new game. */
export interface PlacedOffer {
  placed: number;
  /** Cards waiting in Cards left; none, and only the edges are offered. */
  fresh: number;
  /** The most duels each game takes. */
  placeDuels: number;
  edgeDuels: number;
}

type Rows<Card> = readonly (readonly Card[])[];

const filledTiers = <Card>(tiers: Rows<Card>): number[] =>
  tiers.flatMap((row, tier) => (row.length > 0 ? [tier] : []));

/** Up to two cards at each end of a tier, once each; the first tier has only a lower edge, the last only an upper one. */
function edgeCards<Card>(tiers: Rows<Card>): Card[][] {
  const filled = tiers.filter((row) => row.length > 0);
  return filled.map((row, place) => {
    const upper = place > 0 ? EDGE_CARDS : 0;
    const lower = place < filled.length - 1 ? row.length - EDGE_CARDS : row.length;
    return row.filter((_, index) => index < upper || index >= lower);
  });
}

/**
 * Null for a board not placed yet: fewer than two tiers with cards, or more
 * cards waiting than placed. `tiers` are the board's ranked tiers, `waiting`
 * its Cards left.
 */
export function placedOffer<Card>(tiers: Rows<Card>, waiting: readonly Card[]): PlacedOffer | null {
  const placed = tiers.flat().length;
  const filled = filledTiers(tiers).length;
  const fresh = waiting.length;
  if (filled < 2 || fresh > placed) return null;
  return {
    placed,
    fresh,
    placeDuels: fresh * placeDuels(filled),
    edgeDuels: edgeDuels(edgeCards(tiers).map((row) => row.length)),
  };
}

/** The new cards, then each filled tier's lowest one, which they are measured by. Null with no new card or no second tier. */
export function placeStart<Card>(
  tiers: Rows<Card>,
  waiting: readonly Card[],
): PlacedStart<PlaceSpec, Card> | null {
  const into = filledTiers(tiers);
  if (into.length < 2 || waiting.length === 0) return null;
  const lowest = into.map((tier) => at(at(tiers, tier), at(tiers, tier).length - 1));
  const ids = [...waiting, ...lowest];
  return { spec: { kind: "place", count: ids.length, tiers: into.length }, ids, into };
}

/** The cards at the tiers' edges, and how many are each tier's. Null with no second tier. */
export function edgesStart<Card>(tiers: Rows<Card>): PlacedStart<EdgesSpec, Card> | null {
  const into = filledTiers(tiers);
  if (into.length < 2) return null;
  const rows = edgeCards(tiers);
  const ids = rows.flat();
  const groups = rows.map((row) => row.length);
  return { spec: { kind: "edges", count: ids.length, tiers: into.length, groups }, ids, into };
}

/** The game's tiers, whole and in their new order, and the cards that moved. */
export interface PlacedRows<Card> {
  rows: Card[][];
  moved: Card[];
}

/** A card going to one of the game's tiers, at the place `placeIn` finds among the cards it holds then. */
interface Arrival<Card> {
  card: Card;
  tier: number;
  placeIn: (row: readonly Card[]) => number;
}

/** Everything else keeps its place; a card that arrives is first taken from wherever it stood. */
function arrived<Card>(rows: Rows<Card>, arrivals: readonly Arrival<Card>[]): PlacedRows<Card> {
  const moved = arrivals.map(({ card }) => card);
  const gone = new Set(moved);
  const after = rows.map((row) => row.filter((card) => !gone.has(card)));
  for (const { card, tier, placeIn } of arrivals) {
    const row = at(after, tier);
    row.splice(placeIn(row), 0, card);
  }
  return { rows: after, moved };
}

/**
 * The board after Place the new cards, stopped anywhere. A new card goes just
 * above the lowest card of its tier, which it beat; in the lowest tier, where
 * it beat nobody, it goes last. Several in one tier keep the order of `ids`.
 * `rows` are the game's tiers as the board has them now, in the order of `into`.
 */
export function placedRows<Card>(
  spec: PlaceSpec,
  history: readonly Outcome[],
  ids: readonly Card[],
  rows: Rows<Card>,
): PlacedRows<Card> {
  const places = placedTiers(spec, history);
  const arrivals = places.flatMap((tier, card): Arrival<Card>[] => {
    if (tier === null) return [];
    const lowest = at(ids, places.length + tier);
    const above = (row: readonly Card[]): number => {
      const place = tier < spec.tiers - 1 ? row.indexOf(lowest) : -1;
      return place === -1 ? row.length : place;
    };
    return [{ card: at(ids, card), tier, placeIn: above }];
  });
  return arrived(rows, arrivals);
}

/**
 * The board after Check the tier edges, stopped anywhere. A card that dropped
 * goes right under the cards it lost to; two from one tier keep their order.
 * `rows` as in placedRows.
 */
export function edgesRows<Card>(
  spec: EdgesSpec,
  history: readonly Outcome[],
  ids: readonly Card[],
  rows: Rows<Card>,
): PlacedRows<Card> {
  const groups = rowsOf(spec.groups);
  const arrivals = droppedCards(spec, history).map((card): Arrival<Card> => {
    const tier = groups.findIndex((row) => row.includes(card)) + 1;
    const rivals = new Set(
      at(groups, tier)
        .slice(0, EDGE_CARDS)
        .map((rival) => at(ids, rival)),
    );
    const under = (row: readonly Card[]): number =>
      row.findLastIndex((held) => rivals.has(held)) + 1;
    return { card: at(ids, card), tier, placeIn: under };
  });
  return arrived(rows, arrivals);
}

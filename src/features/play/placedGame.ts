import type { PlayBoard } from "./board";
import {
  edgesPair,
  edgesProgress,
  edgesRows,
  edgesStart,
  placedOffer,
  placedRows,
  placePair,
  placeProgress,
  placeStart,
  type EdgesSpec,
  type Outcome,
  type Pair,
  type PlacedOffer,
  type PlacedProgress,
  type PlaceSpec,
} from "./engine";
import type { Game } from "./game";
import { isPlacedKind, type PlacedKind } from "./placedSound";

/**
 * Place the new cards and Check the tier edges as the site keeps them (design
 * brief of 22.12): games over a board already placed, which move the new
 * cards, or a card that keeps losing, and nothing else. The rules are the
 * engine's (engine/placed.ts, engine/placedBoard.ts); this is the game around
 * them, and what game.ts asks of it.
 */

export type PlacedSpec = PlaceSpec | EdgesSpec;

export const isPlaced = (spec: Game["spec"]): spec is PlacedSpec => isPlacedKind(spec.kind);

const rowsOf = (board: PlayBoard) => board.tiers.map((tier) => tier.cardIds);

/** What the board is offered before a new game; null for one not placed yet. */
export const offerOf = (board: PlayBoard): PlacedOffer | null =>
  placedOffer(rowsOf(board), board.pool);

/** A new game over the board as it stands, into its tiers with cards in them; null where it has nothing to ask. */
export function newPlacedGame(
  kind: PlacedKind,
  board: PlayBoard,
  seed: number,
  now: number,
): Game | null {
  const start =
    kind === "place" ? placeStart(rowsOf(board), board.pool) : edgesStart(rowsOf(board));
  if (start === null) return null;
  return {
    spec: { ...start.spec, seed },
    ids: start.ids,
    history: [],
    startedAt: now,
    chosen: { kind: "all" },
    into: start.into.flatMap((tier) => board.tiers[tier]?.id ?? []),
  };
}

export const placedPair = (spec: PlacedSpec, history: readonly Outcome[]): Pair | null =>
  spec.kind === "place" ? placePair(spec, history) : edgesPair(spec, history);

export const placedProgress = (spec: PlacedSpec, history: readonly Outcome[]): PlacedProgress =>
  spec.kind === "place" ? placeProgress(spec, history) : edgesProgress(spec, history);

/** How many new cards Place is over: its other cards are the tiers' lowest, which they are measured by. */
export const newCards = (spec: PlaceSpec): number => spec.count - spec.tiers;

/** The game's tiers after it, stopped anywhere, on the board as it stands now, and the cards it moves. */
function afterIt(spec: PlacedSpec, game: Game, board: PlayBoard) {
  const into = game.into ?? [];
  const rows = into.map((id) => board.tiers.find((tier) => tier.id === id)?.cardIds ?? []);
  return spec.kind === "place"
    ? placedRows(spec, game.history, game.ids, rows)
    : edgesRows(spec, game.history, game.ids, rows);
}

/** A row a tier of the board: the game's own tiers whole, the cards it leaves alone among them; the others empty. */
export function placedResult(spec: PlacedSpec, game: Game, board: PlayBoard): string[][] {
  const { rows } = afterIt(spec, game, board);
  const into = game.into ?? [];
  return board.tiers.map((tier) => rows[into.indexOf(tier.id)] ?? []);
}

/** How many cards such a game moves; null for every other game, which places all it has. */
export const movedCount = (game: Game, board: PlayBoard): number | null =>
  isPlaced(game.spec) ? afterIt(game.spec, game, board).moved.length : null;

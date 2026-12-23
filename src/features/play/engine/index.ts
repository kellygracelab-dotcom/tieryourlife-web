/*
 * Play mode's engine, a port of the app's feature/play/domain: the same
 * answers give the same tiers on both platforms. docs/play-mode-spec.md in the
 * app's repository is the contract, and play-vectors.json here is its copy of
 * the shared vectors. Only numbers go in and out; the UI keeps the cards. The
 * one exception is placedBoard.ts, which reads a placed board and gives it back.
 */
export {
  duelOf,
  duels,
  duelsPlayed,
  estimatedDuels,
  expectedDuels,
  firstRound,
  goesOn,
  isOver,
  nextPair,
  mainGame,
  outcomeOf,
  progress,
  refinePairs,
  result,
  smartLimit,
  swissRound,
  swissRounds,
  type GameKind,
  type GameProgress,
  type GameSpec,
  type Outcome,
  type Pair,
} from "./games";
export { Mulberry32, shuffled } from "./mulberry32";
export {
  droppedCards,
  EDGE_CARDS,
  edgeDuels,
  edgesPair,
  edgesProgress,
  placedTiers,
  placeDuels,
  placePair,
  placeProgress,
  type EdgesSpec,
  type PlacedProgress,
  type PlaceSpec,
} from "./placed";
export {
  edgesRows,
  edgesStart,
  placedOffer,
  placedRows,
  placeStart,
  type PlacedOffer,
  type PlacedRows,
  type PlacedStart,
} from "./placedBoard";
export {
  nextToSort,
  QUICK_FROM_CARDS,
  QUICK_MOST_TIERS,
  QUICK_SKIPPED,
  quickMinutes,
  quickPair,
  quickProgress,
  quickResult,
  sortedTiers,
  sortingOrder,
  topCards,
  undoQuick,
  type QuickAnswers,
  type QuickProgress,
  type QuickSpec,
} from "./quick";
export { duelsPerCard, standing, STRENGTH_ROUNDS, type Duel, type Standing } from "./strength";
export { isDashed, isThin, SOLID_DUELS, THIN_GROUPS, tiers } from "./tiers";

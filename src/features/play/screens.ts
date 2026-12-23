/**
 * Play's screens and the rules of the game they run, one chunk fetched when
 * Play first opens: the board's bar carries only the button, and most
 * visitors never press it.
 */
export { ChooseCards } from "./ChooseCards";
export { DuelLayer } from "./DuelLayer";
export {
  answered,
  applied,
  dashedIds,
  gameProgress,
  hasResult,
  isOver,
  leftOut,
  newGame,
  reconcile,
  resultOf,
  seedOf,
  soFar,
  winnerOf,
} from "./game";
export { GamePicker } from "./GamePicker";
export { Paused } from "./Paused";
export { movedCount, newPlacedGame, offerOf } from "./placedGame";
export { PickOnList } from "./PickOnList";
export { cardToSort, newQuickGame } from "./quickGame";
export { SortLayer } from "./SortLayer";

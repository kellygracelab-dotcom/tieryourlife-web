import { fill, plural, strings } from "../../strings";
import type { PlayBoard } from "./board";
import { answered, gameProgress, type Game } from "./game";
import { movedCount } from "./placedGame";

/**
 * Why a game over a placed board has nothing to put on the list yet: no card
 * of it moved so far. Null once one has, and for every other game, whose
 * cards all take a place.
 */
export function heldNote(game: Game, board: PlayBoard): string | null {
  if (movedCount(game, board) !== 0) return null;
  return game.spec.kind === "edges"
    ? strings.play.readyEdgesHeld
    : fill(plural(strings.play.readySummaryPartial, 0), {
        asked: answered(game),
        total: gameProgress(game).overall.total,
      });
}

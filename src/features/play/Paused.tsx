import { fill, strings } from "../../strings";
import type { PlayBoard } from "./board";
import { dashedIds, gameProgress, soFar, type Game } from "./game";
import { duelNow } from "./labels";
import { heldNote } from "./heldNote";
import { PlaySheet } from "./PlaySheet";
import { PutButton } from "./PutButton";
import { TierPreview } from "./TierPreview";

interface PausedProps {
  game: Game;
  /** The board its tiers are read on. */
  board: PlayBoard;
  /** The tiers so far onto the board; the game is kept and goes on from this duel. */
  onPut: () => void;
  /** Back to the duel or the card: the button, Escape, a press outside, the handle pulled down. */
  onKeepPlaying: () => void;
  onLater: () => void;
}

/**
 * ✕ in a duel or while cards are sorted, once something was answered (design brief of 22.12): the tiers
 * as they stand, and what to do with them. A window over the duel, a sheet
 * from the bottom on a phone.
 */
export function Paused({ game, board, onPut, onKeepPlaying, onLater }: PausedProps) {
  const progress = gameProgress(game);
  const { n, total } = duelNow(progress);
  const { ids, rows } = soFar(game, board);
  const dashed = dashedIds(game);
  const held = heldNote(game, board);
  return (
    <PlaySheet
      title={strings.play.paused}
      subtitle={fill(
        progress.phase === "sort" ? strings.play.pausedCard : strings.play.pausedProgress,
        { n, total },
      )}
      className="play-paused"
      focus={held === null ? ".play-paused__put" : ".play-paused__keep"}
      onClose={onKeepPlaying}
      actions={
        <>
          <button type="button" className="btn play-outlined" onClick={onLater}>
            <span>{strings.play.continueLater}</span>
          </button>
          <button
            type="button"
            className="btn play-tonal play-paused__keep"
            onClick={onKeepPlaying}
          >
            <span>{strings.play.keepPlaying}</span>
          </button>
          <PutButton className="btn--filled play-main play-paused__put" held={held} onPut={onPut}>
            {strings.play.putOnMyList}
          </PutButton>
        </>
      }
      after={<p className="play-kept">{strings.play.pausedNote}</p>}
    >
      <div>
        <TierPreview rows={rows} board={board} dashed={dashed} />
        {ids.some((id) => dashed.has(id)) && (
          <p className="tier-preview__note">{strings.play.pausedDashed}</p>
        )}
      </div>
    </PlaySheet>
  );
}

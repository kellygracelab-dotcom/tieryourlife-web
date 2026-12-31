import { useSaid } from "../../lib/authorsWords";
import { useId, useRef } from "react";
import { createPortal } from "react-dom";
import { fill, plural, strings } from "../../strings";
import { MediaImage } from "../../ui/MediaImage";
import { useModal } from "../../ui/useModal";
import { cardLabel } from "../../lib/cardText";
import { cardOf, type PlayBoard } from "./board";
import type { PlayKind } from "./game";
import { TierPreview } from "./TierPreview";
import "./play.css";

/** What a game put on the board, as the window says it. */
export interface Ready {
  kind: PlayKind;
  /** The cards the game placed: all of its own, or those it had met when it was stopped; over a placed board, those it moved. */
  cards: number;
  /** Duels answered, skips not counted. */
  duels: number;
  /** Stopped part way: of how many duels; the game is kept. Null for one played to its end. */
  of: number | null;
  /** Every tier's cards the game placed, the board's tiers in order. */
  rows: readonly (readonly string[])[];
  /** The game's cards that are in Cards left, outside the tiers it went into. */
  left: number;
  /** The placed cards that had fewer than two duels. */
  dashed: ReadonlySet<string>;
  /** A bracket's winner, by its final. */
  winner: string | null;
}

/** Showing one's ranking among the list's: only on somebody else's list. */
export interface ReadyRankings {
  signedIn: boolean;
  show: () => void;
}

interface GameReadyProps {
  ready: Ready;
  board: PlayBoard;
  /** The result as a picture: shared or saved, as the board's menu does it. */
  onShare?: () => void;
  rankings?: ReadyRankings | null;
  /** After Quick sort: its next tier can be put in order by duels as well, by that tier's name. */
  tierToo?: { label: string; play: () => void } | null;
  onClose: () => void;
  onAgain: () => void;
}

/** Knockouts of a kind: most cards meet one other, so their tiers are a sketch. */
const ROUGH: readonly PlayKind[] = ["hill", "bracket"];

/** Check the tier edges moves few cards or none, and says that: part way, with the duel it stopped at. */
function edgesSummary({ cards, duels, of }: Ready): string {
  const said =
    cards === 0 ? strings.play.readyEdgesHeld : plural(strings.play.readyEdgesMoved, cards);
  return of === null ? said : fill(strings.play.duelOfGame, { game: said, n: duels, total: of });
}

/**
 * The game's end (artboard 35, design brief of 22.12): the result in a few
 * lines over the board — how many cards from how many duels, a bracket's
 * winner, the first tiers with their cards — and what to do with it: look at
 * the list, share it as a picture, show it among the list's rankings, or play
 * again. Escape, a press outside and See my list close it; the result is on
 * the board already, and the board's Undo takes it back.
 */
export function GameReady({
  ready,
  board,
  onShare,
  rankings,
  tierToo = null,
  onClose,
  onAgain,
}: GameReadyProps) {
  const said = useSaid();
  const titleId = useId();
  const box = useRef<HTMLDivElement>(null);
  useModal(box, onClose, ".game-ready__see");

  const then = (action: () => void) => () => {
    onClose();
    action();
  };
  const cards = plural(strings.card.items, ready.cards);
  const duels = plural(strings.play.duels, ready.duels);
  const summary =
    // Quick sort's cards are placed by taps, and only the first tier's by duels: two counts
    // side by side, or the cards alone when no duel was answered (Designer, 23.12).
    ready.kind === "quick"
      ? ready.duels === 0
        ? plural(strings.play.readySorted, ready.cards)
        : `${cards} · ${duels}`
      : ready.of === null
        ? fill(strings.play.readySummary, {
            cards,
            duels,
          })
        : fill(plural(strings.play.readySummaryPartial, ready.cards), {
            asked: ready.duels,
            total: ready.of,
          });
  const winner = ready.winner === null ? null : cardOf(board, ready.winner);
  const rough = ready.dashed.size > 0 && ready.of === null && ROUGH.includes(ready.kind);

  return createPortal(
    <div className="scrim" onClick={onClose}>
      <div
        ref={box}
        className="dialog game-ready"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(event) => event.stopPropagation()}
      >
        <h2 id={titleId} className="dialog__title">
          {strings.play.readyTitle}
        </h2>
        <p className="game-ready__summary">
          {ready.kind === "edges" ? edgesSummary(ready) : summary}
        </p>
        {winner !== null && (
          <p className="game-ready__winner">
            {winner.imageUrl !== null && (
              <MediaImage className="game-ready__winner-picture" src={winner.imageUrl} alt="" />
            )}
            <span className="game-ready__winner-text">
              <span className="game-ready__winner-label">{strings.play.winner}</span>
              <span className="game-ready__winner-name" {...said(winner.name)}>
                {cardLabel(winner.name)}
              </span>
            </span>
          </p>
        )}
        <div className="game-ready__tiers">
          <TierPreview
            rows={ready.rows}
            board={board}
            dashed={ready.dashed}
            left={ready.left}
            unsure={rough ? undefined : strings.play.pausedDashed}
          />
        </div>
        {rough && (
          <div className="game-ready__rough">
            <p className="game-ready__rough-title">{strings.play.roughTiers}</p>
            <p>{strings.play.roughTiersBody}</p>
          </div>
        )}
        <div className="game-ready__actions">
          <button
            type="button"
            className="btn btn--filled play-main game-ready__see"
            onClick={onClose}
          >
            <span>{strings.play.seeMyList}</span>
          </button>
          {onShare !== undefined && (
            <button type="button" className="btn play-tonal" onClick={then(onShare)}>
              <span>{strings.list.share}</span>
            </button>
          )}
        </div>
        <div className="game-ready__links">
          {rankings != null && (
            <button type="button" className="btn btn--text" onClick={then(rankings.show)}>
              <span>
                {rankings.signedIn ? strings.rankings.progressShare : strings.play.signInToShow}
              </span>
            </button>
          )}
          {tierToo !== null && (
            <button type="button" className="btn btn--text" onClick={tierToo.play}>
              <span>{fill(strings.play.tierToo, { tier: tierToo.label })}</span>
            </button>
          )}
          <button type="button" className="btn btn--text game-ready__again" onClick={onAgain}>
            <span>{strings.play.playAgain}</span>
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

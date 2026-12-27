import { useId, type ReactNode } from "react";
import { fill, formatCount, plural, strings } from "../../strings";
import { Button } from "../../ui/Button";
import { Icon } from "../../ui/Icon";
import type { IconName } from "../../ui/icons";
import type { PlayBoard } from "./board";
import { MIN_CHOSEN, playable } from "./chosen";
import type { PlacedOffer } from "./engine";
import { dashedIds, gameProgress, hasResult, soFar, type Resume, type TileKind } from "./game";
import { heldNote } from "./heldNote";
import {
  gameName,
  minutesText,
  savedLine,
  savedNote,
  tierInText,
  tierNames,
  tileLine,
} from "./labels";
import { placedLine, PlacedOffers } from "./PlacedOffers";
import type { PlacedKind } from "./placedSound";
import { PlaceIntoRow, type PlaceInto } from "./PlaceIntoRow";
import { PlaySheet, SheetCancel } from "./PlaySheet";
import { PutButton } from "./PutButton";
import type { QuickOffer } from "./quickGame";
import { QuickIcon, QuickStages } from "./QuickParts";
import { TierPreview } from "./TierPreview";

/** The games in the window's order, smart first, with the app's icons; Quick sort's is drawn here. */
const GAMES: readonly { kind: TileKind; icon: IconName | "quick" }[] = [
  { kind: "smart", icon: "auto_awesome" },
  { kind: "swiss", icon: "autorenew" },
  { kind: "hill", icon: "crown" },
  { kind: "bracket", icon: "account_tree" },
];

/** On a big board Quick sort comes first and the knockout gives way: four tiles either way, as on the app. */
const BIG_BOARD_GAMES: typeof GAMES = [{ kind: "quick", icon: "quick" }, ...GAMES.slice(0, 3)];

/**
 * "Place into S–D": the standard tiers offered to a board whose cards all
 * stand in one. Pressed, it gives its place to the row of those tiers.
 */
export interface StandardOffer {
  /** The first and the last tier's letters. */
  from: string;
  to: string;
  onChoose: () => void;
}

/** What the window knows of the board's saved game. */
export interface SavedOnBoard {
  /** The game met with the board as it is now. */
  resume: Resume;
  /** The board its tiers so far are read on. */
  board: PlayBoard;
  /** When it was last answered; null when that has no date here. */
  savedAt: number | null;
  /** False when a tier of its area is gone: then it can only be discarded. */
  canStartAgain: boolean;
}

interface GamePickerProps {
  /** A part of the board the game is over, for "12 cards from S"; null for the whole board. */
  from: string | null;
  /** The part is Cards left, which has words of its own. */
  fromPool?: boolean;
  /** A part with no name of its own, such as the cards picked on the list: "8 chosen cards". */
  part?: boolean;
  /** How many cards the game would be over: the chosen ones, or the whole board. */
  count: number;
  /** How many of them already stand in a tier, which a game would move. */
  placed?: number;
  /** The tiers the cards go into, by their letters, when they are not all the board has. */
  into?: readonly string[] | null;
  /** That is the one tier they stand in already: the game would only order it. */
  keeps?: boolean;
  /** The board's letters to choose from; null for a board of one tier. */
  placeInto?: PlaceInto | null;
  standard?: StandardOffer | null;
  /** Quick sort is among the games, first, and what it would sort into; null where it is not. */
  quick?: QuickOffer | null;
  /** The board is placed already, with no game saved: its new cards and its edges come first. */
  placedOffer?: PlacedOffer | null;
  onStartPlaced?: (kind: PlacedKind) => void;
  kind: TileKind;
  onKind: (kind: TileKind) => void;
  /** The game saved for this board; null when none is. */
  saved: SavedOnBoard | null;
  /** Start would begin the saved game again: the same kind over the same cards. */
  startsOver?: boolean;
  /** Somebody else's list: the result goes into one's own version. */
  theirs: boolean;
  now: number;
  /** Back from the choice of cards: the focus is on their chip again. */
  fromCards?: boolean;
  onChooseCards: () => void;
  onResume: () => void;
  /** The saved game's tiers so far onto the board; it is kept. */
  onPutSaved: () => void;
  /** A game that cannot go on, again over what is left of its cards. */
  onStartAgain: () => void;
  onDiscard: () => void;
  onStart: () => void;
  onCancel: () => void;
}

/**
 * "Play" with its four games side by side (Designer's brief of 22.12): each a
 * tile with its time largest, its name and one line, the chosen one outlined
 * and ticked. The cards a game is over are a chip, which opens Choose cards:
 * by the title, or by "Or a new game", whose cards they are, once something
 * stands over that line. Under the tiles, that it is kept; then, always in
 * sight while the four games are all there is, what the game will move and
 * Start, which says what it starts. A saved game comes
 * first, as the window's main action; Start is then outlined and starts that
 * one over, or a new one. So do the two games over a board already placed.
 */
export function GamePicker({
  from,
  fromPool = false,
  part = false,
  count,
  placed = 0,
  into = null,
  keeps = false,
  placeInto = null,
  standard = null,
  quick = null,
  placedOffer = null,
  onStartPlaced,
  kind,
  onKind,
  saved,
  startsOver = false,
  theirs,
  now,
  fromCards = false,
  onChooseCards,
  onResume,
  onPutSaved,
  onStartAgain,
  onDiscard,
  onStart,
  onCancel,
}: GamePickerProps) {
  const id = useId();
  const fits = playable(count);
  const cards =
    from === null
      ? plural(
          fromPool
            ? strings.play.cardsFromPool
            : part
              ? strings.play.chosenCards
              : strings.play.allCards,
          count,
        )
      : fill(plural(strings.play.cardsFrom, count), { title: from });
  // A saved game that can go on is the main action; Start then begins a new one.
  const resumable = saved !== null && saved.resume.kind === "ready";
  const second = resumable || placedOffer !== null;
  const words = !resumable
    ? strings.play.startGame
    : startsOver
      ? strings.play.startOverGame
      : strings.play.startNew;
  const start = fits
    ? fill(words, { game: gameName(kind), time: minutesText(kind, count, quick) })
    : strings.play.start;
  const tiers = into === null ? null : tierNames(into);
  const warning = fits ? warningOf({ theirs, placed, count, into: keeps ? null : tiers }) : null;
  // "Or a new game" and the chip of its cards, under what comes before it.
  const newGame = saved !== null || placedOffer !== null;
  const chip = (
    <button
      type="button"
      className="play-cards"
      aria-label={`${cards}, ${strings.play.chooseCards}`}
      onClick={onChooseCards}
    >
      <span>{cards}</span>
      <Icon name="expand_more" className="play-cards__chevron" />
    </button>
  );
  return (
    <PlaySheet
      title={strings.play.play}
      subtitle={placedOffer === null ? strings.play.howItWorks : placedLine(placedOffer)}
      wide
      // More than the four games: where it is too tall, all of it scrolls, the warning and Start after the tiles.
      className={
        second || standard !== null || placeInto?.focused === true ? "play-sheet--flow" : undefined
      }
      onClose={onCancel}
      focus={fromCards ? ".play-cards" : undefined}
      aside={newGame ? undefined : chip}
      footer={
        <div className="play-foot">
          {!fits && (
            <p className="play-warning" id={`${id}-note`}>
              <Icon name="info" className="play-warning__icon" />
              <span>{fill(strings.play.needsCards, { n: MIN_CHOSEN })}</span>
            </p>
          )}
          {warning !== null && (
            <p className="play-warning" id={`${id}-note`}>
              <Icon name="info" className="play-warning__icon" />
              <span>
                <b>{warning.first}</b>
                {warning.second !== null && (
                  <>
                    {" "}
                    <span className="play-warning__second">{warning.second}</span>
                  </>
                )}
              </span>
            </p>
          )}
        </div>
      }
      actions={
        <>
          <SheetCancel />
          {/* A row of its own in a low narrow window, where it alone stays in sight (play.css). */}
          <div className="play-go">
            <Button
              variant={second ? "outlined" : "filled"}
              className={second ? "play-start play-start--new" : "play-start play-main"}
              onClick={onStart}
              disabled={!fits}
              aria-describedby={!fits || warning !== null ? `${id}-note` : undefined}
            >
              {start}
            </Button>
          </div>
        </>
      }
    >
      <div className="play-choice">
        {saved !== null && (
          <SavedGame
            saved={saved}
            now={now}
            onResume={onResume}
            onPut={onPutSaved}
            onStartAgain={onStartAgain}
            onDiscard={onDiscard}
          />
        )}
        {placedOffer !== null && onStartPlaced !== undefined && (
          <PlacedOffers offer={placedOffer} onStart={onStartPlaced} />
        )}
        {newGame && (
          <div className="play-choice__new">
            <p className="play-choice__label">{strings.play.newGame}</p>
            {chip}
          </div>
        )}
        {standard !== null && (
          <button
            type="button"
            className="btn play-outlined play-standard"
            onClick={standard.onChoose}
          >
            <span>
              {fill(strings.play.placeIntoRange, { from: standard.from, to: standard.to })}
            </span>
          </button>
        )}
        {placeInto !== null && <PlaceIntoRow {...placeInto} />}
        <div className="play-tiles" role="radiogroup" aria-label={strings.play.game}>
          {(quick === null ? GAMES : BIG_BOARD_GAMES).map((game) => (
            <label key={game.kind} className="play-tile">
              <input
                type="radio"
                name={`${id}-game`}
                className="play-tile__input"
                checked={kind === game.kind}
                onChange={() => onKind(game.kind)}
              />
              <span className="play-tile__top">
                {kind === game.kind ? (
                  <span className="play-tile__tick" aria-hidden="true">
                    <Icon name="check" />
                  </span>
                ) : game.icon === "quick" ? (
                  <QuickIcon />
                ) : (
                  <Icon name={game.icon} className="play-tile__icon" />
                )}
                {fits && (
                  <span className="play-tile__time">{minutesText(game.kind, count, quick)}</span>
                )}
              </span>
              <span className="play-tile__text">
                <span className="play-tile__name">{gameName(game.kind)}</span>
                {fits && (
                  <span className="play-tile__line">
                    {tileLine(game.kind, count, tiers, quick)}
                  </span>
                )}
              </span>
            </label>
          ))}
        </div>
        {/* A game is kept from its first answer on: one left before it is not (usePlay's keep, audit WU13). */}
        {fits && <p className="play-kept">{strings.play.progressSaved}</p>}
      </div>
    </PlaySheet>
  );
}

/**
 * What the game will move, before Start is pressed (design brief of 22.12):
 * "all" only when every card of the game stands in a tier. On somebody else's
 * list it says first whose version changes; on one's own with nothing to move
 * there is nothing to say.
 */
function warningOf({
  theirs,
  placed,
  count,
  into,
}: {
  theirs: boolean;
  placed: number;
  count: number;
  into: string | null;
}): { first: string; second: string | null } | null {
  if (theirs) {
    return {
      first: strings.play.onlyYoursChanges,
      second: placed === 0 ? null : plural(strings.play.rearrangesUndo, placed),
    };
  }
  if (placed === 0) return null;
  if (into !== null) {
    return {
      first: fill(plural(strings.play.rearrangeInto, count), { tiers: into }),
      second: strings.play.undoRestores,
    };
  }
  return {
    first: plural(
      placed === count ? strings.play.rearrangeAll : strings.play.rearrangePlaced,
      placed,
    ),
    second: strings.play.undoRestores,
  };
}

/**
 * The saved game: what it is and how far it got, the tiers it gives so far,
 * Continue, and under it Put on my list now. One whose cards
 * left the board only starts again; when a tier of its area is gone, it can
 * only be let go.
 */
function SavedGame({
  saved,
  now,
  onResume,
  onPut,
  onStartAgain,
  onDiscard,
}: {
  saved: SavedOnBoard;
  now: number;
  onResume: () => void;
  onPut: () => void;
  onStartAgain: () => void;
  onDiscard: () => void;
}) {
  const { game, kind } = saved.resume;
  if (kind === "changed") {
    return (
      <SavedCard note={strings.play.changed} line={savedLine(game)} changed>
        <button
          type="button"
          className="btn play-outlined play-saved__action"
          onClick={saved.canStartAgain ? onStartAgain : onDiscard}
        >
          <span>{saved.canStartAgain ? strings.play.startAgain : strings.play.discard}</span>
        </button>
      </SavedCard>
    );
  }
  const { overall } = gameProgress(game);
  const held = heldNote(game, saved.board);
  const share = overall.total > 0 ? Math.min(1, overall.asked / overall.total) : 0;
  // Only skips so far: no tiers to show, nothing to put anywhere.
  const met = hasResult(game);
  const { rows, left } = soFar(game, saved.board);
  const counts = saved.board.tiers.flatMap((tier, index) => {
    const cards = rows[index]?.length ?? 0;
    return cards === 0 ? [] : [tierInText(`${tier.label} ${formatCount(cards)}`)];
  });
  if (left > 0) counts.push(`${strings.boards.cardsLeft} ${formatCount(left)}`);
  return (
    <>
      <SavedCard note={savedNote(saved.savedAt, game.startedAt, now)} line={savedLine(game)}>
        <Button variant="filled" className="play-saved__action play-main" onClick={onResume}>
          {strings.play.resume}
        </Button>
        <span className="play-saved__bar" aria-hidden="true">
          <span style={{ width: `${Math.round(share * 100)}%` }} />
        </span>
        <QuickStages game={game} board={saved.board} />
        {met && held === null && (
          <div className="play-saved__tiers">
            <TierPreview rows={rows} board={saved.board} dashed={dashedIds(game)} mini />
            <p className="play-saved__counts">{`${strings.play.soFar} ${counts.join(" · ")}`}</p>
          </div>
        )}
      </SavedCard>
      {met && (
        <PutButton className="play-tonal play-saved__put" held={held} onPut={onPut}>
          {strings.play.putNow}
        </PutButton>
      )}
    </>
  );
}

function SavedCard({
  note,
  line,
  changed = false,
  children,
}: {
  note: string;
  line: string;
  changed?: boolean;
  children: ReactNode;
}) {
  return (
    <div className={changed ? "play-saved play-saved--changed" : "play-saved"}>
      <span className="play-saved__text">
        <span className="play-saved__note">{note}</span>
        <span className="play-saved__line">{line}</span>
      </span>
      {children}
    </div>
  );
}

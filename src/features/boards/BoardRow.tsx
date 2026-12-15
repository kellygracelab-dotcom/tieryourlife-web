import { memo, useId, type CSSProperties } from "react";
import { Link } from "react-router";
import { fill, strings } from "../../strings";
import { Icon } from "../../ui/Icon";
import { ListArt } from "../../ui/ListArt";
import { shownOwner } from "./owners";
import { publishedCollageOf } from "./boardCollage";
import { ListLabel, MetaParts, MoreButton } from "./BoardTile";
import { fromOf, labelOf, spokenTitleOf, titleOf } from "./boardText";
import { useSending } from "./publicationRuns";
import { RenameField } from "./RenameField";
import {
  cardFocusByPicture,
  coverFocusOf,
  poolCount,
  previewsOf,
  rankedCount,
  rankedTiers,
  tierShares,
  type Board,
} from "./model";
import { shownLight } from "../../lib/tierColour";

interface BoardRowProps {
  board: Board;
  selecting: boolean;
  selected: boolean;
  onSelect: (uid: string) => void;
  onStar: (board: Board) => void;
  /** Its name is a field (Rename in its menu). */
  renaming?: boolean;
  onRename?: (board: Board, title: string | null) => void;
  /** One of the lists the page opens on: its pictures are asked for at once (ListArt's first). */
  first?: boolean;
  /** The page's first list, its picture the largest as it opens: asked for before any other. */
  lead?: boolean;
}

/**
 * The ribbon under the name: one segment per tier, as long as its share of
 * the cards and in its colour, the unranked last in the pool's.
 */
function TierRibbon({ board }: { board: Board }) {
  const shares = tierShares(board).filter((share) => share.count > 0);
  const waiting = poolCount(board);
  return (
    <span className="board-card__ribbon" aria-hidden="true">
      {shares.map((share, index) => (
        <span
          key={index}
          className="band"
          style={
            {
              flex: share.count,
              "--band-light": shownLight(share.color),
              "--band-dark": share.colorDark,
            } as CSSProperties
          }
        />
      ))}
      {waiting > 0 && <span className="board-card__unranked" style={{ flex: waiting }} />}
    </span>
  );
}

/**
 * One board to a row, as the phone lists them: its picture, its name, Public
 * or Saved before how far along it is, and the ribbon of its tiers; the star
 * (a favourite's, or where pointed at, as on a tile) and the way in at the end.
 * Picking boards to delete puts a box where the star was. Drawn again only
 * when its own board or choice changes, as a tile is.
 */
export const BoardRow = memo(function BoardRow({
  board,
  selecting,
  selected,
  onSelect,
  onStar,
  renaming = false,
  onRename,
  first = false,
  lead = false,
}: BoardRowProps) {
  const title = titleOf(board);
  const from = fromOf(board);
  const spoken = spokenTitleOf(board);
  const ranked = rankedCount(board);
  const starred = board.favouritedAt !== null;
  // As on a tile: whose it is and how far along it is are read after the name.
  const id = useId();
  const label = labelOf(board, useSending(board.uid));
  const facts = label === null ? `${id}-meta` : `${id}-label ${id}-meta`;
  const words = (
    <>
      <span className="board-card__thumb">
        <ListArt
          cover={board.coverImageUrl}
          focus={coverFocusOf(board)}
          previews={board.coverImageUrls.length > 1 ? board.coverImageUrls : previewsOf(board)}
          cellFocus={cardFocusByPicture(board)}
          tierColors={rankedTiers(board).map((tier) => tier.colorLight)}
          collage={publishedCollageOf(board)}
          glue={{ owner: shownOwner(), board: board.uid }}
          first={first}
          lead={lead}
        />
      </span>
      <span className="board-card__text">
        <span className="board-card__title">
          {renaming ? (
            <RenameField
              className="board-rename"
              title={board.title}
              onDone={(next) => onRename?.(board, next)}
            />
          ) : (
            <bdi>{title}</bdi>
          )}
          {from !== null && <span className="board-card__from">{from}</span>}
        </span>
        <span className="board-card__meta">
          {label !== null && (
            <ListLabel text={label} id={`${id}-label`} className="board-card__label" />
          )}
          <span id={`${id}-meta`}>
            <MetaParts board={board} />
          </span>
        </span>
        {ranked > 0 ? (
          <TierRibbon board={board} />
        ) : (
          poolCount(board) > 0 && (
            <span className="board-card__hint">{strings.boards.startDragging}</span>
          )
        )}
      </span>
    </>
  );
  return (
    <li
      className={selected ? "board-card board-card--selected" : "board-card"}
      data-board={board.uid}
    >
      {selecting ? (
        // The box at the end is what a screen reader and the keyboard use; the
        // row is only a larger place for a pointer to press.
        <button
          type="button"
          className="board-card__main"
          tabIndex={-1}
          aria-hidden="true"
          onClick={() => onSelect(board.uid)}
        >
          {words}
        </button>
      ) : renaming ? (
        <div className="board-card__main">{words}</div>
      ) : (
        <Link
          className="board-card__main"
          to={`/b/${encodeURIComponent(board.uid)}`}
          aria-label={fill(strings.boards.open, { name: spoken })}
          aria-describedby={facts}
        >
          {words}
        </Link>
      )}
      {selecting ? (
        <label className="board-card__pick">
          <input
            type="checkbox"
            checked={selected}
            onChange={() => onSelect(board.uid)}
            aria-label={fill(strings.boards.select, { name: spoken })}
            aria-describedby={facts}
          />
        </label>
      ) : (
        <>
          <button
            type="button"
            className={starred ? "board-card__star board-card__star--on" : "board-card__star"}
            aria-label={fill(starred ? strings.boards.unstar : strings.boards.star, {
              name: spoken,
            })}
            aria-pressed={starred}
            onClick={() => onStar(board)}
          >
            <Icon name="star" />
          </button>
          <MoreButton name={spoken} className="board-card__more" />
          <Icon name="chevron_right" className="board-card__chevron" />
        </>
      )}
    </li>
  );
});

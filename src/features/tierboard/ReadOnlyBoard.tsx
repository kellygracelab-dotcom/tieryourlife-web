import { FocusedPicture } from "../../ui/FocusedPicture";
import { IgdbCredit } from "../../ui/IgdbCredit";
import { PictureTurn, useTurn } from "../../ui/pictureTurn";
import { useBrokenPicture } from "../../ui/useBrokenPicture";
import { useCallback, useMemo, useRef, useState, type CSSProperties } from "react";
import type { PublishedItem, PublishedTier } from "../../api/types";
import { plural, strings } from "../../strings";
import { saidCard, type CardsToRead } from "./cardNotes";
import { viewedCards } from "./cardViewing";
import { FoldedCorner, useFold } from "./fold";
import { askLarge } from "./pictureAhead";
import { pictureOnTile } from "./pictureFit";
import { PictureView } from "./PictureView";
import { AboutPicture, hasAbout, openPage, pageOf, PictureMenu, type Anchor } from "./AboutPicture";
import { CardName, TileCaption } from "./CardName";
import { TierCaption, TierLabel } from "./TierLabel";
import { useBoardSize } from "./useBoardSize";
import { useRowFill } from "./rowFill";
import type { BoardSize } from "./nameFit";
import "./board.css";
import { sizedFor, TILE_BOX } from "../../lib/pictureSize";
import { hasCaption, shownLight, smallWordsOn } from "../../lib/tierColour";
import { cardLabel } from "../../lib/cardText";

interface ReadOnlyBoardProps {
  label: string;
  tiers: readonly PublishedTier[];
  items: readonly PublishedItem[];
  rows: readonly (readonly number[])[];
  pool: readonly number[];
  /** IGDB is named under the rows, for the games from it. */
  igdb?: boolean;
  /** The cards with words of the list's author: a press opens them on a page of their own. */
  reads?: CardsToRead | undefined;
}

// The card's place in the list, as the ranking board's tiles carry it: a switch between the two moves the same cards.
function Tile({
  item,
  position,
  board,
  onView,
  onRead,
}: {
  item: PublishedItem;
  position: number;
  board: BoardSize;
  /** The card's picture over the window, by its place on the list. */
  onView: (position: number) => void;
  /** The card's page with its author's words; left out for a card without. */
  onRead?: ((position: number) => void) | undefined;
}) {
  const noted = onRead !== undefined;
  const fold = useFold(noted);
  // The screen's cards first, the rest after them (pictureTurn.ts).
  const tile = useRef<HTMLButtonElement>(null);
  const turn = useTurn(tile);
  // What its picture says, beside the point it was asked from; a card without
  // a picture says its whole name in the same window, in the middle.
  const [open, setOpen] = useState<{ anchor: Anchor | null } | null>(null);
  const [menuAt, setMenuAt] = useState<{ x: number; y: number } | null>(null);
  const knows = item.imageUrl !== null && hasAbout(item);
  const page = item.imageUrl === null ? null : pageOf(item);
  const [broken, onBroken] = useBrokenPicture(item.imageUrl);
  const pictured = item.imageUrl !== null && !broken;
  const className = pictured ? "tile" : "tile tile--name";
  const art =
    pictured && item.imageUrl !== null ? (
      <PictureTurn value={turn}>
        <FocusedPicture
          {...sizedFor(item.imageUrl, TILE_BOX)}
          focus={item.pictureFocus}
          alt={cardLabel(item.title)}
          loading="lazy"
          onError={onBroken}
        />
        <TileCaption title={item.title} />
      </PictureTurn>
    ) : (
      <CardName title={item.title} board={board} onBoard />
    );
  // Nothing is placed here, so one press shows the picture (Designer, 25.12).
  const show = () =>
    onRead !== undefined
      ? onRead(position)
      : pictured
        ? onView(position)
        : setOpen({ anchor: null });
  return (
    <li>
      <button
        ref={tile}
        type="button"
        data-item={position}
        aria-label={saidCard(item.title, noted)}
        aria-haspopup="dialog"
        className={[className, "tile--credit", fold].filter(Boolean).join(" ")}
        onContextMenu={(event) => {
          // Shift with the right click leaves the browser's own menu.
          if (event.shiftKey) return;
          event.preventDefault();
          if (knows || page !== null) {
            if (pictured) askLarge(item.imageUrl, pictureOnTile(tile.current));
            setMenuAt({ x: event.clientX, y: event.clientY });
          } else show();
        }}
        onPointerDown={() => pictured && askLarge(item.imageUrl, pictureOnTile(tile.current))}
        onClick={show}
      >
        {art}
        {fold !== null && <FoldedCorner />}
      </button>
      {menuAt !== null && (
        <PictureMenu
          name={cardLabel(item.title)}
          at={menuAt}
          onView={pictured ? () => onView(position) : undefined}
          onAbout={knows ? () => setOpen({ anchor: menuAt }) : undefined}
          onOpenPage={page === null ? undefined : () => openPage(page)}
          onClose={() => setMenuAt(null)}
        />
      )}
      {open !== null && (
        <AboutPicture
          name={cardLabel(item.title)}
          attribution={item.attribution}
          credit={item.credit}
          anchor={open.anchor}
          onClose={() => setOpen(null)}
        />
      )}
    </li>
  );
}

function useTiles(
  items: readonly PublishedItem[],
  onView: (position: number) => void,
  reads: CardsToRead | undefined,
) {
  const board = useBoardSize();
  return (position: number) => {
    const item = items[position];
    return item === undefined ? null : (
      <Tile
        key={`${position}-${item.title}`}
        item={item}
        position={position}
        board={board}
        onView={onView}
        onRead={reads?.cards.has(position) ? reads.open : undefined}
      />
    );
  };
}

/**
 * The cards an arrangement left unranked, under its board: the author's own
 * view, a ranking's page and a visitor's Theirs all say them, as the app does.
 */
function UnrankedPool({
  items,
  pool,
  onView,
  reads,
}: {
  items: readonly PublishedItem[];
  pool: readonly number[];
  onView: (position: number) => void;
  reads: CardsToRead | undefined;
}) {
  const tileOf = useTiles(items, onView, reads);
  if (pool.length === 0) return null;
  return (
    <div className="pool">
      <h2 className="pool__title">{plural(strings.board.unranked, pool.length)}</h2>
      <ul className="pool__items">{pool.map(tileOf)}</ul>
    </div>
  );
}

export function ReadOnlyBoard({
  label,
  tiers,
  items,
  rows,
  pool,
  igdb = false,
  reads,
}: ReadOnlyBoardProps) {
  // The card whose picture is over the window.
  const [viewing, setViewing] = useState<number | null>(null);
  const tileOf = useTiles(items, setViewing, reads);
  const board = useBoardSize();
  const box = useRef<HTMLElement>(null);
  const viewed = useMemo(
    () => (viewing === null ? [] : viewedCards(items, tiers, rows, pool)),
    [viewing, items, tiers, rows, pool],
  );
  const cardOf = useCallback(
    (item: number) => box.current?.querySelector<HTMLElement>(`.tile[data-item="${item}"]`) ?? null,
    [],
  );
  const closeView = useCallback(() => setViewing(null), []);
  // On a phone the cards fill each row's width, as on one's own board (Designer, 28.11).
  useRowFill(box);
  return (
    <section className="board" aria-label={label} ref={box}>
      {tiers.map((tier, index) => (
        <div
          key={`${index}-${tier.label}`}
          className="tier band"
          style={
            {
              "--band-light": shownLight(tier.colorLight),
              "--band-dark": tier.colorDark,
              // A caption is small: the band's words then read at 4.5 to 1, the band's colour kept.
              ...(hasCaption(tier.caption) ? smallWordsOn(tier.colorLight, tier.colorDark) : {}),
            } as CSSProperties
          }
        >
          <div className="tier__band">
            <TierLabel label={tier.label} caption={tier.caption} band={board} />
            {tier.caption !== null && <TierCaption caption={tier.caption} band={board} />}
          </div>
          <ul className="tier__items" aria-label={tier.label}>
            {(rows[index] ?? []).map(tileOf)}
          </ul>
        </div>
      ))}
      {igdb && <IgdbCredit />}
      <UnrankedPool items={items} pool={pool} onView={setViewing} reads={reads} />
      {viewing !== null && (
        <PictureView cards={viewed} start={viewing} tileOf={cardOf} onClose={closeView} />
      )}
    </section>
  );
}

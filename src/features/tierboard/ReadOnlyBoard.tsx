import { FocusedPicture } from "../../ui/FocusedPicture";
import { PictureTurn, useTurn } from "../../ui/pictureTurn";
import { useBrokenPicture } from "../../ui/useBrokenPicture";
import { useRef, useState, type CSSProperties } from "react";
import type { PublishedItem, PublishedTier } from "../../api/types";
import { plural, strings } from "../../strings";
import { DOUBLE_TAP_MS } from "./drag";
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
}

// The card's place in the list, as the ranking board's tiles carry it: a switch between the two moves the same cards.
function Tile({
  item,
  position,
  board,
}: {
  item: PublishedItem;
  position: number;
  board: BoardSize;
}) {
  const lastClick = useRef<number | null>(null);
  // The screen's cards first, the rest after them (pictureTurn.ts).
  const tile = useRef<HTMLButtonElement>(null);
  const turn = useTurn(tile);
  // The card large with what its picture says: by a double tap, or Enter;
  // a right click offers it beside the card, without the picture.
  const [open, setOpen] = useState<{ anchor: Anchor | null; large: boolean } | null>(null);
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
  return (
    <li>
      <button
        ref={tile}
        type="button"
        data-item={position}
        aria-label={cardLabel(item.title)}
        aria-haspopup="dialog"
        className={`${className} tile--credit`}
        onContextMenu={(event) => {
          // Shift with the right click leaves the browser's own menu.
          if (event.shiftKey) return;
          event.preventDefault();
          if (knows || page !== null) setMenuAt({ x: event.clientX, y: event.clientY });
          else setOpen({ anchor: null, large: true });
        }}
        onClick={(event) => {
          const now = Date.now();
          if (
            event.detail === 0 ||
            (lastClick.current !== null && now - lastClick.current < DOUBLE_TAP_MS)
          ) {
            lastClick.current = null;
            setOpen({ anchor: null, large: true });
          } else lastClick.current = now;
        }}
      >
        {art}
      </button>
      {menuAt !== null && (
        <PictureMenu
          name={cardLabel(item.title)}
          at={menuAt}
          onAbout={knows ? () => setOpen({ anchor: menuAt, large: false }) : undefined}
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
          imageUrl={open.large ? item.imageUrl : null}
          pictureFocus={item.pictureFocus ?? null}
          onClose={() => setOpen(null)}
        />
      )}
    </li>
  );
}

function useTiles(items: readonly PublishedItem[]) {
  const board = useBoardSize();
  return (position: number) => {
    const item = items[position];
    return item === undefined ? null : (
      <Tile key={`${position}-${item.title}`} item={item} position={position} board={board} />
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
}: {
  items: readonly PublishedItem[];
  pool: readonly number[];
}) {
  const tileOf = useTiles(items);
  if (pool.length === 0) return null;
  return (
    <div className="pool">
      <h2 className="pool__title">{plural(strings.board.unranked, pool.length)}</h2>
      <ul className="pool__items">{pool.map(tileOf)}</ul>
    </div>
  );
}

export function ReadOnlyBoard({ label, tiers, items, rows, pool }: ReadOnlyBoardProps) {
  const tileOf = useTiles(items);
  const board = useBoardSize();
  const box = useRef<HTMLElement>(null);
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
      <UnrankedPool items={items} pool={pool} />
    </section>
  );
}

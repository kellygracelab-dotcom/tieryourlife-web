import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import type { CoverFocus } from "../../lib/coverFocus";
import { cardLabel } from "../../lib/cardText";
import { sizedFor, TILE_BOX } from "../../lib/pictureSize";
import { fill, strings } from "../../strings";
import { FocusedPicture } from "../../ui/FocusedPicture";
import { Icon } from "../../ui/Icon";
import { TileCaption } from "../tierboard/CardName";
import "./suggested.css";

/** One card offered, as it stands in the row. */
export interface Suggestion {
  imageUrl: string;
  title: string;
  focus: CoverFocus | null | undefined;
  /** The card made from it, by its number on the board; null while there is none. */
  item: number | null;
}

interface SuggestedRowProps {
  /** "Popular films · tap to add", which names the row; drawn here only when `titled`. */
  title: string;
  titled: boolean;
  cards: readonly Suggestion[];
  /** A press: the card added, or taken off again. */
  onPress: (index: number) => void;
  /** No picture of any of them came: there is nothing to offer. */
  onNone: () => void;
  /** Takes hold of a card already added, to carry it to a tier as any card of the pool. */
  hold: (item: number) => (event: ReactPointerEvent<HTMLElement>) => void;
}

/**
 * The popular cards a new list starts with: first in the pool's own line, so
 * the tray is no taller for them. Each is a button that adds the card and,
 * pressed, takes it off again; none is a card of the board, so its keys,
 * menus, count and drag pass them by.
 */
export function SuggestedRow({ title, titled, cards, onPress, onNone, hold }: SuggestedRowProps) {
  // A card whose picture does not come is not offered; added before that, it stays with its name.
  const [lost, setLost] = useState<ReadonlySet<string>>(new Set());
  const offered = cards.map((card, index) => ({ ...card, index }));
  const shown = offered.filter((card) => card.item !== null || !lost.has(card.imageUrl));
  const none = useRef(onNone);
  useEffect(() => {
    none.current = onNone;
  });
  useEffect(() => {
    if (shown.length === 0) none.current();
  }, [shown.length]);
  const dot = title.indexOf("·") + 1;
  return (
    // Newcomers' tips wait: the row says what to do (ui/Tips).
    <li className="suggested" data-tip-hold="">
      {titled && (
        <p className="suggested__title" aria-hidden="true">
          <span className="suggested__what">{title.slice(0, dot)}</span>
          {title.slice(dot)}
        </p>
      )}
      <ul className="suggested__cards" aria-label={title}>
        {shown.map(({ index, imageUrl, title: name, focus, item }) => (
          <li key={index}>
            <button
              type="button"
              className="tile suggested__card"
              data-name={cardLabel(name)}
              // One name in both states: whether it is pressed says the rest.
              aria-label={fill(strings.boards.suggestedAdd, { name: cardLabel(name) })}
              aria-pressed={item !== null}
              onPointerDown={item === null ? undefined : hold(item)}
              onClick={() => onPress(index)}
            >
              <FocusedPicture
                {...sizedFor(imageUrl, TILE_BOX)}
                focus={focus}
                loading="lazy"
                draggable={false}
                onError={() => setLost((was) => new Set(was).add(imageUrl))}
              />
              <TileCaption title={name} />
              <span className="suggested__mark" aria-hidden="true">
                <Icon name={item === null ? "add" : "check"} />
              </span>
            </button>
          </li>
        ))}
      </ul>
    </li>
  );
}

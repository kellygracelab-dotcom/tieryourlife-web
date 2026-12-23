import {
  memo,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type FocusEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { cardLabel } from "../../lib/cardText";
import { sizedFor, TILE_BOX } from "../../lib/pictureSize";
import { hasCaption, shownLight, smallWordsOn } from "../../lib/tierColour";
import { fill, plural, strings } from "../../strings";
import { FocusedPicture } from "../../ui/FocusedPicture";
import { Icon } from "../../ui/Icon";
import { PictureTurn, useTurn } from "../../ui/pictureTurn";
import { useBrokenPicture } from "../../ui/useBrokenPicture";
import { useModal } from "../../ui/useModal";
import { CardName, TileCaption } from "../tierboard/CardName";
import type { BoardSize } from "../tierboard/nameFit";
import { useRowFill } from "../tierboard/rowFill";
import { TierCaption, TierLabel } from "../tierboard/TierLabel";
import { useBoardSize } from "../tierboard/useBoardSize";
import type { PlayBoard, PlayCard, PlayTier } from "./board";
import { MIN_CHOSEN, playable } from "./chosen";
import { useMedia } from "./media";
import { cardFrom, rangeOf, toggled } from "./picking";
import "../tierboard/board.css";
import "./pick.css";

/** From here the bar holds the count and Play too, as the Designer's computer has it; narrower they stand at the foot. */
const WIDE = "(min-width: 840px)";
/** From here the hint has room in the bar in every language; narrower it is a line under it. */
const ROOMY = "(min-width: 1200px)";
/** A window too low for Cards left to keep a place of their own: they follow the tiers, as on the app. */
const LOW = "(max-height: 559px)";
const MOUSE = "(hover: hover) and (pointer: fine)";

interface PickOnListProps {
  board: PlayBoard;
  /** What is picked as it opens: the choice made before. */
  initial: ReadonlySet<string>;
  /** "Play N cards": the window comes back with these. */
  onPlay: (picked: ReadonlySet<string>) => void;
  /** ✕, Escape, the browser's Back: the choice stays as it was. */
  onLeave: () => void;
}

/**
 * The board while its cards are picked for a game (Designer's brief of 22.12,
 * picture 6; Android's PickOnList): a press picks a card, a press on a tier's
 * letter all of the tier, and there is nothing else to press. It is drawn
 * over the board, which waits under it as it was, so no drag, menu or key of
 * the board can be reached. On a computer the site's header stays above it.
 */
export function PickOnList({ board, initial, onPlay, onLeave }: PickOnListProps) {
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const rows = useRef<HTMLDivElement>(null);
  useModal(box, onLeave, ".pick__title");
  // The board's own keys are heard on the window: none gets there (as PlaySheet).
  useEffect(() => {
    const hold = (event: KeyboardEvent) => {
      if (event.key !== "Escape" && event.key !== "Tab") event.stopPropagation();
    };
    document.addEventListener("keydown", hold);
    return () => document.removeEventListener("keydown", hold);
  }, []);
  // The page under it keeps its place: a wheel over the bar scrolls nothing, and
  // there is one scroll bar to see, with the room of the page's own kept for it.
  useLayoutEffect(() => {
    const { style, clientWidth } = document.documentElement;
    const { overflow, scrollbarGutter } = style;
    style.overflow = "hidden";
    if (window.innerWidth > clientWidth) style.scrollbarGutter = "stable";
    return () => {
      style.overflow = overflow;
      style.scrollbarGutter = scrollbarGutter;
    };
  }, []);
  useRowFill(rows);
  const size = useBoardSize();
  const wide = useMedia(WIDE);
  const roomy = useMedia(ROOMY);
  const low = useMedia(LOW);
  const mouse = useMedia(MOUSE);

  const [picked, setPicked] = useState(initial);
  // Where a Shift press starts its run: the card pressed last.
  const last = useRef<string | null>(null);
  const { order } = board;
  const press = useCallback(
    (card: string, shift: boolean) => {
      const run = shift && last.current !== null ? rangeOf(order, last.current, card) : [];
      last.current = card;
      setPicked((was) => (run.length > 1 ? new Set([...was, ...run]) : toggled(was, [card])));
    },
    [order],
  );
  const pressAll = useCallback((cards: readonly string[]) => {
    setPicked((was) => toggled(was, cards));
  }, []);

  // A card gone from the board meanwhile (the account's copy came) is not counted.
  const count = useMemo(() => order.filter((card) => picked.has(card)).length, [order, picked]);
  const all = count === order.length;
  const ranked = board.tiers.some((tier) => tier.cardIds.length > 0);
  const poolBelow = ranked && !low;

  const hint =
    count > 0 && !playable(count)
      ? plural(strings.play.pickAtLeast, MIN_CHOSEN)
      : wide && mouse
        ? strings.play.pickHintMouse
        : strings.play.pickHint;
  const hintLine = (
    <p className="pick__hint" id={`${id}-hint`}>
      {hint}
    </p>
  );
  const counted = (
    <p className="pick__count" role="status">
      {plural(strings.play.nSelected, count)}
    </p>
  );
  const start = (
    <button
      type="button"
      className="btn pick__play"
      disabled={!playable(count)}
      aria-describedby={playable(count) ? undefined : `${id}-hint`}
      onClick={() => onPlay(picked)}
    >
      <span>{count === 0 ? strings.play.play : plural(strings.play.playCards, count)}</span>
    </button>
  );
  const pool = board.pool.length > 0 && (
    <Pool
      ids={board.pool}
      cards={board.cards}
      picked={picked}
      size={size}
      below={poolBelow}
      onPress={press}
      onPressAll={pressAll}
    />
  );

  return createPortal(
    <div
      ref={box}
      className="pick"
      role="dialog"
      aria-modal="true"
      aria-labelledby={`${id}-title`}
      onKeyDown={arrows}
      onFocus={wholeInSight}
    >
      <div className="pick__bar">
        <button
          type="button"
          className="pick__leave"
          aria-label={strings.rankings.close}
          onClick={onLeave}
        >
          <Icon name="close" />
        </button>
        <h2 className="pick__title" id={`${id}-title`} tabIndex={-1}>
          {strings.play.pickTitle}
        </h2>
        {roomy && hintLine}
        {wide && counted}
        <button type="button" className="btn pick__all" onClick={() => pressAll(order)}>
          <span>{all ? strings.play.clearSelection : strings.play.selectAll}</span>
        </button>
        {wide && start}
      </div>
      {!roomy && hintLine}
      <div className="pick__scroll">
        {ranked && (
          <div className="board pick__rows" ref={rows}>
            {board.tiers.map((tier) => (
              <TierRow
                key={tier.id}
                tier={tier}
                cards={board.cards}
                picked={picked}
                size={size}
                onPress={press}
                onPressAll={pressAll}
              />
            ))}
          </div>
        )}
        {!poolBelow && pool}
      </div>
      {poolBelow && pool}
      {!wide && (
        <div className="pick__foot">
          {counted}
          {start}
        </div>
      )}
    </div>,
    document.body,
  );
}

/** A card the keyboard reached, by Tab or an arrow, half out at an edge: a browser may leave it so. */
function wholeInSight({ target }: FocusEvent<HTMLElement>): void {
  if (target.dataset.card === undefined || !target.matches(":focus-visible")) return;
  target.scrollIntoView?.({ block: "nearest", inline: "nearest" });
}

/** The arrows go from card to card, as they lie on the screen. */
function arrows(event: ReactKeyboardEvent<HTMLElement>): void {
  if (event.altKey || event.ctrlKey || event.metaKey) return;
  const from = event.target;
  if (!(from instanceof HTMLElement) || from.dataset.card === undefined) return;
  const cards = [...event.currentTarget.querySelectorAll<HTMLElement>("[data-card]")];
  const rtl = getComputedStyle(event.currentTarget).direction === "rtl";
  const next = cardFrom(
    event.key,
    cards.indexOf(from),
    cards.length,
    (index) => cards[index]!.getBoundingClientRect(),
    rtl,
  );
  if (next === null) return;
  event.preventDefault();
  cards[next]?.focus();
}

interface RowProps {
  cards: PlayBoard["cards"];
  picked: ReadonlySet<string>;
  size: BoardSize;
  onPress: (card: string, shift: boolean) => void;
  onPressAll: (cards: readonly string[]) => void;
}

/** What a screen reader hears of a tier's letter: "Tier S · 4 cards", or "S · Masterpieces · 4 cards". */
const letterName = (tier: PlayTier): string =>
  [
    ...(hasCaption(tier.caption)
      ? [tier.label, tier.caption]
      : [fill(strings.play.tierNamed, { tier: tier.label })]),
    plural(strings.boards.cards, tier.cardIds.length),
  ].join(" · ");

function TierRow({
  tier,
  cards,
  picked,
  size,
  onPress,
  onPressAll,
}: RowProps & { tier: PlayTier }) {
  const here = tier.cardIds.filter((card) => picked.has(card)).length;
  const whole = here > 0 && here === tier.cardIds.length;
  const words = (
    <>
      <TierLabel label={tier.label} caption={tier.caption} band={size} />
      {tier.caption !== null && <TierCaption caption={tier.caption} band={size} />}
    </>
  );
  return (
    <div
      className="tier band"
      style={
        {
          "--band-light": shownLight(tier.colorLight),
          "--band-dark": tier.colorDark,
          ...(hasCaption(tier.caption) ? smallWordsOn(tier.colorLight, tier.colorDark) : {}),
        } as CSSProperties
      }
    >
      {tier.cardIds.length === 0 ? (
        <div className="tier__band">{words}</div>
      ) : (
        <button
          type="button"
          className="tier__band pick__letter"
          aria-label={letterName(tier)}
          aria-pressed={whole ? true : here > 0 ? "mixed" : false}
          onClick={() => onPressAll(tier.cardIds)}
        >
          {words}
        </button>
      )}
      <Tiles
        className="tier__items"
        label={tier.label}
        ids={tier.cardIds}
        cards={cards}
        picked={picked}
        size={size}
        onPress={onPress}
      />
    </div>
  );
}

/** Cards left, with a Select all of its own: under the tiers in a place of its own, or after them. */
function Pool({
  ids,
  cards,
  picked,
  size,
  below,
  onPress,
  onPressAll,
}: RowProps & { ids: readonly string[]; below: boolean }) {
  const whole = ids.every((card) => picked.has(card));
  return (
    <section
      className={below ? "pool pick__pool pick__pool--below" : "pool pick__pool"}
      aria-label={strings.play.poolArea}
    >
      <div className="pick__pool-head">
        <h3 className="pick__pool-title">{plural(strings.play.thePool, ids.length)}</h3>
        <button type="button" className="btn pick__pool-all" onClick={() => onPressAll(ids)}>
          <span>
            {whole ? strings.play.clearSelection : fill(strings.play.selectAllN, { n: ids.length })}
          </span>
        </button>
      </div>
      <Tiles
        className="pool__items"
        ids={ids}
        cards={cards}
        picked={picked}
        size={size}
        onPress={onPress}
      />
    </section>
  );
}

function Tiles({
  className,
  label,
  ids,
  cards,
  picked,
  size,
  onPress,
}: Omit<RowProps, "onPressAll"> & {
  className: string;
  label?: string;
  ids: readonly string[];
}) {
  return (
    <ul className={className} aria-label={label}>
      {ids.map((id) => {
        const card = cards.get(id);
        return (
          card !== undefined && (
            <PickTile key={id} card={card} on={picked.has(id)} size={size} onPress={onPress} />
          )
        );
      })}
    </ul>
  );
}

/** A card as the board draws it, to pick: only the pressed one is drawn again, on a board of two thousand too. */
const PickTile = memo(function PickTile({
  card,
  on,
  size,
  onPress,
}: {
  card: PlayCard;
  on: boolean;
  size: BoardSize;
  onPress: (card: string, shift: boolean) => void;
}) {
  const tile = useRef<HTMLButtonElement>(null);
  const turn = useTurn(tile);
  const [broken, onBroken] = useBrokenPicture(card.imageUrl);
  let art: ReactNode = <CardName title={card.name} board={size} onBoard />;
  const pictured = card.imageUrl !== null && !broken;
  if (card.imageUrl !== null && pictured) {
    art = (
      <PictureTurn value={turn}>
        <FocusedPicture
          {...sizedFor(card.imageUrl, TILE_BOX)}
          focus={card.focus}
          alt=""
          loading="lazy"
          onError={onBroken}
        />
        <TileCaption title={card.name} />
      </PictureTurn>
    );
  }
  return (
    <li className={on ? "pick__card pick__card--on" : "pick__card"}>
      <button
        ref={tile}
        type="button"
        data-card={card.id}
        className={pictured ? "tile pick__tile" : "tile tile--name pick__tile"}
        aria-label={cardLabel(card.name)}
        aria-pressed={on}
        onClick={(event) => onPress(card.id, event.shiftKey)}
      >
        {art}
      </button>
      {on && (
        <span className="pick__tick" aria-hidden="true">
          <Icon name="check" />
        </span>
      )}
    </li>
  );
});

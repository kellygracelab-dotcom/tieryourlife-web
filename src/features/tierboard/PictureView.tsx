import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from "react";
import { createPortal } from "react-dom";
import { cardLabel, isNamed } from "../../lib/cardText";
import { largeCopy } from "../../lib/pictureSize";
import { privatePicturePath } from "../../lib/privatePictureRef";
import { shownLight } from "../../lib/tierColour";
import { forWhiteLetter } from "../../lib/whiteLetter";
import { fill, strings } from "../../strings";
import { Icon } from "../../ui/Icon";
import { useBackStep } from "../../ui/useBackStep";
import { useModal } from "../../ui/useModal";
import { AboutPicture, hasAbout } from "./AboutPicture";
import type { ViewedCard } from "./cardViewing";
import { pictureOnTile, pixelsWide } from "./pictureFit";
import { followHands } from "./pictureGestures";
import { WholePicture } from "./WholePicture";
import "./picture.css";

/** A second click this soon after the view opened belongs to the double click that opened it. */
const OPENING_MS = 500;

interface PictureViewProps {
  /** Every card with a picture, in the board's order. */
  cards: readonly ViewedCard[];
  /** The card to open at, by its number. */
  start: number;
  /** The card's tile on the board, whose small picture stands in while the large one comes. */
  tileOf: (item: number) => HTMLElement | null;
  /** The card's own window is under the view: the focus goes back to it, not to the board. */
  over?: boolean;
  onClose: () => void;
}

const isRtl = (node: Element | null) => node !== null && getComputedStyle(node).direction === "rtl";

/**
 * A card's picture over the whole window, dark in either theme (Designer,
 * 25.12): the picture whole, its tier, its name, its place among the board's
 * pictures and About the picture. The arrows on the screen and on the
 * keyboard, or a finger's swipe, go to the cards beside it, in the board's
 * order and no further than its ends; the cross, Escape, Back or a swipe down
 * close it, and the focus goes back to the card it was opened from. Nothing
 * is placed here: the board waits as it was, and hears no key meanwhile.
 */
export function PictureView({ cards, start, tileOf, over = false, onClose }: PictureViewProps) {
  const [item, setItem] = useState(start);
  const [about, setAbout] = useState(false);
  const [gone, setGone] = useState<number | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLSpanElement>(null);
  const at = cards.findIndex((card) => card.item === item);
  const card = cards[at];

  useModal(box, onClose, ".picture-view__close");
  // Who came by a link has nothing of the site's behind this page: Back left the site (25.12).
  const closeAbout = useCallback(() => setAbout(false), []);
  useBackStep(true, onClose);
  useBackStep(about, closeAbout);
  // The card's menu hands the focus back to its card as it goes, after this took it.
  useEffect(() => {
    const view = box.current;
    if (view !== null && !view.contains(document.activeElement)) {
      view.querySelector<HTMLElement>(".picture-view__close")?.focus();
    }
  }, []);
  // Out of the view the focus is the card's again, wherever the view was opened from.
  const back = useRef({ tileOf, start, over });
  useLayoutEffect(() => {
    const from = back.current;
    return () => {
      if (!from.over) from.tileOf(from.start)?.focus({ preventScroll: true });
    };
  }, []);
  const opened = useRef(0);
  useEffect(() => {
    opened.current = performance.now();
  }, []);

  const step = useCallback(
    (by: 1 | -1) => {
      const next = cards[cards.findIndex((one) => one.item === item) + by];
      if (next !== undefined) setItem(next.item);
    },
    [cards, item],
  );

  // The fingers' way with the picture, begun anew with each; a swipe goes the way the line does.
  const swiped = useRef<(way: "left" | "right" | "down") => void>(() => undefined);
  useEffect(() => {
    swiped.current = (way) => {
      if (way === "down") onClose();
      else step((way === "left") !== isRtl(box.current) ? 1 : -1);
    };
  });
  useEffect(() => {
    const room = stage.current;
    if (room === null) return;
    return followHands({
      stage: room,
      picture: () => frame.current,
      onSwipe: (way) => swiped.current(way),
    });
  }, [item]);

  // The page behind does not scroll under the view.
  useEffect(() => {
    const view = box.current;
    if (view === null) return;
    const still = (event: WheelEvent) => event.preventDefault();
    view.addEventListener("wheel", still, { passive: false });
    return () => view.removeEventListener("wheel", still);
  }, []);

  // The two beside it are asked for once this one is here: a step shows them at once.
  const ahead = useCallback(() => {
    const room = stage.current;
    if (room === null) return;
    const size = { width: room.clientWidth, height: room.clientHeight };
    for (const beside of [cards[at + 1], cards[at - 1]]) {
      if (beside === undefined || privatePicturePath(beside.url) !== null) continue;
      const small = pictureOnTile(tileOf(beside.item));
      const pixels = pixelsWide(size, small, window.devicePixelRatio || 1);
      new Image().src = largeCopy(beside.url, pixels);
    }
  }, [at, cards, tileOf]);

  // The card went off the board meanwhile, in another tab.
  const lost = card === undefined;
  useEffect(() => {
    if (lost) onClose();
  }, [lost, onClose]);
  if (card === undefined) return null;

  const name = cardLabel(card.title);
  const where = card.tier === null ? strings.boards.cardsLeft : card.tier.label;
  const place = { n: at + 1, total: cards.length };
  const said = fill(strings.look.said, { name, tier: where, ...place });
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    // Tab goes round inside, by useModal. The rest is the view's own: a key
    // that closed it must not reach the board, which would let its card go.
    if (event.key === "Tab") return;
    event.stopPropagation();
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
    } else if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      event.preventDefault();
      step((event.key === "ArrowRight") !== isRtl(box.current) ? 1 : -1);
    }
  };
  const arrow = (by: 1 | -1) => {
    const end = cards[at + by] === undefined;
    return (
      <button
        type="button"
        className={`picture-view__round picture-view__${by === 1 ? "next" : "previous"}`}
        aria-label={by === 1 ? strings.look.next : strings.look.previous}
        // Not disabled, which would drop the focus of one who got here by it.
        aria-disabled={end}
        onClick={() => step(by)}
      >
        <Icon name="chevron_right" />
      </button>
    );
  };
  return createPortal(
    <>
      <div
        ref={box}
        className="picture-view"
        role="dialog"
        aria-modal="true"
        aria-label={said}
        tabIndex={-1}
        onKeyDown={onKeyDown}
        onClickCapture={(event) => {
          if (event.detail > 1 && performance.now() - opened.current < OPENING_MS) {
            event.stopPropagation();
          }
        }}
      >
        <button
          type="button"
          className="picture-view__round picture-view__close"
          aria-label={strings.rankings.close}
          onClick={onClose}
        >
          <Icon name="close" />
        </button>
        <div className="picture-view__stage" ref={stage}>
          {gone === card.item ? (
            <span className="picture-view__no-picture">{name}</span>
          ) : (
            <WholePicture
              key={card.item}
              url={card.url}
              alt={name}
              small={pictureOnTile(tileOf(card.item))}
              frame={frame}
              onCame={ahead}
              onGone={() => setGone(card.item)}
            />
          )}
        </div>
        {arrow(-1)}
        {arrow(1)}
        <div className="picture-view__words">
          <p className="picture-view__card">
            {card.tier === null ? (
              <span className="picture-view__left">{where}</span>
            ) : (
              <bdi
                className="picture-view__tier band"
                style={
                  {
                    "--band-light": forWhiteLetter(shownLight(card.tier.colorLight)),
                    "--band-dark": card.tier.colorDark,
                  } as CSSProperties
                }
              >
                {where}
              </bdi>
            )}
            {isNamed(card.title) && <bdi className="picture-view__name">{card.title}</bdi>}
          </p>
          {hasAbout(card.facts) && (
            <button type="button" className="picture-view__about" onClick={() => setAbout(true)}>
              {strings.link.about}
            </button>
          )}
        </div>
        <p className="picture-view__place" aria-hidden="true">
          {fill(strings.look.place, place)}
        </p>
        <p className="visually-hidden" aria-live="polite">
          {said}
        </p>
      </div>
      {about && (
        <AboutPicture
          name={name}
          attribution={card.facts.attribution ?? null}
          credit={card.facts.credit ?? null}
          onClose={closeAbout}
        />
      )}
    </>,
    document.body,
  );
}

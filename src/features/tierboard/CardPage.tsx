import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  type RefObject,
} from "react";
import { createPortal, flushSync } from "react-dom";
import { useSaid } from "../../lib/authorsWords";
import { cardLabel } from "../../lib/cardText";
import { noteKind, paragraphsOf } from "../../lib/noteText";
import { sizedFor } from "../../lib/pictureSize";
import { shownLight } from "../../lib/tierColour";
import { fill, strings } from "../../strings";
import { useBackLayer } from "../../ui/backLayers";
import { Icon } from "../../ui/Icon";
import { MediaImage } from "../../ui/MediaImage";
import { useModal } from "../../ui/useModal";
import type { OpenCard } from "./cardNotes";
import { CardPoster, CardSteps, TierChip } from "./CardPoster";
import { NoteField, noteName, NoteSays } from "./NoteField";
import { caretIn, followCaret, offsetAt } from "./noteCaret";
import type { SmallPicture } from "./pictureFit";
import { usePictureTint } from "./pictureTint";
import { useNoteDraft } from "./useNoteDraft";
import "./card.css";

/** A second click this soon after the page opened belongs to the double click that opened it. */
const OPENING_MS = 500;
/** A finger going this far along the line, and mostly along it, is a swipe. */
const SWIPE = 60;
/** From the window's very edge a swipe is the phone's own way back. */
const EDGE = 24;

interface CardPageProps {
  /** The board's cards in its order, and which of them is open. */
  cards: readonly OpenCard[];
  at: number;
  listName: string;
  onGo: (uid: string) => void;
  write: (uid: string, text: string) => boolean;
  small: (item: number) => SmallPicture | null;
  onView: (item: number) => void;
  onAhead: (item: number) => void;
  /** ⋮: the card's own window. */
  onMore: (item: number) => void;
  more: RefObject<HTMLButtonElement | null>;
  onClose: () => void;
}

const isRtl = (node: Element | null) => node !== null && getComputedStyle(node).direction === "rtl";

/**
 * A card of one's own list on a page over the window (DESIGN of 02.01.2027,
 * 3 and 4): its picture, its name, its tier, and the owner's own words, which
 * only they see. Read, the page goes on to the cards beside it by the arrows
 * or a swipe; a press on the words, or on their place, is where writing
 * begins. Writing has the whole window down to the keyboard and keeps itself;
 * Back, Done and Escape end it, and the next Back leaves the page.
 */
export function CardPage({
  cards,
  at,
  listName,
  onGo,
  write,
  small,
  onView,
  onAhead,
  onMore,
  more,
  onClose,
}: CardPageProps) {
  const said = useSaid();
  const card = cards[at]!;
  const box = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const [writing, setWriting] = useState(false);
  const { draft, state, change, flush } = useNoteDraft(card.uid, card.text, write);
  const [gone, setGone] = useState<string | null>(null);
  const url = card.url === gone ? null : card.url;
  const tint = usePictureTint(url);

  const end = useCallback(() => {
    flush();
    setWriting(false);
  }, [flush]);
  const leave = () => (writing ? end() : onClose());
  useModal(box, leave, ".card-page__back", onClose);
  useBackLayer(writing, end);
  // The card's menu hands the focus back to its card as it goes, after this took it.
  useEffect(() => {
    const page = box.current;
    if (page !== null && !page.contains(document.activeElement)) {
      page.querySelector<HTMLElement>(".card-page__back")?.focus();
    }
  }, []);
  // Out of writing the focus is on the words, where it began.
  const wrote = useRef(false);
  useEffect(() => {
    if (!writing && wrote.current) {
      box.current?.querySelector<HTMLElement>(".card-page__write")?.focus({ preventScroll: true });
    }
    wrote.current = writing;
  }, [writing]);
  const opened = useRef(0);
  useEffect(() => {
    opened.current = performance.now();
  }, []);
  // Another card is read from its top.
  useLayoutEffect(() => {
    if (scroller.current !== null) scroller.current.scrollTop = 0;
  }, [card.uid]);

  // Writing stands in what the keyboard leaves of the window, the line being written in sight.
  useEffect(() => {
    const view = window.visualViewport;
    const page = box.current;
    if (!writing || page === null) return;
    const fit = () => {
      if (view != null) {
        page.style.height = `${view.height}px`;
        page.style.translate = `0 ${view.offsetTop}px`;
      }
      if (field.current !== null) followCaret(field.current);
    };
    fit();
    view?.addEventListener("resize", fit);
    view?.addEventListener("scroll", fit);
    return () => {
      view?.removeEventListener("resize", fit);
      view?.removeEventListener("scroll", fit);
      page.style.height = "";
      page.style.translate = "";
    };
  }, [writing]);
  useEffect(() => {
    if (writing && field.current !== null) followCaret(field.current);
  }, [writing, draft]);

  // In the press itself: a phone brings its keyboard up for nothing later.
  const startAt = (caret: number) => {
    flushSync(() => setWriting(true));
    const input = field.current;
    if (input === null) return;
    input.focus({ preventScroll: true });
    input.setSelectionRange(caret, caret);
    followCaret(input);
  };
  const onWords = (event: MouseEvent) => {
    // Words just marked to be copied are not a press to write.
    if (window.getSelection()?.isCollapsed === false) return;
    // In a few words the end is where one goes on; in a text, the place pressed.
    startAt((kind === "long" ? caretIn(event) : null) ?? draft.length);
  };

  const step = (by: 1 | -1) => {
    const next = cards[at + by];
    if (next !== undefined) onGo(next.uid);
  };
  const finger = useRef<{ x: number; y: number } | null>(null);

  const kind = noteKind(draft);
  const name = cardLabel(card.title);
  const where = card.tier === null ? strings.boards.cardsLeft : card.tier.label;
  const colours = {
    ...(card.tier === null
      ? {}
      : { "--band-light": shownLight(card.tier.colorLight), "--band-dark": card.tier.colorDark }),
    ...(tint === null ? {} : { "--card-tint": tint }),
  } as CSSProperties;
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    // Tab goes round inside, by useModal. A key that closed the page must not reach the board.
    if (event.key === "Tab") return;
    event.stopPropagation();
    if (event.key === "Escape") {
      event.preventDefault();
      leave();
    } else if (!writing && (event.key === "ArrowRight" || event.key === "ArrowLeft")) {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      event.preventDefault();
      step((event.key === "ArrowRight") !== isRtl(box.current) ? 1 : -1);
    }
  };

  return createPortal(
    <div
      ref={box}
      className={[
        "card-page",
        card.tier !== null && "card-page--placed band",
        writing ? "card-page--writing" : `card-page--${kind}`,
        url === null && "card-page--bare",
      ]
        .filter(Boolean)
        .join(" ")}
      style={colours}
      role="dialog"
      aria-modal="true"
      aria-label={name}
      tabIndex={-1}
      onKeyDown={onKeyDown}
      onClickCapture={(event) => {
        if (event.detail > 1 && performance.now() - opened.current < OPENING_MS) {
          event.stopPropagation();
        }
      }}
    >
      <div className="card-page__bar">
        <button
          type="button"
          className="card-page__round card-page__back"
          aria-label={strings.play.back}
          onClick={leave}
        >
          <Icon name="arrow_back" />
        </button>
        {writing ? (
          <>
            {url !== null && (
              <MediaImage className="card-page__thumb" {...sizedFor(url, 46)} alt="" />
            )}
            <p className="card-page__who">
              <bdi className="card-page__short" {...said(card.title)}>
                {name}
              </bdi>
              <NoteSays state={state} length={draft.length} />
            </p>
            <button type="button" className="btn btn--text card-page__done" onClick={end}>
              {strings.note.done}
            </button>
          </>
        ) : (
          <>
            <span className="card-page__room" />
            <CardSteps previous={at > 0} next={at < cards.length - 1} onStep={step} />
            <button
              ref={more}
              type="button"
              className="card-page__round"
              aria-haspopup="dialog"
              aria-label={fill(strings.listMenu.label, { name })}
              onClick={(event) => {
                event.currentTarget.focus({ preventScroll: true });
                onMore(card.item);
              }}
            >
              <Icon name="more_vert" />
            </button>
          </>
        )}
      </div>
      {writing ? (
        <div className="card-page__writing">
          <NoteField
            title={card.title}
            draft={draft}
            field={field}
            onChange={change}
            onLeave={flush}
            onEscape={end}
          />
        </div>
      ) : (
        <div
          ref={scroller}
          className="card-page__scroll"
          onTouchStart={(event) => {
            const touch = event.touches.length === 1 ? event.touches[0] : undefined;
            const inside =
              touch !== undefined &&
              touch.clientX > EDGE &&
              touch.clientX < window.innerWidth - EDGE;
            finger.current = inside ? { x: touch.clientX, y: touch.clientY } : null;
          }}
          onTouchEnd={(event) => {
            const from = finger.current;
            const to = event.changedTouches[0];
            finger.current = null;
            if (from === null || to === undefined) return;
            if (window.getSelection()?.isCollapsed === false) return;
            const along = to.clientX - from.x;
            if (Math.abs(along) < SWIPE || Math.abs(along) < 2 * Math.abs(to.clientY - from.y)) {
              return;
            }
            step(along < 0 !== isRtl(box.current) ? 1 : -1);
          }}
        >
          <div className="card-page__body">
            {url !== null && (
              <CardPoster
                key={card.uid}
                url={url}
                small={() => small(card.item)}
                onView={() => onView(card.item)}
                onAhead={() => onAhead(card.item)}
                onGone={() => setGone(url)}
              />
            )}
            <h2 className="card-page__title" {...said(card.title)}>
              {name}
            </h2>
            <p className="card-page__where">
              <TierChip tier={card.tier} />
              <bdi className="card-page__list">{listName}</bdi>
            </p>
            {/* The words take a press where they are; the button over them is the keyboard's and a screen reader's. */}
            <div className="card-page__words" onClick={onWords}>
              {kind === "empty" ? (
                <p className="card-page__empty">{strings.note.empty}</p>
              ) : (
                paragraphsOf(draft).map(({ from, words }) => (
                  <p key={from} dir="auto" {...offsetAt(from)}>
                    {words}
                  </p>
                ))
              )}
              {kind === "empty" && (
                <p className="card-page__private">
                  <Icon name="lock" />
                  <span>{strings.note.private}</span>
                </p>
              )}
              <button
                type="button"
                className="card-page__write"
                aria-label={noteName(card.title)}
                onClick={(event) => {
                  event.stopPropagation();
                  startAt(draft.length);
                }}
              />
            </div>
          </div>
        </div>
      )}
      <p className="visually-hidden" aria-live="polite">
        {`${name}, ${where}`}
      </p>
    </div>,
    document.body,
  );
}

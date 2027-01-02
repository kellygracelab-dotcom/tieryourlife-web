import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router";
import { useSaid } from "../../lib/authorsWords";
import { cardLabel } from "../../lib/cardText";
import { initialOf } from "../../lib/initial";
import { noteKind, paragraphsOf } from "../../lib/noteText";
import { shownLight } from "../../lib/tierColour";
import { fill, strings } from "../../strings";
import { Icon } from "../../ui/Icon";
import { MediaImage } from "../../ui/MediaImage";
import { useModal } from "../../ui/useModal";
import type { OpenCard } from "./cardNotes";
import { PictureMenu } from "./AboutPicture";
import { CardPoster, CardSteps } from "./CardPoster";
import { isRtl, useCardSwipe } from "./cardSwipe";
import type { SmallPicture } from "./pictureFit";
import { usePictureTint } from "./pictureTint";
import { TierChip } from "./TierChip";
import "./card.css";

/** A second click this soon after the page opened belongs to the double click that opened it. */
const OPENING_MS = 500;

/** Whose words they are; a list without its author's name has nobody here. */
export interface WordsAuthor {
  uid: string;
  name: string;
  photoUrl: string | null;
}

function Author({ uid, name, photoUrl }: WordsAuthor) {
  const [broken, setBroken] = useState(false);
  return (
    <Link
      className="card-page__author"
      to={`/u/${encodeURIComponent(uid)}`}
      state={{ author: { name, photoUrl } }}
    >
      {photoUrl !== null && photoUrl.trim() !== "" && !broken ? (
        <MediaImage
          className="card-page__face"
          src={photoUrl}
          alt=""
          referrerPolicy="no-referrer"
          onError={() => setBroken(true)}
        />
      ) : (
        <span className="card-page__face card-page__face--initial" aria-hidden="true">
          {initialOf(name)}
        </span>
      )}
      <bdi className="card-page__name">{name}</bdi>
    </Link>
  );
}

/**
 * A card of somebody's list with what its author wrote on it (DESIGN «Показать
 * мои мысли», 4): the page its author has, to read alone. The arrows and a
 * swipe go to the cards with words only. Plain text: an address in it is not
 * a link.
 */
export function ReadCardPage({
  cards,
  at,
  listName,
  state,
  author,
  onGo,
  small,
  onView,
  onAhead,
  onReport,
  onAgain,
  onClose,
}: {
  /** The cards with words, in the order of the rows, and which of them is open. */
  cards: readonly OpenCard[];
  at: number;
  listName: string;
  /** Whether the words are here: the page opens without waiting for them. */
  state: "loading" | "ready" | "failed";
  author: WordsAuthor | null;
  onGo: (uid: string) => void;
  small: (item: number) => SmallPicture | null;
  onView: (item: number) => void;
  onAhead: (item: number) => void;
  /** Left out on one's own list. */
  onReport?: ((item: number) => void) | undefined;
  onAgain: () => void;
  onClose: () => void;
}) {
  const said = useSaid();
  const card = cards[at]!;
  const box = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const [gone, setGone] = useState<string | null>(null);
  const url = card.url === gone ? null : card.url;
  const tint = usePictureTint(url);
  // Escape in the open menu closes the menu alone: it does so before the page hears the key.
  const menusKey = useRef(false);
  const more = useRef<HTMLButtonElement>(null);
  const [menuAt, setMenuAt] = useState<{ x: number; y: number } | null>(null);
  const shutMenu = () => {
    setMenuAt(null);
    more.current?.focus({ preventScroll: true });
  };
  const escape = () => {
    if (!menusKey.current) onClose();
    menusKey.current = false;
  };
  useModal(box, escape, ".card-page__back", onClose);
  // The card's menu hands the focus back to its card as it goes, after this took it.
  useEffect(() => {
    const page = box.current;
    if (page !== null && !page.contains(document.activeElement)) {
      page.querySelector<HTMLElement>(".card-page__back")?.focus();
    }
  }, []);
  const opened = useRef(0);
  useEffect(() => {
    opened.current = performance.now();
  }, []);
  useLayoutEffect(() => {
    if (scroller.current !== null) scroller.current.scrollTop = 0;
  }, [card.uid]);
  const step = (by: 1 | -1) => {
    const next = cards[at + by];
    if (next !== undefined) onGo(next.uid);
  };
  const swipe = useCardSwipe(box, step);

  const kind = state === "ready" ? noteKind(card.text) : "short";
  const name = cardLabel(card.title);
  const where = card.tier === null ? strings.boards.cardsLeft : card.tier.label;
  const colours = {
    ...(card.tier === null
      ? {}
      : { "--band-light": shownLight(card.tier.colorLight), "--band-dark": card.tier.colorDark }),
    ...(tint === null ? {} : { "--card-tint": tint }),
  } as CSSProperties;
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") menusKey.current = menuAt !== null;
    if (menuAt !== null) return;
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    step((event.key === "ArrowRight") !== isRtl(box.current) ? 1 : -1);
  };

  return createPortal(
    <div
      ref={box}
      className={[
        "card-page",
        `card-page--${kind}`,
        card.tier !== null && "card-page--placed band",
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
          onClick={onClose}
        >
          <Icon name="arrow_back" />
        </button>
        <span className="card-page__room" />
        <CardSteps previous={at > 0} next={at < cards.length - 1} onStep={step} />
        {(url !== null || onReport !== undefined) && (
          <button
            ref={more}
            type="button"
            className="card-page__round"
            aria-haspopup="menu"
            aria-expanded={menuAt !== null}
            aria-label={fill(strings.listMenu.label, { name })}
            onClick={(event) => {
              const box = event.currentTarget.getBoundingClientRect();
              const rtl = isRtl(event.currentTarget);
              setMenuAt(menuAt === null ? { x: rtl ? box.left : box.right, y: box.bottom } : null);
            }}
          >
            <Icon name="more_vert" />
          </button>
        )}
      </div>
      <div ref={scroller} className="card-page__scroll" {...swipe}>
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
          <div className="card-page__words card-page__words--read">
            {state === "loading" && (
              <p className="card-page__waits" role="status" aria-label={strings.list.opening}>
                <span className="seen-line__ring card-page__ring" aria-hidden="true" />
              </p>
            )}
            {state === "failed" && (
              <div className="seen-line seen-line--plain" role="alert">
                <span className="seen-line__words">{strings.thoughts.loadFailed}</span>
                <button type="button" className="seen-line__act" onClick={onAgain}>
                  {strings.thoughts.again}
                </button>
              </div>
            )}
            {state === "ready" &&
              paragraphsOf(card.text).map(({ from, words }) => (
                <p key={from} dir="auto">
                  {words}
                </p>
              ))}
            {author !== null && <Author {...author} />}
          </div>
        </div>
      </div>
      {menuAt !== null && (
        <PictureMenu
          name={name}
          at={menuAt}
          onView={url === null ? undefined : () => onView(card.item)}
          onReport={onReport === undefined ? undefined : () => onReport(card.item)}
          onClose={shutMenu}
        />
      )}
      <p className="visually-hidden" aria-live="polite">
        {`${name}, ${where}`}
      </p>
    </div>,
    document.body,
  );
}

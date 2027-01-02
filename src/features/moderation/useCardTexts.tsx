import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { cardLabel } from "../../lib/cardText";
import { loadListAsWritten, loadListNotes } from "../../lib/api";
import { fill, strings } from "../../strings";
import { MediaImage } from "../../ui/MediaImage";
import { TierChip } from "../tierboard/TierChip";
import { listTexts, type CardText } from "./cardTexts";
import "./texts.css";

/** How many cards' words stand in the block before Show more. */
export const TEXTS_SHOWN = 5;

/** The texts a list shows, with the cards they are on. */
const loadListTexts = async (listId: string): Promise<CardText[]> => {
  const [list, notes] = await Promise.all([loadListAsWritten(listId), loadListNotes(listId)]);
  return listTexts(list, notes);
};

/** Words as they were written, six lines of them until all are asked for. */
function Words({ text }: { text: string }) {
  const [whole, setWhole] = useState(false);
  const [cut, setCut] = useState(false);
  const words = useRef<HTMLParagraphElement>(null);
  useLayoutEffect(() => {
    const box = words.current;
    if (box === null || whole) return;
    const measure = () => setCut(box.scrollHeight > box.clientHeight + 1);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const watch = new ResizeObserver(measure);
    watch.observe(box);
    return () => watch.disconnect();
  }, [whole, text]);
  return (
    <>
      <p
        ref={words}
        dir="auto"
        className={whole ? "card-texts__words" : "card-texts__words card-texts__words--cut"}
      >
        {text}
      </p>
      {cut && !whole && (
        <button type="button" className="card-texts__more" onClick={() => setWhole(true)}>
          {strings.thoughts.wholeText}
        </button>
      )}
    </>
  );
}

function Row({ card, blurred }: { card: CardText; blurred: boolean }) {
  return (
    <li className="card-texts__row">
      <span
        className={
          blurred ? "card-texts__poster card-texts__poster--blurred" : "card-texts__poster"
        }
        aria-hidden="true"
      >
        {card.url !== null && <MediaImage src={card.url} alt="" loading="lazy" />}
      </span>
      <div className="card-texts__card">
        <p className="card-texts__name">
          <bdi>{cardLabel(card.title)}</bdi>
          <TierChip tier={card.tier} />
        </p>
        {card.was === null ? (
          <Words text={card.text} />
        ) : (
          <>
            <p className="card-texts__label">{strings.thoughts.was}</p>
            <Words text={card.was} />
            <p className="card-texts__label">{strings.thoughts.now}</p>
            <Words text={card.text} />
          </>
        )}
      </div>
    </li>
  );
}

type Texts = { status: "loading" | "failed" } | { status: "ready"; cards: CardText[] };

/**
 * The words on the cards of one entry of the queue (DESIGN «Показать мои
 * мысли», 5), always open: nothing is approved unread. They are asked for
 * once the entry is on the screen. `ready` is false until they are here.
 */
export function useCardTexts({
  load,
  expected,
  blurs = () => false,
}: {
  /** Null for an entry without any. */
  load: (() => Promise<CardText[]>) | null;
  /** It is known to have some: the block says so while they load. A number is how many. */
  expected: boolean | number;
  /** A picture not to be shown before staff ask for it. */
  blurs?: (url: string) => boolean;
}): { ready: boolean; block: ReactNode } {
  const box = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(typeof IntersectionObserver === "undefined");
  const [texts, setTexts] = useState<Texts>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [all, setAll] = useState(false);
  const wanted = load !== null;
  useEffect(() => {
    const entry = box.current;
    if (near || entry === null) return;
    const watch = new IntersectionObserver((seen) => {
      if (seen.some((one) => one.isIntersecting)) setNear(true);
    });
    watch.observe(entry);
    return () => watch.disconnect();
  }, [near, wanted]);
  useEffect(() => {
    if (!near || load === null) return;
    let current = true;
    load().then(
      (cards) => current && setTexts({ status: "ready", cards }),
      () => current && setTexts({ status: "failed" }),
    );
    return () => {
      current = false;
    };
  }, [near, load, attempt]);
  if (load === null) return { ready: true, block: null };
  if (texts.status === "ready" && texts.cards.length === 0) return { ready: true, block: null };
  const cards = texts.status === "ready" ? texts.cards : [];
  const count =
    texts.status === "ready" ? cards.length : typeof expected === "number" ? expected : "…";
  const more = cards.length - TEXTS_SHOWN;
  const block = (
    <div ref={box} className="card-texts" aria-busy={texts.status === "loading" || undefined}>
      {(expected !== false || texts.status === "ready") && (
        <p className="card-texts__title">{fill(strings.thoughts.queueTitle, { n: count })}</p>
      )}
      {texts.status === "loading" && <span className="card-texts__ring" aria-hidden="true" />}
      {texts.status === "failed" && (
        <p className="card-texts__trouble" role="alert">
          {strings.thoughts.loadFailed}
          <button
            type="button"
            className="card-texts__more"
            onClick={() => {
              setTexts({ status: "loading" });
              setAttempt((n) => n + 1);
            }}
          >
            {strings.thoughts.again}
          </button>
        </p>
      )}
      {cards.length > 0 && (
        <ul className="card-texts__list">
          {(all ? cards : cards.slice(0, TEXTS_SHOWN)).map((card) => (
            <Row key={card.at} card={card} blurred={card.url !== null && blurs(card.url)} />
          ))}
        </ul>
      )}
      {!all && more > 0 && (
        <button type="button" className="card-texts__more" onClick={() => setAll(true)}>
          {fill(strings.thoughts.showMore, { n: more })}
        </button>
      )}
    </div>
  );
  return { ready: texts.status === "ready", block };
}

/** The same for a list in the queue: read only when it shows any. */
export function useListTexts(listId: string, noteCards = 0, blurred = false) {
  const loadOne = useCallback(() => loadListTexts(listId), [listId]);
  return useCardTexts({
    load: noteCards > 0 ? loadOne : null,
    expected: noteCards,
    blurs: () => blurred,
  });
}

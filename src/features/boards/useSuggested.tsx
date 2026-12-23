import { useEffect, useState } from "react";
import { cardAdded } from "../../lib/usageEvents";
import { currentLocale, strings } from "../../strings";
import { useMedia } from "../play/media";
import type { SuggestedCards } from "../tierboard/RankingBoard";
import { addToPool, liveItems, poolTier, removeItem, type Board, type NextUid } from "./model";
import { popularListOf, popularSectionOf, type PopularSection } from "./suggested";
import type * as Parts from "./suggestedParts";

/** What loads for such a list alone. A file that does not come is no row, never a reload of the page. */
const loadParts = () => import("./suggestedParts");

/** The row's words: a finger taps, a mouse clicks. */
const titleOf = (section: PopularSection, touch: boolean): string => {
  const say = strings.boards;
  if (section === "film_tv") return touch ? say.popularFilms : say.popularFilmsMouse;
  if (section === "games") return touch ? say.popularGames : say.popularGamesMouse;
  return touch ? say.popularBooks : say.popularBooksMouse;
};

/** One visit to a board: what it offers, and the cards made from it, by uid. */
interface Visit {
  uid: string;
  section: PopularSection | null;
  made: Map<string, number>;
}

interface Ready {
  parts: typeof Parts;
  cards: readonly Parts.StarterCard[];
}

/**
 * Whether the person has gone on by themselves: a card of their own on the
 * list, or any card in a tier. An empty list, or one with chosen cards alone
 * in the pool, has not been touched.
 */
export function wentOn(board: Board, made: ReadonlyMap<string, number>): boolean {
  const pool = poolTier(board)?.uid;
  return liveItems(board).some((item) => !made.has(item.uid) || item.tierUid !== pool);
}

/**
 * The popular cards of a list begun at "Start with" (UX review of 23.12, item
 * 6), for the board's pool, or undefined when there are none to offer.
 *
 * Only a board this browser did not hold as the page opened: opened again, by
 * a reload too, a list with anything on it is an ordinary one, while one left
 * untouched was never kept and offers them afresh. Once gone the row does not
 * come back on this visit, whatever Undo brings back.
 */
export function useSuggested({
  uid,
  begun,
  stored,
  board,
  uids,
  playing,
  now,
  nextUid,
}: {
  uid: string;
  /** The address says the list was begun at one of the three. */
  begun: boolean;
  /** The board is kept in this browser already. */
  stored: boolean;
  board: Board | null;
  /** The board's cards by their numbers, as they are drawn. */
  uids: readonly string[];
  /** Play is open. */
  playing: boolean;
  now: () => number;
  nextUid: NextUid;
}): ((latest: () => Board, keep: (next: Board) => boolean) => SuggestedCards) | undefined {
  const open = (): Visit => ({
    uid,
    section: begun && !stored ? popularSectionOf(board?.category ?? null) : null,
    made: new Map(),
  });
  const [visit, setVisit] = useState(open);
  const [ready, setReady] = useState<Ready | null>(null);
  const [gone, setGone] = useState(false);
  const touch = useMedia("(hover: none) and (pointer: coarse)");
  const here = visit.uid === uid;
  if (!here) {
    setVisit(open());
    setReady(null);
    setGone(false);
  }
  const over = here && (gone || playing || board === null || wentOn(board, visit.made));
  if (over && !gone) setGone(true);
  const section = here && !over ? visit.section : null;

  useEffect(() => {
    if (section === null) return;
    // An answer that comes after the person went on, or to another list, is not shown.
    let wanted = true;
    void (async () => {
      try {
        const parts = await loadParts();
        const cards = await parts.starterCards(popularListOf(section));
        if (!wanted) return;
        if (cards.length === 0) setGone(true);
        else setReady({ parts, cards });
      } catch {
        if (wanted) setGone(true);
      }
    })();
    return () => {
      wanted = false;
    };
  }, [section, uid]);

  const leave = () => setGone(true);
  if (section === null || board === null) return undefined;
  if (ready === null) return () => ({ title: "", row: () => <Waiting />, leave });

  const { parts, cards } = ready;
  const locale = currentLocale();
  const title = titleOf(section, touch);
  const madeFrom = (from: Board, index: number) =>
    liveItems(from).filter((item) => visit.made.get(item.uid) === index);
  const offered = cards.map((card, index) => {
    const chosen = madeFrom(board, index)[0];
    return {
      imageUrl: card.imageUrl,
      title: parts.starterTitle(card, locale),
      focus: card.pictureFocus,
      item: chosen === undefined ? null : uids.indexOf(chosen.uid),
    };
  });
  return (latest, keep) => ({
    title,
    row: ({ titled, hold }) => (
      <parts.SuggestedRow
        title={title}
        titled={titled}
        cards={offered}
        onPress={(index) => {
          const card = cards[index];
          if (card === undefined) return;
          const before = latest();
          const chosen = madeFrom(before, index);
          if (chosen.length > 0) {
            keep(chosen.reduce((left, item) => removeItem(left, item.uid, now()), before));
            return;
          }
          // An ordinary card, as Add makes one: a uid of its own and nothing of the list it is on.
          const cardUid = nextUid();
          visit.made.set(cardUid, index);
          if (keep(addToPool(before, [parts.draftOf(card, locale)], now(), () => cardUid))) {
            cardAdded();
          }
        }}
        onNone={leave}
        hold={hold}
      />
    ),
    leave,
  });
}

/** The row's place while its cards are asked for: as high as a card, saying nothing. */
function Waiting() {
  return (
    <li
      className="suggested suggested--waiting"
      style={{ height: "var(--tile-h)" }}
      aria-hidden="true"
      data-tip-hold=""
    />
  );
}

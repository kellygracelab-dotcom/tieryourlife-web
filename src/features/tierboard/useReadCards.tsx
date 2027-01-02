import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { ListNotes } from "../../api/listNotes";
import type { PublishedItem, PublishedList, PublishedTier } from "../../api/types";
import { openCards, type CardsToRead } from "./cardNotes";
import { viewedCards } from "./cardViewing";
import { askLarge } from "./pictureAhead";
import { pictureOnTile } from "./pictureFit";
import { PictureView } from "./PictureView";
import { ReadCardPage, type WordsAuthor } from "./ReadCardPage";

/** What is asked of the server for them. */
export interface ReadDeps {
  loadNotes: (listId: string) => Promise<ListNotes>;
  /** The list as it is now, past any copy of it: its words changed since this page was made. */
  loadList: (listId: string) => Promise<PublishedList>;
}

type Words =
  { state: "loading" | "failed" } | { state: "ready"; texts: ReadonlyMap<number, string> };

const LOADING: Words = { state: "loading" };

/** Lists read anew here for words of another version: once each, or two copies could ask for ever. */
const readAnew = new Set<string>();

/**
 * The words of a list, asked for as soon as it is open with some: they come
 * apart from it. A page from a cache may still name cards whose words are
 * hidden by now: the words' own answer is the truth, unless the list itself
 * was updated since, whose cards would then stand in other places.
 */
function useListWords(
  list: PublishedList,
  deps: ReadDeps,
  onListChanged: (() => void) | undefined,
) {
  const version = list.notes?.version;
  const key = JSON.stringify([list.id, list.updatedAt, version ?? null]);
  const [attempt, setAttempt] = useState(0);
  const [got, setGot] = useState<{ key: string; attempt: number; words: Words } | null>(null);
  const now = useRef({ deps, onListChanged });
  useEffect(() => {
    now.current = { deps, onListChanged };
  });
  useEffect(() => {
    if (version === undefined) return;
    let current = true;
    const read = async (): Promise<Words | null> => {
      const { loadNotes, loadList } = now.current.deps;
      const notes = await loadNotes(list.id);
      if (notes.version !== version) {
        const fresh = await loadList(list.id);
        if (fresh.updatedAt !== list.updatedAt) {
          const again = `${list.id}:${fresh.updatedAt}`;
          const reread = now.current.onListChanged;
          if (reread === undefined || readAnew.has(again)) return { state: "failed" };
          if (!current) return null;
          readAnew.add(again);
          reread();
          return null;
        }
      }
      return { state: "ready", texts: new Map(notes.notes.map(({ at, text }) => [at, text])) };
    };
    read().then(
      (words) => {
        if (current && words !== null) setGot({ key, attempt, words });
      },
      () => {
        if (current) setGot({ key, attempt, words: { state: "failed" } });
      },
    );
    return () => {
      current = false;
    };
  }, [key, attempt, version, list.id, list.updatedAt]);
  const words = got !== null && got.key === key && got.attempt === attempt ? got.words : LOADING;
  const again = useCallback(() => setAttempt((n) => n + 1), []);
  return { words, again };
}

/**
 * The cards of a published list with words of its author, and the page they
 * open on (DESIGN «Показать мои мысли», 4). `shown` is the author's own
 * arrangement on the screen, the one place that has them; null anywhere else.
 */
export function useReadCards({
  list,
  shown,
  author,
  deps,
  onListChanged,
  onReport,
}: {
  list: PublishedList;
  shown: {
    tiers: readonly PublishedTier[];
    items: readonly PublishedItem[];
    rows: readonly (readonly number[])[];
    pool: readonly number[];
  } | null;
  author: WordsAuthor | null;
  deps: ReadDeps;
  onListChanged?: (() => void) | undefined;
  onReport?: ((title: string) => void) | undefined;
}): { reads: CardsToRead | undefined; page: ReactNode } {
  const { words, again } = useListWords(list, deps, onListChanged);
  const named = list.notes?.cards;
  const noted = useMemo(
    () => new Set(words.state === "ready" ? words.texts.keys() : (named ?? [])),
    [words, named],
  );
  const [openUid, setOpenUid] = useState<string | null>(null);
  const [viewing, setViewing] = useState<number | null>(null);
  const open = useCallback((item: number) => setOpenUid(String(item)), []);
  const has = shown !== null && noted.size > 0;
  const reads = useMemo(() => (has ? { cards: noted, open } : undefined), [has, noted, open]);
  const cards = useMemo(
    () =>
      shown === null || openUid === null
        ? []
        : openCards(
            shown.items,
            shown.tiers,
            shown.rows,
            shown.pool,
            shown.items.map((_, item) => ({
              uid: String(item),
              text: words.state === "ready" ? (words.texts.get(item) ?? "") : "",
            })),
          ).filter((card) => noted.has(card.item)),
    [shown, openUid, words, noted],
  );
  const at = cards.findIndex((card) => card.uid === openUid);
  const tileOf = (item: number) =>
    document.querySelector<HTMLElement>(`.list-page .tile[data-item="${item}"]`);
  // Hidden by its author before its words came: an ordinary card, which shows its picture.
  if (openUid !== null && at === -1) {
    setOpenUid(null);
    const item = Number(openUid);
    if (shown !== null && shown.items[item]?.imageUrl != null) setViewing(item);
  }
  const page = shown !== null && (
    <>
      {at !== -1 && (
        <ReadCardPage
          cards={cards}
          at={at}
          listName={list.title}
          state={words.state}
          author={author}
          onGo={setOpenUid}
          small={(item) => pictureOnTile(tileOf(item))}
          onView={setViewing}
          onAhead={(item) => askLarge(shown.items[item]?.imageUrl, pictureOnTile(tileOf(item)))}
          onReport={
            onReport === undefined ? undefined : (item) => onReport(shown.items[item]?.title ?? "")
          }
          onAgain={again}
          onClose={() => setOpenUid(null)}
        />
      )}
      {viewing !== null && (
        <PictureView
          cards={viewedCards(shown.items, shown.tiers, shown.rows, shown.pool)}
          start={viewing}
          tileOf={tileOf}
          over={at !== -1}
          onClose={() => setViewing(null)}
        />
      )}
    </>
  );
  return { reads, page };
}

import { useCallback, useEffect, useState } from "react";
import type { PublishedList } from "../../api/types";
import { loadStarterList } from "../../lib/api";
import { localStorageStore, type KeyValueStore } from "../../lib/storage";
import { wordsLocale } from "../../lib/translated";
import { currentLocale } from "../../strings";
import { copyWordsOf, keepCopyWords, readCopyWords, type CopyWords } from "./copyWords";
import type { Board } from "./model";

/** What to draw a copy's words as, by its uid: found when it was last opened. */
export function useKeptCopyWords(
  store: KeyValueStore = localStorageStore,
): (uid: string) => CopyWords | null {
  const locale = currentLocale();
  return useCallback((uid: string) => readCopyWords(store, uid, locale), [store, locale]);
}

/**
 * The same for the copy that is open: its list is asked for once, as nobody's
 * opening of it, and a list that is gone or out of reach leaves the copy as
 * it is, with nothing to wait for and nothing said.
 */
export function useCopyWords(
  board: Board | null,
  store: KeyValueStore = localStorageStore,
  load: (id: string) => Promise<PublishedList> = loadStarterList,
): (uid: string) => CopyWords | null {
  const locale = currentLocale();
  const wordsOf = useKeptCopyWords(store);
  const uid = board?.uid ?? null;
  const from =
    board === null || board.deletedAt !== null || board.publishedId !== null
      ? null
      : board.takenFrom;
  const [list, setList] = useState<PublishedList | null>(null);
  useEffect(() => {
    if (from === null) return;
    let current = true;
    const ask = () =>
      void load(from).then(
        (answer) => {
          if (current) setList(answer);
        },
        () => undefined,
      );
    ask();
    window.addEventListener("online", ask);
    return () => {
      current = false;
      window.removeEventListener("online", ask);
    };
  }, [from, load]);

  // Found for the board as it stands when its list comes; a card named since is the person's.
  const [, drawAgain] = useState(0);
  useEffect(() => {
    if (board === null || list === null || list.id !== from) return;
    keepCopyWords(store, board.uid, locale, copyWordsOf(board, list, wordsLocale(list)));
    drawAgain((times) => times + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uid, from, list, locale, store]);
  return wordsOf;
}

import { useEffect, useMemo, useRef } from "react";
import { errorOf } from "../../api/errors";
import type { PublishedList } from "../../api/types";
import { loadListAsWritten } from "../../lib/api";
import { localStorageStore, type KeyValueStore } from "../../lib/storage";
import { hasUnsent, linkFrom, noteUnsent, refreshLink } from "../ranking/link";
import type { VersionHere } from "../ranking/version";
import type { Board } from "./model";
import { arrangedOf, linkStampOf } from "./rankingLink";

/** After the last move: a run of moves is one request. */
export const LINK_PAUSE_MS = 10_000;

interface KeeperDeps {
  store?: KeyValueStore;
  load?: (listId: string) => Promise<PublishedList>;
  send?: typeof refreshLink;
}

/**
 * Keeps the link to one's ranking of a list saying what the board says
 * (Coordinator, 26.12.2026): its address stands in the bar, and a friend it
 * was copied to would see an older ranking. Only a link already made; nothing
 * is said to the person when it does not go, it goes with the next change or
 * the next opening. Only the version the link was made from, `at`, says
 * anything: another one of the same list leaves it as it is (27.12.2026).
 */
export function linkKeeper(
  listId: string,
  owner: string | null,
  at: VersionHere,
  sent: () => void,
  { store = localStorageStore, load = loadListAsWritten, send = refreshLink }: KeeperDeps = {},
) {
  let waiting: Board | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  // Read as the first change is made, so that leaving the page waits for nothing.
  let list: Promise<PublishedList> | null = null;
  const written = () => {
    const asked = (list ??= load(listId));
    asked.catch(() => {
      if (list === asked) list = null;
    });
    return asked;
  };
  const say = async (board: Board): Promise<void> => {
    const arranged = arrangedOf(board, await written());
    if (typeof arranged !== "string") await send({ ...arranged, from: at.version }, owner, store);
  };
  const flush = () => {
    clearTimeout(timer);
    const board = waiting;
    waiting = null;
    if (board === null) return;
    say(board)
      .catch((reason: unknown) => {
        // The author changed the list meanwhile: once more by the list as it is now.
        if (errorOf(reason).kind !== "sourceChanged") throw reason;
        list = null;
        return say(board);
      })
      .then(sent, () => undefined);
  };
  return {
    changed(board: Board) {
      if (linkFrom(store, listId, owner, at) === null) return;
      noteUnsent(store, listId, owner, at);
      written().catch(() => undefined);
      waiting = board;
      clearTimeout(timer);
      timer = setTimeout(flush, LINK_PAUSE_MS);
    },
    flush,
    unsent: () => hasUnsent(store, listId, owner, at),
  };
}

/**
 * `board` is one's version of `listId` while it is on the page, null while it
 * is not or nobody knows yet whose it is (`owner` undefined).
 */
export function useLinkUpkeep(
  listId: string | null,
  board: Board | null,
  owner: string | null | undefined,
  { version, copy }: VersionHere,
  sent: () => void,
): void {
  const here = listId !== null && board !== null && owner !== undefined;
  const keeper = useMemo(
    () => (here ? linkKeeper(listId, owner, { version, copy }, sent) : null),
    [here, listId, owner, version, copy, sent],
  );
  const stamp = useMemo(() => (here ? linkStampOf(board) : null), [here, board]);
  // What the page opened with is no change of the person's here.
  const seen = useRef<{ keeper: typeof keeper; stamp: string | null }>({
    keeper: null,
    stamp: null,
  });
  useEffect(() => {
    if (keeper === null || board === null) return;
    const opened = seen.current.keeper !== keeper;
    if (opened ? keeper.unsent() : seen.current.stamp !== stamp) keeper.changed(board);
    seen.current = { keeper, stamp };
  }, [keeper, stamp, board]);
  useEffect(() => {
    if (keeper === null) return;
    const leaving = () => {
      if (document.visibilityState === "hidden") keeper.flush();
    };
    document.addEventListener("visibilitychange", leaving);
    window.addEventListener("pagehide", keeper.flush);
    return () => {
      document.removeEventListener("visibilitychange", leaving);
      window.removeEventListener("pagehide", keeper.flush);
      keeper.flush();
    };
  }, [keeper]);
}

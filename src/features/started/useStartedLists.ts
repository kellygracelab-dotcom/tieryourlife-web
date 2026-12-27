import { useEffect, useSyncExternalStore } from "react";
import type { PublishedList } from "../../api/types";
import { loadStarterList } from "../../lib/api";
import type { KeyValueStore } from "../../lib/storage";
import type { BoardsRepository } from "../boards/repository";
import { useBoards } from "../boards/useBoards";
import { isOutOfSight } from "../community/hidden";
import { useHidden } from "../community/useHidden";
import { startedLists, startedVersion, subscribeStarted, type Started } from "./started";
import { askWhetherThere, subscribeTold, toldNow } from "./told";

/**
 * The begun lists Your lists shows, only ever read here: none with a copy among
 * one's own lists, none hidden on this device or its author, and none the
 * Community has no more, by its author or a moderator (Coordinator, 27.12.2026).
 * What was placed stays on this device either way, and comes back with the list.
 */
export function useStartedLists(
  store: KeyValueStore,
  repository: BoardsRepository,
  load: (id: string) => Promise<PublishedList> = loadStarterList,
): Started[] {
  const boards = useBoards(repository);
  const { hidden } = useHidden();
  // Drawn again when a begun list is discarded or put back, here or on another device.
  useSyncExternalStore(subscribeStarted, startedVersion, startedVersion);
  const known = useSyncExternalStore(subscribeTold, toldNow, toldNow);
  const left = new Set([
    ...boards.flatMap((board) =>
      board.takenFrom !== null && board.deletedAt === null ? [board.takenFrom] : [],
    ),
    ...hidden.lists.map(({ id }) => id),
    ...[...known].flatMap(([id, what]) =>
      what === "gone" || isOutOfSight(hidden, { id, ...what }) ? [id] : [],
    ),
  ]);
  // Read afresh on every drawing: a discard or its Undo changes the store and draws again.
  const started = startedLists(store, left);
  const ids = JSON.stringify(started.map(({ listId }) => listId));
  useEffect(() => {
    for (const id of JSON.parse(ids) as string[]) askWhetherThere(id, load);
  }, [ids, load]);
  return started;
}

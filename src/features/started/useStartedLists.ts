import { useSyncExternalStore } from "react";
import type { KeyValueStore } from "../../lib/storage";
import type { BoardsRepository } from "../boards/repository";
import { useBoards } from "../boards/useBoards";
import { useHidden } from "../community/useHidden";
import { goneLists } from "./goneLists";
import { startedLists, startedVersion, subscribeStarted, type Started } from "./started";

/**
 * The begun lists Your lists shows, only ever read here: none with a copy among
 * one's own lists, none hidden on this device, and none whose page said it is
 * gone. What was placed stays on this device either way.
 */
export function useStartedLists(store: KeyValueStore, repository: BoardsRepository): Started[] {
  const boards = useBoards(repository);
  const { hidden } = useHidden();
  // Drawn again when a begun list is discarded or put back, here or on another device.
  useSyncExternalStore(subscribeStarted, startedVersion, startedVersion);
  // Read afresh on every drawing: a discard or its Undo changes the store and draws again.
  return startedLists(
    store,
    new Set([
      ...boards.flatMap((board) =>
        board.takenFrom !== null && board.deletedAt === null ? [board.takenFrom] : [],
      ),
      ...hidden.lists.map(({ id }) => id),
      ...goneLists(store),
    ]),
  );
}

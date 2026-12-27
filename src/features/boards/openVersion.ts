import { isOwnList, type PublishedList } from "../../api/types";
import { startedOwner } from "../../lib/startedKeys";
import { type KeyValueStore, localStorageStore } from "../../lib/storage";
import { adoptUnsaved, unsavedBoardKey } from "../../lib/unsavedKeys";
import type { NextUid } from "./model";
import {
  dropUnsaved,
  keepUnsaved,
  loadUnsaved,
  onListNow,
  seenOf,
  type CopyStamp,
  type ListSeen,
} from "./unsavedVersion";
import { pickedUp, type Trial } from "./useCommunityTrial";

/**
 * The somebody else's list on the page now, whose visit it is, and one's own
 * version of it. A sign-in, and a newer version of the list arriving, draw the
 * page anew: the board on it goes on from here, its Undo too, and one a
 * browser would not keep as well.
 */
interface OpenList {
  listId: string;
  owner: string | null;
  version?: { trial: Trial; seen: ListSeen; copy: CopyStamp | null };
}

let open: OpenList | null = null;

/** The list's page came up; the function it gives back is for when it goes. */
export function listOpen(listId: string): () => void {
  // Drawn anew for whoever has just signed in, it is the same visit still.
  if (open?.listId !== listId) open = { listId, owner: startedOwner() };
  return () => {
    // The page of an account just changed goes too, and comes back at once.
    if (open?.listId === listId && open.owner === startedOwner()) open = null;
  };
}

/** The list on the page now, or null. */
export const openListId = (): string | null => open?.listId ?? null;

/** A test is a visit. */
export function forgetOpenListForTests(): void {
  open = null;
}

export interface FoundVersion {
  trial: Trial;
  copy: CopyStamp | null;
}

interface Deps {
  list: PublishedList;
  owner: string | null;
  now: number;
  nextUid: NextUid;
  store?: KeyValueStore;
}

/** One's own version of the list for the page to open on, or null when there is none. */
export function findVersion({
  list,
  owner,
  now,
  nextUid,
  store = localStorageStore,
}: Deps): FoundVersion | null {
  if (isOwnList(list, owner)) return null;
  const visit = open?.listId === list.id ? open : null;
  const signedIn = visit !== null && visit.owner === null && owner !== null;
  // The account's own version, when it has one, is the one shown; the guest's stays the guest's.
  const theirs = signedIn && store.read(unsavedBoardKey(list.id, owner)) !== null;
  if (signedIn) adoptUnsaved(store, list.id, owner);
  const here =
    visit !== null && !theirs && (signedIn || visit.owner === owner) ? visit.version : undefined;
  if (visit !== null) open = { listId: list.id, owner, ...(here && { version: here }) };

  const is = seenOf(list);
  if (here !== undefined && JSON.stringify(here.seen) === JSON.stringify(is)) return here;
  const kept =
    here === undefined
      ? loadUnsaved(store, list.id, owner)
      : here.trial.board && {
          board: here.trial.board,
          seen: here.seen,
          copy: here.copy,
          ...(here.trial.ownOff && { ownOff: true }),
          ...(here.trial.begun !== undefined && { begun: here.trial.begun }),
        };
  if (kept === null) return null;
  const trial = pickedUp(onListNow(kept, list, now, nextUid), kept.ownOff, kept.begun);
  return {
    trial: here === undefined ? trial : { ...trial, pickedUp: here.trial.pickedUp },
    copy: kept.copy,
  };
}

/** Every change of it: kept for the next visit, or dropped once there is nothing of one's own. */
export function keepVersion(
  list: PublishedList,
  owner: string | null,
  trial: Trial,
  copy: CopyStamp | null,
  store: KeyValueStore = localStorageStore,
): void {
  if (isOwnList(list, owner)) return;
  const seen = seenOf(list);
  if (open?.listId === list.id && open.owner === owner) {
    open = { listId: list.id, owner, version: { trial, seen, copy } };
  }
  if (trial.board === null) dropUnsaved(store, list.id, owner);
  else {
    const { board, ownOff, begun } = trial;
    const version = { board, seen, copy, ...(ownOff && { ownOff }), begun };
    keepUnsaved(store, list.id, owner, version, Date.now());
  }
}

import { createContext, useContext } from "react";
import type { MyList } from "../../api/lists";
import type { BeyondAccount } from "./model";
import type { PublishedEntry } from "./sync";

export type SyncStatus = "idle" | "syncing" | "stuck";

/**
 * A board the account said it will not keep, and why: too many tiers, too
 * many cards or too many in its trash, too big, or one board more than an
 * account holds. Trying again changes none of them, so the person is told
 * which board it is and what would let it go up.
 */
export interface SyncRefusal {
  uid: string;
  title: string;
  why: BeyondAccount | "tooLarge" | "tooManyBoards";
}

export interface BoardSyncControls {
  /** Whether there is an account to keep the boards in. */
  signedIn: boolean;
  backUp: boolean;
  setBackUp: (on: boolean) => Promise<void>;
  status: SyncStatus;
  /**
   * Whether a run of this visit has ended, whatever it brought. Before that a
   * board this browser does not hold may still be on its way from the account.
   */
  settled: boolean;
  lastSyncedAt: number | null;
  /** The boards the last finished run could not keep in the account for good reason. */
  refusals: readonly SyncRefusal[];
  syncNow: () => Promise<void>;
}

/** Pages rendered without the provider (tests, mostly) see nobody signed in. */
export const NOBODY: BoardSyncControls = {
  signedIn: false,
  backUp: true,
  setBackUp: () => Promise.resolve(),
  status: "idle",
  settled: true,
  lastSyncedAt: null,
  refusals: [],
  syncNow: () => Promise.resolve(),
};

export const BoardSyncContext = createContext<BoardSyncControls>(NOBODY);

/** How long a run's word on the account is trusted before Play or a tab coming back asks again. */
export const FRESH_FOR_MS = 60_000;

/** Whether the boards were last read from the account long enough ago to read them again. */
export const staleSince = (lastSyncedAt: number | null, now: number): boolean =>
  lastSyncedAt === null || now - lastSyncedAt >= FRESH_FOR_MS;

/**
 * A run now, unless one has just been made or is on its way: a tab left
 * open for hours reads the account before a game begins over a board the
 * phone has moved on since (Danylo's board, 29.11).
 */
export function freshen(sync: BoardSyncControls, now: number = Date.now()): void {
  if (!sync.signedIn || !sync.backUp || sync.status === "syncing") return;
  if (staleSince(sync.lastSyncedAt, now)) void sync.syncNow();
}

export const useBoardSync = (): BoardSyncControls => useContext(BoardSyncContext);

/** Thrown out of switching the back-up off when the account changed under it. */
export class AccountChanged extends Error {
  constructor() {
    super("the account changed");
    this.name = "AccountChanged";
  }
}

/**
 * One of `lists/mine`'s lists as the run reads it: the hold too, which only
 * the browser that published heard in the answer.
 */
export const publishedEntryOf = (list: MyList): PublishedEntry => ({
  id: list.id,
  ...(Array.isArray(list.previewImages)
    ? {
        art: {
          previewImages: list.previewImages,
          ...(list.collageUrl === undefined ? {} : { collageUrl: list.collageUrl }),
          ...(list.previewFocus === undefined ? {} : { previewFocus: list.previewFocus }),
        },
      }
    : {}),
  boardUid: typeof list.boardUid === "string" && list.boardUid !== "" ? list.boardUid : null,
  updatedAt: list.updatedAt,
  itemCount: list.itemCount,
  underReview: list.underReview === true,
  awaitingApproval: list.awaitingApproval === true,
  updateUnderReview: list.updateUnderReview === true,
  ...(list.updateRefused === undefined ? {} : { updateRefused: list.updateRefused }),
});

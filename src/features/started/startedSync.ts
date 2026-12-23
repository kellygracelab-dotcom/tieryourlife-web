import type { ApiError } from "../../api/errors";
import {
  isTombstone,
  type StartedContent,
  type StartedList,
  type StartedPage,
  type StartedRecord,
  type StartedRemoval,
} from "../../api/started";
import type { KeyValueStore } from "../../lib/storage";
import { otherPlayOf, playOf } from "../boards/repository";
import { keptWhole } from "../play/placedSound";
import {
  decodeGame,
  decodeOtherGame,
  encodeGame,
  encodeOtherGame,
  EXPIRES_AFTER,
  LIST_POOL,
  playKey,
} from "../play/savedGames";
import { fromSynced, toSynced } from "../play/syncedGames";
import { KEPT_PREFIX } from "../ranking/kept";
import { draftKey, type Draft } from "../tierboard/draft";
import {
  listGameBoardKey,
  startedGoneAt,
  startedGoneIdsOf,
  startedGoneKey,
  startedIdsOf,
} from "../../lib/startedKeys";

/**
 * The begun lists of a signed-in person, kept with the account so Continue is
 * the same on the phone and here (shared Continue, 18.11.2026). This browser's
 * drafts and games stay where they were, the source of everything shown; a run
 * of this engine takes what changed on the account into them, and sends up
 * what changed here. The later change wins; a version of this device's that
 * lost is said so, never dropped quietly.
 */

/** A list's game, as `uid` keeps it here. */
const gameKey = (listId: string, uid: string) => playKey(listGameBoardKey(listId, uid));
/** This device's copy is the account's: taken in or sent up from here, not taken away or put aside. */
const claimed = (known: Known | undefined): known is Known =>
  known !== undefined && !known.removed && !known.aside && known.pushed !== undefined;

/** What this device knows of the account's copies, per account. */
export const startedSyncKey = (uid: string) => `tyl:started-sync:${uid}`;

export interface StartedApi {
  load(since: number | null): Promise<StartedPage>;
  keep(
    listId: string,
    content: StartedContent,
    basedOn: number | null,
  ): Promise<{ updatedAt: number }>;
  forget(
    listId: string,
    reason: Exclude<StartedRemoval, "evicted">,
    basedOn: number | null,
    changedAt: number,
  ): Promise<{ updatedAt: number }>;
}

/** One list as the account last had it here. */
interface Known {
  /** The account's version this device last saw or wrote; null while the account has none of it. */
  updatedAt: number | null;
  /** The account has it as a tombstone. */
  removed?: true;
  /** What of this device's the account has, to tell a change here from none. */
  pushed?: string;
  /** Kept out of Continue here (saved to one's own, or done): taken neither in nor away. */
  aside?: true;
}

interface Memory {
  /** The highest version seen in a read: the next one asks only for what is newer. */
  since: number | null;
  lists: Record<string, Known>;
}

function readMemory(store: KeyValueStore, uid: string): Memory {
  try {
    const value: unknown = JSON.parse(store.read(startedSyncKey(uid)) ?? "null");
    if (typeof value === "object" && value !== null && "lists" in value) {
      const memory = value as Memory;
      return {
        since: typeof memory.since === "number" ? memory.since : null,
        lists: typeof memory.lists === "object" && memory.lists !== null ? memory.lists : {},
      };
    }
  } catch {
    // A memory that cannot be read is none: everything is read afresh.
  }
  return { since: null, lists: {} };
}

/** A begun list as this device has it. */
interface Local {
  content: StartedContent;
  /** Its content but for when, to tell a change from a save of the same. */
  print: string;
  /** In Continue here: a card placed, not all, not saved, not done. */
  shown: boolean;
  /** Why it is not, when it is not. */
  reason: Exclude<StartedRemoval, "evicted">;
}

const isCount = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

function parse(text: string | null): Partial<Draft> | null {
  if (text === null) return null;
  try {
    const value: unknown = JSON.parse(text);
    return typeof value === "object" && value !== null && !Array.isArray(value)
      ? (value as Partial<Draft>)
      : null;
  } catch {
    return null;
  }
}

const printOf = ({ changedAt: _changedAt, ...rest }: StartedContent): string =>
  JSON.stringify(rest);

/** This device's draft of a list, and the game over it, as the account would keep them. */
function localOf(
  store: KeyValueStore,
  uid: string,
  listId: string,
  saved: ReadonlySet<string>,
  now: number,
): Local | null {
  const draft = parse(store.read(draftKey(listId, uid)));
  if (draft === null || draft.listId !== listId || typeof draft.title !== "string") return null;
  const { rows, itemCount, updatedAt } = draft;
  if (!isCount(itemCount) || !isCount(updatedAt) || !Array.isArray(rows)) return null;
  if (!rows.every((row) => Array.isArray(row) && row.every(isCount))) return null;
  let play: StartedContent["play"] = null;
  let gameAt = 0;
  const text = store.read(gameKey(listId, uid));
  // One kept whole goes back whole, a kind of 23.12 too, which is played on the list's page all the same.
  const game = text === null ? null : (decodeOtherGame(text) ?? decodeGame(text));
  if (
    game !== null &&
    now - game.savedAt <= EXPIRES_AFTER &&
    (game.snapshot === null || game.snapshot === `${updatedAt}:${itemCount}`)
  ) {
    play = "other" in game ? game.other : toSynced(game.game, LIST_POOL, now);
    gameAt = game.savedAt;
  }
  const content: StartedContent = {
    changedAt: Math.max(isCount(draft.savedAt) ? draft.savedAt : 0, gameAt),
    listVersion: updatedAt,
    itemCount,
    tierCount: rows.length,
    title: draft.title,
    picture: typeof draft.picture === "string" ? draft.picture : null,
    pictures: Array.isArray(draft.pictures)
      ? draft.pictures.filter((url): url is string => typeof url === "string").slice(0, 3)
      : [],
    category: typeof draft.category === "string" ? draft.category : null,
    rows: rows.map((row) => [...row]),
    ...(Array.isArray(draft.labels) ? { labels: [...draft.labels] } : {}),
    ...(Array.isArray(draft.poolOrder) ? { poolOrder: [...draft.poolOrder] } : {}),
    play,
  };
  const placed = rows.reduce((sum, row) => sum + row.length, 0);
  const kept = store.read(`${KEPT_PREFIX}${listId}`) !== null;
  const reason = saved.has(listId) ? "saved" : kept || placed >= itemCount ? "done" : "discard";
  return {
    content,
    // A game kept whole never changes here (a list's page plays its own copy),
    // and a tab from before it was kept reads none: told apart by it, that tab
    // would send none.
    print: printOf(game !== null && "other" in game ? { ...content, play: null } : content),
    shown: placed > 0 && placed < itemCount && !saved.has(listId) && !kept,
    reason,
  };
}

/**
 * The text the account's game over a list is kept as here, whole when this
 * site cannot play it, and when it is of a kind of 23.12; null for none. Tiers to
 * place into are places in the list, never the pool: the account refuses
 * anything else.
 */
function gameTextOf(list: StartedList): string | null {
  const snapshot = `${list.listVersion}:${list.itemCount}`;
  const play = playOf(list.play);
  const whole = play !== null && keptWhole(play.kind) ? { ...list.play } : otherPlayOf(list.play);
  if (whole !== null) return encodeOtherGame(whole, list.changedAt, snapshot);
  if (play === null) return null;
  const isPlace = (tier: string) => String(Number(tier)) === tier && Number(tier) < list.tierCount;
  if (play.into?.every(isPlace) === false) return null;
  return encodeGame(fromSynced(play, LIST_POOL), list.changedAt, snapshot);
}

/** The account's begun list put here: the draft and the game, as the list's page reads them. */
function writeHere(store: KeyValueStore, uid: string, list: StartedList): void {
  const draft: Draft = {
    listId: list.listId,
    updatedAt: list.listVersion,
    itemCount: list.itemCount,
    title: list.title,
    picture: list.picture,
    ...(list.category === null ? {} : { category: list.category }),
    pictures: list.pictures,
    savedAt: list.changedAt,
    ...(list.poolOrder === undefined ? {} : { poolOrder: list.poolOrder }),
    rows: list.rows.map((row) => [...row]),
    ...(list.labels === undefined ? {} : { labels: list.labels }),
  };
  store.write(draftKey(list.listId, uid), JSON.stringify(draft));
  const game = gameTextOf(list);
  if (game === null) store.remove(gameKey(list.listId, uid));
  else store.write(gameKey(list.listId, uid), game);
}

function removeHere(store: KeyValueStore, uid: string, listId: string): void {
  store.remove(draftKey(listId, uid));
  store.remove(gameKey(listId, uid));
}

export interface StartedSyncReport {
  /** Lists whose version here gave way to another device's: "Updated from another device". */
  replaced: number;
  /** Something here changed: Continue draws again. */
  changed: boolean;
  /** The run stopped before the end: offline, signed out, or a server without the routes. */
  stopped: boolean;
}

/** The kind of a failed request, or null for anything that was not one. */
const failureOf = (reason: unknown): ApiError | null =>
  typeof reason === "object" && reason !== null && "error" in reason
    ? ((reason as { error: ApiError }).error ?? null)
    : null;

/** A refusal of this list only: what it holds will not do, and is not sent again until it changes. */
const refusedOnly = (error: ApiError | null) =>
  error !== null && (error.kind === "invalid" || error.kind === "tooLarge");

class Stop extends Error {}

export async function syncStarted({
  store,
  uid,
  api,
  saved,
  now = Date.now(),
  stillWanted = () => true,
  startedRecordOf,
}: {
  store: KeyValueStore;
  uid: string;
  api: StartedApi;
  /** Lists saved to one's own: out of Continue, and out of it everywhere. */
  saved: ReadonlySet<string>;
  now?: number;
  /** Asked before every write: false once the account changed or the page closed. */
  stillWanted?: () => boolean;
  /** Reads the record a 409 carries. */
  startedRecordOf: (value: unknown) => StartedRecord | null;
}): Promise<StartedSyncReport> {
  const memory = readMemory(store, uid);
  const report: StartedSyncReport = { replaced: 0, changed: false, stopped: false };
  const remember = () => {
    if (!stillWanted()) throw new Stop();
    store.write(startedSyncKey(uid), JSON.stringify(memory));
  };
  /** When the list left Continue here, while the account has not heard it (audit WB15: W10). */
  const goneAt = (listId: string) => startedGoneAt(store, listId, uid);
  /** The account heard it, or the list is back in Continue: when it left is no longer kept. */
  const settled = (listId: string) => {
    if (goneAt(listId) === null) return;
    if (!stillWanted()) throw new Stop();
    store.remove(startedGoneKey(listId, uid));
  };

  /** The account's record taken in here; `forced` when this device's version lost a write. */
  const takeIn = (record: StartedRecord, forced: boolean) => {
    if (!stillWanted()) throw new Stop();
    const { listId } = record;
    const here = localOf(store, uid, listId, saved, now);
    const known = memory.lists[listId];
    if (!forced) {
      if (known !== undefined && known.updatedAt === record.updatedAt) return;
      const dirty =
        here !== null &&
        here.shown &&
        (known === undefined || known.removed === true || known.pushed !== here.print);
      // Changed here later than there: this one goes up next, over that version.
      if (dirty && here.content.changedAt > record.changedAt) {
        memory.lists[listId] = { ...known, updatedAt: record.updatedAt };
        return;
      }
      // Out of Continue here later than that change there: the removal goes up next, over it (audit WB15: W10).
      const left = goneAt(listId);
      if (
        left !== null &&
        claimed(known) &&
        here?.shown !== true &&
        !isTombstone(record) &&
        left >= record.changedAt
      ) {
        memory.lists[listId] = { ...known, updatedAt: record.updatedAt };
        return;
      }
    }
    // Out of Continue here earlier than that change there: the later change is kept, and said so.
    const undone = goneAt(listId) !== null && claimed(known) && here?.shown !== true;
    settled(listId);
    if (isTombstone(record)) {
      if (here !== null && here.shown) {
        removeHere(store, uid, listId);
        report.changed = true;
        // Continued here, taken away there meanwhile: said, as any version of this device's that lost.
        if (forced) report.replaced++;
      }
      memory.lists[listId] = { updatedAt: record.updatedAt, removed: true };
      return;
    }
    // Saved to one's own or done here: Continue has nothing to show of it here, nor to take away there.
    if (here !== null && !here.shown && here.reason !== "discard") {
      memory.lists[listId] = { updatedAt: record.updatedAt, aside: true };
      return;
    }
    writeHere(store, uid, record);
    report.changed = true;
    const after = localOf(store, uid, listId, saved, now);
    // A version of this device's gave way: a write of its that lost, or one shown here that changed there.
    if (forced || undone || (here !== null && here.shown && here.print !== after?.print)) {
      report.replaced++;
    }
    memory.lists[listId] = { updatedAt: record.updatedAt, pushed: after?.print ?? "" };
  };

  /** A write that lost: the account's version comes here, or the run stops for anything else. */
  const lost = (reason: unknown, listId: string, print: string | null) => {
    const error = failureOf(reason);
    if (error?.kind === "conflict") {
      const record = startedRecordOf(error.started);
      if (record !== null && record.listId === listId) {
        takeIn(record, true);
        return;
      }
    }
    if (refusedOnly(error) && print !== null) {
      memory.lists[listId] = { updatedAt: memory.lists[listId]?.updatedAt ?? null, pushed: print };
      return;
    }
    throw new Stop();
  };

  try {
    // A list that left Continue here since the last run keeps when, the first time a run sees it:
    // a read after an offline removal compares it with the account's changes (audit WB15: W10).
    for (const [listId, known] of Object.entries(memory.lists)) {
      if (!claimed(known) || goneAt(listId) !== null) continue;
      const here = localOf(store, uid, listId, saved, now);
      if (here?.shown === true) continue;
      if (!stillWanted()) throw new Stop();
      const at = here !== null && here.print !== known.pushed ? here.content.changedAt : now;
      store.write(startedGoneKey(listId, uid), String(at));
    }

    const page = await api.load(memory.since);
    for (const record of [...page.started, ...page.removed].sort(
      (a, b) => a.updatedAt - b.updatedAt,
    )) {
      takeIn(record, false);
      memory.since = Math.max(memory.since ?? 0, record.updatedAt);
    }
    remember();

    // This account's begun lists only: another person's on this browser are never sent up as its (audit WB03).
    const ids = new Set([
      ...startedIdsOf(store, uid),
      ...Object.keys(memory.lists),
      ...startedGoneIdsOf(store, uid),
    ]);
    for (const listId of ids) {
      const here = localOf(store, uid, listId, saved, now);
      const known = memory.lists[listId];
      if (here !== null && here.shown) {
        // Back in Continue here (Undo, or begun again): its removal is not to go up.
        settled(listId);
        if (known !== undefined && !known.removed && !known.aside && known.pushed === here.print) {
          continue;
        }
        try {
          const answer = await api.keep(listId, here.content, known?.updatedAt ?? null);
          memory.lists[listId] = { updatedAt: answer.updatedAt, pushed: here.print };
        } catch (reason) {
          lost(reason, listId, here.print);
        }
        remember();
        continue;
      }
      // Gone from Continue here, there still: it goes there too, saying why and when.
      if (!claimed(known)) {
        settled(listId);
        continue;
      }
      const reason = here?.reason ?? "discard";
      try {
        const answer = await api.forget(listId, reason, known.updatedAt, goneAt(listId) ?? now);
        memory.lists[listId] = { updatedAt: answer.updatedAt, removed: true };
      } catch (failure) {
        lost(failure, listId, null);
      }
      remember();
      settled(listId);
    }
  } catch (reason) {
    if (!(reason instanceof Stop) && failureOf(reason) === null) throw reason;
    report.stopped = true;
    if (stillWanted()) store.write(startedSyncKey(uid), JSON.stringify(memory));
  }
  return report;
}

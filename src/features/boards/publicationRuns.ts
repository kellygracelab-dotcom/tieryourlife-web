import { useSyncExternalStore } from "react";
import type { AddedCard } from "../../api/community";
import type { ApiError } from "../../api/errors";
import { errorOf } from "../../api/errors";
import type { PublishRequest } from "../../api/lists";
import type { PublishedList } from "../../api/types";
import { type KeyValueStore, localStorageStore } from "../../lib/storage";
import { beginWork } from "../../lib/work";

/**
 * Publish and Update run in the background (Designer's decision, Danylo's yes
 * of 26.11, publish-update-speed BRIEF): the press answers at once, the list
 * stays open, and the person may leave it. So where a send stands is kept
 * here, for the board and the account, not by the page that pressed it: the
 * page met again, Your lists, and the header all read the same run, and a
 * send outlives the page it began on.
 */

export type PublishBusy = "idle" | "publishing" | "updating" | "unpublishing";

/** A refusal, by the press it answers: each is said beside its own button. */
export interface PublishFailure {
  error: ApiError;
  on: "publish" | "update" | "takeDown";
  /** Refused as one's ranking (K3): said in a ranking's words, naming a card of one's own. */
  ranking?: readonly AddedCard[];
}

/**
 * Why an Update wrote nothing and the person is shown the list to compare
 * (CONTRACT, An Update's outcome): it was edited from an older version
 * (`conflict`), or the board could not say which (`baseUnknown`).
 */
export type CompareKind = "conflict" | "baseUnknown";

/** The comparison window's matter: the list as it is now, and why it is shown. */
export interface Compare {
  kind: CompareKind;
  /** The list as its author reads it now, a version waiting for staff included. */
  published: PublishedList;
  /** Replace met the list changed once more: the window says so. */
  again: boolean;
}

/**
 * What the button says for a moment after an Update (Designer, 14.12):
 * Updated, then Up to date; Up to date at once when the list already showed
 * the board and nothing was written.
 */
export type RunDone = "updated" | "upToDate";

export interface Run {
  busy: PublishBusy;
  /** Tried three times without a connection: waiting for one to try again. */
  waiting: boolean;
  /** When the send began, for the hint a long one gets (ms). */
  since: number;
  failure: PublishFailure | null;
  /** The backend said the copy goes out only as one's ranking of this list (409 RANK_INSTEAD). */
  rankInstead: string | null;
  /** Said on the button for a moment after an Update; null otherwise. */
  done: RunDone | null;
  /**
   * An Update met a published list that says something else, and the person
   * has not sent over it yet: the button's dot says so, in the comparison
   * window's title, until an Update goes through. Its look and words are
   * kept on the disk too (`elsewhereOf`), never a choice.
   */
  changedElsewhere: CompareKind | null;
  /** The comparison window, open on what the last Update met; null when closed. */
  compare: Compare | null;
}

const IDLE: Run = {
  busy: "idle",
  waiting: false,
  since: 0,
  failure: null,
  rankInstead: null,
  done: null,
  changedElsewhere: null,
  compare: null,
};

/** How long Updated, and then Up to date, stay on the button (Designer, 14.12: about 2 s). */
export const DONE_MS = 2000;

const runs = new Map<string, Run>();

/**
 * The last press of Update of each run, kept until it is answered for good,
 * so Try again with nothing edited since sends the same body and key
 * (CONTRACT, An Update's outcome): a list that took it says so again.
 */
export const presses = new Map<
  string,
  { listId: string; editedAt: number; over: number | undefined; body: PublishRequest }
>();

/** The boards asked about their list's version on this visit: once each (the quiet probe). */
export const probed = new Set<string>();
/**
 * The quiet probe on this visit: `off` once a server answered one without an
 * outcome, an older Proxy that takes no base and may have written it, so no
 * other board is asked again.
 */
export const probing = { off: false };
/** How many sends each board started on this visit: a probe answered after one keeps nothing. */
export const sendsStarted = new Map<string, number>();
const controllers = new Map<string, AbortController>();
/** Runs under way, their waits between tries too: a tab does not load a newer release over them. */
const work = new Map<string, () => void>();
const workOver = (key: string): void => {
  work.get(key)?.();
  work.delete(key);
};
/** The word on each run's button, to be taken off; that of an earlier Update never cuts a newer one short. */
const words = new Map<string, ReturnType<typeof setTimeout>>();
/** The request of each run that is with the server right now. */
const sent = new Map<string, Promise<unknown>>();
const listeners = new Set<() => void>();

const told = () => {
  for (const listener of listeners) listener();
};

export const runOf = (key: string): Run => runs.get(key) ?? IDLE;

/**
 * Where the yellow dot of a list changed somewhere else is kept across
 * reloads, by the board and the account (QA 14.12, H6): its look and its
 * words only. Nothing in it lets an Update through: the next one asks the
 * server again. It holds for the list and the version the board stood on
 * when the server said so; an Update or Up to date, a takedown, or the
 * board's version moving on (another tab or device sent it) ends it.
 */
export const ELSEWHERE_KEY = "tyl:changedElsewhere";

interface Elsewhere {
  kind: CompareKind;
  listId: string;
  revision: number | null;
}

function elsewhereKept(store: KeyValueStore): Record<string, Elsewhere> {
  try {
    const parsed: unknown = JSON.parse(store.read(ELSEWHERE_KEY) ?? "{}");
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    return Object.fromEntries(
      Object.entries(parsed as Record<string, unknown>).filter(
        (entry): entry is [string, Elsewhere] => {
          const mark = entry[1] as Partial<Elsewhere> | null;
          return (
            mark !== null &&
            typeof mark === "object" &&
            (mark.kind === "conflict" || mark.kind === "baseUnknown") &&
            typeof mark.listId === "string" &&
            (mark.revision === null || Number.isSafeInteger(mark.revision))
          );
        },
      ),
    );
  } catch {
    return {};
  }
}

/** The server said the list of the run `key` changed somewhere else: kept for the next visit. */
export function markElsewhere(
  key: string,
  mark: Elsewhere,
  store: KeyValueStore = localStorageStore,
): void {
  store.write(ELSEWHERE_KEY, JSON.stringify({ ...elsewhereKept(store), [key]: mark }));
}

function forgetElsewhere(key: string, store: KeyValueStore = localStorageStore): void {
  const { [key]: was, ...rest } = elsewhereKept(store);
  if (was === undefined) return;
  if (Object.keys(rest).length === 0) store.remove(ELSEWHERE_KEY);
  else store.write(ELSEWHERE_KEY, JSON.stringify(rest));
}

/**
 * What an earlier visit was told of the list of the run `key`, for the board
 * out as `listId` and standing on `revision` now; null when nothing, or
 * when it was told of another list or version.
 */
export function elsewhereOf(
  key: string,
  listId: string | null,
  revision: number | null,
  store: KeyValueStore = localStorageStore,
): CompareKind | null {
  if (listId === null) return null;
  const mark = elsewhereKept(store)[key];
  return mark !== undefined && mark.listId === listId && mark.revision === revision
    ? mark.kind
    : null;
}

/** Changes the run of `key`; one with nothing left to say is forgotten. */
export function changeRun(key: string, part: Partial<Run>): void {
  if (part.changedElsewhere === null) forgetElsewhere(key);
  const next = { ...runOf(key), ...part };
  if (next.busy === "idle") next.waiting = false;
  if (
    next.busy === "idle" &&
    next.failure === null &&
    next.rankInstead === null &&
    next.done === null &&
    next.changedElsewhere === null &&
    next.compare === null
  ) {
    runs.delete(key);
  } else runs.set(key, next);
  told();
}

/** A send begins: its signal goes when the person takes the list down meanwhile. */
export function beginRun(key: string, busy: PublishBusy, now = Date.now()): AbortSignal {
  controllers.get(key)?.abort();
  const controller = new AbortController();
  controllers.set(key, controller);
  if (!work.has(key)) work.set(key, beginWork());
  changeRun(key, {
    busy,
    waiting: false,
    since: now,
    failure: null,
    rankInstead: null,
    done: null,
  });
  return controller.signal;
}

/**
 * The button says how an Update ended, for a moment each (Designer, 14.12):
 * Updated, then Up to date, then what the board is; Up to date alone when
 * nothing needed sending. A newer press or word in between is left alone.
 */
export function sayDone(key: string, done: RunDone): void {
  changeRun(key, { done, changedElsewhere: null });
  const wait = (step: () => void) => {
    clearTimeout(words.get(key));
    words.set(key, setTimeout(step, DONE_MS));
  };
  const then = (from: RunDone, next: RunDone | null) => () => {
    const run = runOf(key);
    if (run.done !== from || run.busy !== "idle") return;
    changeRun(key, { done: next });
    if (next !== null) wait(then(next, null));
  };
  wait(done === "updated" ? then("updated", "upToDate") : then("upToDate", null));
}

/** Every run of a board, whatever account it is kept for: its key's start. */
export const runsOfBoard = (board: string): string[] =>
  [...runs.keys()].filter((key) => key.startsWith(`${board}:`));

/** The send of `key` is over, however it ended. */
export function endRun(key: string, signal: AbortSignal | null): void {
  if (signal !== null && controllers.get(key)?.signal !== signal) return;
  controllers.delete(key);
  workOver(key);
  changeRun(key, { busy: "idle" });
}

/** A run's request, kept while the server has it, so a takedown can let it finish first. */
export function onItsWay<T>(key: string, call: Promise<T>): Promise<T> {
  const settled = call.then(
    () => undefined,
    () => undefined,
  );
  sent.set(key, settled);
  void settled.then(() => {
    if (sent.get(key) === settled) sent.delete(key);
  });
  return call;
}

/**
 * Take it down while an Update is on its way (BRIEF, 6): the Update stops
 * trying and its answer is not kept. Resolves once a request it already sent
 * is over, so that the takedown reaches the server after it, never before.
 */
export async function cancelRun(key: string): Promise<void> {
  const controller = controllers.get(key);
  if (controller !== undefined) {
    controllers.delete(key);
    workOver(key);
    controller.abort();
  }
  await sent.get(key);
}

export function subscribeRuns(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useRun(key: string): Run {
  return useSyncExternalStore(
    subscribeRuns,
    () => runOf(key),
    () => IDLE,
  );
}

/** Every run, for a page of many boards (Your lists): a new map whenever one changes. */
let everyRun: ReadonlyMap<string, Run> = new Map();
subscribeRuns(() => {
  everyRun = new Map(runs);
});
export function useRuns(): ReadonlyMap<string, Run> {
  return useSyncExternalStore(
    subscribeRuns,
    () => everyRun,
    () => everyRun,
  );
}

/** Whether a board is on its way out now, for Your lists' label (BRIEF, 2). */
export function useSending(board: string): "publishing" | "updating" | null {
  const every = useRuns();
  for (const [key, run] of every) {
    if (!key.startsWith(`${board}:`)) continue;
    if (run.busy === "publishing" || run.busy === "updating") return run.busy;
  }
  return null;
}

/**
 * Every send of a board over, for a delete that has to know what a send
 * brought (audit WB07): a first publish answered after the delete would leave
 * its list public with no board behind it. True once none is on its way;
 * false at once while one waits for a connection, since nothing could be
 * taken down then either.
 */
export function sendsOver(board: string): Promise<boolean> {
  return new Promise((resolve) => {
    let stop: (() => unknown) | null = null;
    const check = () => {
      let busy = false;
      for (const [key, run] of runs) {
        if (!key.startsWith(`${board}:`) || run.busy === "idle") continue;
        if (run.waiting) return finish(false);
        busy = true;
      }
      if (!busy) finish(true);
    };
    const finish = (over: boolean) => {
      stop?.();
      stop = () => undefined;
      resolve(over);
    };
    check();
    stop ??= subscribeRuns(check);
  });
}

/** The key a board's run is kept under, for the account that sends it. */
export const runKey = (board: string, account: string | null | undefined): string =>
  `${board}:${account ?? ""}`;

export function resetRunsForTests(): void {
  for (const controller of controllers.values()) controller.abort();
  controllers.clear();
  for (const key of [...work.keys()]) workOver(key);
  for (const word of words.values()) clearTimeout(word);
  words.clear();
  sent.clear();
  runs.clear();
  presses.clear();
  probed.clear();
  probing.off = false;
  sendsStarted.clear();
  told();
}

/** Tries after a lost connection, before the button waits for one (BRIEF, 4). */
export const RETRY_DELAYS_MS: readonly number[] = [2_000, 5_000, 10_000];
/** While waiting, a try now and then even without word that the connection is back. */
export const WAITING_TRY_MS = 30_000;

/** A failure the network made, worth the same request again: never a refusal. */
export function passing(reason: unknown): boolean {
  const error = errorOf(reason);
  return (
    error.kind === "offline" ||
    error.kind === "unavailable" ||
    (error.kind === "unknown" && error.status >= 500)
  );
}

export interface RetryDeps {
  /** Waits `ms`, or less if the signal goes. */
  pause: (ms: number, signal: AbortSignal) => Promise<void>;
  /** Waits for the connection to come back, or for a while, or for the signal. */
  online: (signal: AbortSignal) => Promise<void>;
}

const pause: RetryDeps["pause"] = (ms, signal) =>
  new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true },
    );
  });

const online: RetryDeps["online"] = (signal) =>
  new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      window.removeEventListener("online", done);
      resolve();
    };
    const timer = setTimeout(done, WAITING_TRY_MS);
    window.addEventListener("online", done);
    signal.addEventListener("abort", done, { once: true });
  });

export const retryDeps: RetryDeps = { pause, online };

/**
 * The call until it is answered: a lost connection or a server that is down
 * is tried again three times, then each time the connection may be back,
 * the run saying it waits (BRIEF, 4). A refusal, or the signal, ends it.
 */
export async function retrying<T>(
  call: () => Promise<T>,
  signal: AbortSignal,
  waiting: (now: boolean) => void,
  deps: RetryDeps = retryDeps,
): Promise<T> {
  let tries = 0;
  for (;;) {
    try {
      const answer = await call();
      waiting(false);
      return answer;
    } catch (reason: unknown) {
      if (signal.aborted || !passing(reason)) {
        waiting(false);
        throw reason;
      }
      const delay = RETRY_DELAYS_MS[tries];
      if (delay !== undefined) {
        tries += 1;
        await deps.pause(delay, signal);
      } else {
        waiting(true);
        await deps.online(signal);
      }
      if (signal.aborted) throw reason;
    }
  }
}

import { useSyncExternalStore } from "react";
import type { AccountAction } from "../../api/client";
import { errorOf } from "../../api/errors";
import {
  notesChoiceOf,
  type NotesChange,
  type NotesChoice,
  type OwnListNotes,
} from "../../api/listNotes";
import { sessionStorageStore, type KeyValueStore } from "../../lib/storage";
import {
  afterChoice,
  afterSend,
  answeredSince,
  answeredUnder,
  NOT_ANSWERED,
  type Answered,
  type Landed,
} from "./thoughts";

/**
 * What the server last said of the words an account shows on a list of its
 * own, for the visit: the board's page, its windows and a send all read the
 * same. The words are never written to this device from here. Changes of the
 * choice go one after another, each over the version the one before it made.
 */

export interface ThoughtsDeps {
  load: (listId: string, action?: AccountAction) => Promise<OwnListNotes>;
  change: (listId: string, change: NotesChange, action?: AccountAction) => Promise<NotesChoice>;
}

/** The whole list's switch among the things being changed; a card is there by its uid. */
export const SWITCH = "";

/** Why the last press on a card or the switch did nothing. */
export type ThoughtsTrouble =
  /** Hiding or turning off did not go through: others may still see it. */
  | "stillSeen"
  /** Showing did not go through: nothing changed. */
  | "notSaved"
  /** Another device chose meanwhile: what is shown now is how it stands. */
  | "changed";

export interface KeptThoughts {
  /** Undefined until the server says. */
  own: OwnListNotes | undefined;
  /** What the person answered before an Update that has not gone through yet. */
  answered: Answered;
  /** The version they were last turned off at: words sent before it are out no more, whatever came after. */
  offAt: number;
  /** The cards, or the switch, whose change is on its way. */
  doing: ReadonlySet<string>;
  trouble: ReadonlyMap<string, ThoughtsTrouble>;
}

const NOTHING: KeptThoughts = {
  own: undefined,
  answered: NOT_ANSWERED,
  offAt: 0,
  doing: new Set(),
  trouble: new Map(),
};

const kept = new Map<string, KeptThoughts>();
const listeners = new Set<() => void>();
const queues = new Map<string, Promise<unknown>>();
const loads = new Map<string, Promise<OwnListNotes | null>>();

/** The account and its list. */
export const thoughtsKey = (uid: string, listId: string): string => `${uid}:${listId}`;

export const thoughtsOf = (key: string | null): KeptThoughts =>
  (key === null ? undefined : kept.get(key)) ?? NOTHING;

function put(key: string, part: Partial<KeptThoughts>): void {
  kept.set(key, { ...thoughtsOf(key), ...part });
  for (const listener of listeners) listener();
}

/** How it stands now, by the server's word; an answer given before it was so does not outlive it. */
const standing = (key: string, own: OwnListNotes): Partial<KeptThoughts> => {
  const { answered, offAt } = thoughtsOf(key);
  return {
    own,
    answered: answeredUnder(answered, own),
    offAt: own.show === true ? offAt : own.version,
  };
};

/** Nothing is known of the list any more: it was taken down, or is gone. */
export function forgetThoughts(key: string): void {
  if (!kept.delete(key)) return;
  for (const listener of listeners) listener();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export function useKeptThoughts(key: string | null): KeptThoughts {
  return useSyncExternalStore(
    subscribe,
    () => thoughtsOf(key),
    () => NOTHING,
  );
}

/**
 * Reads them from the server; null when it did not answer, and what was known
 * stays. A change made while the answer was on its way is the newer word.
 */
export function readThoughts(
  key: string,
  listId: string,
  deps: ThoughtsDeps,
  action: AccountAction,
): Promise<OwnListNotes | null> {
  const going = loads.get(key);
  if (going !== undefined) return going;
  const load = deps
    .load(listId, action)
    .then(
      (own) => {
        if (!action.isCurrent()) return null;
        const known = thoughtsOf(key).own;
        if (known !== undefined && known.version > own.version) return known;
        put(key, standing(key, own));
        return own;
      },
      () => null,
    )
    .finally(() => loads.delete(key));
  loads.set(key, load);
  return load;
}

/** How a change of the choice ended. */
export type Changed = "done" | "changed" | "failed";

const without = <T>(all: ReadonlySet<T>, one: T): ReadonlySet<T> =>
  new Set([...all].filter((other) => other !== one));

/**
 * Changes who sees them, for the whole list or one card (`what`). Nothing is
 * shown as done before the server says so; refused for another device's
 * choice, that choice is taken as it came and the press is not repeated.
 */
export function changeThoughts(
  key: string,
  listId: string,
  what: string,
  /** The change over the version known when its turn comes. */
  change: (version: number) => NotesChange,
  deps: ThoughtsDeps,
  action: AccountAction,
): Promise<Changed> {
  const troubled = (trouble: ThoughtsTrouble | null) => {
    const next = new Map(thoughtsOf(key).trouble);
    if (trouble === null) next.delete(what);
    else next.set(what, trouble);
    return next;
  };
  put(key, { doing: new Set(thoughtsOf(key).doing).add(what), trouble: troubled(null) });
  const run = async (): Promise<Changed> => {
    const body = change(thoughtsOf(key).own?.version ?? 0);
    const take = (choice: NotesChoice) => {
      const own = thoughtsOf(key).own ?? {
        version: 0,
        show: null,
        hidden: [],
        notes: [],
        waiting: null,
      };
      return choice.version < own.version ? own : afterChoice(own, choice);
    };
    const over = (part: Partial<KeptThoughts>) =>
      put(key, { ...part, doing: without(thoughtsOf(key).doing, what) });
    try {
      const choice = await deps.change(listId, body, action);
      if (!action.isCurrent()) {
        over({});
        return "failed";
      }
      over(standing(key, take(choice)));
      return "done";
    } catch (reason: unknown) {
      const error = errorOf(reason);
      const choice = error.kind === "notesChanged" ? notesChoiceOf(error.choice) : null;
      if (choice !== null && action.isCurrent()) {
        over({ ...standing(key, take(choice)), trouble: troubled("changed") });
        // The words themselves may be others too: read anew, quietly.
        void readThoughts(key, listId, deps, action);
        return "changed";
      }
      const shows = "version" in body;
      over({ trouble: troubled(shows ? "notSaved" : "stillSeen") });
      return "failed";
    }
  };
  const turn = (queues.get(key) ?? Promise.resolve()).then(run, run);
  queues.set(key, turn);
  return turn;
}

/** What was said of a press that failed is read and gone with its place. */
export function settleTrouble(key: string, what: string): void {
  const { trouble } = thoughtsOf(key);
  if (!trouble.has(what)) return;
  put(key, { trouble: new Map([...trouble].filter(([one]) => one !== what)) });
}

/** Another device chose while a question from a card's page was open: said on that page, under who sees the words. */
export const sayChanged = (key: string, card: string): void =>
  put(key, { trouble: new Map(thoughtsOf(key).trouble).set(card, "changed") });

/** The person answered before an Update: asked once, whatever becomes of the send. */
export const answerThoughts = (key: string, answered: Answered): void => put(key, { answered });

/** A send that began with [before] is through: those answers are used up, one given since waits for the next. */
export const settleAnswers = (key: string, before: Answered): void =>
  put(key, { answered: answeredSince(thoughtsOf(key).answered, before) });

/** An Update or a publish went through: the server's answer says what came out. */
export function landThoughts(key: string, landed: Landed, before: Answered): void {
  const { own, offAt } = thoughtsOf(key);
  const version = (landed.said as { version?: unknown } | undefined)?.version;
  const gone = typeof version === "number" && version < offAt;
  const sent = gone && landed.sent !== undefined ? { ...landed.sent, cards: [] } : landed.sent;
  put(key, { own: afterSend(own ?? null, { ...landed, sent }) });
  settleAnswers(key, before);
}

const SWITCH_KEY = (board: string) => `tyl:show-thoughts:${board}`;

/**
 * The switch of a first publication, off until turned on. It lives with the
 * Publish window, and through a sign-in or a section proposed from it, which
 * take the window away and bring it back to publish by itself.
 */
export const firstSwitch = (board: string, store: KeyValueStore = sessionStorageStore): boolean =>
  store.read(SWITCH_KEY(board)) === "1";

export function setFirstSwitch(
  board: string,
  on: boolean,
  store: KeyValueStore = sessionStorageStore,
): void {
  if (on) store.write(SWITCH_KEY(board), "1");
  else store.remove(SWITCH_KEY(board));
}

/** Tests start with nothing known. */
export function resetThoughtsForTests(): void {
  kept.clear();
  queues.clear();
  loads.clear();
}

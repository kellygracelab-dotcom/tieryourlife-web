import { type KeyValueStore, localStorageStore } from "./storage";

/**
 * Whose a begun list of somebody else's is (audit WB03, W02, 03.12). A draft
 * and the game over it were kept under the list's id alone, so the next
 * person to sign in on the same browser saw them in Continue and their
 * account took them in as its own. They are kept per owner now, the way
 * boards are (owners.ts): an account's under its uid, nobody's (a guest's)
 * under the keys every draft had before owners.
 */

/** Who was shown last: "" for nobody. The same key owners.ts keeps. */
const OWNER_KEY = "tyl:owner";

/** Whose begun lists this browser shows now: the account, or null for nobody's. */
export function startedOwner(store: KeyValueStore = localStorageStore): string | null {
  const owner = store.read(OWNER_KEY);
  return owner === null || owner === "" ? null : owner;
}

/** Nobody's drafts keep the keys every draft had before owners. */
export const LEGACY_DRAFT_PREFIX = "tyl:draft:";

export const draftPrefixOf = (owner: string | null): string =>
  owner === null ? LEGACY_DRAFT_PREFIX : `tyl:draft@${owner}:`;

/** The board key a list's game is saved under (savedGames.playKey adds `play:`). */
export const listGameBoardKey = (listId: string, owner: string | null): string =>
  owner === null ? `list:${listId}` : `list@${owner}:${listId}`;

/**
 * Where it is noted that a list's draft was found placed for an older
 * version of it (Codex review 22.12, 1): Continue then offers Review changes.
 * Not under `tyl:draft`, so noting it starts no Continue sync.
 */
export const startedChangedKey = (listId: string, owner: string | null): string =>
  owner === null ? `tyl:started-changed:${listId}` : `tyl:started-changed@${owner}:${listId}`;

/** Every key of a list begun by `owner`: its draft, its game, and the note that its list changed. */
export const startedKeysOf = (listId: string, owner: string | null): [string, string, string] => [
  `${draftPrefixOf(owner)}${listId}`,
  `play:${listGameBoardKey(listId, owner)}`,
  startedChangedKey(listId, owner),
];

const keysWith = (store: KeyValueStore, prefix: string): string[] =>
  (store.keys?.() ?? []).filter((key) => key.startsWith(prefix));

/** The lists `owner` began on this browser, by id. */
export const startedIdsOf = (store: KeyValueStore, owner: string | null): string[] => {
  const prefix = draftPrefixOf(owner);
  return keysWith(store, prefix).map((key) => key.slice(prefix.length));
};

/**
 * A begun list moved from one owner to another: its draft, and its game when
 * there is one. Nothing is taken from one until the other has it, and the
 * other's own begun list of the same list is never written over.
 */
function moveStarted(
  store: KeyValueStore,
  listId: string,
  from: string | null,
  to: string | null,
): void {
  const source = startedKeysOf(listId, from);
  const target = startedKeysOf(listId, to);
  if (store.read(target[0]) !== null) return;
  for (let i = 0; i < source.length; i++) {
    const text = store.read(source[i]!);
    if (text === null) continue;
    if (store.write(target[i]!, text) === false) return;
  }
  for (const key of source) store.remove(key);
}

/** A guest's begun lists go with them into the account they became, or chose to move them into. */
export function moveStartedIn(store: KeyValueStore, owner: string): void {
  for (const listId of startedIdsOf(store, null)) moveStarted(store, listId, null, owner);
}

const STARTED_GONE_PREFIX = "tyl:started-gone@";

/**
 * When an account's begun list left Continue here (Discard, every card
 * placed, saved to one's own), kept until the account has heard it (audit
 * WB15: W10): offline, a change of another device's that came earlier would
 * otherwise bring it back, or keep it in Continue there.
 */
export const startedGoneKey = (listId: string, owner: string): string =>
  `${STARTED_GONE_PREFIX}${owner}:${listId}`;

/** The lists `owner` took out of Continue here that the account has not heard of yet, by id. */
export const startedGoneIdsOf = (store: KeyValueStore, owner: string): string[] => {
  const prefix = `${STARTED_GONE_PREFIX}${owner}:`;
  return keysWith(store, prefix).map((key) => key.slice(prefix.length));
};

/** When `owner` took the list out of Continue here, or null when the account has heard it. */
export function startedGoneAt(store: KeyValueStore, listId: string, owner: string): number | null {
  const at = Number(store.read(startedGoneKey(listId, owner)) ?? NaN);
  return Number.isSafeInteger(at) && at >= 0 ? at : null;
}

/** An account deleted: its begun lists and what its sync knew go from this browser too. */
export function forgetStartedOf(store: KeyValueStore, owner: string): void {
  for (const listId of startedIdsOf(store, owner)) {
    for (const key of startedKeysOf(listId, owner)) store.remove(key);
  }
  for (const listId of startedGoneIdsOf(store, owner)) {
    store.remove(startedGoneKey(listId, owner));
  }
  store.remove(`${STARTED_SYNC_PREFIX}${owner}`);
}

/** What each account's Continue sync knew, per account (startedSync.startedSyncKey). */
export const STARTED_SYNC_PREFIX = "tyl:started-sync:";

/** Set once every begun list from before owners has one. */
const SETTLED_KEY = "tyl:startedOwners";

/** The lists an account's Continue sync took in or sent up from here, and has not seen taken away. */
function claimedBy(store: KeyValueStore, account: string): Set<string> {
  try {
    const memory = JSON.parse(store.read(`${STARTED_SYNC_PREFIX}${account}`) ?? "null") as {
      lists?: Record<string, { removed?: boolean }>;
    } | null;
    return new Set(
      Object.entries(memory?.lists ?? {})
        .filter(([, known]) => known !== null && typeof known === "object" && !known.removed)
        .map(([listId]) => listId),
    );
  } catch {
    return new Set();
  }
}

/**
 * An account that lost a begun list here forgets it took it in: its next run
 * brings the account's copy down, instead of reading it as discarded here
 * and taking it out of Continue on every device.
 */
function dropClaim(store: KeyValueStore, account: string, listId: string): void {
  const key = `${STARTED_SYNC_PREFIX}${account}`;
  try {
    const memory = JSON.parse(store.read(key) ?? "null") as {
      lists?: Record<string, unknown>;
    } | null;
    if (memory?.lists === undefined || !(listId in memory.lists)) return;
    delete memory.lists[listId];
    store.write(key, JSON.stringify(memory));
  } catch {
    // A memory that does not parse is read as none anyway.
  }
}

/**
 * Gives each begun list from before owners its owner, once, when Firebase
 * first says who is here: the account whose Continue sync has it (the one
 * signed in, when several do). One no account claims is the signed-in
 * account's only when no other account was ever used on this browser; else
 * it stays nobody's, so it never becomes somebody else's on its own.
 */
export function settleStartedOwners(
  store: KeyValueStore,
  signedIn: string | null,
  /** Every account that has boards or records on this browser. */
  knownAccounts: readonly string[],
): void {
  if (store.read(SETTLED_KEY) !== null) return;
  const accounts = [
    ...new Set([
      ...keysWith(store, STARTED_SYNC_PREFIX).map((key) => key.slice(STARTED_SYNC_PREFIX.length)),
      ...knownAccounts,
    ]),
  ];
  const claims = new Map(accounts.map((account) => [account, claimedBy(store, account)]));
  const onlyAccount =
    signedIn !== null && accounts.every((account) => account === signedIn) ? signedIn : null;
  for (const listId of startedIdsOf(store, null)) {
    const claimants = accounts.filter((account) => claims.get(account)?.has(listId) === true);
    const to =
      claimants.length === 0
        ? onlyAccount
        : signedIn !== null && claimants.includes(signedIn)
          ? signedIn
          : (claimants[0] ?? null);
    if (to !== null) moveStarted(store, listId, null, to);
    for (const account of claimants) if (account !== to) dropClaim(store, account, listId);
  }
  store.write(SETTLED_KEY, "1");
}

import type { KeyValueStore } from "./storage";

/**
 * Where one's own version of somebody else's list waits until it is saved
 * (item 13 of the review of 23.12.2026): the board, and a game begun over it,
 * for this device, this account (a guest apart) and this list. These never go
 * to the account, so the keys keep clear of `tyl:draft`, `play:` and
 * `tyl:board`, which Continue's sync and the boards' read. The list's own page
 * shows them, and In progress in Your lists leads back to it (27.12.2026).
 */
const BOARD = "tyl:unsaved";
const GAME = "tyl:unsaved-game";

const keyOf = (kind: string, listId: string, owner: string | null): string =>
  owner === null ? `${kind}:${listId}` : `${kind}@${owner}:${listId}`;

export const unsavedBoardKey = (listId: string, owner: string | null): string =>
  keyOf(BOARD, listId, owner);
export const unsavedGameKey = (listId: string, owner: string | null): string =>
  keyOf(GAME, listId, owner);

/** Each person's lists kept here: the ones touched last. */
export const UNSAVED_LISTS = 50;
/** And no more characters than this in all, so they never crowd out the lists that are saved. */
export const UNSAVED_CHARS = 2_000_000;

interface Kept {
  keys: string[];
  owner: string | null;
  at: number;
  chars: number;
}

/** When a kept text was last touched: every one starts with it, so a big one is not parsed for it. */
const touchedAt = (text: string): number => Number(/^\{"at":(\d+)/.exec(text)?.[1] ?? 0);

/** The lists kept here, the ones touched longest ago first. */
function keptLists(store: KeyValueStore): Kept[] {
  const lists = new Map<string, Kept>();
  for (const key of store.keys?.() ?? []) {
    const parts = /^tyl:unsaved(?:-game)?(?:@([^:]+))?:(.+)$/.exec(key);
    if (parts === null) continue;
    const text = store.read(key) ?? "";
    const owner = parts[1] ?? null;
    const id = JSON.stringify([owner, parts[2]]);
    const list = lists.get(id) ?? { keys: [], owner, at: 0, chars: 0 };
    list.keys.push(key);
    list.at = Math.max(list.at, touchedAt(text));
    list.chars += text.length;
    lists.set(id, list);
  }
  return [...lists.values()].sort((a, b) => a.at - b.at);
}

/** The lists `owner` has a version of kept here, with when each was touched, the latest first. */
export function unsavedListsOf(
  store: KeyValueStore,
  owner: string | null,
): { listId: string; at: number }[] {
  const prefix = unsavedBoardKey("", owner);
  return (store.keys?.() ?? [])
    .filter((key) => key.startsWith(prefix))
    .map((key) => ({ listId: key.slice(prefix.length), at: touchedAt(store.read(key) ?? "") }))
    .sort((a, b) => b.at - a.at);
}

/** When the version kept here was last touched, or null when there is none. */
export function unsavedAt(
  store: KeyValueStore,
  listId: string,
  owner: string | null,
): number | null {
  const text = store.read(unsavedBoardKey(listId, owner));
  return text === null ? null : touchedAt(text);
}

const drop = (store: KeyValueStore, list: Kept) => list.keys.forEach((key) => store.remove(key));

/** Over the bounds, the lists touched longest ago go; never the one just written. */
function sweep(store: KeyValueStore, written: string): void {
  const lists = keptLists(store);
  const count = new Map<string | null, number>();
  let chars = 0;
  for (const { owner, chars: size } of lists) {
    count.set(owner, (count.get(owner) ?? 0) + 1);
    chars += size;
  }
  for (const list of lists) {
    if (list.keys.includes(written)) continue;
    const many = (count.get(list.owner) ?? 0) > UNSAVED_LISTS;
    if (!many && chars <= UNSAVED_CHARS) continue;
    drop(store, list);
    count.set(list.owner, (count.get(list.owner) ?? 0) - 1);
    chars -= list.chars;
  }
}

/** In a browser out of room the oldest give way until a write fits; when it never does, they stay as they were. */
export function giveWay(store: KeyValueStore, key: string, put: () => boolean): boolean {
  const gone: [string, string][] = [];
  for (const list of keptLists(store)) {
    if (list.keys.includes(key) || list.keys.some((one) => store.heldOnly?.(one))) continue;
    for (const one of list.keys) gone.push([one, store.read(one) ?? ""]);
    drop(store, list);
    if (put()) return true;
  }
  for (const [one, text] of gone) store.tryWrite?.(one, text);
  return false;
}

/**
 * Keeps one of them. A browser out of room gives up the oldest ones first; one
 * that keeps nothing at all holds this for the visit, and nobody is told: the
 * page goes on as it is.
 */
export function writeUnsaved(store: KeyValueStore, key: string, text: string): void {
  const isNew = store.read(key) === null;
  const put = () =>
    store.tryWrite === undefined ? store.write(key, text) !== false : store.tryWrite(key, text);
  if (!put()) giveWay(store, key, put);
  if (isNew) sweep(store, key);
}

/**
 * A guest signed in with the list open: their version of it, and the game over
 * it, are the account's from now on, and the guest's no longer. An account with
 * a version of its own keeps that one, and the guest's stays the guest's.
 */
export function adoptUnsaved(store: KeyValueStore, listId: string, owner: string): void {
  if (store.read(unsavedBoardKey(listId, owner)) !== null) return;
  for (const kind of [BOARD, GAME]) {
    const from = keyOf(kind, listId, null);
    const to = keyOf(kind, listId, owner);
    const text = store.read(from);
    if (text === null || store.read(to) !== null) continue;
    store.remove(from);
    writeUnsaved(store, to, text);
  }
}

/**
 * A guest became the account, or moved their lists into it: their versions go
 * along, as their boards do. The list on the page now (`but`) goes by itself,
 * with its Undo (openVersion.ts).
 */
export function moveUnsavedIn(store: KeyValueStore, owner: string, but: string | null): void {
  for (const { listId } of unsavedListsOf(store, null)) {
    if (listId !== but) adoptUnsaved(store, listId, owner);
  }
}

/** An account deleted: what it kept unsaved goes from this browser too. */
export function forgetUnsavedOf(store: KeyValueStore, owner: string): void {
  const mine = [`${BOARD}@${owner}:`, `${GAME}@${owner}:`];
  for (const key of store.keys?.() ?? []) {
    if (mine.some((prefix) => key.startsWith(prefix))) store.remove(key);
  }
}

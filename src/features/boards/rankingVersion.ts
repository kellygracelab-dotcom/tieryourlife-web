import type { KeyValueStore } from "../../lib/storage";
import { keptBy, readKept, writeKept } from "../ranking/kept";
import { draftVersion } from "../ranking/version";
import { copyOfList } from "./listCopies";
import type { BoardsRepository } from "./repository";
import { loadUnsaved } from "./unsavedVersion";

/** One's own link as its page has it. */
interface OwnLink {
  code: string;
  listId: string;
}

/**
 * Where Edit on one's own link leads: to the version the link was made from,
 * since what is changed anywhere else does not reach it, and what was changed
 * in the link itself was written over by the copy's next move. Null when that
 * version is no more, or cannot be told: an account then edits the link as it
 * stands, and a guest, whose link the server knows nobody by, is offered nothing.
 */
export function editAddress(
  { code, listId }: OwnLink,
  owner: string | null,
  store: KeyValueStore,
  boards: Pick<BoardsRepository, "all" | "get">,
): string | null {
  const kept = keptBy(readKept(store, listId), owner);
  // Another link of the list is the one kept here, or this is a ranking finished before links.
  if (kept !== null && (kept.code !== code || kept.link !== true)) return null;
  const copy = copyOfList(boards.all(), listId);
  if (kept?.from === undefined && copy !== null) return `/b/${encodeURIComponent(copy.uid)}`;
  if (kept === null) return null;
  const board = kept.from === undefined ? null : boards.get(kept.from);
  if (board !== null)
    return board.deletedAt === null ? `/b/${encodeURIComponent(board.uid)}` : null;
  const draft = loadUnsaved(store, listId, owner);
  return draft !== null && draftVersion(draft.begun) === (kept.from ?? draftVersion())
    ? `/l/${encodeURIComponent(listId)}`
    : null;
}

/**
 * The link was made on another device, and its copy is opened here to be
 * changed: this browser knows the link from now on, or the change would wait
 * for a press on Share.
 */
export function followHere(
  { code, listId }: OwnLink,
  owner: string,
  store: KeyValueStore,
  boards: Pick<BoardsRepository, "all">,
): void {
  if (readKept(store, listId) !== null) return;
  const copy = copyOfList(boards.all(), listId);
  if (copy === null) return;
  writeKept(store, listId, { code, claimToken: "", claimedBy: owner, link: true, from: copy.uid });
}

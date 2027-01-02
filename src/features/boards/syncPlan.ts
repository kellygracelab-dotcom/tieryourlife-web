/**
 * What a sync run should do, answered from three lists and nothing else, so
 * it can be tested without a network, a store or a clock. The phone's
 * `BoardSyncPlan`, kept the same so both sides reason alike about a board.
 */

import { type NoteMarks } from "./notes";

/** A board as it is on this device. */
export interface LocalBoard {
  uid: string;
  /**
   * Stands in for the contents, the cards' own words aside: change anything
   * else and it changes. Only ever compared.
   */
  fingerprint: string;
  /** The same with the words in, as the account is sent it; absent when that is `fingerprint`. */
  withNotes?: string;
  /** The words here are not the ones last agreed on (notesChanged). */
  notesChanged?: boolean;
  legacyFingerprint?: string;
  /** What a tab of the site from before Quick sort reads the same contents as; absent when that is `fingerprint`. */
  olderFingerprint?: string;
  /** With `olderFingerprint` only: this device answered in the board's Quick sort last, or began it. */
  playedHere?: boolean;
  /** In this device's trash. */
  inTrash: boolean;
  /** When the star last changed here (favouriteChangedAtOf); null when it never did. */
  favouriteChangedAt?: number | null;
  /**
   * The version of its published list the board stands on (publishedBaseOf),
   * outside the fingerprint like the star; absent while none is known.
   */
  publishedBase?: string;
}

/** A board as the account has it, from the index. */
export interface RemoteBoard {
  uid: string;
  revision: number;
  /** True once the board was thrown away; nothing else is left of it. */
  deleted: boolean;
  /**
   * Thrown away for good by its owner (emptied from a trash, deleted for
   * good), not just taken out of the account with the back-up: every device
   * deletes its copy too (15.11.2026).
   */
  forever?: boolean;
  /** The fingerprint of whichever device wrote it last, if it sent one. */
  fingerprint: string | null;
  /** How many of its cards have words of the person's own; absent when none do. */
  notes?: number;
  /** When the star the account keeps last changed; absent while no device sent one. */
  favouriteChangedAt?: number;
}

/** What this device knew last time it and the account agreed about a board. */
export interface SyncedBoard {
  uid: string;
  revision: number;
  fingerprint: string;
  /**
   * What the account has for these contents when `fingerprint` is not it: the
   * server's hash when a legacy client saved a board without its large game,
   * or this site's own when the agreement is written as an older tab reads it.
   */
  remoteFingerprint?: string;
  /** When the star last agreed on had changed; absent when none was. */
  favouriteChangedAt?: number;
  /** The published version agreed on with the content (publishedBaseOf); absent when none was. */
  publishedBase?: string;
  /** The cards' own words agreed on, by their marks; absent when none were read or sent by this site. */
  notes?: NoteMarks;
  /** The revision they were agreed at: an older tab moves `revision` on and says nothing of them. */
  notesSeen?: number;
}

export type SyncStep =
  /** The account has never seen this board. Send it. */
  | { kind: "create"; uid: string }
  /** Changed here and nowhere else. Send it over what the account has. */
  | { kind: "update"; uid: string; basedOn: number }
  /** Changed in the account and not here. Take theirs. */
  | { kind: "restore"; uid: string }
  /** A board this device has never had. Bring it down. */
  | { kind: "adopt"; uid: string }
  /** Changed in both places. The order is the content, so nothing merges: the account's copy arrives as a second board. */
  | { kind: "keepBoth"; uid: string; basedOn: number }
  /**
   * Thrown away somewhere else, or withdrawn there with the back-up, after this
   * device agreed about it and with nothing new here. It goes to this device's
   * trash, never further: the person empties it, or restores it, which sends
   * it up again. The agreement moves to the marker, so the next run does
   * nothing and nothing brings the board back by itself.
   */
  | { kind: "trashLocal"; uid: string; revision: number }
  /**
   * Deleted for good on another device, and nothing new here since this
   * device and the account agreed about it: it goes from here as well, trash
   * and agreement too (Danylo, 15.11.2026: what is deleted for good is gone
   * everywhere). A board changed here since goes to this device's trash
   * instead, never lost unseen.
   */
  | { kind: "dropLocal"; uid: string }
  /**
   * A marker in the account, and the board here is the only word on it: this
   * device sent it once and withdrew it (the back-up was switched off, which
   * forgets every agreement), never agreed at all, or changed it since the
   * agreement. It goes up again over the marker, so no edit made here is lost.
   */
  | { kind: "revive"; uid: string; basedOn: number }
  /** An agreement about a board gone here and in the account: nothing left to agree about. */
  | { kind: "letGo"; uid: string }
  /** Thrown away here. Tell the account, so the other device lets go as well. */
  | { kind: "forget"; uid: string }
  /** Already the same on both sides. Still a step: the device must write down that they agree, or every run asks again. */
  | { kind: "remember"; uid: string; revision: number };

export const isServerFingerprint = (hash: string | null): hash is string =>
  hash?.startsWith("game-v1:") === true || hash?.startsWith("state-v1:") === true;

/**
 * The star changed here later than the account's and than the last
 * agreement. It is kept out of the fingerprint, so this is the only way a
 * star changed on its own is seen at all; the agreement keeps it from going
 * up every run to an account that says nothing of it.
 */
function starAhead(
  local: LocalBoard,
  remote: RemoteBoard,
  synced: SyncedBoard | undefined,
): boolean {
  const here = local.favouriteChangedAt ?? null;
  if (here === null) return false;
  if (remote.favouriteChangedAt !== undefined && here <= remote.favouriteChangedAt) return false;
  return synced?.favouriteChangedAt === undefined || here > synced.favouriteChangedAt;
}

/**
 * The board here stands on a version of its published list the account was
 * not sent: learnt from an Update, an Up to date or the quiet probe after the
 * content went up. The content is the same, so only this tells the account,
 * and a phone that restores the board would otherwise send the old version
 * and be refused (Danylo 14.12: Update conflicts).
 */
function baseAhead(local: LocalBoard, synced: SyncedBoard | undefined): boolean {
  return local.publishedBase !== undefined && local.publishedBase !== synced?.publishedBase;
}

function stepFor(
  local: LocalBoard,
  remote: RemoteBoard | undefined,
  synced: SyncedBoard | undefined,
): SyncStep | null {
  const step = contentStepFor(local, remote, synced);
  // A star given or taken off here, and nothing else to send: the contents go
  // up as they are, over the revision the account has, with the star on them.
  if (
    remote !== undefined &&
    !remote.deleted &&
    (step === null || step.kind === "remember") &&
    (starAhead(local, remote, synced) || baseAhead(local, synced))
  ) {
    return { kind: "update", uid: local.uid, basedOn: remote.revision };
  }
  return step;
}

/**
 * The board here is what was agreed on, by the fingerprint of whichever tab
 * wrote the agreement. An older one says nothing of Quick sort's answers:
 * then this site's own beside it does, and where there is none, whether this
 * device gave the last of them.
 */
function asAgreed(local: LocalBoard, synced: SyncedBoard): boolean {
  return local.notesChanged !== true && contentAsAgreed(local, synced);
}

/** Any of the cards had words when this device and the account last agreed. */
const wordsAgreed = (synced: SyncedBoard): boolean => Object.keys(synced.notes ?? {}).length > 0;

/**
 * There are words on this board's cards, in the account or as last agreed on,
 * and the revision the account has was not read for them here: an older tab of
 * the site took it, or this site did before it knew of them.
 */
const notesUnread = (remote: RemoteBoard, synced: SyncedBoard): boolean =>
  synced.notesSeen !== remote.revision &&
  ((remote.notes ?? 0) > 0 || wordsAgreed(synced)) &&
  // What was agreed on, written again. The server's own hash an older tab writes down too.
  (remote.fingerprint === null ||
    isServerFingerprint(remote.fingerprint) ||
    remote.fingerprint !== synced.remoteFingerprint);

function contentAsAgreed(local: LocalBoard, synced: SyncedBoard): boolean {
  if (local.fingerprint === synced.fingerprint) return true;
  if (local.olderFingerprint !== synced.fingerprint) return false;
  const beside = synced.remoteFingerprint ?? null;
  return beside === null || isServerFingerprint(beside)
    ? local.playedHere !== true
    : beside === local.fingerprint;
}

function contentStepFor(
  local: LocalBoard,
  remote: RemoteBoard | undefined,
  synced: SyncedBoard | undefined,
): SyncStep | null {
  if (remote === undefined) return { kind: "create", uid: local.uid };
  if (remote.deleted && remote.forever === true) {
    const changed =
      synced === undefined ||
      (!asAgreed(local, synced) && local.legacyFingerprint !== synced.fingerprint);
    // This device already put it in its trash for this marker: brought back
    // from there since, it goes up again, as any edit over a marker does.
    if (synced?.revision === remote.revision) {
      return changed && !local.inTrash
        ? { kind: "revive", uid: local.uid, basedOn: remote.revision }
        : null;
    }
    // Already in the trash here, it goes whatever moved it there since: the
    // move itself changes it, and the trash would keep it for good (as the
    // app does, 15.11.2026).
    return changed && !local.inTrash
      ? { kind: "trashLocal", uid: local.uid, revision: remote.revision }
      : { kind: "dropLocal", uid: local.uid };
  }
  if (remote.deleted) {
    // Without an agreement the marker is this device's own doing.
    if (synced === undefined) return { kind: "revive", uid: local.uid, basedOn: remote.revision };
    // Edits nobody else has seen are not thrown away by a marker; edits to a
    // board in the trash here are not worth bringing it back for.
    if (
      !asAgreed(local, synced) &&
      local.legacyFingerprint !== synced.fingerprint &&
      !local.inTrash
    ) {
      return { kind: "revive", uid: local.uid, basedOn: remote.revision };
    }
    // Already moved to the trash for this marker.
    if (synced.revision === remote.revision) return null;
    return { kind: "trashLocal", uid: local.uid, revision: remote.revision };
  }
  // Asked first: a store restored from a backup has every board twice with
  // no record of agreeing, and the safe reading would duplicate the lot.
  if (
    remote.fingerprint !== null &&
    remote.fingerprint === (local.withNotes ?? local.fingerprint)
  ) {
    return { kind: "remember", uid: local.uid, revision: remote.revision };
  }
  if (synced === undefined) {
    if (remote.fingerprint === local.legacyFingerprint)
      return { kind: "update", uid: local.uid, basedOn: remote.revision };
    return { kind: "keepBoth", uid: local.uid, basedOn: remote.revision };
  }

  const changedHere = !asAgreed(local, synced);
  // A newer revision with the very contents agreed on is the same board
  // written again (another device saving what it was sent): no news, and no
  // reason to keep a second copy of it.
  // A server-preserved game can be new even at the revision an old client recorded.
  // An older tab's fingerprint says nothing of Quick sort's answers: a newer
  // revision under it is read again, or answers given elsewhere could be missed.
  const changedThere =
    (isServerFingerprint(remote.fingerprint)
      ? remote.fingerprint !== synced.remoteFingerprint
      : remote.revision !== synced.revision &&
        (remote.fingerprint === null ||
          remote.fingerprint === local.olderFingerprint ||
          (remote.fingerprint !== synced.fingerprint &&
            remote.fingerprint !== synced.remoteFingerprint))) || notesUnread(remote, synced);
  if (
    changedHere &&
    changedThere &&
    (local.legacyFingerprint !== synced.fingerprint || local.notesChanged === true)
  ) {
    return { kind: "keepBoth", uid: local.uid, basedOn: remote.revision };
  }
  if (changedThere) return { kind: "restore", uid: local.uid };
  if (changedHere) return { kind: "update", uid: local.uid, basedOn: remote.revision };
  // Neither side moved and the fingerprints disagree: written before devices
  // sent one. Nothing to do until an edit.
  return null;
}

/**
 * `local` is every board on this device, trash included: emptying the trash
 * on one device means it everywhere. `remote` keeps a marker for every board
 * ever thrown away, so a board missing from it was never sent. `synced` is the
 * last agreement; a record with no board here is how a delete is noticed.
 */
export function planSync(
  local: readonly LocalBoard[],
  remote: readonly RemoteBoard[],
  synced: readonly SyncedBoard[],
): SyncStep[] {
  const remoteByUid = new Map(remote.map((board) => [board.uid, board]));
  const syncedByUid = new Map(synced.map((board) => [board.uid, board]));
  const localUids = new Set(local.map((board) => board.uid));
  const steps: SyncStep[] = [];

  for (const board of local) {
    const step = stepFor(board, remoteByUid.get(board.uid), syncedByUid.get(board.uid));
    if (step !== null) steps.push(step);
  }
  for (const board of remote) {
    if (!localUids.has(board.uid) && !board.deleted && !syncedByUid.has(board.uid)) {
      steps.push({ kind: "adopt", uid: board.uid });
    }
  }
  // Once here, no longer: emptied out of the trash on this device. Nothing
  // else makes this shape.
  for (const record of synced) {
    if (localUids.has(record.uid)) continue;
    const alreadyGone = remoteByUid.get(record.uid)?.deleted ?? true;
    steps.push(
      alreadyGone ? { kind: "letGo", uid: record.uid } : { kind: "forget", uid: record.uid },
    );
  }
  return steps;
}

import { privatePicturePath } from "../../lib/privatePictureRef";
import type {
  KeepBoardRequest,
  KeptAnswer,
  KeptBoard,
  KeptBoardEntry,
  Removal,
} from "../../api/boards";
import { errorOf } from "../../api/errors";
import type { UpdateRefusal } from "../../api/types";
import { withCopies } from "./boardCopies";
import { matchPublicArt, type PublicArt } from "./boardCollage";
import { carryPickedPicture } from "../../lib/pickedPictures";
import {
  fingerprintOf as digest,
  laterGame,
  onlyTheGameDiffers,
  sameContent,
  withoutSorted,
} from "./fingerprint";
import {
  beyondAccount,
  coverFocusOf,
  favouriteChangedAtOf,
  isBehind,
  liveItems,
  sameRefusal,
  setAwaiting,
  setHeld,
  setUpdateReview,
  setPublished,
  takeFavourite,
  trashBoard,
  type BeyondAccount,
  type Board,
  type BoardItem,
  type NextUid,
} from "./model";
import {
  mergedNotes,
  noteMarks,
  notesChanged,
  sameNotes,
  withNotes,
  withoutNotes,
  wordsLost,
  type CardNote,
} from "./notes";
import { stampOf } from "../play/syncedGames";
import { parseBoard, type BoardsRepository } from "./repository";
import {
  isServerFingerprint,
  planSync,
  type RemoteBoard,
  type SyncedBoard,
  type SyncStep,
} from "./syncPlan";
import type { SyncRefusal } from "./boardSync";
import type { SyncRecords } from "./syncRecords";

/**
 * Carries out a sync run; the thinking is in `planSync`, which is pure. A
 * step that fails is counted and the run carries on with the next board: the
 * next run recomputes from the same lists, so nothing is remembered between.
 * The phone's `BoardSyncEngine`, step for step.
 */

/** What the engine asks of the network; a test hands in a fake. */
export interface BoardsApi {
  index(after: string | null): Promise<{ boards: KeptBoardEntry[]; next: string | null }>;
  board(uid: string): Promise<KeptBoard>;
  keep(uid: string, request: KeepBoardRequest): Promise<KeptAnswer>;
  /** Leaves a marker saying why the board is gone: `forever` from the trash, `cloud` with the back-up. */
  forget(uid: string, removal: Removal): Promise<void>;
  /** The lists this account has in the feed, or null when they could not be read. */
  published(): Promise<PublishedEntry[] | null>;
}

/** One of the account's published lists, as `lists/mine` names it. */
export interface PublishedEntry {
  id: string;
  art?: PublicArt;
  /** The board it was published from; null on lists published before the server kept it. */
  boardUid: string | null;
  /** When it last went out. */
  updatedAt: number;
  /** How many cards went out; left out where the answer does not say. */
  itemCount?: number;
  /** Kept, but out of the feed until a moderator looks; left out or false when it is not. */
  underReview?: boolean;
  /** Out by its link, in no feed until staff approve it; left out or false when it is not. */
  awaitingApproval?: boolean;
  /** Its author's last Update waits for staff; left out or false when it does not. */
  updateUnderReview?: boolean;
  /** Staff refused its author's last Update, and why; left out when they did not. */
  updateRefused?: UpdateRefusal;
}

export interface SyncDeps {
  repository: BoardsRepository;
  api: BoardsApi;
  records: SyncRecords;
  deviceName: string | null;
  now: () => number;
  nextUid: NextUid;
  /** The site's own unless told; one given is the only fingerprint a run takes (asOlderTabsRead is then off). */
  fingerprintOf?: (board: Board) => Promise<string>;
  /** Where a picture of the person's own can be seen from, by its id; null when it cannot be found. */
  resolvePicture?: (pictureId: string) => Promise<string | null>;
  /**
   * Whether the run is still wanted: asked before every write to the account,
   * the store or the records. False once the account changed under the run or
   * the back-up was switched off, and the run stops there, cancelled.
   */
  stillWanted?: () => boolean;
}

export interface SyncReport {
  carried: number;
  refused: number;
  /** The refused boards the account will go on refusing as they are, and why. */
  refusals: SyncRefusal[];
  /** Steps left for the next run: the board moved here while the account's copy was on its way. */
  deferred: number;
  /** Stopped before the end because it was no longer wanted; nothing after the stop was written. */
  cancelled: boolean;
}

/** Thrown inside a run the moment it is no longer wanted. */
export class SyncCancelled extends Error {
  constructor() {
    super("sync cancelled");
    this.name = "SyncCancelled";
  }
}

/**
 * Switching the back-up off would have deleted the only copy of these boards:
 * the account has them at a revision this browser has not kept on its disk.
 */
export class NotKeptHere extends Error {
  readonly uids: readonly string[];
  constructor(uids: readonly string[]) {
    super(`not kept here: ${uids.join(", ")}`);
    this.name = "NotKeptHere";
    this.uids = uids;
  }
}

/** The lifecycle boundary: every side effect of a run stands behind this. */
function check(deps: SyncDeps): void {
  if (deps.stillWanted !== undefined && !deps.stillWanted()) throw new SyncCancelled();
}

const request = (
  board: Board,
  fingerprint: string,
  basedOn: number | null,
  deviceName: string | null,
): KeepBoardRequest => ({
  // A first write carries no basedOn at all, not null (CONTRACT, boards).
  ...(basedOn === null ? {} : { basedOn }),
  deviceName,
  fingerprint,
  title: board.title,
  displayMode: board.displayMode,
  category: board.category,
  // An own photo goes by id, never by its private address (QA A13).
  ...(board.coverPictureId === null
    ? {
        coverImageUrl: board.coverImageUrl,
        coverImageUrls: board.coverImageUrls,
        coverPictureId: null,
      }
    : { coverImageUrl: null, coverImageUrls: [], coverPictureId: board.coverPictureId }),
  coverFocus: coverFocusOf(board),
  authorName: board.authorName,
  publishedId: board.publishedId,
  // What the board knows of its list goes with the content it was learnt for
  // (CONTRACT, Boards, since 14.12.2026). Not known here, it is said as not
  // known: content of this device's never takes over a version the account
  // learnt for other content, newer than the one it was edited from.
  ...(board.publishedId !== null ? { publishedRevision: board.publishedRevision ?? null } : {}),
  ...(board.publishedId !== null && board.publishedTopicId !== undefined
    ? { topicId: board.publishedTopicId }
    : {}),
  deletedAt: board.deletedAt,
  // The account keeps it only when true, as the app writes it.
  ...(board.anonymous ? { anonymous: true } : {}),
  ...(board.takenFrom === null ? {} : { takenFrom: board.takenFrom }),
  ...(board.origin ? { origin: board.origin } : {}),
  ...(board.rankingChoice ? { rankingChoice: board.rankingChoice } : {}),
  ...starSent(board),
  play: board.play ?? board.otherPlay ?? null,
  tiers: board.tiers.map((tier) => ({
    uid: tier.uid,
    position: tier.position,
    label: tier.label,
    caption: tier.caption,
    colorLight: tier.colorLight,
    colorDark: tier.colorDark,
    isPool: tier.isPool,
  })),
  items: board.items.map((item) => ({
    uid: item.uid,
    ...(item.sourceIndex === undefined ? {} : { sourceIndex: item.sourceIndex }),
    pictureId: item.pictureId,
    tierUid: item.tierUid,
    position: item.position,
    title: item.title,
    imageUrl:
      item.pictureId !== null && privatePicturePath(item.imageUrl) !== null ? null : item.imageUrl,
    ...(item.credit === null ? {} : { credit: item.credit }),
    // So a card picked here publishes with its page link from another device.
    ...(item.attribution === undefined ? {} : { attribution: item.attribution }),
    // Always said with a picture: left out, the account would keep a focus taken off here.
    ...(item.imageUrl === null && item.pictureId === null
      ? {}
      : { pictureFocus: item.pictureFocus ?? null }),
    // The person's own words: null says they were taken off here; not known here,
    // nothing is said, and the account keeps what it has.
    ...(item.note === undefined ? {} : { note: item.note }),
    ...(item.catalogueId === undefined ? {} : { catalogueId: item.catalogueId }),
    source: item.source,
    deletedAt: item.deletedAt,
  })),
});

/**
 * The star goes with every write once it has a time it changed at: the
 * account keeps the later change, so sending it again does no harm, and a
 * board that never had one says nothing and keeps the account's.
 */
function starSent(board: Board): Pick<KeepBoardRequest, "favouritedAt" | "favouriteChangedAt"> {
  const changedAt = favouriteChangedAtOf(board);
  return changedAt === null
    ? {}
    : { favouritedAt: board.favouritedAt, favouriteChangedAt: changedAt };
}

/** The star the account sent, read with care: both fields or nothing. */
interface AccountStar {
  favouritedAt: number | null;
  favouriteChangedAt: number;
}

const isTime = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value) && value > 0;

function starOf(source: {
  favouritedAt?: unknown;
  favouriteChangedAt?: unknown;
}): AccountStar | null {
  const { favouritedAt, favouriteChangedAt } = source;
  if (!isTime(favouriteChangedAt)) return null;
  if (favouritedAt !== null && !isTime(favouritedAt)) return null;
  return { favouritedAt, favouriteChangedAt };
}

/** The board with the account's star when it changed later; as it is otherwise. */
function withStarOf(board: Board, source: KeptBoard): Board {
  const star = starOf(source);
  return star === null ? board : takeFavourite(board, star.favouritedAt, star.favouriteChangedAt);
}

/** Whether the star here changed later than the one the account sent: then it has to go up. */
function starAheadOf(board: Board | null, source: KeptBoard): boolean {
  const here = board === null ? null : favouriteChangedAtOf(board);
  if (here === null) return false;
  const theirs = starOf(source);
  return theirs === null || here > theirs.favouriteChangedAt;
}

/**
 * The version of its published list a board stands on, as one value for the
 * plan to compare (publishedRevision and topicId go up with the content);
 * absent while none is known, as nothing would go up for it.
 */
export function publishedBaseOf(board: Board): string | undefined {
  if (board.publishedId === null || board.publishedRevision === undefined) return undefined;
  return JSON.stringify([
    board.publishedId,
    board.publishedRevision,
    board.publishedTopicId ?? null,
  ]);
}

/** What an agreement remembers besides the content: the star, the published version and the cards' own words. */
function agreedOf(
  board: Board,
): Pick<SyncedBoard, "favouriteChangedAt" | "publishedBase" | "notes"> {
  const base = publishedBaseOf(board);
  return {
    ...starAgreed(board),
    ...(base === undefined ? {} : { publishedBase: base }),
    notes: noteMarks(board),
  };
}

/** What an agreement remembers of the star: when the one both sides now have last changed. */
function starAgreed(board: Board): Pick<SyncedBoard, "favouriteChangedAt"> {
  const changedAt = favouriteChangedAtOf(board);
  return changedAt === null ? {} : { favouriteChangedAt: changedAt };
}

/**
 * The account's star written over the one here, where it changed later, on
 * the board as it is now: only the star moves, so an edit made meanwhile
 * stays, and the board does not read as changed here, the star being outside
 * the fingerprint. No wait between the read and the write.
 */
function takeStarOf(deps: SyncDeps, uid: string, source: KeptBoard): void {
  const board = deps.repository.get(uid);
  if (board === null) return;
  const starred = withStarOf(board, source);
  if (starred === board) return;
  check(deps);
  deps.repository.save(starred);
}

/**
 * Every star the index says changed later on another device comes down
 * before the run plans anything: the row carries it, so the board itself
 * need not be read. The rest of each board stays as it is here.
 */
function takeStars(deps: SyncDeps, remote: ReadonlyMap<string, IndexRow>): void {
  const changed: Board[] = [];
  for (const board of deps.repository.all()) {
    const row = remote.get(board.uid);
    if (row === undefined || row.deleted || row.star === null) continue;
    const starred = takeFavourite(board, row.star.favouritedAt, row.star.favouriteChangedAt);
    if (starred !== board) changed.push(starred);
  }
  if (changed.length === 0) return;
  check(deps);
  deps.repository.saveAll(changed);
}

/** A board held back before it was sent, since the account would refuse it as it is. */
class HeldBack extends Error {
  readonly why: BeyondAccount;
  constructor(why: BeyondAccount) {
    super(`held back: ${why}`);
    this.name = "HeldBack";
    this.why = why;
  }
}

/**
 * Why the account will go on refusing a board as it is, or null when trying
 * again may help. A refusal for size names its limit in words: tiers, cards,
 * cards in the trash, or bytes.
 */
function refusalOf(reason: unknown): SyncRefusal["why"] | null {
  if (reason instanceof HeldBack) return reason.why;
  const error = errorOf(reason);
  if (error.kind === "tooManyBoards") return "tooManyBoards";
  if (error.kind !== "tooLarge") return null;
  const detail = error.detail?.toLowerCase() ?? "";
  if (detail.includes("trash")) return "tooManyTrashed";
  if (detail.includes("tiers")) return "tooManyTiers";
  if (detail.includes("items")) return "tooManyCards";
  return "tooLarge";
}

/** The board the account refused a write over, when the refusal carried one. */
function conflictBoard(reason: unknown): KeptBoard | null {
  const error = errorOf(reason);
  if (error.kind !== "conflict" || error.board === undefined) return null;
  const parsed = error.board as Partial<KeptBoard> | null;
  return parsed !== null && typeof parsed === "object" && typeof parsed.revision === "number"
    ? (parsed as KeptBoard)
    : null;
}

/**
 * A tab of the site opened before Quick sort leaves `sorted` out of a
 * board's fingerprint, and shares this browser's boards and agreements. An
 * agreement written with the new fingerprint would read there as a change
 * made here: it would send the board again after every run of this tab, and
 * keep a second one when the phone changed it too. So the agreement is
 * written as that tab reads it, the new fingerprint beside it, and `older`
 * tells the plan what the board here reads as there. The account is always
 * sent the new one. An answer given here changes only the one beside it, so
 * this tab sends it (asAgreed in syncPlan.ts) and that one has nothing to.
 *
 * The cards' own words the same way: a tab from before them reads a board
 * without any, so that is the agreement it finds.
 */
function asOlderTabsRead(records: SyncRecords) {
  const older = new Map<string, string>();
  return {
    older,
    fingerprintOf: async (board: Board): Promise<string> => {
      const fingerprint = await digest(board);
      const wordless = withoutNotes(board);
      const bare = board.items.some((item) => item.note) ? wordless : withoutSorted(board);
      if (bare !== null) older.set(fingerprint, await digest(bare));
      return fingerprint;
    },
    records: {
      ...records,
      remember: (record, forVisit) => {
        const fingerprint = older.get(record.fingerprint);
        records.remember(
          fingerprint === undefined
            ? record
            : {
                ...record,
                fingerprint,
                remoteFingerprint: record.remoteFingerprint ?? record.fingerprint,
              },
          forVisit,
        );
      },
    } satisfies SyncRecords as SyncRecords,
  };
}

export async function syncBoards(given: SyncDeps): Promise<SyncReport> {
  const compat = given.fingerprintOf === undefined ? asOlderTabsRead(given.records) : null;
  const deps = compat === null ? given : { ...given, records: compat.records };
  const { repository, api, records, now } = deps;
  const fingerprintOf = compat?.fingerprintOf ?? given.fingerprintOf ?? digest;

  let carried = 0;
  let refused = 0;
  const refusals: SyncRefusal[] = [];
  let deferred = 0;
  try {
    const local = repository.all();
    const fingerprints = new Map<string, string>();
    /** The same with the cards' own words aside: what the agreement is about. */
    const wordless = new Map<string, string>();
    const legacyCopies = new Map<string, string>();
    for (const board of local) {
      const fingerprint = await fingerprintOf(board);
      const noted = board.items.some((item) => item.note);
      fingerprints.set(board.uid, fingerprint);
      wordless.set(board.uid, noted ? await fingerprintOf(withoutNotes(board)) : fingerprint);
      // Before private provenance travelled, the source id was local and outside the digest.
      if (board.takenFrom !== null && !board.origin && !board.rankingChoice) {
        legacyCopies.set(
          board.uid,
          await fingerprintOf({ ...withoutNotes(board), takenFrom: null }),
        );
      }
    }

    check(deps);
    const remote = await readIndex(api);
    takeStars(deps, remote);
    const agreed = records.all();
    const agreedNotes = new Map(agreed.map((record) => [record.uid, record.notes]));
    const steps = planSync(
      local.map((board) => ({
        uid: board.uid,
        fingerprint: wordless.get(board.uid) ?? "",
        withNotes: fingerprints.get(board.uid),
        notesChanged: notesChanged(board, agreedNotes.get(board.uid)),
        legacyFingerprint: legacyCopies.get(board.uid),
        olderFingerprint: compat?.older.get(wordless.get(board.uid) ?? ""),
        playedHere: board.play !== null && board.playSavedAt?.play === stampOf(board.play),
        inTrash: board.deletedAt !== null,
        // As it is once the stars came down, which moved nothing else.
        favouriteChangedAt: favouriteChangedAtOf(repository.get(board.uid) ?? board),
        publishedBase: publishedBaseOf(repository.get(board.uid) ?? board),
      })),
      [...remote.values()],
      agreed,
    );
    const planned = new Map(
      local.map((board) => [
        board.uid,
        { fingerprint: fingerprints.get(board.uid) ?? "", notes: noteMarks(board) },
      ]),
    );

    for (const step of steps) {
      check(deps);
      try {
        if ((await carry(step, deps, fingerprintOf, planned)) === "deferred") deferred++;
        else carried++;
      } catch (reason: unknown) {
        if (reason instanceof SyncCancelled) throw reason;
        refused++;
        // Why is kept only where trying again cannot help; the rest look alike.
        const why = refusalOf(reason);
        const board = repository.get(step.uid);
        if (why !== null && board !== null) {
          refusals.push({ uid: step.uid, title: board.title, why });
        }
      }
    }

    try {
      await forgetWhatIsNoLongerPublished(deps);
    } catch (reason: unknown) {
      if (reason instanceof SyncCancelled) throw reason;
      // The published ids are a convenience; the boards themselves went through.
    }

    // Only after a complete run: a partial one leaves the account behind,
    // which is what this time is there to report.
    check(deps);
    if (refused === 0) records.markSynced(now());
    return { carried, refused, refusals, deferred, cancelled: false };
  } catch (reason: unknown) {
    if (reason instanceof SyncCancelled) {
      return { carried, refused, refusals, deferred, cancelled: true };
    }
    throw reason;
  }
}

/** Every live board the account keeps, page after page: the index is paged, and nothing may stop at the first. */
export async function liveEntriesOf(api: BoardsApi): Promise<KeptBoardEntry[]> {
  const live: KeptBoardEntry[] = [];
  let after: string | null = null;
  do {
    const page: { boards: KeptBoardEntry[]; next: string | null } = await api.index(after);
    live.push(...page.boards.filter((entry) => !entry.deleted));
    after = page.next;
  } while (after !== null);
  return live;
}

/**
 * Switching the back-up off: every live board the account keeps becomes a
 * marker, page after page, and this device forgets its agreement about it.
 * Stops with `SyncCancelled` once no longer wanted. A forget the account
 * already answered is still written down: the marker exists, and a record
 * left behind would discard the board on the next sign-in.
 *
 * Nothing goes unless every one of them is on this browser's disk as the
 * account has it (`keptHere`): the account's copy may be the only one, a
 * board this browser had not brought down yet or could not keep, and a
 * marker in its place would lose it with its game (audit WB05, W05, 03.12).
 * Short of that, `NotKeptHere` and the account keeps them all.
 */
export async function forgetAccountCopies(
  api: BoardsApi,
  records: SyncRecords,
  stillWanted: () => boolean,
  keptHere: (entry: KeptBoardEntry) => boolean,
): Promise<void> {
  const live = await liveEntriesOf(api);
  const missing = live.filter((entry) => !keptHere(entry));
  if (missing.length > 0) throw new NotKeptHere(missing.map((entry) => entry.uid));
  for (const entry of live) {
    if (!stillWanted()) throw new SyncCancelled();
    // Only the account's copy goes: every device keeps its own.
    await api.forget(entry.uid, "cloud");
    records.forget(entry.uid);
  }
  if (!stillWanted()) throw new SyncCancelled();
  records.clear();
}

/** A row of the index: what the plan reads, and the star it carries. */
interface IndexRow extends RemoteBoard {
  star: AccountStar | null;
}

async function readIndex(api: BoardsApi): Promise<Map<string, IndexRow>> {
  const found = new Map<string, IndexRow>();
  let after: string | null = null;
  do {
    const page: { boards: KeptBoardEntry[]; next: string | null } = await api.index(after);
    for (const entry of page.boards) {
      const star = starOf(entry);
      found.set(entry.uid, {
        uid: entry.uid,
        revision: entry.revision,
        deleted: entry.deleted,
        forever: entry.deleted && entry.removal === "forever",
        fingerprint: entry.fingerprint,
        ...(entry.notes === undefined ? {} : { notes: entry.notes }),
        star,
        ...(star === null ? {} : { favouriteChangedAt: star.favouriteChangedAt }),
      });
    }
    after = page.next;
  } while (after !== null);
  return found;
}

/**
 * One step. `planned` holds the fingerprints the plan was made from: a step
 * that would write over a board which moved here since is deferred to the
 * next run, which the move itself has already asked for.
 */
async function carry(
  step: SyncStep,
  deps: SyncDeps,
  fingerprintOf: (board: Board) => Promise<string>,
  planned: ReadonlyMap<string, Pick<SyncedBoard, "fingerprint" | "notes">>,
): Promise<"carried" | "deferred"> {
  const { repository, api, records } = deps;
  switch (step.kind) {
    case "create":
      await send(step.uid, null, deps, fingerprintOf);
      return "carried";
    case "update":
    case "revive":
      await send(step.uid, step.basedOn, deps, fingerprintOf);
      return "carried";
    case "keepBoth": {
      // Theirs comes down first, so it is safe here even if the write below never happens.
      const theirs = await api.board(step.uid);
      const met = await meet(step.uid, theirs, deps, fingerprintOf);
      if (met === "ours") await send(step.uid, theirs.revision, deps, fingerprintOf);
      if (met !== "both") return met === "deferred" ? "deferred" : "carried";
      await adopt(theirs, true, deps, fingerprintOf);
      sawTheirs(deps, theirs);
      // The star is no part of what conflicts: the later change goes up with ours.
      takeStarOf(deps, step.uid, theirs);
      await send(step.uid, step.basedOn, deps, fingerprintOf);
      return "carried";
    }
    case "restore": {
      const incoming = await api.board(step.uid);
      const done = await takeOver(
        incoming,
        planned.get(step.uid)?.fingerprint,
        deps,
        fingerprintOf,
      );
      // Theirs came down, but the star here changed later: it goes up on the
      // revision just taken, or the other devices would never see it.
      if (done === "carried" && starAheadOf(repository.get(step.uid), incoming)) {
        await send(step.uid, incoming.revision, deps, fingerprintOf);
      }
      return done;
    }
    case "adopt":
      await adopt(await api.board(step.uid), false, deps, fingerprintOf);
      return "carried";
    case "trashLocal":
      return trashHere(
        step.uid,
        step.revision,
        planned.get(step.uid)?.fingerprint,
        deps,
        fingerprintOf,
      );
    case "dropLocal":
      return dropHere(step.uid, planned.get(step.uid)?.fingerprint, deps, fingerprintOf);
    case "letGo":
      check(deps);
      records.forget(step.uid);
      return "carried";
    case "forget":
      check(deps);
      // Only a board deleted for good here is missing here with an agreement left.
      await api.forget(step.uid, "forever");
      check(deps);
      records.forget(step.uid);
      return "carried";
    case "remember": {
      const board = repository.get(step.uid);
      if (board === null) return "carried";
      // The fingerprint the plan agreed on, kept from the start of the run;
      // computed once more only if it was not. No wait between the check and the write.
      const start = planned.get(step.uid);
      const fingerprint = start?.fingerprint ?? (await fingerprintOf(board));
      check(deps);
      agree(deps, {
        uid: step.uid,
        revision: step.revision,
        ...agreedOf(board),
        ...start,
        fingerprint,
      });
      return "carried";
    }
  }
}

/**
 * On a refused write the account's copy is kept beside ours under a new uid,
 * then ours goes up against the revision the refusal named.
 */
async function send(
  uid: string,
  basedOn: number | null,
  deps: SyncDeps,
  fingerprintOf: (board: Board) => Promise<string>,
): Promise<void> {
  const { repository, api, deviceName } = deps;
  const board = repository.get(uid);
  if (board === null) return;
  // Not sent at all when the account would refuse it on every run.
  const beyond = beyondAccount(board);
  if (beyond !== null) throw new HeldBack(beyond);
  const fingerprint = await fingerprintOf(board);
  check(deps);
  let answer: KeptAnswer;
  try {
    answer = await api.keep(uid, request(board, fingerprint, basedOn, deviceName));
  } catch (reason: unknown) {
    if (reason instanceof SyncCancelled) throw reason;
    const theirs = conflictBoard(reason);
    if (theirs === null) throw reason;
    check(deps);
    // The star is outside the fingerprint and never conflicts: the later
    // change wins, here and in whatever goes up again.
    takeStarOf(deps, uid, theirs);
    const starred = withStarOf(board, theirs);
    // Our own board coming back: the last write's answer never arrived. Same
    // content, so take the missed number and stop; otherwise a copy of your
    // own board appears every time. Unless the star here changed later: the
    // account refuses a write behind it even then, and it goes up again.
    if (theirs.fingerprint !== null && theirs.fingerprint === fingerprint) {
      if (!starAheadOf(starred, theirs)) {
        agree(deps, { uid, revision: theirs.revision, fingerprint, ...agreedOf(starred) });
        return;
      }
      const again = await api.keep(uid, request(starred, fingerprint, theirs.revision, deviceName));
      check(deps);
      agree(deps, { uid, revision: again.revision, fingerprint, ...agreedOf(starred) });
      await takeCopies(uid, again, deps, fingerprintOf);
      return;
    }
    const met = await meet(uid, theirs, deps, fingerprintOf);
    if (met === "ours") await send(uid, theirs.revision, deps, fingerprintOf);
    if (met !== "both") return;
    await adopt(theirs, true, deps, fingerprintOf);
    sawTheirs(deps, theirs);
    // As it is now: what was written on their cards is on ours too.
    const ours = repository.get(uid) ?? starred;
    const again = await fingerprintOf(ours);
    check(deps);
    const second = await api.keep(uid, request(ours, again, theirs.revision, deviceName));
    check(deps);
    agree(deps, { uid, revision: second.revision, fingerprint: again, ...agreedOf(ours) });
    await takeCopies(uid, second, deps, fingerprintOf);
    return;
  }
  check(deps);
  agree(deps, { uid, revision: answer.revision, fingerprint, ...agreedOf(board) });
  await takeCopies(uid, answer, deps, fingerprintOf);
}

/**
 * The account answered that it shows some of the board's catalogue pictures
 * from our shared copies, without moving the board's revision or fingerprint
 * for it (CONTRACT, Catalogue pictures on a board). The board here takes
 * them too (withCopies) and goes up again as an ordinary edit on the
 * revision just answered, so the account and this device agree on what it
 * shows. Not an edit of the person's: the edit time stays.
 *
 * The board as it is now, an edit made while the answer was on its way
 * included: that edit goes up with it. Kept here only once the account has
 * it, so a write that fails leaves the board as last agreed, and the next
 * run reads it as nothing new here rather than as changed on both sides,
 * with a second board for a picture's move; the next write's answer names
 * the copies again. One write more at most: an answer to it naming further
 * copies waits for the next edit, so this never goes round.
 */
async function takeCopies(
  uid: string,
  answer: KeptAnswer,
  deps: SyncDeps,
  fingerprintOf: (board: Board) => Promise<string>,
): Promise<void> {
  const copies = answer.copies;
  if (copies === undefined || copies.size === 0) return;
  const current = deps.repository.get(uid);
  if (current === null) return;
  const moved = withCopies(current, copies);
  // Nothing here names those addresses any more.
  if (moved === current) return;
  // A card in hand keeps the picture it shows until its copy has come (Danylo, live, 24.12).
  for (const [from, to] of copies) carryPickedPicture(from, to);
  const fingerprint = await fingerprintOf(moved);
  check(deps);
  // Changed while its fingerprint was worked out: that edit's own run sends it.
  const before = deps.repository.get(uid);
  if (before === null || !sameBoard(before, current)) return;
  let again: KeptAnswer;
  try {
    again = await deps.api.keep(uid, request(moved, fingerprint, answer.revision, deps.deviceName));
  } catch (reason: unknown) {
    if (reason instanceof SyncCancelled) throw reason;
    // Another device wrote meanwhile, or the write failed: the next run sorts it out as any other.
    return;
  }
  check(deps);
  // An edit made while this write was on its way stays, the copies under it.
  const latest = deps.repository.get(uid);
  if (latest === null) return;
  keep(deps, sameBoard(latest, current) ? moved : withCopies(latest, copies));
  agree(deps, { uid, revision: again.revision, fingerprint, ...agreedOf(moved) });
}

/**
 * Two versions of one board, each with something the other has not. Most of it
 * can be one board still, and only the rest is kept as two ("both", which is the
 * caller's to do):
 *
 * - the cards' own words are put together card by card (mergedNotes), and never
 *   make a second board, unless they would not fit or their card is gone there;
 * - the rest of the board was changed on one side only: it is that side's;
 * - nothing but the game differs: the later game (oneGameKept).
 *
 * "ours": the board here is now the one of the two, for the caller to send on
 * their revision. "settled": it is theirs, as the account has it.
 */
async function meet(
  uid: string,
  theirs: KeptBoard,
  deps: SyncDeps,
  fingerprintOf: (board: Board) => Promise<string>,
): Promise<"ours" | "settled" | "both" | "deferred"> {
  const { repository, records } = deps;
  const there = boardOf(theirs, deps.now());
  const here = repository.get(uid);
  if (there === null || here === null) return here === null ? "settled" : "both";
  const agreed = records.all().find((record) => record.uid === uid);
  const print = await fingerprintOf(here);
  const [hereBare, thereBare] = await Promise.all([
    fingerprintOf(withoutNotes(here)),
    fingerprintOf(withoutNotes(there)),
  ]);
  check(deps);
  const latest = repository.get(uid);
  // Changed here meanwhile: that change's own run meets theirs.
  if (latest === null || !sameBoard(latest, here)) return "deferred";
  const notes = mergedNotes(here, there, agreed?.notes);
  if (notes === null) return "both";
  const ours = (next: Board): "ours" => {
    if (!sameBoard(next, here)) keep(deps, next);
    return "ours";
  };
  const merged = withNotes(here, notes);
  const bare = agreed === undefined ? null : agreedContentOf(agreed);
  if (!wordsLost(there, here, agreed?.notes)) {
    if (sameContent(here, there)) return ours({ ...merged, ...olderBase(here, there) });
    // The board as last agreed, written again by another device: nothing in
    // it is new, so ours goes over it without a copy.
    const sent = theirs.fingerprint;
    const known = sent !== null && agreed !== undefined;
    if (
      thereBare === bare ||
      (known && (sent === agreed.fingerprint || sent === agreed.remoteFingerprint))
    ) {
      return ours(merged);
    }
  }
  if (hereBare === bare && !wordsLost(here, there, agreed?.notes)) {
    const done = await takeOver(theirs, print, deps, fingerprintOf, notes);
    if (done === "deferred") return done;
    const now = repository.get(uid);
    return now === null || sameNotes(now, there) ? "settled" : "ours";
  }
  if (oneGameKept(deps, uid, there, notes)) return "ours";
  keep(deps, merged);
  return "both";
}

/** The agreed content without the cards' own words, by this site's own fingerprint (asOlderTabsRead). */
function agreedContentOf(agreed: SyncedBoard): string {
  const beside = agreed.remoteFingerprint ?? null;
  const worded = Object.keys(agreed.notes ?? {}).length > 0;
  return worded || beside === null || isServerFingerprint(beside) ? agreed.fingerprint : beside;
}

/**
 * The account's version and the one here differ in nothing but the game in
 * progress: no copy of the board for that (Coordinator, 29.11: a tab that
 * had not read the board for hours began a game over the phone's, and the
 * account kept a second board of 219 cards). The game begun later stays
 * here, laterGame says which, with the cards' words of both, and the caller
 * sends the board on their revision. False, and nothing written, when anything
 * else differs.
 */
function oneGameKept(
  deps: SyncDeps,
  uid: string,
  there: Board,
  notes: ReadonlyMap<string, CardNote | null>,
): boolean {
  const here = deps.repository.get(uid);
  if (here === null || !onlyTheGameDiffers(here, there)) return false;
  check(deps);
  const merged = withNotes(here, notes);
  if (laterGame(here, there) === "here") {
    if (!sameBoard(merged, here)) keep(deps, merged);
    return true;
  }
  const { otherPlay: _mine, ...rest } = merged;
  keep(deps, {
    ...rest,
    ...olderBase(here, there),
    play: there.play,
    ...(there.otherPlay === undefined ? {} : { otherPlay: there.otherPlay }),
  });
  return true;
}

/**
 * One content from two copies: what it knows of its list is the older version
 * either knew it at (Coordinator, 14.12), so it never stands on a version
 * newer than what it was edited from. Only for the same list.
 */
export function olderBase(
  here: Board,
  there: Board,
): Pick<Board, "publishedRevision" | "publishedTopicId"> {
  if (here.publishedId !== there.publishedId) return {};
  const mine = here.publishedRevision;
  const theirs = there.publishedRevision;
  if (mine === undefined || theirs === undefined || mine <= theirs) return {};
  return {
    publishedRevision: theirs,
    ...(there.publishedTopicId === undefined ? {} : { publishedTopicId: there.publishedTopicId }),
  };
}

/**
 * Their version is kept here as a copy: written down as seen, before ours goes
 * up. When ours is then refused (too big, a bad field, no network), the next
 * run reads the board as changed here only and sends it again, instead of
 * making one more copy of theirs every run.
 */
function sawTheirs(deps: SyncDeps, theirs: KeptBoard): void {
  check(deps);
  const star = starOf(theirs);
  agree(deps, {
    uid: theirs.uid,
    revision: theirs.revision,
    fingerprint: theirs.fingerprint ?? "",
    ...serverFingerprint(theirs),
    ...(star === null ? {} : { favouriteChangedAt: star.favouriteChangedAt }),
    notes: noteMarks(theirs),
  });
}

/**
 * A marker for a board nothing changed here since the agreement: into this
 * device's trash, and the agreement moved to the marker. Waits for the next
 * run when the board moved while the run was on its way.
 */
async function trashHere(
  uid: string,
  revision: number,
  plannedFingerprint: string | undefined,
  deps: SyncDeps,
  fingerprintOf: (board: Board) => Promise<string>,
): Promise<"carried" | "deferred"> {
  const board = deps.repository.get(uid);
  if (board === null) return "deferred";
  const trashed = trashBoard(board, deps.now());
  const [now, fingerprint] = await Promise.all([fingerprintOf(board), fingerprintOf(trashed)]);
  check(deps);
  const latest = deps.repository.get(uid);
  if (latest === null || !sameBoard(latest, board) || now !== plannedFingerprint) return "deferred";
  if (trashed !== board) keep(deps, trashed);
  agree(deps, { uid, revision, fingerprint, ...agreedOf(board) });
  return "carried";
}

/**
 * A board deleted for good elsewhere goes from here too, with its agreement,
 * unless it moved here since the plan was made: then the next run decides.
 */
async function dropHere(
  uid: string,
  plannedFingerprint: string | undefined,
  deps: SyncDeps,
  fingerprintOf: (board: Board) => Promise<string>,
): Promise<"carried" | "deferred"> {
  const board = deps.repository.get(uid);
  if (board === null) {
    check(deps);
    deps.records.forget(uid);
    return "carried";
  }
  const now = await fingerprintOf(board);
  check(deps);
  const latest = deps.repository.get(uid);
  if (latest === null || !sameBoard(latest, board) || now !== plannedFingerprint) return "deferred";
  deps.repository.remove(uid);
  deps.records.forget(uid);
  return "carried";
}

/**
 * Writes down that this device and the account agree about a board. One the
 * browser refused is held for the visit and gone after a reload, and an
 * agreement on the disk about it would then read as thrown away here: the
 * next run would take it out of the account and off every other device. So
 * its agreement is kept for the visit only. Without one at all, each edit to
 * it would read as changed on both sides and leave one more copy in the
 * account every run. After a reload, the next visit brings the account's
 * copy down instead, or its newer version of an edit.
 */
function agree(deps: SyncDeps, record: SyncedBoard): void {
  if (deps.repository.kept(record.uid)) deps.records.remember(record);
  else if (deps.repository.get(record.uid) !== null) deps.records.remember(record, true);
}

/** What a ranking made of the board says: its tiers, and the cards in them. */
const rankedAs = (board: Board): string =>
  JSON.stringify([
    board.tiers.map(({ uid, label, isPool, position }) => [uid, label, isPool, position]),
    liveItems(board).map(({ uid, tierUid, position, title, imageUrl }) => [
      uid,
      tierUid,
      position,
      title,
      imageUrl,
    ]),
  ]);

/** The index may publish the server's combined content hash after preserving a game.
 * Only a full board read establishes that this device has seen that game. */
function serverFingerprint(incoming: KeptBoard): Pick<SyncedBoard, "remoteFingerprint"> {
  return isServerFingerprint(incoming.fingerprint)
    ? { remoteFingerprint: incoming.fingerprint }
    : {};
}

/**
 * A kept board as one of ours: the account's fields, its star among them
 * when it keeps one, and this device's own set afresh.
 */
function boardOf(incoming: KeptBoard, now: number): Board | null {
  const parsed = parseBoard({ ...incoming, editedAt: incoming.updatedAt || now });
  if (parsed === null) return null;
  // The account never keeps this device's note of its game, whatever it sends.
  const { favouriteChangedAt: _read, playSavedAt: _here, ...rest } = parsed;
  const star = starOf(incoming);
  return {
    ...rest,
    // Read whole: a card it says nothing of has no words there.
    items: rest.items.map((item) => ({ ...item, note: item.note ?? null })),
    favouritedAt: star?.favouritedAt ?? null,
    ...(star === null ? {} : { favouriteChangedAt: star.favouriteChangedAt }),
    arrivedFrom: null,
    publishedEditedAt: null,
    topic: null,
    rankingOf: null,
  };
}

/**
 * The account's copy replaces what is here, uid and all; of the two stars,
 * the one changed later stays. Not when the board here moved while the copy was on its
 * way: writing then would put the account's older version over an edit made
 * a moment ago. The step waits for the next run, where both changes meet.
 * `notes` are the cards' own words both sides come to (meet); theirs without.
 */
async function takeOver(
  incoming: KeptBoard,
  plannedFingerprint: string | undefined,
  deps: SyncDeps,
  fingerprintOf: (board: Board) => Promise<string>,
  notes: ReadonlyMap<string, CardNote | null> = new Map(),
): Promise<"carried" | "deferred"> {
  const existing = deps.repository.get(incoming.uid);
  if (existing === null) {
    await adopt(incoming, false, deps, fingerprintOf);
    return "carried";
  }
  const fresh = boardOf(incoming, deps.now());
  if (fresh === null) throw new Error(`The account's copy of ${incoming.uid} could not be read`);
  const board = await withPictures(fresh, deps);
  // Everything that waits is gathered first: the copy's own fingerprint, and
  // the fingerprint of the board here as it is now. Then the checks, and the
  // writes, with no wait between them: the board read last is the one judged.
  const fingerprint = await fingerprintOf(board);
  const current = deps.repository.get(incoming.uid);
  if (current === null) return "deferred";
  const currentFingerprint = await fingerprintOf(current);
  check(deps);
  const latest = deps.repository.get(incoming.uid);
  if (
    latest === null ||
    !sameBoard(latest, current) ||
    (plannedFingerprint !== undefined && currentFingerprint !== plannedFingerprint)
  ) {
    return "deferred";
  }
  // The star changed later wins; a copy that says nothing of it keeps this one.
  const { favouriteChangedAt: _theirs, ...theirs } = withNotes(board, notes);
  const starred = withStarOf(latest, incoming);
  // Keep presentation settings local. Older backups may omit a copy's provenance.
  keep(deps, {
    ...theirs,
    favouritedAt: starred.favouritedAt,
    ...(starred.favouriteChangedAt === undefined
      ? {}
      : { favouriteChangedAt: starred.favouriteChangedAt }),
    arrivedFrom: latest.arrivedFrom,
    topic: latest.topic,
    ...(latest.topicOff === true ? { topicOff: true } : {}),
    // Held for a moderator is said of the list this device published; the account's copy may name another.
    ...(latest.heldForReview === true && latest.publishedId === board.publishedId
      ? { heldForReview: true }
      : {}),
    ...(latest.awaitingApproval === true && latest.publishedId === board.publishedId
      ? { awaitingApproval: true }
      : {}),
    ...(latest.updateUnderReview === true && latest.publishedId === board.publishedId
      ? { updateUnderReview: true }
      : {}),
    ...(latest.updateRefused !== undefined && latest.publishedId === board.publishedId
      ? { updateRefused: latest.updateRefused }
      : {}),
    takenFrom: board.takenFrom ?? latest.takenFrom,
    ...((board.origin ?? latest.origin) ? { origin: board.origin ?? latest.origin } : {}),
    ...((board.rankingChoice ?? latest.rankingChoice)
      ? { rankingChoice: board.rankingChoice ?? latest.rankingChoice }
      : {}),
    rankingOf: latest.rankingOf,
    // Whether Rankings has it as it stands is known here alone. Without it a copy moved
    // on another device read as up to date here, and Update was never offered.
    ...(latest.rankingOf === null
      ? {}
      : {
          publishedEditedAt:
            !isBehind(latest) && rankedAs(latest) === rankedAs(board)
              ? board.editedAt
              : board.editedAt - 1,
        }),
    // This device's note of its last write of the game: it names that game,
    // so it says nothing of another game the account's copy brings.
    ...(latest.playSavedAt === undefined ? {} : { playSavedAt: latest.playSavedAt }),
    // The same list with other words on its cards is no edit of it: what was sent
    // to the Community stays sent, and Update is not offered for it.
    ...(latest.publishedId === board.publishedId && sameContent(latest, board)
      ? {
          editedAt: latest.editedAt,
          publishedEditedAt: latest.publishedEditedAt,
          publishedEditedAtGuessed: latest.publishedEditedAtGuessed,
        }
      : {}),
  });
  agree(deps, {
    uid: board.uid,
    revision: incoming.revision,
    fingerprint,
    ...serverFingerprint(incoming),
    ...agreedOf(board),
  });
  return "carried";
}

/** Thrown when the browser would not keep a board the account sent. */
export class StorageRefused extends Error {
  constructor() {
    super("this browser would not keep the board");
    this.name = "StorageRefused";
  }
}

/**
 * Writes a board the account sent, or stops the run when the browser has
 * nowhere to put it at all. One held for the visit goes on: its agreement is
 * kept for the visit too, and stopping here would leave a copy made from
 * theirs with nothing written down, so the next run made one more.
 */
function keep(deps: SyncDeps, board: Board): void {
  if (!deps.repository.save(board) && deps.repository.get(board.uid) === null) {
    throw new StorageRefused();
  }
}

/** The same board, field for field: the store hands out a fresh object every time. */
const sameBoard = (left: Board, right: Board): boolean =>
  JSON.stringify(left) === JSON.stringify(right);

/**
 * As itself when it is news from another device; as a copy with a new uid
 * when it lost to the board already here: two boards a person can sort out,
 * a silent overwrite they cannot.
 */
async function adopt(
  incoming: KeptBoard,
  asCopy: boolean,
  deps: SyncDeps,
  fingerprintOf: (board: Board) => Promise<string>,
): Promise<void> {
  const fresh = boardOf(incoming, deps.now());
  if (fresh === null) throw new Error(`The account's copy of ${incoming.uid} could not be read`);
  const board = await withPictures(
    asCopy ? renamed(fresh, incoming.deviceName, deps.nextUid) : fresh,
    deps,
  );
  // The fingerprint before the writes, so nothing waits between the check and them.
  const fingerprint = asCopy ? null : await fingerprintOf(board);
  check(deps);
  keep(deps, board);
  if (asCopy) {
    // Their work lives only in this copy once ours goes up over theirs. One
    // the browser holds for the visit alone, its storage full, goes to the
    // account first: a tab closed after this run loses neither (audit WB06: W08).
    if (!deps.repository.kept(board.uid)) await send(board.uid, null, deps, fingerprintOf);
    return;
  }
  if (fingerprint === null) return;
  agree(deps, {
    uid: board.uid,
    revision: incoming.revision,
    fingerprint,
    ...serverFingerprint(incoming),
    ...agreedOf(board),
  });
}

/** Every uid new, so the copy and the original never meet; where it came from written on it; not the published list. */
function renamed(board: Board, from: string | null, nextUid: NextUid): Board {
  const tierUids = new Map(board.tiers.map((tier) => [tier.uid, nextUid()]));
  const uid = nextUid();
  const itemUids = new Map(board.items.map((item) => [item.uid, nextUid()]));
  return {
    ...board,
    uid,
    // A game this site cannot play cannot be moved to the copy's uids.
    otherPlay: undefined,
    playSavedAt: undefined,
    play:
      board.play === null
        ? null
        : {
            ...board.play,
            ids: board.play.ids.map((id) => itemUids.get(id) ?? id),
            ...(board.play.scope
              ? { scope: board.play.scope.map((id) => tierUids.get(id) ?? id) }
              : {}),
            ...(board.play.into
              ? { into: board.play.into.map((id) => tierUids.get(id) ?? id) }
              : {}),
          },
    arrivedFrom: from,
    publishedId: null,
    publishedRevision: undefined,
    publishedTopicId: undefined,
    rankingOf: null,
    // The star stays with the board kept under the uid it was given for.
    favouritedAt: null,
    favouriteChangedAt: undefined,
    tiers: board.tiers.map((tier) => ({ ...tier, uid: tierUids.get(tier.uid) ?? tier.uid })),
    items: board.items.map((item) => ({
      ...item,
      uid: itemUids.get(item.uid) ?? item.uid,
      tierUid: tierUids.get(item.tierUid) ?? item.tierUid,
    })),
  };
}

/** A card with a picture of the person's own and no address for it yet: the address is looked up, best effort. */
async function withPictures(board: Board, deps: SyncDeps): Promise<Board> {
  const resolve = deps.resolvePicture;
  if (resolve === undefined) return board;
  const items: BoardItem[] = [];
  let changed = false;
  for (const item of board.items) {
    if (
      item.pictureId === null ||
      (item.imageUrl !== null && item.imageUrl.startsWith("https://"))
    ) {
      items.push(item);
      continue;
    }
    const url = await resolve(item.pictureId).catch(() => null);
    items.push(url === null ? item : { ...item, imageUrl: url });
    changed ||= url !== null;
  }
  const withItems = changed ? { ...board, items } : board;
  // The cover's own photo the same way: the account names it by id alone.
  const coverId = board.coverPictureId;
  if (coverId === null || board.coverImageUrl?.startsWith("https://") === true) return withItems;
  const url = await resolve(coverId).catch(() => null);
  return url === null ? withItems : { ...withItems, coverImageUrl: url, coverImageUrls: [url] };
}

/**
 * Drops a published id the account no longer has: a snapshot can vanish
 * without this device (taken down, or unpublished elsewhere), and a board
 * still claiming to be public hides the one switch that would fix it. And
 * the other way round, as the phone's #236 does: a board whose publish went
 * through while its answer never came gets its list back, found by the
 * board's uid the account keeps on it. Whether its list waits for a
 * moderator comes from the account too: only the browser that published
 * heard it in the answer, and every other one showed a link nobody could
 * open. The hold stays this browser's, never sent and never fingerprinted.
 */
async function forgetWhatIsNoLongerPublished(deps: SyncDeps): Promise<void> {
  const boards = deps.repository.all();
  const claimed = boards.filter((board) => board.publishedId !== null);
  const unlinked = boards.filter(lostItsList);
  if (claimed.length === 0 && unlinked.length === 0) return;
  const theirs = await deps.api.published();
  if (theirs === null) return;
  check(deps);
  const byId = new Map(theirs.map((entry) => [entry.id, entry]));
  // Match the exact local pictures against the public summary. No board is
  // written until the account and the snapshot are checked again below.
  const knownArt = await Promise.all(
    claimed.map(async (board) => {
      const entry = byId.get(board.publishedId ?? "");
      if (!entry?.art) return null;
      return { board, art: await matchPublicArt(board, entry.id, entry.art) };
    }),
  );
  check(deps);
  const ids = new Set(byId.keys());
  // Read again after the wait: a board may have moved here meanwhile, and
  // only the publication is this step's to change, and only while it is still the one
  // that was asked about. Everything else is kept as it is now.
  const gone = claimed.flatMap((asked) => {
    const board = deps.repository.get(asked.uid);
    const id = board?.publishedId ?? null;
    return board !== null && id !== null && id === asked.publishedId && !ids.has(id) ? [board] : [];
  });
  // Private again, the board is one's own: the name publishing put on it
  // goes, or Your lists would take it for a copy of somebody else's.
  const changed = gone.map((board) => setPublished(board, null, null, deps.now()));
  // A hold the account says otherwise of, on the list that was asked about,
  // and only while no publish answer has said it since.
  for (const asked of claimed) {
    const board = deps.repository.get(asked.uid);
    const entry = byId.get(asked.publishedId ?? "");
    if (board === null || entry === undefined || board.publishedId !== asked.publishedId) continue;
    const held = board.heldForReview === true;
    if (held !== (asked.heldForReview === true)) continue;
    if (held !== (entry.underReview === true)) changed.push(setHeld(board, !held));
  }
  // The same for a list waiting for approval: staff let it in, or it waits.
  for (const asked of claimed) {
    const entry = byId.get(asked.publishedId ?? "");
    const at = changed.findIndex((one) => one.uid === asked.uid);
    const board = at === -1 ? deps.repository.get(asked.uid) : changed[at]!;
    if (board === null || entry === undefined || board.publishedId !== asked.publishedId) continue;
    const waits = board.awaitingApproval === true;
    if (waits !== (asked.awaitingApproval === true)) continue;
    if (waits === (entry.awaitingApproval === true)) continue;
    if (at === -1) changed.push(setAwaiting(board, !waits));
    else changed[at] = setAwaiting(board, !waits);
  }
  // And for an Update held for staff: let out, refused with a reason, or
  // still waiting (CONTRACT, Updates held for staff), again only while no
  // publish answer has said otherwise since the account was asked.
  for (const asked of claimed) {
    const entry = byId.get(asked.publishedId ?? "");
    const at = changed.findIndex((one) => one.uid === asked.uid);
    const board = at === -1 ? deps.repository.get(asked.uid) : changed[at]!;
    if (board === null || entry === undefined || board.publishedId !== asked.publishedId) continue;
    if (
      (board.updateUnderReview === true) !== (asked.updateUnderReview === true) ||
      !sameRefusal(board.updateRefused ?? null, asked.updateRefused ?? null)
    ) {
      continue;
    }
    const next = setUpdateReview(
      board,
      entry.updateUnderReview === true,
      entry.updateRefused ?? null,
    );
    if (next === board) continue;
    if (at === -1) changed.push(next);
    else changed[at] = next;
  }
  // A board that came from the account knows its list but not when it went
  // out (boardOf leaves that empty): the list's own time tells, as for a board
  // getting its list back. Without it the board read as sent for ever, and a
  // change made since never offered Update (Danylo's games, 176 cards to 149, 23.11).
  for (const asked of claimed) {
    const entry = byId.get(asked.publishedId ?? "");
    if (entry === undefined) continue;
    const at = changed.findIndex((one) => one.uid === asked.uid);
    const board = at === -1 ? deps.repository.get(asked.uid) : changed[at]!;
    if (board === null || board.publishedId !== entry.id || board.publishedEditedAt !== null) {
      continue;
    }
    // Other cards than went out are a change to send whenever the list went
    // out: someone may have put the list out again since from its old cards.
    const differs = entry.itemCount !== undefined && entry.itemCount !== liveItems(board).length;
    // Otherwise a guess, which the board's page checks against the list.
    const dated: Board = differs
      ? { ...board, publishedEditedAt: board.editedAt - 1 }
      : {
          ...board,
          publishedEditedAt: Math.min(board.editedAt, entry.updatedAt),
          publishedEditedAtGuessed: true,
        };
    if (at === -1) changed.push(dated);
    else changed[at] = dated;
  }
  for (const [uid, entry] of relinks(unlinked, theirs, deps.repository.all())) {
    const board = deps.repository.get(uid);
    if (board === null || !lostItsList(board)) continue;
    // Its own edit time stays, as on the phone: an edit made after the list
    // went out still reads as not sent, and Update has it to send.
    changed.push(
      setHeld(
        {
          ...board,
          publishedId: entry.id,
          publishedEditedAt: Math.min(board.editedAt, entry.updatedAt),
          publishedEditedAtGuessed: true,
        },
        entry.underReview === true,
      ),
    );
    const now = changed[changed.length - 1]!;
    changed[changed.length - 1] = setUpdateReview(
      setAwaiting(now, entry.awaitingApproval === true),
      entry.updateUnderReview === true,
      entry.updateRefused ?? null,
    );
  }
  for (const match of knownArt) {
    if (
      !match ||
      match.board.publishedCollage === match.art ||
      deps.repository.get(match.board.uid) !== match.board
    )
      continue;
    const at = changed.findIndex((one) => one.uid === match.board.uid);
    const board = changed[at] ?? match.board;
    const { publishedCollage: _previous, ...rest } = board;
    const next = match.art ? { ...rest, publishedCollage: match.art } : rest;
    if (at < 0) changed.push(next);
    else changed[at] = next;
  }
  if (changed.length > 0) deps.repository.saveAll(changed);
}

/** A board that may have lost its list: out as nothing, and with the section every publish needs. */
const lostItsList = (board: Board): boolean =>
  board.publishedId === null &&
  board.rankingOf === null &&
  board.deletedAt === null &&
  board.category !== null &&
  board.category !== "";

/**
 * The list each board gets back, by board uid: only a list no board here
 * claims, and only when the account names a single one for the board.
 */
function relinks(
  unlinked: readonly Board[],
  theirs: readonly PublishedEntry[],
  boards: readonly Board[],
): Map<string, PublishedEntry> {
  const waiting = new Set(unlinked.map((board) => board.uid));
  const claimed = new Set(boards.flatMap((board) => board.publishedId ?? []));
  const found = new Map<string, PublishedEntry[]>();
  for (const entry of theirs) {
    if (entry.boardUid === null || !waiting.has(entry.boardUid) || claimed.has(entry.id)) continue;
    found.set(entry.boardUid, [...(found.get(entry.boardUid) ?? []), entry]);
  }
  const single = new Map<string, PublishedEntry>();
  for (const [uid, entries] of found) {
    const [only] = entries;
    if (entries.length === 1 && only !== undefined) single.set(uid, only);
  }
  return single;
}

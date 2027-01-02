import type { AccountAction } from "../../api/client";
import type { AddedCard } from "../../api/community";
import { errorOf } from "../../api/errors";
import type { Published, PublishRequest } from "../../api/lists";
import { publishedListOf } from "../../api/lists";
import { isOwnList, type PublishedList } from "../../api/types";
import type { Session } from "../../app/session";
import { captureAccountAction } from "../../lib/accountAction";
import { published } from "../../lib/usageEvents";
import { keepListRanking, loadListAsWritten, loadTopic, withdrawListRanking } from "../../lib/api";
import { boundToSource } from "./copiedPublication";
import { copyRankingOf } from "./copyRanking";
import {
  isOut,
  setAwaiting,
  setUpdateReview,
  setHeld,
  setPublished,
  setPublishedBase,
  sentAsItIs,
  setRanking,
  setTopic,
  settleTopic,
  topicSent,
  type Board,
  type BoardTopic,
} from "./model";
import { publishRequestOf } from "./publish";
import { NOT_ANSWERED, thoughtsToPublish, thoughtsToSend, withThoughts } from "./thoughts";
import {
  firstSwitch,
  forgetThoughts,
  landThoughts,
  settleAnswers,
  readThoughts,
  setFirstSwitch,
  thoughtsKey,
  thoughtsOf,
  type ThoughtsDeps,
} from "./thoughtsKept";
import { sameAsPublished } from "./publishedChanges";
import { forgetLegacyRevision, markRevisionToGoOver, revisionToGoOver } from "./publishedRevision";
import {
  beginRun,
  cancelRun,
  changeRun,
  endRun,
  onItsWay,
  markElsewhere,
  presses,
  probed,
  probing,
  retrying,
  runOf,
  sayDone,
  sendsStarted,
  useRun,
  type Compare,
  type CompareKind,
  type PublishBusy,
  type PublishFailure,
  type RunDone,
} from "./publicationRuns";

export type { PublishBusy, PublishFailure } from "./publicationRuns";
import { sentTopic, settledTopic, type FindTopic } from "./topic";

export type PublishBoard = (request: PublishRequest, action: AccountAction) => Promise<Published>;
export type RepublishBoard = (
  id: string,
  request: PublishRequest,
  action: AccountAction,
) => Promise<Published>;
export type UnpublishBoard = (id: string, action?: AccountAction) => Promise<void>;

export interface PublishingDeps {
  publish: PublishBoard;
  republish: RepublishBoard;
  unpublish: UnpublishBoard;
  loadOriginal?: typeof loadListAsWritten;
  /** Takes one's ranking of a list down; the site's own unless told otherwise. */
  withdraw?: (listId: string, action?: AccountAction) => Promise<unknown>;
  /** Puts one's ranking of a list among its Rankings (K3); the site's own unless told otherwise. */
  rank?: typeof keepListRanking;
  /**
   * One's own list as it stands, the author's view: what an older server's
   * bare 409 LIST_CHANGED is compared with. The site's own read unless told otherwise.
   */
  readList?: (id: string) => Promise<PublishedList>;
  /**
   * Sends the board's Update with no base to learn which version of its list
   * it says (CONTRACT, An Update's outcome, the quiet probe); the site's own
   * republish on the site, none elsewhere unless given.
   */
  probe?: RepublishBoard;
  /**
   * Who sees the words on the cards of a list of one's own (CONTRACT
   * «Показать мои мысли»). Without it nothing is ever said of them.
   */
  thoughts?: ThoughtsDeps;
}

/**
 * The list revision an Update of `board` was edited from, sent as its
 * `baseRevision` (CONTRACT, An Update's outcome): the one an older server's
 * refusal named, which the open window's Update goes over; or the one the
 * board keeps with its content, in the account too. Null when not known: the
 * server then answers unchanged or shows the list, never writing blind. What
 * this browser kept by board before 14.12.2026 is not read: it never said
 * which list it was for, and a board published again elsewhere as another
 * list would send a number of the old one (review 14.12, 5).
 */
export function baseRevisionOf(board: Board): number | null {
  const over = revisionToGoOver(board.uid);
  if (over !== null) return over;
  return board.publishedRevision ?? null;
}

/** A key of its own for each press of Update (CONTRACT, An Update's outcome). */
export function newUpdateKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** The list as the author reads it, to compare a board with. */
const readOwnList = (id: string): Promise<PublishedList> => loadListAsWritten(id);

/**
 * The quiet probe (CONTRACT, An Update's outcome; Coordinator, 14.12): a
 * public board that does not know which version of its list it says, come
 * from another device or kept before the account knew, sends its Update once
 * on this visit with no base. The server writes nothing either way: a list
 * that says the same answers its revision, which the board keeps with its
 * content and the account with it; anything else, and any failure, is kept
 * quiet until the person presses Update.
 */
export async function probeBase(
  latest: () => Board,
  keep: (board: Board) => void,
  probe: RepublishBoard,
  action: AccountAction,
): Promise<void> {
  const board = latest();
  const listId = board.publishedId;
  if (probing.off || listId === null || baseRevisionOf(board) !== null) return;
  if (probed.has(board.uid)) return;
  const request = publishRequestOf(board);
  if (request === null) return;
  probed.add(board.uid);
  const sends = sendsStarted.get(board.uid) ?? 0;
  try {
    const answer = await probe(
      listId,
      { ...request, boardUid: board.uid, baseRevision: null, updateKey: newUpdateKey() },
      action,
    );
    // An older Proxy answers without an outcome: it takes no base, so nothing
    // it says is kept and no board is asked again on this visit.
    if (answer.outcome === undefined) {
      probing.off = true;
      return;
    }
    const after = latest();
    if (
      answer.outcome !== "unchanged" ||
      answer.revision === undefined ||
      !action.isCurrent() ||
      after.publishedId !== listId ||
      // Learnt meanwhile, or an Update went out since: its answer is the newer word.
      baseRevisionOf(after) !== null ||
      (sendsStarted.get(board.uid) ?? 0) !== sends
    ) {
      return;
    }
    // The board's content, as it was asked about, says what the list says.
    const based = setPublishedBase(after, answer.revision, answer.topicId);
    keep(after.editedAt === board.editedAt ? sentAsItIs(based) : based);
  } catch {
    // Not the same, or not answered: said only when the person presses Update.
  }
}

/**
 * The board went public, was sent again, or came down; or the backend kept
 * it as one's ranking of the list it was saved from, or kept it out of the
 * feed until a moderator looks (`held`). The page says so.
 */
export type OnPublished = (
  what:
    | "published"
    | "updated"
    | "unpublished"
    | "ranking"
    | "held"
    | "awaiting"
    | "updatedAwaiting"
    | "updateUnderReview",
  id: string | null,
  /** Pictures from other sites the backend left out of this publish (QA S11). */
  dropped?: number,
) => void;

/**
 * Where a publish stands, kept by the board's page: the header's button and
 * the settings sheet press the same one, so a refusal met on the board is
 * there to read when the sheet opens on it.
 */
export interface PublicationState {
  /** The board and the account it is kept for (publicationRuns.runKey). */
  key: string;
  busy: PublishBusy;
  /** Tried three times without a connection: waiting for one (BRIEF, 4). */
  waiting: boolean;
  /** When the send on its way began (ms); 0 when none is. */
  since: number;
  failure: PublishFailure | null;
  /** The backend said the copy goes out only as one's ranking of this list (409 RANK_INSTEAD). */
  rankInstead: string | null;
  /** Said on the button for a moment after an Update (Designer, 14.12). */
  done: RunDone | null;
  /** An Update met the list saying something else; nothing sent over it yet. */
  changedElsewhere: CompareKind | null;
  /** The comparison window's matter while it is open (CONTRACT, An Update's outcome). */
  compare: Compare | null;
  setBusy: (busy: PublishBusy) => void;
  setFailure: (failure: PublishFailure | null) => void;
  setRankInstead: (listId: string | null) => void;
}

/**
 * Where the board's publishing stands for `key` (the board and the account),
 * kept outside the page (publicationRuns): a send goes on after the page
 * that pressed it is left, and the page met again shows it still going.
 */
export function usePublicationState(key: string): PublicationState {
  const run = useRun(key);
  return {
    key,
    busy: run.busy,
    waiting: run.waiting,
    since: run.since,
    failure: run.failure,
    rankInstead: run.rankInstead,
    done: run.done,
    changedElsewhere: run.changedElsewhere,
    compare: run.compare,
    setBusy: (busy) => changeRun(key, { busy }),
    setFailure: (failure) => changeRun(key, { failure }),
    setRankInstead: (rankInstead) => changeRun(key, { rankInstead }),
  };
}

export interface PublicationContext {
  /** The board as it is right now, for a change made after a wait on the network. */
  latest: () => Board;
  keep: (board: Board) => void;
  publishing: PublishingDeps | null;
  account: Session["account"];
  onPublished: OnPublished;
  now: () => number;
  findTopic?: FindTopic;
}

export interface PublicationActions {
  /**
   * Out it goes, at the press, with nothing more to confirm (Danylo, 16.11):
   * what it will be was said on the button. A copy of somebody else's list
   * goes into that list's Rankings; a copy of one's own list goes out as a
   * list (`ownSource`, found when its list is read). True once it is out.
   */
  send: (
    what: "published" | "updated",
    given?: AccountAction | null,
    ownSource?: PublishedList,
    /** Replace published version: the revision of the list the person was shown. */
    over?: number,
  ) => Promise<boolean>;
  /**
   * Replace published version (CONTRACT, An Update's outcome): the board as
   * it is over the version of the list shown in the comparison, a press of
   * its own. True once it is out.
   */
  replace: (revision: number) => Promise<boolean>;
  /** Keep editing: the comparison closes, nothing is sent or allowed, the dot stays. */
  keepEditing: () => void;
  /** The board as one's ranking of a list (K3, K4); true once it is in. */
  rankCopy: (listId: string, given?: AccountAction | null) => Promise<boolean>;
  /** Down from Community or the Rankings; true once it is down, or was already. */
  takeDown: () => Promise<boolean>;
}

/** Publish, Update, Show in Rankings and Take it down, the same from the board's header and its sheet. */
export function publicationActions(
  state: PublicationState,
  {
    latest,
    keep,
    publishing,
    account,
    onPublished,
    now,
    findTopic = loadTopic,
  }: PublicationContext,
): PublicationActions {
  const { key, setBusy, setFailure, setRankInstead } = state;
  const me = account?.kind === "signedIn" ? account : null;

  // A topic of one's own that waits is asked about, as the phone asks when its
  // picker opens; the answer lands only if the board still has that topic.
  const settle = (topic: BoardTopic | null, action: AccountAction) => {
    if (topic === null || topic.id === null || topic.waiting !== true) return;
    void settledTopic(topic, findTopic).then((decided) => {
      if (!action.isCurrent()) return;
      const current = latest();
      if (decided !== topic && current.topic?.id === topic.id) {
        keep(settleTopic(current, decided));
      }
    });
  };

  // The topic the list sits under, as the answer said it, for a board that
  // chose none: learnt, never sent back, and only one of the board's own
  // section. One chosen here, or taken off here, is not touched.
  const learn = (topicId: string | null, action: AccountAction) => {
    const mayLearn = (board: Board) =>
      board.topicOff !== true && (board.topic === null || board.topic.learned === true);
    if (topicId === null) {
      const current = latest();
      if (mayLearn(current) && current.topic !== null) keep(settleTopic(current, null));
      return;
    }
    findTopic(topicId).then(
      (topic) => {
        if (!action.isCurrent()) return;
        const current = latest();
        if (!mayLearn(current)) return;
        const fits = topic.status === "approved" && topic.section === current.category;
        keep(settleTopic(current, fits ? { id: topic.id, name: topic.name, learned: true } : null));
      },
      () => undefined,
    );
  };

  const send: PublicationActions["send"] = async (what, given, ownSource, over) => {
    const action = given ?? (me === null ? null : captureAccountAction(me.uid));
    if (me === null || !action?.isCurrent() || action.uid !== me.uid) return false;
    const current = latest();
    sendsStarted.set(current.uid, (sendsStarted.get(current.uid) ?? 0) + 1);
    // Out as one's ranking of a list: sent again as that ranking, with the
    // cards of one's own, never as a publish, which would take them away.
    if (current.rankingOf !== null && current.publishedId === null) {
      return rankCopy(current.rankingOf, action);
    }
    if (ownSource === undefined && current.takenFrom !== null && current.publishedId === null) {
      return rankCopy(current.takenFrom, action);
    }
    const request = publishRequestOf(current);
    if (request === null || publishing === null) return false;
    // On its way in the background: the press is answered at once, the board
    // stays open to edit, and the page may be left (BRIEF, 1). It sends the
    // board as it is now; a change made meanwhile waits for the next Update.
    // A board already out goes as an Update whichever press sent it, and says
    // so all the way (QA 14.12, H8: Publishing… showed while another tab's
    // answer made this board look published).
    const signal = beginRun(
      key,
      what === "published" && current.publishedId === null ? "publishing" : "updating",
    );
    const waiting = (now: boolean) => {
      if (!signal.aborted) changeRun(key, { waiting: now });
    };
    // The list says what the board said at the press already (CONTRACT, An
    // Update's outcome: unchanged): nothing was written, the board's content
    // stands on the list's revision, and the button says Up to date. A change
    // made since the press is still there to send, on that revision.
    const upToDate = (revision: number | undefined, topicId?: string | null) => {
      const after = setPublishedBase(latest(), revision, topicId);
      forgetLegacyRevision(current.uid);
      const sent = sentAsItIs(after);
      keep(
        after.editedAt === current.editedAt
          ? sent
          : { ...sent, publishedEditedAt: current.editedAt },
      );
      changeRun(key, { compare: null });
      sayDone(key, "upToDate");
      return true;
    };
    // The words on the cards: a first publication says how the switch stands,
    // an Update only those others see already and the ones the person answered
    // for. Not known what the server shows, nothing is said and nothing added.
    const thoughts = publishing.thoughts;
    const wordsKey = (listId: string) => thoughtsKey(action.uid, listId);
    const wordsOut = (listId: string) => {
      const { own, answered } = thoughtsOf(wordsKey(listId));
      return thoughtsToSend(current, own ?? null, answered);
    };
    const notes =
      thoughts === undefined
        ? undefined
        : current.publishedId === null
          ? // A copy of one's own list is published from a window without the
            // switch: nothing was chosen, and nothing is said.
            ownSource === undefined
            ? thoughtsToPublish(current, firstSwitch(current.uid))
            : undefined
          : wordsOut(current.publishedId);
    const answeredAt =
      current.publishedId === null
        ? NOT_ANSWERED
        : thoughtsOf(wordsKey(current.publishedId)).answered;
    const landed = (listId: string, sent: typeof notes, answer: Published) => {
      if (thoughts === undefined) return;
      setFirstSwitch(current.uid, false);
      const own = thoughtsOf(wordsKey(listId)).own;
      const told = sent !== undefined || (own !== undefined && own.show !== true);
      if (told && answer.outcome !== "unchanged") {
        const waits = answer.updateUnderReview === true;
        landThoughts(wordsKey(listId), { sent, said: answer.notes, waits }, answeredAt);
        return;
      }
      settleAnswers(wordsKey(listId), answeredAt);
      void readThoughts(wordsKey(listId), listId, thoughts, action);
    };
    try {
      // The board's uid goes with every send, as the phone's does: a first
      // publish lost to a reload gets its list back, and a replace keeps it.
      const bare =
        ownSource === undefined
          ? { ...request, boardUid: current.uid }
          : boundToSource({ ...request, boardUid: current.uid }, ownSource);
      const outgoing = withThoughts(bare, notes);
      const publishedId = current.publishedId;
      const replacing = what === "updated" && publishedId !== null;
      // One body and one key for the press, sent again as they are after a
      // lost answer, so the list never takes it twice; the version it was
      // edited from, or none, always said (CONTRACT, An Update's outcome).
      // Replace published version stands on the version the person was shown.
      // Try again after a failure, nothing edited since, is the same press.
      const pressed = presses.get(key);
      const same =
        pressed !== undefined &&
        pressed.listId === publishedId &&
        pressed.editedAt === current.editedAt &&
        pressed.over === over &&
        // Hidden or answered for meanwhile, it is another press.
        JSON.stringify(pressed.body.notes) === JSON.stringify(notes)
          ? pressed.body
          : null;
      const body = replacing
        ? (same ?? {
            ...outgoing,
            baseRevision: over ?? baseRevisionOf(current),
            updateKey: newUpdateKey(),
          })
        : outgoing;
      if (replacing) {
        presses.set(key, { listId: publishedId, editedAt: current.editedAt, over, body });
      }
      let answer = await retrying(
        () =>
          onItsWay(
            key,
            replacing
              ? publishing.republish(publishedId, body, action)
              : publishing.publish(outgoing, action),
          ),
        signal,
        waiting,
      );
      if (!action.isCurrent() || signal.aborted) return false;
      presses.delete(key);
      // Out already: an earlier publish made the list and its answer was lost
      // on the way. Nothing of this one was written, so the board goes again
      // over that list's link, or the edits since would never reach it.
      let sentWords = notes;
      if (answer.existing === true && answer.ranking !== true) {
        const id = answer.id;
        if (thoughts !== undefined && notes?.show !== undefined) {
          // Nor was the switch: the list keeps the one it was made with until it is told.
          const own = await thoughts.load(id, action);
          if (own.show !== notes.show) {
            await thoughts.change(
              id,
              notes.show ? { show: true, version: own.version } : { show: false },
              action,
            );
          }
          sentWords = { cards: notes.cards };
        } else if (thoughts !== undefined && notes === undefined) {
          // Erased since that first publish: said by name, or the list keeps what it got then.
          sentWords = { cards: [] };
        }
        // Over that list as it is: the revision the answer named.
        const again = {
          ...withThoughts(bare, sentWords),
          baseRevision: answer.revision ?? null,
          updateKey: newUpdateKey(),
        };
        answer = await retrying(
          () => onItsWay(key, publishing.republish(id, again, action)),
          signal,
          waiting,
        );
        if (!action.isCurrent() || signal.aborted) return false;
      }
      if (answer.ranking !== true) landed(replacing ? publishedId : answer.id, sentWords, answer);
      if (replacing && answer.outcome === "unchanged") {
        return upToDate(answer.revision, answer.topicId);
      }
      // What the next Update stands on: the revision this one wrote, kept with
      // the board's content; what this browser kept before is read no more.
      if (answer.ranking !== true) forgetLegacyRevision(current.uid);
      const after = latest();
      // The cards as they came from the list they were saved from: the
      // backend kept them as one's ranking of it, which has no id of its own.
      const ranking = answer.ranking === true;
      // Kept out of the feed until a moderator looks: its link works for nobody yet.
      const waits = !ranking && answer.underReview === true;
      // New and out by its link, in no feed until staff approve it (26.11.2026).
      const awaits = !ranking && !waits && answer.awaitingApproval === true;
      // An Update kept but waiting for staff: others still see the list as it
      // was (Updates held for staff, 29.11.2026). Publishing ends a refusal.
      const reviewed = !ranking && !waits && !awaits && answer.updateUnderReview === true;
      const out = ranking
        ? setRanking(after, answer.id, now())
        : setPublishedBase(
            setUpdateReview(
              setAwaiting(
                setHeld(
                  setPublished(after, answer.id, me.displayName ?? after.authorName, now()),
                  waits,
                ),
                awaits,
              ),
              reviewed,
              null,
            ),
            answer.revision,
            answer.topicId,
          );
      // A name proposed with it is a topic now, waiting for a moderator,
      // unless another was chosen while the request was on its way.
      const sent =
        ranking || after.topic !== current.topic
          ? out
          : settleTopic(
              current.topicOff === true ? topicSent(out) : out,
              sentTopic(current.topic, answer.topicId),
            );
      // A change made while the request was on its way was not in it: the
      // published copy is behind it, and Update still has it to send.
      keep(
        after.editedAt === current.editedAt
          ? sent
          : { ...sent, publishedEditedAt: sent.editedAt - 1 },
      );
      changeRun(key, { compare: null });
      onPublished(
        ranking
          ? "ranking"
          : waits
            ? "held"
            : awaits
              ? what === "published"
                ? "awaiting"
                : "updatedAwaiting"
              : reviewed
                ? "updateUnderReview"
                : what,
        answer.id,
        ranking ? 0 : (answer.droppedPictures ?? 0),
      );
      // A list out, held for a moderator too; an update or a ranking is no new one.
      if (what === "published" && !ranking) published();
      // Updated, then Up to date, on the button; nothing else is said (Designer, 14.12).
      if (what === "updated" && !ranking) sayDone(key, "updated");
      // The backend may have filed it under an approved topic of that name.
      if (sent.topic !== current.topic) settle(sent.topic, action);
      // Said nothing of a topic, the list kept its own, a moderator's move
      // into one too: the board learns it, as the published copy has it.
      const kept = answer.topicId;
      const unchosen = sent.topic === null || sent.topic.learned === true;
      if (!ranking && unchosen && sent.topicOff !== true && kept !== undefined) {
        learn(kept === "" ? null : kept, action);
      }
      return true;
    } catch (reason: unknown) {
      // Taken down while on its way: what was asked for is done, nothing to say.
      if (!action.isCurrent() || signal.aborted) return false;
      const error = errorOf(reason);
      // Answered for good: the next press is a new one.
      if (error.kind === "sourceChanged" || error.kind === "notFound") presses.delete(key);
      // Taken down elsewhere (its page, /me, the phone): the board is no longer
      // public, and its row says so; Publish sends it out anew.
      if (what === "updated" && error.kind === "notFound") {
        keep(setPublished(latest(), null, null, now()));
        if (current.publishedId !== null) forgetThoughts(wordsKey(current.publishedId));
        forgetLegacyRevision(current.uid);
        changeRun(key, { compare: null, changedElsewhere: null });
      }
      // The list says something else than the board, and the board was edited
      // from an older version of it, or cannot say which (CONTRACT, An
      // Update's outcome): nothing was written. The person compares the two in
      // the window the page opens on it; the button's dot says so meanwhile.
      // Replace met the list changed again: the window says that too.
      if (what === "updated" && error.kind === "sourceChanged" && error.outcome !== undefined) {
        const shown = error.published as PublishedList;
        changeRun(key, {
          compare: {
            kind: error.outcome,
            published: publishedListOf(shown),
            again: over !== undefined,
          },
          changedElsewhere: error.outcome,
        });
        markElsewhere(key, {
          kind: error.outcome,
          listId: current.publishedId ?? "",
          revision: current.publishedRevision ?? null,
        });
        setFailure({
          error: { kind: "sourceChanged", revision: error.revision, outcome: error.outcome },
          on: "update",
        });
        return false;
      }
      // Replace met no answer or a refusal: the comparison closes, so what
      // is said is seen; the next press compares again.
      if (over !== undefined) changeRun(key, { compare: null });
      // An older server's bare refusal (before 14.12.2026): a list that shows
      // the board as it was pressed is no change, Up to date. Otherwise the
      // Publish window says so, and its Update alone goes over that revision.
      if (
        what === "updated" &&
        error.kind === "sourceChanged" &&
        error.revision !== undefined &&
        current.publishedId !== null
      ) {
        const list = await (publishing.readList ?? readOwnList)(current.publishedId).catch(
          () => null,
        );
        if (!action.isCurrent() || signal.aborted) return false;
        if (list !== null && (await sameAsPublished(current, list).catch(() => false))) {
          return upToDate(list.revision ?? error.revision);
        }
        markRevisionToGoOver(current.uid, error.revision);
        changeRun(key, { changedElsewhere: "conflict" });
      }
      // A topic of one's own that a moderator turned down meanwhile is not
      // open any more: the board forgets it, and the next try goes without.
      if (error.kind === "invalid" && error.code === "TOPIC_UNAVAILABLE") {
        keep(setTopic(latest(), null, now()));
      }
      // Somebody else's list, changed: it goes out only as one's ranking of it.
      if (error.kind === "rankInstead") setRankInstead(error.listId);
      else setFailure({ error, on: what === "published" ? "publish" : "update" });
      return false;
    } finally {
      endRun(key, signal);
    }
  };

  // Replace published version (CONTRACT, An Update's outcome): the board as
  // it is, over the version the person was shown, with a press of its own.
  const replace: PublicationActions["replace"] = (revision) =>
    send("updated", null, undefined, revision);

  // Keep editing: nothing sent and nothing allowed; the dot stays on Update.
  const keepEditing: PublicationActions["keepEditing"] = () => {
    changeRun(key, { compare: null });
    const said = runOf(key).failure;
    if (said?.error.kind === "sourceChanged") setFailure(null);
  };

  /**
   * The board as one's ranking of the list it was saved from (K3, K4): the
   * list's cards in their places, the board's others as cards of one's own.
   * Every send carries them all, since a ranking sent without them loses them.
   */
  const rankCopy: PublicationActions["rankCopy"] = async (listId, given) => {
    const action = given ?? (me === null ? null : captureAccountAction(me.uid));
    if (!action?.isCurrent() || publishing === null) return false;
    setRankInstead(null);
    setFailure(null);
    setBusy("publishing");
    let added: readonly AddedCard[] = [];
    try {
      const source = await (publishing.loadOriginal ?? loadListAsWritten)(listId);
      if (!action.isCurrent()) return false;
      const current = latest();
      // Made the ranking of a list it was not saved from, it has no places of the list's to keep.
      const ranking = copyRankingOf(
        current.takenFrom === listId
          ? current
          : { ...current, takenFrom: listId, origin: undefined },
        source,
      );
      // A copy of one's own list goes out as a list, as it always could.
      if (isOwnList(source, action.uid) && current.publishedId === null) {
        setBusy("idle");
        return await send("published", action, source);
      }
      if (ranking === null || isOwnList(source, action.uid)) {
        setFailure({ error: { kind: "invalid", detail: null, code: null }, on: "publish" });
        return false;
      }
      added = ranking.addedCards;
      await (publishing.rank ?? keepListRanking)(source, ranking.rows, action, {
        addedCards: ranking.addedCards,
        tierLabels: ranking.tierLabels,
      });
      if (!action.isCurrent()) return false;
      const after = latest();
      const out = setRanking(after, listId, now());
      // A change made while the ranking was on its way was not in it.
      keep(
        after.editedAt === current.editedAt ? out : { ...out, publishedEditedAt: out.editedAt - 1 },
      );
      onPublished("ranking", listId, 0);
      return true;
    } catch (reason: unknown) {
      if (!action.isCurrent()) return false;
      setFailure({ error: errorOf(reason), on: "publish", ranking: added });
      return false;
    } finally {
      setBusy("idle");
    }
  };

  // Down, the board is one's own again: the name publishing put on it goes, or
  // Your lists would take it for a copy of somebody else's. A ranking down
  // keeps the author's name: the cards are still theirs.
  const down = (action: AccountAction) => {
    // Another account here by now: its section has no such board, and the
    // board this page held would be kept there as its own (audit WB02/W04).
    if (!action.isCurrent()) return false;
    const at = now();
    const was = latest();
    keep(was.rankingOf !== null ? setRanking(was, null, at) : setPublished(was, null, null, at));
    // Out again later, it is a new list: no revision of this one stands under it.
    forgetLegacyRevision(was.uid);
    if (was.publishedId !== null) forgetThoughts(thoughtsKey(action.uid, was.publishedId));
    presses.delete(key);
    changeRun(key, { changedElsewhere: null, compare: null, done: null });
    onPublished("unpublished", null);
    return true;
  };
  const takeDown: PublicationActions["takeDown"] = async () => {
    const current = latest();
    if (!isOut(current) || publishing === null) return false;
    // Taken down as the account that pressed it, and kept only while it is still here.
    const action = me === null ? null : captureAccountAction(me.uid);
    if (action === null || !action.isCurrent()) return false;
    // An Update on its way stops (BRIEF, 6): no more tries, and its answer is
    // not kept. A request already sent is let finish first, or the server
    // could write the list back after taking it down.
    setBusy("unpublishing");
    await cancelRun(key);
    setBusy("unpublishing");
    setFailure(null);
    try {
      if (current.rankingOf !== null) {
        await (publishing.withdraw ?? withdrawListRanking)(current.rankingOf, action);
      } else if (current.publishedId !== null) {
        await publishing.unpublish(current.publishedId, action);
      }
      return down(action);
    } catch (reason: unknown) {
      if (!action.isCurrent()) return false;
      // Already gone is what was asked for.
      const error = errorOf(reason);
      if (error.kind === "notFound") return down(action);
      setFailure({ error, on: "takeDown" });
      return false;
    } finally {
      setBusy("idle");
    }
  };

  return { send, replace, keepEditing, rankCopy, takeDown };
}

/** The page others see of what went out: the list in Community, or the Rankings of the list it ranks. */
export function publishedPath(board: Board): string | null {
  if (!isOut(board) || board.heldForReview === true) return null;
  return `/l/${encodeURIComponent(board.publishedId ?? board.rankingOf ?? "")}`;
}

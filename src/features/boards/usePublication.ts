import type { AccountAction } from "../../api/client";
import type { AddedCard } from "../../api/community";
import { ApiFailure, errorOf } from "../../api/errors";
import type { Published, PublishRequest } from "../../api/lists";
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
  setRanking,
  setTopic,
  settleTopic,
  topicSent,
  type Board,
  type BoardTopic,
} from "./model";
import { publishRequestOf } from "./publish";
import {
  markPublishedRevision,
  markRevisionToGoOver,
  publishedRevisionOf,
  revisionToGoOver,
} from "./publishedRevision";
import {
  beginRun,
  cancelRun,
  changeRun,
  endRun,
  onItsWay,
  retrying,
  useRun,
  type PublishBusy,
  type PublishFailure,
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
  /** One's own list's revision as it stands; the site's own read unless told otherwise. */
  readRevision?: (id: string) => Promise<number | undefined>;
}

const readListRevision = (id: string): Promise<number | undefined> =>
  loadListAsWritten(id).then((list) => list.revision);

/**
 * The list revision an Update of board `uid` stands on, sent as its
 * `baseRevision` (audit WB08, W06, 03.12): the one this browser last sent or
 * was told, or the one a refused Update met when the person, told so,
 * pressed Update again. A board this browser never learned one for (kept
 * before revisions were, or come from another device) stands on the list as
 * it went out, revision 1; a list updated since may hold another device's
 * changes, so it is refused as changed elsewhere and the person decides.
 * A server that says no revision is not checked, as before.
 */
async function baseRevisionOf(
  uid: string,
  listId: string,
  read: (id: string) => Promise<number | undefined>,
): Promise<number | undefined> {
  const over = revisionToGoOver(uid);
  if (over !== null) return over;
  const known = publishedRevisionOf(uid);
  if (known !== null) return known;
  // Unread (offline, or a list gone, which the Update itself is told): it
  // goes on no revision, as every Update did before this one was kept.
  const now = await read(listId).catch(() => undefined);
  if (now === undefined || now <= 1) return now;
  throw new ApiFailure({ kind: "sourceChanged", revision: now });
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
  ) => Promise<boolean>;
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

  const send: PublicationActions["send"] = async (what, given, ownSource) => {
    const action = given ?? (me === null ? null : captureAccountAction(me.uid));
    if (me === null || !action?.isCurrent() || action.uid !== me.uid) return false;
    const current = latest();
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
    const signal = beginRun(key, what === "published" ? "publishing" : "updating");
    const waiting = (now: boolean) => {
      if (!signal.aborted) changeRun(key, { waiting: now });
    };
    try {
      // The board's uid goes with every send, as the phone's does: a first
      // publish lost to a reload gets its list back, and a replace keeps it.
      const outgoing =
        ownSource === undefined
          ? { ...request, boardUid: current.uid }
          : boundToSource({ ...request, boardUid: current.uid }, ownSource);
      const publishedId = current.publishedId;
      const replacing = what === "updated" && publishedId !== null;
      const base = replacing
        ? await baseRevisionOf(
            current.uid,
            publishedId,
            publishing.readRevision ?? readListRevision,
          )
        : undefined;
      if (!action.isCurrent() || signal.aborted) return false;
      let answer = await retrying(
        () =>
          onItsWay(
            key,
            replacing
              ? publishing.republish(
                  publishedId,
                  base === undefined ? outgoing : { ...outgoing, baseRevision: base },
                  action,
                )
              : publishing.publish(outgoing, action),
          ),
        signal,
        waiting,
      );
      if (!action.isCurrent() || signal.aborted) return false;
      // Out already: an earlier publish made the list and its answer was lost
      // on the way. Nothing of this one was written, so the board goes again
      // over that list's link, or the edits since would never reach it.
      if (answer.existing === true && answer.ranking !== true) {
        const id = answer.id;
        // Over that list as it is: the revision the answer named.
        const over =
          answer.revision === undefined ? outgoing : { ...outgoing, baseRevision: answer.revision };
        answer = await retrying(
          () => onItsWay(key, publishing.republish(id, over, action)),
          signal,
          waiting,
        );
        if (!action.isCurrent() || signal.aborted) return false;
      }
      // What the next Update stands on: the revision this one wrote; none known, none kept.
      if (answer.ranking !== true) markPublishedRevision(current.uid, answer.revision ?? null);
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
        : setUpdateReview(
            setAwaiting(
              setHeld(
                setPublished(after, answer.id, me.displayName ?? after.authorName, now()),
                waits,
              ),
              awaits,
            ),
            reviewed,
            null,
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
      // Taken down elsewhere (its page, /me, the phone): the board is no longer
      // public, and its row says so; Publish sends it out anew.
      if (what === "updated" && error.kind === "notFound") {
        keep(setPublished(latest(), null, null, now()));
        markPublishedRevision(current.uid, null);
      }
      // Updated elsewhere since: nothing was written, the board keeps its
      // changes, and the next Update, pressed after being told, goes over it.
      if (what === "updated" && error.kind === "sourceChanged" && error.revision !== undefined) {
        markRevisionToGoOver(current.uid, error.revision);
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
    markPublishedRevision(was.uid, null);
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

  return { send, rankCopy, takeDown };
}

/** The page others see of what went out: the list in Community, or the Rankings of the list it ranks. */
export function publishedPath(board: Board): string | null {
  if (!isOut(board) || board.heldForReview === true) return null;
  return `/l/${encodeURIComponent(board.publishedId ?? board.rankingOf ?? "")}`;
}

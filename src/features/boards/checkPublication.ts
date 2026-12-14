import type { AccountAction } from "../../api/client";
import { errorOf } from "../../api/errors";
import { revisionOf, type Published, type PublishRequest } from "../../api/lists";
import { isOwnList, type UpdateRefusal, type PublishedList } from "../../api/types";
import {
  matchesPublication,
  baseDigest,
  comparesTopic,
  draftDigest,
  ownerDigest,
  type PublicationBase,
} from "./publicationBase";

export interface UpdateReview {
  reason: "changed" | "unknown" | "unavailable";
  list?: PublishedList;
  account: string;
  boardUid: string;
  outgoing: PublishRequest;
}

export class NeedsReview extends Error {
  readonly review: UpdateReview;
  constructor(review: UpdateReview) {
    super(review.reason);
    this.review = review;
  }
}

interface UpdateOptions {
  id: string;
  outgoing: PublishRequest;
  base?: PublicationBase;
  action: AccountAction;
  approved?: UpdateReview;
  load: (id: string, action: AccountAction) => Promise<PublishedList>;
  write: (request: PublishRequest) => Promise<Published>;
  active: () => boolean;
}

export interface CheckedPublication extends Published {
  alreadyCurrent?: true;
  refusal?: UpdateRefusal;
}

export async function checkedUpdate({
  id,
  outgoing,
  base,
  action,
  approved,
  load,
  write,
  active,
}: UpdateOptions): Promise<CheckedPublication> {
  const expectedDigest = baseDigest(base);
  const context = { account: action.uid, boardUid: outgoing.boardUid!, outgoing };
  const stop = () => {
    if (!active()) throw new Error("Publication cancelled");
  };
  const compare = async (
    conflict: boolean,
    allowBase: boolean,
  ): Promise<number | CheckedPublication> => {
    let list: PublishedList;
    try {
      list = await load(id, action);
      stop();
      if (
        !Array.isArray(list.previewImages) ||
        !Array.isArray(list.items) ||
        !Array.isArray(list.tiers) ||
        list.id !== id ||
        !isOwnList(list, action.uid) ||
        revisionOf(list.revision) === undefined
      )
        throw new Error("No owner revision");
      if (await matchesPublication(outgoing, list)) {
        return {
          id,
          alreadyCurrent: true,
          refusal: list.updateRefused,
          revision: list.revision,
          topicId: list.topicId,
          underReview: list.underReview,
          awaitingApproval: list.awaitingApproval,
          updateUnderReview: list.updateUnderReview,
        };
      }
      const expected = await expectedDigest;
      const preservesTopic =
        base?.implicitTopicCategory === outgoing.category &&
        outgoing.category === list.category &&
        !comparesTopic(outgoing);
      if (allowBase && expected && expected === (await ownerDigest(list, !preservesTopic)))
        return list.revision!;
    } catch {
      stop();
      // A GET can be unavailable even for a held list. Only a not-found
      // response to the guarded write itself may unlink a private board.
      throw new NeedsReview({ ...context, reason: "unavailable" });
    }
    throw new NeedsReview({
      ...context,
      list,
      reason: conflict || base?.revision !== undefined ? "changed" : "unknown",
    });
  };
  const approvedHere =
    approved?.account === action.uid &&
    approved.boardUid === outgoing.boardUid &&
    approved.list?.id === id &&
    JSON.stringify(approved.outgoing) === JSON.stringify(outgoing);
  let next = approvedHere
    ? revisionOf(approved.list?.revision)
    : base?.refresh
      ? undefined
      : base?.revision;
  if (approved && !approvedHere) {
    const result = await compare(true, false);
    if (typeof result !== "number") return result;
  }
  // A local undo or a reply lost to a reload can leave Update visible although
  // all the submitted fields already match. Confirm that rather than rewriting.
  if (
    !approved &&
    next !== undefined &&
    expectedDigest &&
    (await expectedDigest) === (await draftDigest(outgoing, id))
  )
    next = undefined;
  if (next === undefined) {
    const result = await compare(false, true);
    if (typeof result !== "number") return result;
    next = result;
  }
  for (let attempt = 0; ; attempt++) {
    stop();
    try {
      return await write({ ...outgoing, baseRevision: next });
    } catch (reason) {
      if (errorOf(reason).kind !== "sourceChanged") throw reason;
      stop();
      const result = await compare(true, !approved && attempt === 0);
      if (typeof result !== "number") return result;
      next = result;
    }
  }
}

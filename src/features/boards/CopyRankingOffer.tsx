import { useEffect, useMemo, useState } from "react";
import type { AccountAction } from "../../api/client";
import { isOwnList, type PublishedList } from "../../api/types";
import { errorOf } from "../../api/errors";
import { useSession } from "../../app/session";
import { keepListRanking, loadListAsWritten } from "../../lib/api";
import { strings } from "../../strings";
import { RankingOffer, offerKey } from "./RankingOffer";
import { localStorageStore } from "../../lib/storage";
import type { SnackbarNotice } from "../../ui/Snackbar";
import { liveItems, rankedCount, setRanking, type Board } from "./model";
import { hasRankingEdit } from "./sourceRanking";
import { copyRankingOf, rankingFailureText } from "./copyRanking";
import { saveLinkAlong } from "../ranking/link";
import { copyOfList } from "./listCopies";
import { arrangedOf } from "./rankingLink";
import type { BoardsRepository } from "./repository";

/**
 * The offer on a board saved from somebody else's list: once a game put its
 * result on the board, or once every card has its place, Show in Rankings
 * puts the board's arrangement among the list's, with the cards the person
 * added of their own (K3).
 */
export function CopyRankingOffer({
  board,
  sourceId,
  repository,
  notify,
  afterGame = false,
  onLink,
}: {
  board: Board;
  sourceId: string;
  repository: BoardsRepository;
  notify: (notice: SnackbarNotice) => void;
  /** A game has just put its result on the board. */
  afterGame?: boolean;
  /** Shown, and its link says the same. */
  onLink?: () => void;
}) {
  const { account } = useSession();
  const owner = account?.kind === "signedIn" ? account.uid : null;
  const [source, setSource] = useState<PublishedList | null>(null);
  const count = liveItems(board).length;
  const placed = rankedCount(board);
  const ready =
    account !== null &&
    board.rankingOf === null &&
    hasRankingEdit(board.uid) &&
    placed > 0 &&
    (afterGame || placed === count);
  useEffect(() => {
    if (
      !ready ||
      board.rankingChoice !== undefined ||
      localStorageStore.read(offerKey(owner, sourceId)) !== null
    )
      return;
    let current = true;
    const read = () => {
      void loadListAsWritten(sourceId).then(
        (list) => {
          if (current) setSource(list);
        },
        () => {},
      );
    };
    read();
    window.addEventListener("online", read);
    return () => {
      current = false;
      window.removeEventListener("online", read);
    };
  }, [ready, sourceId, owner, board.rankingChoice]);
  const ranking = useMemo(
    () => (source === null ? null : copyRankingOf(board, source)),
    [board, source],
  );
  if (!ready || ranking === null || source === null || (owner !== null && isOwnList(source, owner)))
    return null;
  const share = async (action: AccountAction) => {
    try {
      const fresh = await loadListAsWritten(sourceId);
      if (!action.isCurrent()) return false;
      if (
        repository.get(board.uid) !== board ||
        fresh.updatedAt !== source.updatedAt ||
        isOwnList(fresh, action.uid)
      ) {
        notify({ text: strings.rank.failedChanged });
        return false;
      }
      // Every save sends the cards of one's own: one sent without them takes them away.
      await keepListRanking(source, ranking.rows, action, {
        addedCards: ranking.addedCards,
        tierLabels: ranking.tierLabels,
      });
      if (!action.isCurrent() || repository.get(board.uid) !== board) return false;
      repository.save(setRanking(board, sourceId, Date.now()));
      notify({ text: strings.rankings.shown });
      const arranged = arrangedOf(board, source);
      if (typeof arranged !== "string")
        void saveLinkAlong(
          arranged,
          { version: board.uid, copy: copyOfList(repository.all(), sourceId)?.uid ?? null },
          action.uid,
          localStorageStore,
        ).then(onLink, () => undefined);
      return true;
    } catch (reason: unknown) {
      if (!action.isCurrent()) return false;
      notify({ text: rankingFailureText(errorOf(reason), ranking.addedCards) });
      return false;
    }
  };
  return (
    <RankingOffer
      listId={sourceId}
      due
      known={
        board.rankingChoice !== undefined ||
        repository
          .all()
          .some((other) => other.takenFrom === sourceId && other.rankingChoice !== undefined)
      }
      // Kept with the board, so the phone does not ask again: shown, or asked and let be.
      onSettled={(shown) => {
        const choice = shown ? "ranking" : "offered";
        const current = repository.get(board.uid);
        if (
          current &&
          current.rankingChoice !== choice &&
          (choice !== "offered" || !current.rankingChoice)
        )
          repository.save({ ...current, rankingChoice: choice });
      }}
      share={share}
    />
  );
}

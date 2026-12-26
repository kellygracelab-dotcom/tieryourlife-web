import { useEffect, useEffectEvent } from "react";
import { loadListAsWritten, loadListRankings } from "../../lib/api";
import type { Board } from "./model";
import { findMyRanking, isMisfiled } from "./ownCards";

/** A day after the fix of 26.12.2026: a ranking sent from a board later than this is right. */
const FIXED_AT = Date.UTC(2026, 11, 28);

/**
 * The list whose Rankings have this board as it went out before the fix, as
 * far as the board knows; null when it did not go there, or went later. Where
 * it was sent from is the device's own, that it was sent the account's.
 */
export function mayBeMisfiled(board: Board): string | null {
  if (board.publishedId !== null) return null;
  if (board.publishedEditedAt !== null && board.publishedEditedAt >= FIXED_AT) return null;
  return board.rankingOf ?? (board.rankingChoice === "ranking" ? board.takenFrom : null);
}

/**
 * On the board a ranking was sent from: it went out before 26.12.2026 with
 * the list's cards as one's own, and nobody else can put it right. Asked once
 * a visit, and said by itself, whether or not the board changed since: its
 * header has no button when nothing did. The list's page says the same.
 */
export function MisfiledRanking({ listId, onFound }: { listId: string; onFound: () => void }) {
  const found = useEffectEvent(onFound);
  useEffect(() => {
    let current = true;
    void Promise.all([
      findMyRanking((after) => loadListRankings(listId, after)),
      loadListAsWritten(listId),
    ]).then(
      ([mine, list]) => {
        if (current && mine !== null && isMisfiled(mine, list)) found();
      },
      // Not known now: the next visit asks again.
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [listId]);
  return null;
}

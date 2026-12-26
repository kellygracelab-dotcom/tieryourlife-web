import type { PublishedList } from "../../api/types";
import { listIn } from "../../lib/translated";
import type { Arranged, NoLink } from "../ranking/link";
import { copyRankingOf } from "./copyRanking";
import type { Board } from "./model";

/**
 * A board begun from somebody else's list as a link to it keeps it: the
 * list's cards in the person's tiers and the rest unranked. `source` is the
 * list as written. The cards of one's own and the ones taken away are
 * counted, for the person to be told the link does not show them so.
 */
export function arrangedOf(board: Board, source: PublishedList): Arranged | NoLink {
  const ranking = copyRankingOf(board, source);
  if (ranking === null) return "tiers";
  const count = source.items.length;
  const rows = ranking.rows.map((row) => row.filter((at) => at < count));
  const placed = new Set(rows.flat());
  if (placed.size === 0) return "empty";
  const onBoard = new Set([...placed, ...ranking.pool]);
  const off = source.items.flatMap((_, at) => (onBoard.has(at) ? [] : [at]));
  const locales = Object.keys(source.translations ?? {});
  return {
    listId: source.id,
    version: source.updatedAt,
    cards: source.items,
    tiers: source.tiers.map((tier) => tier.label),
    // A house list's own word in the reader's language is still the list's own.
    labels: ranking.tierLabels.map((label, at) => {
      const own = source.tiers[at]!.label;
      return locales.some((locale) => listIn(source, locale).tiers[at]?.label === label)
        ? own
        : label;
    }),
    rows,
    pool: [...ranking.pool, ...off],
    own: ranking.addedCards.length,
    off: off.length,
  };
}

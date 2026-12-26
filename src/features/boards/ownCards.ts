import type { AddedCard, RankingsPage, ReaderRanking } from "../../api/community";
import type { PublishedItem, PublishedList } from "../../api/types";
import { pictureKey } from "../../lib/samePicture";
import { copyRankingOf } from "./copyRanking";
import type { Board } from "./model";
import { prepareSent, prepareShown, samePrepared } from "./publishedChanges";

/**
 * One's own cards in a ranking of a list (K3): the cards, and the rows with
 * them in, `N + k` for `addedCards[k]`, N the list's cards.
 */
export interface OwnCards {
  rows: readonly (readonly number[])[];
  addedCards: readonly AddedCard[];
}

/**
 * A card added to a ranking that is the list's own (samePicture): its picture
 * was copied from the list's folder, as the backend names such a copy
 * (`{list}-{file}`), and a card of the list shows it. The name does not tell:
 * it went out in whichever language the board was in.
 */
function isOfList(card: PublishedItem, list: PublishedList): boolean {
  const [, folder, file] =
    /^published\/([^/]+)\/([^/]+)$/.exec(pictureKey(card.imageUrl) ?? "") ?? [];
  if (folder === undefined || file === undefined) return false;
  const copied = file.startsWith(`${list.id}-`);
  if (folder !== list.id && !copied) return false;
  const name = copied ? file.slice(list.id.length + 1) : file;
  const sent = prepareSent({ imageUrl: `published/${list.id}/${name}`, pictureId: null });
  return list.items.some((item) => samePrepared(sent, prepareShown(item.imageUrl)) === true);
}

/** Whether a ranking went out with cards of the list among one's own, and is worth sending again. */
export const isMisfiled = (ranking: ReaderRanking, list: PublishedList): boolean =>
  (ranking.addedCards ?? []).some((card) => isOfList(card, list));

/** The cards of one's own on the board saved from the list, where they stand on it; null when it has none. */
export function ownCardsOfBoard(board: Board, list: PublishedList): OwnCards | null {
  const ranking = copyRankingOf(board, list);
  return ranking === null || ranking.addedCards.length === 0
    ? null
    : { rows: ranking.rows, addedCards: ranking.addedCards };
}

/**
 * The cards of one's own a ranking already went out with, as the backend
 * keeps them: sent back as they are, the backend keeps its copies of them.
 * Until 26.12.2026 a board begun from the page's own data sent the list's
 * cards as one's own, its pictures being under another address (samePicture):
 * those are the list's, and are not sent again.
 */
export function ownCardsOfRanking(ranking: ReaderRanking, list: PublishedList): OwnCards | null {
  const all = ranking.addedCards ?? [];
  const kept = all.flatMap((card, k) => (isOfList(card, list) ? [] : [k]));
  if (kept.length === 0) return null;
  const count = list.items.length;
  const cards = kept.map((k) => all[k]!);
  const now = new Map(kept.map((k, at) => [count + k, count + at]));
  return {
    rows: (ranking.allRows ?? []).map((row) =>
      row.flatMap((at) => (at < count ? at : (now.get(at) ?? []))),
    ),
    addedCards: cards.map((card) => ({
      title: card.title,
      ...(card.imageUrl === null ? {} : { imageUrl: card.imageUrl }),
      ...(card.attribution === undefined ? {} : { attribution: card.attribution }),
      ...(card.credit === undefined || card.credit === null ? {} : { credit: card.credit }),
    })),
  };
}

/**
 * Mine's rows for the list's cards, as the list page shows them, with one's
 * own cards in the tiers they stood in: a ranking sent without them would
 * take them away (Coordinator, 14.11).
 */
export function withOwnCards(
  mine: readonly (readonly number[])[],
  listCards: number,
  own: OwnCards,
): { rows: number[][]; addedCards: AddedCard[] } {
  const tiers = Math.max(mine.length, own.rows.length);
  return {
    rows: Array.from({ length: tiers }, (_, tier) => [
      ...(mine[tier] ?? []).filter((at) => at < listCards),
      ...(own.rows[tier] ?? []).filter(
        (at) => at >= listCards && at < listCards + own.addedCards.length,
      ),
    ]),
    addedCards: [...own.addedCards],
  };
}

/** Pages enough of the list's rankings to find one's own; null when it is not among them. */
export async function findMyRanking(
  load: (after: string | null) => Promise<RankingsPage>,
  pages = 70,
): Promise<ReaderRanking | null> {
  let after: string | null = null;
  for (let page = 0; page < pages; page++) {
    const answer: RankingsPage = await load(after);
    const mine = answer.rankings.find((ranking) => ranking.mine && ranking.isAuthor !== true);
    if (mine !== undefined) return mine;
    if (answer.nextCursor === null) return null;
    after = answer.nextCursor;
  }
  return null;
}

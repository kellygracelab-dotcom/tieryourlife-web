import type { PublishedList } from "../../api/types";
import { listIn } from "../../lib/translated";
import type { Arranged, NoLink } from "../ranking/link";
import { addedCardOf, numberedCards } from "./copyRanking";
import { itemsIn, poolTier, rankedTiers, type Board } from "./model";

/**
 * The board's tiers as the link says them: nothing where they are the list's,
 * the words alone where only those are the person's, else all of them. A
 * house list's word in the reader's language is the list's own, and goes as
 * it is written, so that a friend reads it in theirs.
 */
function tiersFor(board: Board, source: PublishedList): Pick<Arranged, "tiers" | "tierLabels"> {
  const written = new Map<string, string>();
  for (const locale of [...Object.keys(source.translations ?? {}), ""]) {
    listIn(source, locale).tiers.forEach((tier, at) => {
      const { label, caption } = source.tiers[at]!;
      written.set(tier.label, label);
      if (tier.caption && caption) written.set(tier.caption, caption);
    });
  }
  const tiers = rankedTiers(board).map(({ label, caption, colorLight, colorDark }) => ({
    label: written.get(label) ?? label,
    caption: caption ? (written.get(caption) ?? caption) : null,
    colorLight,
    colorDark,
  }));
  const lookOf = (all: typeof tiers) =>
    JSON.stringify(
      all.map((tier) => [
        tier.caption || null,
        tier.colorLight.toLowerCase(),
        tier.colorDark.toLowerCase(),
      ]),
    );
  if (lookOf(tiers) !== lookOf(source.tiers)) return { tiers };
  const tierLabels = tiers.map(({ label }, at) =>
    label === source.tiers[at]!.label ? null : label,
  );
  return tierLabels.every((label) => label === null) ? {} : { tierLabels };
}

/**
 * A board begun from somebody else's list as a link to it keeps it, the way
 * the person has it: their tiers, their own cards, without the ones they took
 * away. `source` is the list as written.
 */
export function arrangedOf(board: Board, source: PublishedList): Arranged | NoLink {
  if (board.takenFrom !== source.id) return "gone";
  const { numbers, added, over } = numberedCards(board, source);
  const placed = (tier: { uid: string }) =>
    itemsIn(board, tier.uid).flatMap((card) => numbers.get(card.uid) ?? []);
  const pool = poolTier(board);
  const rows = rankedTiers(board).map(placed);
  if (rows.every((row) => row.length === 0)) return "empty";
  const onBoard = new Set(numbers.values());
  return {
    listId: source.id,
    version: source.updatedAt,
    count: source.items.length,
    rows,
    pool: pool === null ? [] : placed(pool),
    removed: source.items.flatMap((_, at) => (onBoard.has(at) ? [] : [at])),
    ...tiersFor(board, source),
    own: added.map((card) => ({ key: card.uid, ...addedCardOf(card) })),
    over,
  };
}

/** What of the board its link shows, so that a change of it is seen and nothing else is. */
export const linkStampOf = (board: Board): string => {
  const pool = poolTier(board);
  return JSON.stringify([
    rankedTiers(board).map((tier) => [
      tier.label,
      tier.caption,
      tier.colorLight,
      tier.colorDark,
      itemsIn(board, tier.uid).map((card) => card.uid),
    ]),
    pool === null ? [] : itemsIn(board, pool.uid).map((card) => card.uid),
  ]);
};

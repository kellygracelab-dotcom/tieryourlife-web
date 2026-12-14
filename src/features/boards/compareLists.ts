import type { PublishedList } from "../../api/types";
import { sameFocus } from "../../lib/coverFocus";
import { itemsIn, poolTier, rankedTiers, type Board } from "./model";
import { publishRequestOf } from "./publish";
import {
  prepareSent,
  prepareShown,
  samePrepared,
  sameCardNow,
  type PreparedSent,
} from "./publishedChanges";

/**
 * The published list beside the board, as the comparison window shows them
 * (Danylo 14.12: Update conflicts; Designer's mockups 2 and 3): what the
 * person's version adds, removes and moves against the list as it is now,
 * tier by tier. Cards are told apart by the rule Up to date goes by
 * (`sameCardNow`): the same name and the same picture under any address,
 * surely: a card that may differ shows as changed. Worked out once, in one
 * pass over the cards: 2000 of them, named or not, well under 50 ms.
 */

/** How a card differs, from the side it is drawn on. */
export type CardMark = "same" | "added" | "removed" | "moved" | "movedWithin";

export interface ComparedCard {
  /** Unique within its side, for React. */
  key: string;
  title: string;
  imageUrl: string | null;
  mark: CardMark;
  /**
   * For a card moved to another tier: the other side's tier, its row's index
   * (`null` for the cards left). The published side says where it went, yours
   * where it came from.
   */
  other?: number | null;
}

export interface ComparedTier {
  label: string;
  caption: string | null;
  colorLight: string;
  colorDark: string;
  /** The cards left, after the tiers. */
  isPool: boolean;
  cards: ComparedCard[];
}

/** One tier's place on both sides: a side without it has null there. */
export interface ComparedRow {
  /** Index of the tier (`null` for the cards left), the same on both sides. */
  index: number | null;
  published: ComparedTier | null;
  yours: ComparedTier | null;
  /** Anything differs in this row: a card, or the tier itself. */
  changed: boolean;
}

export interface ListComparison {
  rows: ComparedRow[];
  added: number;
  removed: number;
  moved: number;
  titleChanged: boolean;
  coverChanged: boolean;
  topicChanged: boolean;
  tiersChanged: boolean;
  publishedTitle: string;
  yoursTitle: string;
  publishedCount: number;
  yoursCount: number;
}

interface Side {
  tiers: { label: string; caption: string | null; colorLight: string; colorDark: string }[];
  /** In order: ranked tier by tier, then the cards left (`tier` null). */
  cards: { title: string; imageUrl: string | null; tier: number | null }[];
}

/** The places of the longest run of `values` that only goes up: the cards that kept their order. */
function keptOrder(values: readonly number[]): Set<number> {
  const tails: number[] = [];
  const tailAt: number[] = [];
  const before = new Array<number>(values.length).fill(-1);
  values.forEach((value, at) => {
    let low = 0;
    let high = tails.length;
    while (low < high) {
      const mid = (low + high) >> 1;
      if ((tails[mid] ?? 0) < value) low = mid + 1;
      else high = mid;
    }
    tails[low] = value;
    tailAt[low] = at;
    before[at] = low > 0 ? (tailAt[low - 1] ?? -1) : -1;
  });
  const kept = new Set<number>();
  let at = tails.length > 0 ? (tailAt[tails.length - 1] ?? -1) : -1;
  while (at !== -1) {
    kept.add(at);
    at = before[at] ?? -1;
  }
  return kept;
}

const sameTier = (
  a: Side["tiers"][number] | undefined,
  b: Side["tiers"][number] | undefined,
): boolean =>
  a !== undefined &&
  b !== undefined &&
  a.label === b.label &&
  (a.caption ?? "") === (b.caption ?? "") &&
  a.colorLight.toLowerCase() === b.colorLight.toLowerCase() &&
  a.colorDark.toLowerCase() === b.colorDark.toLowerCase();

/**
 * The board against the list as it is now. Null for a board that could not
 * be sent as it is (no section, a problem to fix): there is nothing to compare.
 */
export function compareLists(board: Board, list: PublishedList): ListComparison | null {
  const request = publishRequestOf(board);
  if (request === null) return null;
  const tiers = rankedTiers(board);
  const pool = poolTier(board);
  // The board's own cards, in the order the request sends them, for their pictures here.
  const own = [
    ...tiers.flatMap((tier) => itemsIn(board, tier.uid)),
    ...(pool === null ? [] : itemsIn(board, pool.uid)),
  ];
  const yours: Side = {
    tiers: request.tiers,
    cards: request.items.map((item, at) => ({
      title: item.title,
      imageUrl: own[at]?.imageUrl ?? item.imageUrl ?? null,
      tier: item.tierIndex ?? null,
    })),
  };
  const shown: Side = {
    tiers: list.tiers,
    cards: list.items.map((item) => ({
      title: item.title,
      imageUrl: item.imageUrl,
      tier: typeof item.tierIndex === "number" ? item.tierIndex : null,
    })),
  };

  // Each of your cards meets the list's card with its name and picture, one in
  // the same tier first, the first in the list's order; a card met once is not
  // met again. Only a card surely the same meets: one that only a digest could
  // tell counts as changed, so nothing possibly new is hidden before Replace.
  // Every picture's names are worked out once and the list's cards indexed by
  // name and picture, so thousands of cards, unnamed or reordered, meet in one pass.
  const theirPictures = list.items.map((item) => prepareShown(item.imageUrl, item.attribution));
  const queues = new Map<string, { at: number[]; head: number }>();
  const queue = (key: string) => {
    let found = queues.get(key);
    if (found === undefined) {
      found = { at: [], head: 0 };
      queues.set(key, found);
    }
    return found;
  };
  const NONE = "none";
  list.items.forEach((item, at) => {
    const picture = theirPictures[at];
    const tier = shown.cards[at]?.tier ?? null;
    const names = picture === undefined || picture.url === null ? [NONE] : [...picture.names];
    for (const name of names) {
      queue(`${item.title}\n${name}`).at.push(at);
      queue(`${item.title}\n${name}\n${tier}`).at.push(at);
    }
  });
  const metBy = new Array<number>(list.items.length).fill(-1);
  const meets = new Array<number>(request.items.length).fill(-1);
  /** The list's card `one` is not met yet and is surely `mine`. */
  const meetable = (one: number, mine: PreparedSent): boolean => {
    const picture = theirPictures[one];
    return metBy[one] === -1 && picture !== undefined && samePrepared(mine, picture) === true;
  };
  /** The first card of the list under `key` not met yet that is surely this one. */
  const firstIn = (key: string, mine: PreparedSent): number => {
    const found = queues.get(key);
    if (found === undefined) return -1;
    while (found.head < found.at.length && metBy[found.at[found.head] ?? 0] !== -1) {
      found.head++;
    }
    for (let place = found.head; place < found.at.length; place++) {
      const one = found.at[place] ?? -1;
      if (meetable(one, mine)) return one;
    }
    return -1;
  };
  const unmet: number[] = [];
  request.items.forEach((item, at) => {
    const mine = prepareSent(item);
    const tier = yours.cards[at]?.tier ?? null;
    const names =
      item.imageUrl === null && item.pictureId === null
        ? [NONE]
        : item.pictureId !== null
          ? [`file:${item.pictureId}`]
          : [...mine.names];
    let found = -1;
    for (const suffix of [`\n${tier}`, ""]) {
      for (const name of names) {
        const one = firstIn(`${item.title}\n${name}${suffix}`, mine);
        if (one !== -1 && (found === -1 || one < found)) found = one;
      }
      if (found !== -1) break;
    }
    if (found === -1) {
      // One's own photo the list names only by its path: told by a look at each.
      if (item.pictureId !== null) unmet.push(at);
      return;
    }
    metBy[found] = at;
    meets[at] = found;
  });
  if (unmet.length > 0) {
    const byTitle = new Map<string, number[]>();
    list.items.forEach((item, at) => {
      const same = byTitle.get(item.title);
      if (same === undefined) byTitle.set(item.title, [at]);
      else same.push(at);
    });
    for (const at of unmet) {
      const item = request.items[at];
      if (item === undefined) continue;
      const mine = prepareSent(item);
      let found = -1;
      for (const one of byTitle.get(item.title) ?? []) {
        if (!meetable(one, mine)) continue;
        if (found === -1) found = one;
        if (shown.cards[one]?.tier === yours.cards[at]?.tier) {
          found = one;
          break;
        }
      }
      if (found !== -1) {
        metBy[found] = at;
        meets[at] = found;
      }
    }
  }

  // Cards met in the same tier that changed their order: those off the
  // longest run that kept it moved within the tier.
  const within = new Set<number>();
  const inTier = new Map<number | null, number[]>();
  yours.cards.forEach((card, at) => {
    const met = meets[at] ?? -1;
    if (met === -1 || shown.cards[met]?.tier !== card.tier) return;
    const run = inTier.get(card.tier);
    if (run === undefined) inTier.set(card.tier, [at]);
    else run.push(at);
  });
  for (const run of inTier.values()) {
    const kept = keptOrder(run.map((at) => meets[at] ?? 0));
    run.forEach((at, place) => {
      if (!kept.has(place)) within.add(at);
    });
  }

  const count = Math.max(shown.tiers.length, yours.tiers.length);
  const rowOf = (tier: number | null) => (tier === null ? count : tier);
  const draft = (side: Side, index: number | null): ComparedTier | null => {
    if (index === null) {
      return {
        label: "",
        caption: null,
        colorLight: "",
        colorDark: "",
        isPool: true,
        cards: [],
      };
    }
    const tier = side.tiers[index];
    return tier === undefined ? null : { ...tier, isPool: false, cards: [] };
  };
  const publishedRows = Array.from({ length: count + 1 }, (_, at) =>
    draft(shown, at === count ? null : at),
  );
  const yoursRows = Array.from({ length: count + 1 }, (_, at) =>
    draft(yours, at === count ? null : at),
  );

  let added = 0;
  let removed = 0;
  let moved = 0;
  shown.cards.forEach((card, at) => {
    const met = metBy[at] ?? -1;
    const theirs = met === -1 ? null : yours.cards[met];
    let mark: CardMark = "same";
    let other: number | null | undefined;
    if (theirs === null || theirs === undefined) {
      mark = "removed";
      removed++;
    } else if (theirs.tier !== card.tier) {
      mark = "moved";
      other = theirs.tier;
    } else if (within.has(met)) mark = "movedWithin";
    publishedRows[rowOf(card.tier)]?.cards.push({
      key: `p${at}`,
      title: card.title,
      imageUrl: card.imageUrl,
      mark,
      ...(other === undefined ? {} : { other }),
    });
  });
  yours.cards.forEach((card, at) => {
    const met = meets[at] ?? -1;
    const theirs = met === -1 ? null : shown.cards[met];
    let mark: CardMark = "same";
    let other: number | null | undefined;
    if (theirs === null || theirs === undefined) {
      mark = "added";
      added++;
    } else if (theirs.tier !== card.tier) {
      mark = "moved";
      other = theirs.tier;
      moved++;
    } else if (within.has(at)) {
      mark = "movedWithin";
      moved++;
    }
    yoursRows[rowOf(card.tier)]?.cards.push({
      key: `y${at}`,
      title: card.title,
      imageUrl: card.imageUrl,
      mark,
      ...(other === undefined ? {} : { other }),
    });
  });

  const rows: ComparedRow[] = [];
  for (let at = 0; at <= count; at++) {
    const published = publishedRows[at] ?? null;
    const mine = yoursRows[at] ?? null;
    const poolRow = at === count;
    // The cards left are a row only where there are some.
    if (poolRow && (published?.cards.length ?? 0) === 0 && (mine?.cards.length ?? 0) === 0) {
      continue;
    }
    const changed =
      (!poolRow && !sameTier(shown.tiers[at], yours.tiers[at])) ||
      (published?.cards.some((card) => card.mark !== "same") ?? false) ||
      (mine?.cards.some((card) => card.mark !== "same") ?? false);
    rows.push({ index: poolRow ? null : at, published, yours: mine, changed });
  }

  const tiersChanged =
    shown.tiers.length !== yours.tiers.length ||
    yours.tiers.some((tier, at) => !sameTier(tier, shown.tiers[at]));
  // A topic chosen here that the list has not taken, as Up to date tells it.
  const topicChanged =
    request.newTopic !== undefined ||
    (request.topicId !== undefined && request.topicId !== (list.topicId ?? null)) ||
    (request.noTopic === true && (list.topicId ?? null) !== null);
  const coverSame =
    (request.coverImageUrls?.length ?? 0) <= 1 &&
    sameFocus(request.coverFocus, list.coverFocus) &&
    sameCardNow(
      {
        title: "",
        imageUrl: request.coverImageUrl ?? null,
        pictureId: request.coverPictureId ?? null,
      },
      { title: "", imageUrl: list.coverImageUrl ?? null },
    ) === true;

  return {
    rows,
    added,
    removed,
    moved,
    titleChanged: request.title !== list.title.trim(),
    coverChanged: !coverSame,
    topicChanged,
    tiersChanged,
    publishedTitle: list.title,
    yoursTitle: request.title,
    publishedCount: list.items.length,
    yoursCount: request.items.length,
  };
}

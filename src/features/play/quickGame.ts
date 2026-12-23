import type { PlayBoard } from "./board";
import type { Chosen } from "./chosen";
import {
  nextToSort,
  QUICK_FROM_CARDS,
  QUICK_MOST_TIERS,
  QUICK_SKIPPED,
  quickResult,
  sortingOrder,
  type QuickAnswers,
  type QuickSpec,
} from "./engine";
import type { Game } from "./game";

/**
 * Quick sort as the site keeps it (design brief of 22.12): a card at a time
 * into one of the board's tiers, then duels inside the first. The rules are
 * the engine's (engine/quick.ts); this is the game around them, and what
 * game.ts asks of it.
 */

/** Quick sort is worth its tile: cards enough, and as many tiers as fit a row of buttons. */
export const offersQuick = (cards: number, tiers: number): boolean =>
  cards >= QUICK_FROM_CARDS && tiers >= 2 && tiers <= QUICK_MOST_TIERS;

/** Quick sort as the window offers it: how many tiers it sorts into, and the first one's name. */
export interface QuickOffer {
  tiers: number;
  first: string;
}

/** The first of the tiers it sorts into, by its name: the one its duels are inside. */
export const topLabel = (game: Pick<Game, "into">, board: PlayBoard): string =>
  board.tiers.find((tier) => tier.id === game.into?.[0])?.label ?? "";

/** A new Quick sort over `ids` into the tiers `into`, by id from the top: two to six of them. */
export function newQuickGame(
  ids: readonly string[],
  chosen: Chosen,
  into: readonly string[],
  seed: number,
  now: number,
): Game {
  return {
    spec: { kind: "quick", count: ids.length, seed, tiers: into.length },
    ids: [...ids],
    history: [],
    sorted: [],
    startedAt: now,
    chosen,
    into: [...into],
  };
}

/** A game's answers as the engine's Quick sort takes them. */
export const answersOf = (game: Pick<Game, "sorted" | "history">): QuickAnswers => ({
  sorted: game.sorted ?? [],
  history: game.history,
});

/** The card to sort now, as its place in the game's cards; null in the duels, when over, and in every other game. */
export const cardToSort = (game: Game): number | null =>
  game.spec.kind === "quick" ? nextToSort(game.spec, game.sorted ?? []) : null;

/** The card on screen into a tier, counted from the top; nothing once every card has its answer. */
export function sortInto(game: Game, tier: number): Game {
  return cardToSort(game) === null ? game : { ...game, sorted: [...(game.sorted ?? []), tier] };
}

/** Left in Cards left, or where it stands: Skip. */
export const skipCard = (game: Game): Game => sortInto(game, QUICK_SKIPPED);

/** How many cards each tier has been given, from the top. */
export function sortedCounts(game: Game): number[] {
  const counts = new Array<number>(game.spec.tiers ?? 0).fill(0);
  for (const tier of game.sorted ?? []) if (tier >= 0) counts[tier] = (counts[tier] ?? 0) + 1;
  return counts;
}

/** The next cards to sort after the one on screen, `ahead` of them, by id: their pictures are fetched early. */
export function comingToSort(game: Game, ahead: number): string[] {
  if (game.spec.kind !== "quick") return [];
  const at = (game.sorted ?? []).length + 1;
  return sortingOrder(game.spec)
    .slice(at, at + ahead)
    .flatMap((card) => game.ids[card] ?? []);
}

/**
 * Where it leaves its cards, stopped anywhere: a row a tier of the board, the
 * first tier's by its duels. A skipped card and one not shown yet are in no
 * row: they stay where they are.
 */
export function quickRows(spec: QuickSpec, game: Game, board: PlayBoard): string[][] {
  const groups = quickResult(spec, answersOf(game));
  const into = game.into ?? [];
  return board.tiers.map((tier) =>
    (groups[into.indexOf(tier.id)] ?? []).flatMap((card) => game.ids[card] ?? []),
  );
}

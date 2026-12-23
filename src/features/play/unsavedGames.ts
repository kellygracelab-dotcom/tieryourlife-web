import { pairCards, sameWords } from "../../lib/sameCards";
import type { KeyValueStore } from "../../lib/storage";
import { writeUnsaved } from "../../lib/unsavedKeys";
import type { Chosen, Selection } from "./chosen";
import type { Game } from "./game";
import { decodeGame, encodeGame, EXPIRES_AFTER, type SavedGames } from "./savedGames";

/** A card as a game kept over somebody else's list remembers it. */
export interface GameCard {
  uid: string;
  title: string;
  imageUrl: string | null;
  /** Its place in the list, for one of the list's. */
  sourceIndex?: number;
}

export interface GameTier {
  uid: string;
  label: string;
}

/** The board a list's game is over now; Play names its cards and tiers by their places here. */
export interface GameBoard {
  /** The version of the list on it. */
  version: number;
  cards: readonly GameCard[];
  tiers: readonly GameTier[];
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const cardOf = (value: unknown): GameCard => {
  const { uid, title, imageUrl, sourceIndex } = isRecord(value) ? value : {};
  return {
    uid: typeof uid === "string" ? uid : "",
    title: typeof title === "string" ? title : "",
    imageUrl: typeof imageUrl === "string" ? imageUrl : null,
    ...(typeof sourceIndex === "number" ? { sourceIndex } : {}),
  };
};

const tierOf = (value: unknown): GameTier => {
  const { uid, label } = isRecord(value) ? value : {};
  return {
    uid: typeof uid === "string" ? uid : "",
    label: typeof label === "string" ? label : "",
  };
};

/** The game with every card and tier under another name. */
function renamed(game: Game, card: (id: string) => string, tier: (id: string) => string): Game {
  const selection = (one: Selection): Selection => {
    if (one.kind === "all") return one;
    if (one.kind === "rows") return { ...one, tiers: one.tiers.map(tier) };
    return { ...one, tier: one.tier === null ? null : tier(one.tier), ids: one.ids.map(card) };
  };
  const chosen = (one: Chosen): Chosen =>
    one.kind === "sample"
      ? { ...one, source: selection(one.source), ids: one.ids.map(card) }
      : selection(one);
  return {
    ...game,
    ids: game.ids.map(card),
    chosen: chosen(game.chosen),
    ...(game.into === undefined ? {} : { into: game.into.map(tier) }),
  };
}

/** Where each remembered card stands on the board now, or null for one that left it. */
function cardsNow(kept: readonly GameCard[], version: number, board: GameBoard): (number | null)[] {
  const taken = new Set<number>();
  const byUid = new Map(board.cards.map((card, at) => [card.uid, at]));
  const byPlace = new Map(
    version === board.version
      ? board.cards.flatMap(({ sourceIndex }, at) =>
          sourceIndex === undefined ? [] : [[sourceIndex, at] as const],
        )
      : [],
  );
  const found = kept.map(({ uid, sourceIndex }) => {
    const at = byUid.get(uid) ?? (sourceIndex === undefined ? undefined : byPlace.get(sourceIndex));
    if (at === undefined || taken.has(at)) return null;
    taken.add(at);
    return at;
  });
  const free = board.cards.flatMap((_, at) => (taken.has(at) ? [] : [at]));
  const lost = kept.flatMap((_, i) => (found[i] === null ? [i] : []));
  pairCards(
    lost.map((i) => kept[i]!),
    free.map((at) => board.cards[at]!),
  ).forEach((at, i) => {
    if (at !== null) found[lost[i]!] = free[at]!;
  });
  return found;
}

/** The same for the tiers: by themselves, then by their word, a list's by their place while it is the same version. */
function tiersNow(kept: readonly GameTier[], version: number, board: GameBoard): (number | null)[] {
  const taken = new Set<number>();
  const take = (fits: (tier: GameTier, at: number) => boolean): number | null => {
    const at = board.tiers.findIndex((tier, i) => !taken.has(i) && fits(tier, i));
    if (at === -1) return null;
    taken.add(at);
    return at;
  };
  const same = kept.map(({ uid }) => take((tier) => tier.uid === uid));
  const worded = kept.map(
    ({ label }, i) => same[i] ?? take((tier) => sameWords(tier.label, label)),
  );
  return worded.map(
    (at, i) =>
      at ??
      (version === board.version && kept.length === board.tiers.length
        ? take((_, place) => place === i)
        : null),
  );
}

/**
 * The game begun over somebody else's list, kept on this device until it is
 * played to its end, let go, or left alone for thirty days (item 13 of the
 * review of 23.12.2026), whether or not anything was placed by hand, and over
 * a Save or Start over too. It remembers its cards themselves, not their
 * places on the board, so it is found again on whichever board the page shows
 * next: one's own version, the copy in one's lists, or the author's new
 * version. A card that left the board leaves the game unable to go on, and
 * Play says so.
 *
 * `legacy` is the game of the time before, kept under Continue's keys: it is
 * played from here and stays as it is there, only never offered again once
 * this page has finished it or let it go.
 */
export function unsavedGames(
  store: KeyValueStore,
  key: string,
  board: GameBoard,
  legacy: SavedGames,
  now: () => number = Date.now,
): SavedGames {
  const read = (): Record<string, unknown> | null => {
    try {
      const kept: unknown = JSON.parse(store.read(key) ?? "null");
      return isRecord(kept) ? kept : null;
    } catch {
      return null;
    }
  };
  /** The older game this page is done with, by when it was last answered. */
  const doneWith = (kept: Record<string, unknown> | null, boardKey: string): boolean =>
    kept !== null && typeof kept.done === "number" && kept.done === legacy.savedAt(boardKey);
  const own = () => {
    const kept = read();
    if (typeof kept?.game !== "string" || !Array.isArray(kept.cards)) return null;
    const saved = decodeGame(kept.game);
    if (saved === null || now() - saved.savedAt > EXPIRES_AFTER) return null;
    return { ...saved, kept, cards: kept.cards.map(cardOf) };
  };
  return {
    load(boardKey) {
      const saved = own();
      if (saved === null) {
        const kept = read();
        // Past its month, it goes.
        if (typeof kept?.game === "string") store.remove(key);
        return doneWith(kept, boardKey) ? null : legacy.load(boardKey);
      }
      const { game, kept, cards } = saved;
      const version = typeof kept.version === "number" ? kept.version : -1;
      const tiers = Array.isArray(kept.tiers) ? kept.tiers.map(tierOf) : [];
      const cardAt = cardsNow(cards, version, board);
      const tierAt = tiersNow(tiers, version, board);
      const named = (at: readonly (number | null)[]) => (id: string) => {
        const place = at[Number(id)];
        return place == null ? `gone:${id}` : String(place);
      };
      return renamed(game, named(cardAt), named(tierAt));
    },
    save(boardKey, game) {
      // Its cards by their places among those it remembers, and those cards beside it.
      const ids = [
        ...new Set([...game.ids, ...("ids" in game.chosen ? game.chosen.ids : [])]),
        // A game's own cards come first; a sample's source may name more.
        ...(game.chosen.kind === "sample" && game.chosen.source.kind === "picked"
          ? game.chosen.source.ids
          : []),
      ];
      const place = new Map<string, number>();
      for (const id of ids) if (!place.has(id)) place.set(id, place.size);
      // One that is gone already is remembered as it was the last time.
      const before = own();
      const goneCard = (id: string) => before?.cards[Number(/^gone:(\d+)$/.exec(id)?.[1])];
      const cards = [...place.keys()].map((id): GameCard => {
        const card = board.cards[Number(id)] ?? goneCard(id);
        return card === undefined ? cardOf(null) : cardOf(card);
      });
      const at = now();
      const text = encodeGame(
        renamed(
          game,
          (id) => String(place.get(id)),
          (id) => id,
        ),
        at,
      );
      const done = legacy.savedAt(boardKey);
      writeUnsaved(
        store,
        key,
        JSON.stringify({
          at,
          version: board.version,
          cards,
          tiers: board.tiers.map(({ uid, label }) => ({ uid, label })),
          // An older game gives way to this one for good.
          ...(done === null ? {} : { done }),
          game: text,
        }),
      );
    },
    discard(boardKey) {
      const done = legacy.savedAt(boardKey);
      if (done !== null) writeUnsaved(store, key, JSON.stringify({ at: now(), done }));
      else store.remove(key);
    },
    savedAt(boardKey) {
      const saved = own();
      if (saved !== null) return saved.savedAt;
      return doneWith(read(), boardKey) ? null : legacy.savedAt(boardKey);
    },
  };
}

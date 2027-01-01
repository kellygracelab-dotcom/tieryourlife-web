/**
 * A link to one's own arrangement as the person has it (26.12.2026): with the
 * list's cards they took away left out, with cards and tiers of their own.
 * Pure but for `cardsOf`; web.ts and pages.ts turn it into reads and writes.
 *
 * The document keeps numbers as they were sent: 0…N-1 the snapshot's cards,
 * N+k the card `sharedCards.keys[k]`, whose words and picture the Proxy keeps
 * in `sharedCards/{listId}_{uid}` (CONTRACT, A shared link's own cards). What
 * is answered is renumbered, so a reader that knows nothing of this draws it.
 */
import type { Firestore } from "firebase-admin/firestore";
import { fromIgdb } from "./igdbCredit";
import {
  fromStoredRows,
  refuse,
  toStoredRows,
  type Refusal,
  type Snapshot,
  type StoredRanking,
} from "./ranking";

export const SHARED_CARDS = "sharedCards";
/** The Proxy's bound on one person's own cards on a list. */
export const MAX_OWN_CARDS = 50;
/**
 * A card's key is its uid on the person's board, by the rule boards are kept
 * under in the Proxy: a card found by search is "tmdb:603" or "wikidata:Q42",
 * and the narrower rule before 26.12.2026 refused the link of nearly everyone
 * who had added one.
 */
const isKey = (key: unknown): key is string =>
  typeof key === "string" &&
  key.length > 0 &&
  key.length <= 100 &&
  key.trim() === key &&
  !/[\p{Cc}\p{Cs}\p{Zl}\p{Zp}]/u.test(key);

/** What a ranking keeps of its owner's own cards. The Proxy's nightly sweep looks for `sharedCards.id`. */
export interface SharedRef {
  id: string;
  revision: number;
  keys: string[];
}

export interface OwnCards {
  revision: number;
  keys: string[];
}

export interface Arrangement {
  rows: number[][];
  poolOrder?: number[];
  removed?: number[];
  own?: OwnCards;
}

export const sharedCardsIdOf = (listId: string, uid: string): string => `${listId}_${uid}`;

export const OWN_CARDS_GONE = refuse(409, "OWN_CARDS_GONE", "Keep your own cards first");

/**
 * The refusal with what is kept instead, when it is theirs: another device
 * pressed Share since, and this one may name those cards without keeping
 * them again.
 */
export function ownCardsGone(
  data: Record<string, unknown> | undefined,
  uid: string,
): Refusal & { ownCards?: OwnCards } {
  if (data === undefined || data.uid !== uid || !Number.isInteger(data.revision))
    return OWN_CARDS_GONE;
  const keys = [...cardsNow(data, uid).byKey.keys()];
  return { ...OWN_CARDS_GONE, ownCards: { revision: data.revision as number, keys } };
}

/**
 * `knownRevision`: said by a client that changes its link without a press, the
 * set of own cards it knows the link to have, null for none. Absent, the
 * person pressed Share, and what they sent takes the place of any set.
 */
export function decideKnown(
  body: unknown,
): { ok: true; known: number | null | undefined } | Refusal {
  const known = (body as { knownRevision?: unknown } | null)?.knownRevision;
  if (known === undefined || known === null || Number.isInteger(known))
    return { ok: true, known: known as number | null | undefined };
  return refuse(400, "INVALID", "Invalid known revision");
}

function decideOwnCards(value: unknown): OwnCards | null | Refusal {
  if (value === undefined || value === null) return null;
  const { revision, keys } = value as { revision?: unknown; keys?: unknown };
  if (Array.isArray(keys) && keys.length === 0) return null;
  if (
    !Number.isInteger(revision) ||
    !Array.isArray(keys) ||
    keys.length > MAX_OWN_CARDS ||
    !keys.every(isKey) ||
    new Set(keys).size !== keys.length
  )
    return refuse(400, "INVALID", "Invalid own cards");
  return { revision: revision as number, keys };
}

/** Every card is in a row, in the pool or removed, and once; without `poolOrder` the rest is the pool. */
export function decideArrangement(
  body: unknown,
  tierCount: number,
  itemCount: number,
): { ok: true; arrangement: Arrangement } | Refusal {
  const source = (body ?? {}) as Record<string, unknown>;
  const own = decideOwnCards(source.ownCards);
  if (own !== null && "ok" in own) return own;
  const total = itemCount + (own?.keys.length ?? 0);
  const seen = new Set<number>();
  /** The cards of one part, each new and below `max`; null when one is not. */
  const take = (value: unknown, max: number): number[] | null => {
    if (!Array.isArray(value)) return null;
    for (const card of value) {
      if (!Number.isInteger(card) || card < 0 || card >= max || seen.has(card)) return null;
      seen.add(card);
    }
    return value as number[];
  };
  if (!Array.isArray(source.rows) || source.rows.length !== tierCount)
    return refuse(400, "INVALID", "Rows do not match the tiers");
  const rows: number[][] = [];
  for (const row of source.rows) {
    const taken = take(row, total);
    if (taken === null)
      return refuse(400, "INVALID", "A row has a card twice, or not on this list");
    rows.push(taken);
  }
  if (seen.size === 0) return refuse(400, "INVALID", "Nothing is placed yet");
  const removed = source.removed === undefined ? [] : take(source.removed, itemCount);
  if (removed === null) return refuse(400, "INVALID", "Invalid removed cards");
  const poolOrder = source.poolOrder === undefined ? undefined : take(source.poolOrder, total);
  if (poolOrder === null || (poolOrder !== undefined && seen.size !== total))
    return refuse(400, "INVALID", "Invalid pool order");
  return {
    ok: true,
    arrangement: {
      rows,
      ...(poolOrder === undefined ? {} : { poolOrder }),
      ...(removed.length === 0 ? {} : { removed }),
      ...(own === null ? {} : { own }),
    },
  };
}

/** The board's own bounds, as the Proxy keeps a board (CONTRACT, limits). */
const MAX_TIERS = 20;
const MAX_LABEL = 80;
const MAX_CAPTION = 60;
const HEX = /^#[0-9a-fA-F]{6}$/;

/** Tiers of the person's own, or null when the board has the list's. */
export function decideOwnTiers(
  body: unknown,
): { ok: true; tiers: Snapshot["tiers"] | null } | Refusal {
  const given = (body as { tiers?: unknown } | null)?.tiers;
  if (given === undefined || given === null) return { ok: true, tiers: null };
  if (!Array.isArray(given) || given.length === 0 || given.length > MAX_TIERS)
    return refuse(400, "INVALID", "Invalid tiers");
  const tiers: Snapshot["tiers"] = [];
  for (const raw of given) {
    const { label, caption, colorLight, colorDark } = (raw ?? {}) as Record<string, unknown>;
    const name = typeof label === "string" ? label.trim() : "";
    const said = caption === undefined || caption === null ? "" : caption;
    if (
      name === "" ||
      name.length > MAX_LABEL ||
      typeof said !== "string" ||
      said.trim().length > MAX_CAPTION ||
      typeof colorLight !== "string" ||
      typeof colorDark !== "string" ||
      !HEX.test(colorLight) ||
      !HEX.test(colorDark)
    )
      return refuse(400, "INVALID", "Invalid tier");
    tiers.push({ label: name, caption: said.trim() || null, colorLight, colorDark });
  }
  return { ok: true, tiers };
}

/** The author's own placing means nothing under other tiers, so it is not kept there. */
export const withOwnTiers = (snapshot: Snapshot, tiers: Snapshot["tiers"] | null): Snapshot =>
  tiers === null
    ? snapshot
    : { ...snapshot, tiers, items: snapshot.items.map((item) => ({ ...item, tierIndex: null })) };

interface OwnCard {
  title: string;
  imageUrl: string | null;
  credit?: string;
  source?: "igdb";
}

/** The cards of one's own a ranking may show now, by key, and what tells their set from an older one. */
export interface CardsNow {
  byKey: ReadonlyMap<string, OwnCard>;
  version: string;
}

const NO_CARDS: CardsNow = { byKey: new Map(), version: "none" };

/** Read at every showing: a card taken away, or taken down by staff, is gone from the link at once. */
export function cardsNow(
  data: Record<string, unknown> | undefined,
  owner: string | null | undefined,
): CardsNow {
  if (data === undefined || typeof owner !== "string" || data.uid !== owner) return NO_CARDS;
  const byKey = new Map<string, OwnCard>();
  for (const raw of Array.isArray(data.addedCards) ? data.addedCards : []) {
    const card = (raw ?? {}) as Record<string, unknown>;
    if (typeof card.key !== "string") continue;
    byKey.set(card.key, {
      title: typeof card.title === "string" ? card.title : "",
      imageUrl:
        typeof card.imageUrl === "string" && card.imageUrl.startsWith("https://")
          ? card.imageUrl
          : null,
      ...(typeof card.credit === "string" && card.credit.trim() !== ""
        ? { credit: card.credit.trim() }
        : {}),
      ...(fromIgdb(card) ? { source: "igdb" as const } : {}),
    });
  }
  const changed = data.updatedAt as { toMillis?: () => number } | undefined;
  return { byKey, version: `${String(data.revision)}-${changed?.toMillis?.() ?? 0}` };
}

export async function cardsOf(
  db: Firestore,
  stored: Pick<StoredRanking, "sharedCards" | "ownerUid">,
): Promise<CardsNow | null> {
  if (stored.sharedCards === undefined) return null;
  const doc = await db.collection(SHARED_CARDS).doc(stored.sharedCards.id).get();
  return cardsNow(doc.data(), stored.ownerUid);
}

/** The kept number of each card shown, in the order shown: the list's, then one's own. */
export function shownNumbers(stored: StoredRanking, cards: CardsNow | null): number[] {
  const { items } = stored.snapshot;
  const removed = new Set(stored.removed ?? []);
  return [
    ...items.flatMap((_, at) => (removed.has(at) ? [] : [at])),
    ...(stored.sharedCards?.keys ?? []).flatMap((key, k) =>
      cards?.byKey.has(key) === true ? [items.length + k] : [],
    ),
  ];
}

/** The ranking as it is shown: a plain one, numbered by the cards that are there. */
export function shownRanking<T extends StoredRanking>(stored: T, cards: CardsNow | null): T {
  if (stored.sharedCards === undefined && stored.removed === undefined) return stored;
  const { items } = stored.snapshot;
  const numbers = shownNumbers(stored, cards);
  const at = new Map(numbers.map((kept, shown) => [kept, shown]));
  const renumbered = (kept: readonly number[]) => kept.flatMap((card) => at.get(card) ?? []);
  const rows = fromStoredRows(stored.rows).map(renumbered);
  const placed = new Set(rows.flat());
  const pool = stored.poolOrder === undefined ? undefined : renumbered(stored.poolOrder);
  const { sharedCards, removed: _removed, poolOrder: _pool, ...rest } = stored;
  return {
    ...(rest as T),
    snapshot: {
      ...stored.snapshot,
      items: numbers.map((kept) => {
        const item = items[kept];
        if (item !== undefined) return item;
        const own = cards!.byKey.get(sharedCards!.keys[kept - items.length]!)!;
        return { ...own, tierIndex: null };
      }),
    },
    rows: toStoredRows(rows),
    // A card come back since is in no row and no pool: last in the pool.
    ...(pool === undefined
      ? {}
      : {
          poolOrder: [
            ...pool,
            ...numbers.flatMap((_, shown) =>
              placed.has(shown) || pool.includes(shown) ? [] : [shown],
            ),
          ],
        }),
    ...(cards === null
      ? {}
      : {
          cardsVersion: cards.version,
          ownCards: numbers.filter((kept) => kept >= items.length).length,
        }),
  };
}

/** Turned off by its owner: what stays says only that, and which list it was of. */
export const isTurnedOff = (data: Record<string, unknown> | undefined): boolean =>
  data?.turnedOffAt !== undefined;

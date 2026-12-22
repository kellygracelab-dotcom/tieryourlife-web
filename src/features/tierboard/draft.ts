import type { PublishedList } from "../../api/types";
import type { KeyValueStore } from "../../lib/storage";
import { draftPrefixOf, startedOwner } from "../../lib/startedKeys";
import type { Rows } from "./model";

/** The parts of a list a draft is only valid for. A republish changes them. */
export interface DraftScope {
  id: string;
  updatedAt: number;
  itemCount: number;
  tierCount: number;
  /**
   * What "Continue" names the list by, and its first picture: kept with the
   * draft so a ranking begun here can be found again (audit B1).
   */
  title?: string;
  picture?: string | null;
  /** Its section, and the first three cards' pictures, for the same row (artboard 14). */
  category?: string;
  pictures?: readonly string[];
}

/**
 * The words Mine's tiers wear, one per tier: a reader's, when Mine started
 * from their placing (the app's Mine takes their tiers), or null where a
 * tier keeps the list's own.
 */
export type TierLabels = readonly (string | null)[];

export interface Draft {
  listId: string;
  updatedAt: number;
  itemCount: number;
  title?: string;
  picture?: string | null;
  category?: string;
  pictures?: readonly string[];
  /** When it was last changed here, for "Continue"'s order. */
  savedAt?: number;
  rows: number[][];
  /** Left out while every tier keeps the list's own words. */
  labels?: (string | null)[];
  poolOrder?: readonly number[];
}

/** How many of a list's pictures its row in "Continue" shows. */
const CONTINUE_PICTURES = 3;

/** The scope of a list's draft: the parts a republish changes. */
export const scopeOf = (list: PublishedList): DraftScope => ({
  id: list.id,
  updatedAt: list.updatedAt,
  itemCount: list.items.length,
  tierCount: list.tiers.length,
  title: list.title,
  picture: list.coverImageUrl ?? list.items.find((item) => item.imageUrl != null)?.imageUrl ?? null,
  category: list.category,
  pictures: list.items
    .flatMap((item) => (item.imageUrl == null ? [] : [item.imageUrl]))
    .slice(0, CONTINUE_PICTURES),
});

/** Where the draft of a list is kept for `owner`: the one shown now unless told (audit WB03). */
export const draftKey = (listId: string, owner: string | null = startedOwner()): string =>
  `${draftPrefixOf(owner)}${listId}`;

/** A tier's word from somebody, or null: a blank one is no word. */
const wordOf = (label: unknown): string | null =>
  typeof label === "string" && label.trim() !== "" ? label : null;

/** Labels worth keeping: at least one tier has a word of somebody's. */
const someWords = (labels: TierLabels | null | undefined): labels is TierLabels =>
  labels != null && labels.some((label) => wordOf(label) !== null);

export function serializeDraft(
  scope: DraftScope,
  rows: Rows,
  labels?: TierLabels | null,
  poolOrder?: readonly number[],
): string {
  const draft: Draft = {
    listId: scope.id,
    updatedAt: scope.updatedAt,
    itemCount: scope.itemCount,
    ...(scope.title === undefined ? {} : { title: scope.title, picture: scope.picture ?? null }),
    ...(scope.category === undefined ? {} : { category: scope.category }),
    ...(scope.pictures === undefined ? {} : { pictures: scope.pictures }),
    savedAt: Date.now(),
    ...(poolOrder === undefined ? {} : { poolOrder }),
    rows: rows.map((row) => [...row]),
    ...(someWords(labels) ? { labels: labels.map(wordOf) } : {}),
  };
  return JSON.stringify(draft);
}

const isIndex = (value: unknown, below: number): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 0 && value < below;

/** The draft as it was stored, when it is one for this version of the list. */
function draftFor(text: string | null, scope: DraftScope): Partial<Draft> | null {
  if (text === null) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (parsed === null || typeof parsed !== "object") return null;
  const draft = parsed as Partial<Draft>;
  return draft.listId === scope.id && draft.updatedAt === scope.updatedAt ? draft : null;
}

// A published snapshot has no card ids, so placements are positions and
// only make sense against the exact snapshot they were made on.
export function parseDraft(text: string | null, scope: DraftScope): Rows | null {
  const draft = draftFor(text, scope);
  if (
    draft === null ||
    draft.itemCount !== scope.itemCount ||
    !Array.isArray(draft.rows) ||
    draft.rows.length !== scope.tierCount
  ) {
    return null;
  }
  const seen = new Set<number>();
  const rows: number[][] = [];
  for (const row of draft.rows) {
    if (!Array.isArray(row)) return null;
    for (const item of row) {
      if (!isIndex(item, scope.itemCount) || seen.has(item)) return null;
      seen.add(item);
    }
    rows.push(row as number[]);
  }
  return rows;
}

/** A draft of a list placed for another version of it, as far as it got there. */
export interface OutdatedDraft {
  /** Cards placed, and the cards the list had then. */
  placed: number;
  total: number;
  /** The version of the list it was placed on. */
  updatedAt: number;
}

/**
 * The draft kept for this list when cards were placed in it but it does not
 * fit this version (Codex review 22.12, 1): placements are positions, so it
 * cannot be put on this one, and it is only told, never changed or removed.
 * Null when there is none, nothing in it was placed, or it fits.
 */
export function outdatedDraft(store: KeyValueStore, scope: DraftScope): OutdatedDraft | null {
  const text = store.read(draftKey(scope.id, startedOwner(store)));
  if (text === null || parseDraft(text, scope) !== null) return null;
  let draft: Partial<Draft>;
  try {
    const parsed: unknown = JSON.parse(text);
    if (parsed === null || typeof parsed !== "object") return null;
    draft = parsed as Partial<Draft>;
  } catch {
    return null;
  }
  const { listId, rows, itemCount, updatedAt } = draft;
  if (listId !== scope.id || !Array.isArray(rows)) return null;
  if (typeof itemCount !== "number" || typeof updatedAt !== "number") return null;
  const placed = rows.reduce((sum, row) => sum + (Array.isArray(row) ? row.length : 0), 0);
  return placed === 0 ? null : { placed: Math.min(placed, itemCount), total: itemCount, updatedAt };
}

export function loadDraft(store: KeyValueStore, scope: DraftScope): Rows | null {
  return parseDraft(store.read(draftKey(scope.id, startedOwner(store))), scope);
}

/** The draft once anything in it is placed: a board only opened keeps empty rows, and that is nobody's ranking. */
export function loadPlacedDraft(store: KeyValueStore, scope: DraftScope): Rows | null {
  const rows = loadDraft(store, scope);
  return rows !== null && rows.some((row) => row.length > 0) ? rows : null;
}

/** The explicit pool order of this exact list snapshot, if one has been saved. */
export function loadPoolOrder(
  store: KeyValueStore,
  scope: DraftScope,
): readonly number[] | undefined {
  const draft = draftFor(store.read(draftKey(scope.id, startedOwner(store))), scope);
  const order = draft?.poolOrder;
  return draft?.itemCount === scope.itemCount &&
    Array.isArray(order) &&
    order.length <= scope.itemCount &&
    new Set(order).size === order.length &&
    order.every((i) => isIndex(i, scope.itemCount))
    ? order
    : undefined;
}

export function loadDraftLabels(store: KeyValueStore, scope: DraftScope): TierLabels | null {
  const labels: unknown = draftFor(
    store.read(draftKey(scope.id, startedOwner(store))),
    scope,
  )?.labels;
  return Array.isArray(labels) && labels.length === scope.tierCount && someWords(labels)
    ? labels.map(wordOf)
    : null;
}

/**
 * The rows, and the tiers' words when they are given. Left out, the words
 * the draft already wears stay with it, so a move on the board keeps them.
 */
export function saveDraft(
  store: KeyValueStore,
  scope: DraftScope,
  rows: Rows,
  labels?: TierLabels | null,
  poolOrder = loadPoolOrder(store, scope),
): void {
  const words = labels === undefined ? loadDraftLabels(store, scope) : labels;
  store.write(
    draftKey(scope.id, startedOwner(store)),
    serializeDraft(scope, rows, words, poolOrder),
  );
}

export function clearDraft(store: KeyValueStore, listId: string): void {
  store.remove(draftKey(listId, startedOwner(store)));
}

/** The list under the words Mine's tiers wear; the list itself while they are its own. */
export function withLabels(list: PublishedList, labels: TierLabels | null): PublishedList {
  if (labels === null) return list;
  return {
    ...list,
    tiers: list.tiers.map((tier, index) => {
      const label = wordOf(labels[index]);
      return label === null ? tier : { ...tier, label };
    }),
  };
}

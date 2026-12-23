import type { KeyValueStore } from "../../lib/storage";

/**
 * What "Place into S–D" did to a board of one tier (design brief of 22.12):
 * which tiers a game brought with it, so they go with a game nobody answered
 * and with the Undo of its result, after a reload too. Kept on this device
 * alone, beside the board: the game in the account has no field for it, so
 * another device leaves the empty tiers where they are.
 */
export interface GameTiers {
  /** When the game began: which of the board's games it is. */
  startedAt: number;
  /** The tiers it added that its result has not filled yet. */
  added: readonly string[];
  /**
   * The board's own tier, when the game sorts out of it and does not say so
   * itself: one begun before the site wrote `into`.
   */
  left: string | null;
  /** The ids of S to D, in their order: they come back with the same ones after an Undo, which the game names. */
  uids?: readonly string[];
}

export const gameTiersKey = (boardKey: string): string => `tyl:playTiers:${boardKey}`;

export function loadGameTiers(store: KeyValueStore, boardKey: string): GameTiers | null {
  const text = store.read(gameTiersKey(boardKey));
  if (text === null) return null;
  try {
    const value = JSON.parse(text) as Partial<GameTiers> | null;
    const added = value?.added;
    const left = value?.left ?? null;
    if (
      typeof value?.startedAt !== "number" ||
      !Array.isArray(added) ||
      !added.every((uid) => typeof uid === "string") ||
      (left !== null && typeof left !== "string")
    ) {
      return null;
    }
    const { uids } = value;
    return {
      startedAt: value.startedAt,
      added,
      left,
      ...(Array.isArray(uids) && uids.every((uid) => typeof uid === "string") ? { uids } : {}),
    };
  } catch {
    return null;
  }
}

export function saveGameTiers(
  store: KeyValueStore,
  boardKey: string,
  tiers: GameTiers | null,
): void {
  if (tiers === null) store.remove(gameTiersKey(boardKey));
  else store.write(gameTiersKey(boardKey), JSON.stringify(tiers));
}

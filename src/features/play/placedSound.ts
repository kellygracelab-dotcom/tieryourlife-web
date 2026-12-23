/** The two games over a board already placed: they move a few of its cards and leave the rest. */
export type PlacedKind = "place" | "edges";

export const isPlacedKind = (kind: unknown): kind is PlacedKind =>
  kind === "place" || kind === "edges";

/**
 * The kinds of 23.12, Quick sort among them: tabs of the site from before
 * their screens know nothing of them, so a list's game of one stays as the
 * account sent it, and one that does not hold together is sent back so.
 */
export const keptWhole = (kind: unknown): boolean => kind === "quick" || isPlacedKind(kind);

/** What a kept game of theirs says of itself, before anything of it is believed. */
interface PlacedClaim {
  kind: PlacedKind;
  /** Whole and at least two: the caller has read it already. */
  count: number;
  refine: boolean;
  tiers: unknown;
  into?: readonly string[];
  leaveRest?: true;
  /** The one tier its cards would stay in; neither game has one. */
  keepTier?: boolean;
  groups: unknown;
}

const isInt = (value: unknown): value is number => Number.isInteger(value);

/**
 * What the game keeps besides its answers, or null when it does not hold
 * together and the engine must not be asked about it (the app's isSoundGame,
 * the same rules): at least two tiers named and as many said. Place then has
 * a new card before those tiers' samples; Check the edges says how many of
 * its cards are each tier's, one at least and all of them in sum.
 */
export function placedPartsOf(claim: PlacedClaim): { tiers: number; groups?: number[] } | null {
  const { kind, count, refine, tiers, into, leaveRest, keepTier, groups } = claim;
  if (refine || leaveRest === true || keepTier === true) return null;
  if (into === undefined || into.length < 2 || tiers !== into.length) return null;
  if (kind === "place") return count > into.length ? { tiers: into.length } : null;
  if (!Array.isArray(groups) || groups.length !== into.length) return null;
  const sizes: unknown[] = groups;
  if (!sizes.every((size) => isInt(size) && size >= 1)) return null;
  const read = sizes as number[];
  return read.reduce((sum, size) => sum + size, 0) === count
    ? { tiers: into.length, groups: [...read] }
    : null;
}

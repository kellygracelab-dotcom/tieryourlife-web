import { fill, formatCount, plural, strings } from "../strings";

/** The most a badge spells out; above it, "99+" (Material's badge). */
export const BADGE_MOST = 99;

/** A count as a badge writes it: nothing at 0, the number up to 99, "99+" above. */
export function badgeText(n: number): string | null {
  if (!Number.isFinite(n) || n <= 0) return null;
  return n > BADGE_MOST ? `${formatCount(BADGE_MOST)}+` : formatCount(Math.floor(n));
}

/** What a control with a badge is called: "Your account, 3 waiting", or its own name alone at 0. */
export function waitingLabel(name: string, n: number): string {
  return n > 0 ? fill(plural(strings.admin.namedWaiting, n), { name }) : name;
}

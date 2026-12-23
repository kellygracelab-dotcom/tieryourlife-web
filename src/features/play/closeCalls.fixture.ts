import { refinePairs, type GameSpec } from "./engine";
import type { Game } from "./game";

/**
 * A finished game as Refine used to leave it, with its close calls still to
 * ask: nothing on screen starts them now, but such games are kept in accounts
 * and on devices. For tests only.
 */
export const withCloseCalls = (over: Game): Game => ({
  ...over,
  spec: { ...(over.spec as GameSpec), refine: true },
  refineFixed: { from: over.history.length, pairs: refinePairs(over.spec.count, over.history) },
});

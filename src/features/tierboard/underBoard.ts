import { createContext } from "react";

/**
 * Whether the pool, with the tools in it, lies under the board: the answers of
 * a search stand there in one row, in a panel that grows upward.
 */
export const UnderBoardContext = createContext(false);

/**
 * The card open in the pool's column, under the search, by its uid: a search's
 * answers stand in its place, and go as another card is opened. Null elsewhere.
 */
export const CardInColumnContext = createContext<string | null>(null);

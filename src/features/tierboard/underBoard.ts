import { createContext } from "react";

/**
 * Whether the pool, with the tools in it, lies under the board: the answers of
 * a search stand there in one row, in a panel that grows upward.
 */
export const UnderBoardContext = createContext(false);

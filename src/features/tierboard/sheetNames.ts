import { createContext } from "react";

/** Names pasted in the phone's Add cards and not on the board yet. */
export interface SheetNames {
  count: number;
  /** Their cards are being made: some lines bring a picture's link, kept first. */
  busy: boolean;
  /** The names are being looked over beside their pictures, with an Add of their own under them. */
  review: boolean;
  /** Puts them on cards and calls `close`; told no, it says why and keeps the names. */
  add: (close: () => void) => void;
}

/**
 * How the tools in the phone's Add cards tell the window of such names, so its
 * top button adds them rather than close over them (UX review 23.12, 16).
 * Null where there is no such window: the wide pool.
 */
export const SheetNamesContext = createContext<((names: SheetNames | null) => void) | null>(null);

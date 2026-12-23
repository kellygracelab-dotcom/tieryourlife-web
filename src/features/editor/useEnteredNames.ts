import { useCallback, useLayoutEffect, useState } from "react";
import type { PictureScope } from "../../api/pictures";
import {
  drawnWith,
  enterName,
  holdBox,
  holdPage,
  waitingFor,
  type EnterWays,
  type WaitingName,
} from "./enteredNames";

/**
 * Names entered faster than the catalogues answer. Each leaves the field at
 * once, so the next can be typed, and waits for the answer to its own words;
 * then its card goes in, with the find Enter would have taken or by the name
 * alone, as the names were entered. They wait with the board (`board`), not
 * with the box, which is drawn afresh when the tray moves, a phone turns or
 * the tiers change: only the board's page going puts them down as text.
 */
export function useEnteredNames(
  board: string,
  ways: EnterWays,
): {
  waiting: readonly WaitingName[];
  enter: (name: string, scope: PictureScope, web: boolean) => void;
} {
  const [waiting, setWaiting] = useState(() => waitingFor(board));
  useLayoutEffect(() => {
    const draw = () => setWaiting(waitingFor(board));
    draw();
    return holdBox(board, draw);
  }, [board]);
  useLayoutEffect(() => drawnWith(board, ways));
  const enter = useCallback(
    (name: string, scope: PictureScope, web: boolean) => enterName(board, name, scope, web),
    [board],
  );
  return { waiting, enter };
}

/** For the board's page: while it is open, the names on their way outlive the box. */
export const useNamesWait = (board: string) => useLayoutEffect(() => holdPage(board), [board]);

/** One's own board, and one's version of somebody else's list, which has no address of its own yet. */
export const namesOfBoard = (uid: string) => `board:${uid}`;
export const namesOnList = (listId: string) => `list:${listId}`;

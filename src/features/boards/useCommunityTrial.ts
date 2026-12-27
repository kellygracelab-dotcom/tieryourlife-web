import { useRef, useState } from "react";
import { namesOnList, useNamesWait } from "../editor/useEnteredNames";
import { liveItems, type Board } from "./model";
import { MAX_HISTORY } from "../tierboard/model";

/** One's own version of a public list at one moment. */
interface Step {
  /** Null while there is none: the list, or one's saved copy of it, as it opened. */
  board: Board | null;
  /** It is the version kept from an earlier visit, not changed on this one yet. */
  pickedUp: boolean;
  /** A card of one's own was taken off it: a ranking sent from it leaves that card out. */
  ownOff?: boolean;
  /** Which version it is: one begun after another was given up is not that one (ranking/version.ts). */
  begun?: string;
}

/** One's own version of a public list, and the steps Undo takes back. */
export interface Trial extends Step {
  previous: readonly Step[];
}

const UNTOUCHED: Trial = { board: null, pickedUp: false, previous: [] };

/** A version kept from an earlier visit, as it is found again: nothing to undo yet. */
export const pickedUp = (board: Board, ownOff = false, begun?: string): Trial => ({
  board,
  pickedUp: true,
  ...(ownOff && { ownOff }),
  ...(begun !== undefined && { begun }),
  previous: [],
});

/** Whether a card the reader had added, not one of the list's, is gone from the board. */
const losesOwn = (was: Board, board: Board): boolean => {
  const left = new Set(liveItems(board).map((card) => card.uid));
  return liveItems(was).some((card) => card.sourceIndex === undefined && !left.has(card.uid));
};

/**
 * One's own version of a public list. Every change of it is handed to `keep`,
 * which holds it for the next visit; a page only opened hands over nothing.
 */
export function useCommunityTrial(
  source: Board,
  start: () => Trial | null,
  keep: (trial: Trial) => void,
) {
  // Names entered in Add cards wait for their finds as long as the visit lasts.
  useNamesWait(namesOnList(source.takenFrom ?? source.uid));
  const [trial, render] = useState<Trial>(() => start() ?? UNTOUCHED);
  const latest = useRef(trial);
  const update = (next: Trial) => {
    latest.current = next;
    render(next);
    keep(next);
  };
  const read = () => latest.current.board ?? source;
  /** A new step after the one shown; a long history lets its oldest steps go, not where it began. */
  const step = (next: Step) => {
    const { previous, ...was } = latest.current;
    update({
      ...next,
      previous:
        previous.length >= MAX_HISTORY
          ? [previous[0]!, ...previous.slice(2), was]
          : [...previous, was],
    });
  };
  const change = (edit: (board: Board) => Board) => {
    const was = read();
    const board = edit(was);
    if (was === board) return false;
    const ownOff = latest.current.ownOff === true || losesOwn(was, board);
    const begun = latest.current.board === null ? crypto.randomUUID() : latest.current.begun;
    step({ board, pickedUp: false, ...(ownOff && { ownOff }), begun });
    return true;
  };
  const finish = (edit: (board: Board) => Board) => {
    const finished = <T extends Step>(one: T): T => {
      const board = one.board && edit(one.board);
      return board === one.board ? one : { ...one, board };
    };
    const { previous } = latest.current;
    const steps = previous.map(finished);
    const current = finished(latest.current);
    if (current !== latest.current || steps.some((one, i) => one !== previous[i]))
      update({ ...current, previous: steps });
  };
  const undo = () => {
    const { previous } = latest.current;
    const last = previous.at(-1);
    if (!last) return;
    update({ ...last, previous: previous.slice(0, -1) });
    return read();
  };
  return {
    board: trial.board ?? source,
    /** There is a version of one's own that is not saved. */
    dirty: trial.board !== null,
    canUndo: trial.previous.length > 0,
    pickedUp: trial.pickedUp,
    ownOff: trial.ownOff === true,
    begun: trial.begun,
    read,
    change,
    finish,
    undo,
    /** Start over: the list as it opens without a version of one's own; Undo brings that back. */
    startOver: () => step({ board: null, pickedUp: false }),
    /** All of it as it stands now, for `restore`. */
    now: () => latest.current,
    restore: update,
    reset: () => update(UNTOUCHED),
  };
}

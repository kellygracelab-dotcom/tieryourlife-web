import { useRef, useState } from "react";
import { namesOnList, useNamesWait } from "../editor/useEnteredNames";
import type { Board } from "./model";
import { MAX_HISTORY } from "../tierboard/model";

interface Trial {
  base: Board;
  current: Board;
  previous: Board[];
}

/** A visit to a public list owns this history. Leaving the page drops it. */
export function useCommunityTrial(source: Board) {
  // Names entered in Add cards wait for their finds as long as the visit lasts.
  useNamesWait(namesOnList(source.takenFrom ?? source.uid));
  const [trial, render] = useState<Trial | null>(null);
  const latest = useRef(trial);
  const update = (next: Trial | null) => {
    latest.current = next;
    render(next);
  };
  const read = () => latest.current?.current ?? source;
  const change = (edit: (board: Board) => Board) => {
    const was = read();
    const board = edit(was);
    if (was === board) return false;
    const active = latest.current;
    const previous = active?.previous ?? [];
    update({
      base: active?.base ?? source,
      current: board,
      previous:
        active && previous.length >= MAX_HISTORY
          ? [active.base, ...previous.slice(2), was]
          : [...previous, was],
    });
    return true;
  };
  const finish = (edit: (board: Board) => Board) => {
    const active = latest.current;
    if (!active) return;
    const current = edit(active.current);
    const previous = active.previous.map(edit);
    if (current !== active.current || previous.some((one, i) => one !== active.previous[i]))
      update({ ...active, current, previous });
  };
  const undo = () => {
    const active = latest.current;
    if (!active) return;
    const last = active.previous.at(-1);
    if (!last) return;
    update(
      active.previous.length === 1
        ? null
        : { ...active, current: last, previous: active.previous.slice(0, -1) },
    );
    return last;
  };
  return {
    board: trial?.current ?? source,
    dirty: trial !== null,
    read,
    change,
    finish,
    undo,
    reset: () => update(null),
  };
}

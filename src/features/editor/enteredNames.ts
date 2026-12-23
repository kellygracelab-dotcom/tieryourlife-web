import type { FoundPicture, PictureScope } from "../../api/pictures";
import { enterFind } from "./enterFind";
import type { FindPictures } from "./usePictures";

/**
 * How long a name entered before its answer came waits for it. A quick answer
 * takes a second or two; past this the card goes in by its name.
 */
export const ENTER_WAIT_MS = 2500;

/** A name on its way to its card, as the box shows it. */
export interface WaitingName {
  id: number;
  name: string;
}

/** How a box searches and puts cards on its board. */
export interface EnterWays {
  find: FindPictures;
  category: string | null;
  /** The cards the list has: a find among them is not added again. */
  has: ReadonlySet<string>;
  /** `at` is the find's place in the answers, from 0. */
  addFind: (find: FoundPicture, at: number) => void;
  addName: (name: string) => void;
}

interface Entered extends WaitingName {
  /** What was found by this very name; undefined while it is not known. */
  found?: readonly FoundPicture[];
  giveUp: () => void;
}

/** The names waiting for one board. */
interface Line {
  queue: Entered[];
  waiting: readonly WaitingName[];
  /** The box drawn last: it still puts the cards in once it is gone. */
  ways: EnterWays | null;
  /** Finds added since the list was last drawn: two of one name in a row are not one card twice. */
  justAdded: Set<string>;
  /** Pages of the board that are open; the names outlive a box only with one. */
  pages: number;
  boxes: Set<() => void>;
}

const NOBODY: readonly WaitingName[] = [];
const lines = new Map<string, Line>();
let last = 0;

function lineOf(board: string): Line {
  let line = lines.get(board);
  if (line === undefined) {
    line = {
      queue: [],
      waiting: NOBODY,
      ways: null,
      justAdded: new Set(),
      pages: 0,
      boxes: new Set(),
    };
    lines.set(board, line);
  }
  return line;
}

function show(line: Line) {
  line.waiting = line.queue.map(({ id, name }) => ({ id, name }));
  for (const draw of line.boxes) draw();
}

/** Every name at the head of the line whose answer is known goes on its card. */
function drain(line: Line) {
  for (;;) {
    const first = line.queue[0];
    if (first?.found === undefined || line.ways === null) break;
    line.queue.shift();
    const { category, has, addFind, addName } = line.ways;
    const free = first.found.filter((item) => !has.has(item.id) && !line.justAdded.has(item.id));
    const find = enterFind(free, first.name, category);
    if (find === null) addName(first.name);
    else {
      line.justAdded.add(find.id);
      addFind(find, first.found.indexOf(find));
    }
  }
  show(line);
}

/** The names still waiting go on cards as text, at once. */
function putDown(line: Line) {
  const left = line.queue;
  if (left.length === 0) return;
  line.queue = [];
  for (const one of left) {
    one.giveUp();
    line.ways?.addName(one.name);
  }
  show(line);
}

function hold(board: string, line: Line, letGo: () => void): () => void {
  const onLeave = () => putDown(line);
  window.addEventListener("pagehide", onLeave);
  return () => {
    window.removeEventListener("pagehide", onLeave);
    letGo();
    if (line.pages > 0) return;
    putDown(line);
    if (line.boxes.size === 0) lines.delete(board);
  };
}

/** The board's page is open, until the function it gives back is called. */
export function holdPage(board: string): () => void {
  const line = lineOf(board);
  line.pages++;
  return hold(board, line, () => line.pages--);
}

/** A box over the board is drawn: `draw` when its waiting names change. */
export function holdBox(board: string, draw: () => void): () => void {
  const line = lineOf(board);
  line.boxes.add(draw);
  return hold(board, line, () => line.boxes.delete(draw));
}

export const waitingFor = (board: string): readonly WaitingName[] =>
  lines.get(board)?.waiting ?? NOBODY;

/** The box as it is drawn now. */
export function drawnWith(board: string, ways: EnterWays) {
  const line = lineOf(board);
  line.ways = ways;
  line.justAdded.clear();
}

/** A name leaves the field and waits for the answer to its own words, never another's. */
export function enterName(board: string, name: string, scope: PictureScope, web: boolean) {
  const line = lineOf(board);
  if (line.ways === null) return;
  const { find, category } = line.ways;
  const giving = new AbortController();
  const settle = (found: readonly FoundPicture[]) => {
    if (entered.found !== undefined || !line.queue.includes(entered)) return;
    entered.found = found;
    entered.giveUp();
    drain(line);
  };
  const timer = setTimeout(() => settle([]), ENTER_WAIT_MS);
  const entered: Entered = {
    id: ++last,
    name,
    giveUp: () => {
      clearTimeout(timer);
      giving.abort();
    },
  };
  line.queue.push(entered);
  show(line);
  const ask = { q: name, scope, web, page: 1 };
  find({ ...ask, quick: true }, giving.signal)
    .then((quick) =>
      quick.rest && enterFind(quick.items, name, category) === null
        ? find(ask, giving.signal)
        : quick,
    )
    .then(
      (page) => settle(page.items),
      () => settle([]),
    );
}

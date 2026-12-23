import { useCallback, useEffect, useRef, useState } from "react";
import type { FoundPicture, PictureScope } from "../../api/pictures";
import { enterFind } from "./enterFind";
import type { FindPictures } from "./usePictures";

/**
 * How long a name entered before its answer came waits for it. A quick answer
 * takes a second or two; past this the card goes in by its name.
 */
export const ENTER_WAIT_MS = 2500;

interface Entered {
  id: number;
  name: string;
  /** What was found by this very name; undefined while it is not known. */
  found?: readonly FoundPicture[];
  giveUp: () => void;
}

interface Ways {
  find: FindPictures;
  category: string | null;
  /** The cards the list has: a find among them is not added again. */
  has: ReadonlySet<string>;
  /** `at` is the find's place in the answers, from 0. */
  addFind: (find: FoundPicture, at: number) => void;
  addName: (name: string) => void;
}

/**
 * Names entered faster than the catalogues answer. Each leaves the field at
 * once, so the next can be typed, and waits here for the answer to its own
 * words, never another's; then its card goes in, with the find Enter would
 * have taken or by the name alone. Cards go in as the names were entered. A
 * box that goes away, or a page that closes, puts the waiting names on cards.
 */
export function useEnteredNames(ways: Ways): {
  waiting: readonly { id: number; name: string }[];
  enter: (name: string, scope: PictureScope, web: boolean) => void;
} {
  const [waiting, setWaiting] = useState<readonly { id: number; name: string }[]>([]);
  const queue = useRef<Entered[]>([]);
  const last = useRef(0);
  const now = useRef(ways);
  // Finds added since the list was last drawn: two of one name in a row are not one card twice.
  const justAdded = useRef(new Set<string>());
  useEffect(() => {
    now.current = ways;
    justAdded.current.clear();
  });

  const show = useCallback(
    () => setWaiting(queue.current.map(({ id, name }) => ({ id, name }))),
    [],
  );

  /** Every name at the head of the line whose answer is known goes on its card. */
  const drain = useCallback(() => {
    for (;;) {
      const first = queue.current[0];
      if (first?.found === undefined) break;
      queue.current.shift();
      const { category, has, addFind, addName } = now.current;
      const free = first.found.filter(
        (item) => !has.has(item.id) && !justAdded.current.has(item.id),
      );
      const find = enterFind(free, first.name, category);
      if (find === null) addName(first.name);
      else {
        justAdded.current.add(find.id);
        addFind(find, first.found.indexOf(find));
      }
    }
    show();
  }, [show]);

  const enter = useCallback(
    (name: string, scope: PictureScope, web: boolean) => {
      const { find, category } = now.current;
      const giving = new AbortController();
      const settle = (found: readonly FoundPicture[]) => {
        if (entered.found !== undefined || !queue.current.includes(entered)) return;
        entered.found = found;
        entered.giveUp();
        drain();
      };
      const timer = setTimeout(() => settle([]), ENTER_WAIT_MS);
      const entered: Entered = {
        id: ++last.current,
        name,
        giveUp: () => {
          clearTimeout(timer);
          giving.abort();
        },
      };
      queue.current.push(entered);
      show();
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
    },
    [drain, show],
  );

  useEffect(() => {
    const putDown = () => {
      const left = queue.current;
      queue.current = [];
      for (const one of left) {
        one.giveUp();
        now.current.addName(one.name);
      }
      return left.length > 0;
    };
    const onLeave = () => {
      if (putDown()) show();
    };
    window.addEventListener("pagehide", onLeave);
    return () => {
      window.removeEventListener("pagehide", onLeave);
      putDown();
    };
  }, [show]);

  return { waiting, enter };
}

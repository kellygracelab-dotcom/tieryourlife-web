import {
  createContext,
  useLayoutEffect,
  useState,
  useSyncExternalStore,
  type RefObject,
} from "react";

/**
 * When the pictures of a card or a tile may be asked for: "now" for one on the
 * screen a page opens on, "later" for one below it or beside it in a row,
 * which waits until those on the screen have come (Danylo, 29.11: "somewhere
 * it loads not first what the person sees, but everything at once"; QA W4:
 * Community on a phone gave the screen 590 KB of 2021, the screen whole in
 * 3.7 s on a Fast 4G line). Null where nothing says: asked as the page asks.
 */
export type Turn = "now" | "later";
export const PictureTurn = createContext<Turn | null>(null);

/**
 * How long the rest wait at most for the screen's pictures: a slow one does
 * not keep the page's others back.
 */
export const AT_MOST_MS = 2_500;

// Once the screen's pictures have come, every picture is asked as it comes,
// until a list's page opens a screen of its own (freshScreen): only a first
// screen waits for them.
let open = false;
let waiting = 0;
let cap: ReturnType<typeof setTimeout> | null = null;
// Which screen a picture's wait belongs to: one of a page left behind that
// comes later does not let the new screen's rest go early.
let screen = 0;
let screenKey: string | null = null;
const listeners = new Set<() => void>();

function openUp(): void {
  if (open) return;
  open = true;
  if (cap !== null) clearTimeout(cap);
  cap = null;
  for (const listener of [...listeners]) listener();
}

/** After this commit: nothing on the screen is on its way, so the rest may come. */
function settleSoon(): void {
  setTimeout(() => {
    if (waiting === 0) openUp();
  }, 0);
}

/**
 * A picture on the screen has been asked for; the rest wait until it and the
 * others there have come or failed. Returns its done, which may be called more than once.
 */
export function screenPictureAsked(): () => void {
  if (open) return () => undefined;
  waiting++;
  cap ??= setTimeout(openUp, AT_MOST_MS);
  const asked = screen;
  let done = false;
  return () => {
    if (done || asked !== screen) return;
    done = true;
    waiting--;
    if (waiting === 0) settleSoon();
  };
}

export const isTurnOpen = (): boolean => open;

/**
 * A page with a screen of its own opens: a list's page, whose 117 cards were
 * all asked for at once, the screen's among them, and on a region's first
 * reader they waited for instances to start (Coordinator, 29.11: 5-6 s).
 * Its screen's pictures come first again, even after Community opened the
 * way. Called as the page renders, before its cards measure themselves; once
 * for each key, so a render again changes nothing. Nobody is told: the
 * pictures of the page left behind keep theirs.
 */
export function freshScreen(key: string): void {
  if (key === screenKey) return;
  screenKey = key;
  if (!open && waiting === 0 && cap === null) return;
  screen++;
  open = false;
  waiting = 0;
  if (cap !== null) clearTimeout(cap);
  cap = null;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** For tests: a page's first load again, its screen's pictures not come yet. */
export function resetPictureTurn(): void {
  open = false;
  waiting = 0;
  screen++;
  screenKey = null;
  if (cap !== null) clearTimeout(cap);
  cap = null;
}

const inView = (box: DOMRect): boolean =>
  box.bottom > 0 && box.right > 0 && box.top < window.innerHeight && box.left < window.innerWidth;

/**
 * The turn of the pictures inside `element`: "now" when it is on the screen
 * as the page opens, or comes onto it, or once the screen's pictures have
 * come; "later" until then. Measured before the browser draws, so a picture
 * on the screen is asked for at once.
 */
export function useTurn(element: RefObject<HTMLElement | null>): Turn {
  const free = useSyncExternalStore(subscribe, isTurnOpen, () => true);
  const [seen, setSeen] = useState(false);
  useLayoutEffect(() => {
    if (free || seen) return;
    const box = element.current?.getBoundingClientRect();
    // Not laid out (a test's page) or on the screen: now, before the browser draws.
    const now = box === undefined || (box.width === 0 && box.height === 0) || inView(box);
    const see = () => setSeen(true);
    if (now) {
      see();
      return;
    }
    settleSoon();
    if (typeof IntersectionObserver === "undefined") return;
    // Scrolled to before the rest's turn: asked for at once.
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) see();
    });
    observer.observe(element.current!);
    return () => observer.disconnect();
  }, [free, seen, element]);
  return free || seen ? "now" : "later";
}

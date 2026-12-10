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

/*
 * Once the screen's pictures have come, the rest are asked for as they come
 * near: within a screen's height above or below it, half its width beside it
 * (audit WB28). Left to the browser's own lazy loading, a phone on a slow line
 * asked for everything within about 2500 px, 127 of a list's 178 cards while
 * 42 were on the screen, and the bytes of every one of them are paid for.
 * A screen ahead is about the next swipe's worth, asked while this one is read.
 */
export const AHEAD_SCREENS = 1;

/** One observer for every element of a kind; each element answers to one callback. */
interface Watching {
  observer: IntersectionObserver;
  callbacks: Map<Element, (near: boolean) => void>;
  key: string;
}
let onScreen: Watching | null = null;
let ahead: Watching | null = null;

function watching(key: string, init: IntersectionObserverInit): Watching {
  const callbacks = new Map<Element, (near: boolean) => void>();
  const observer = new IntersectionObserver((entries) => {
    for (const entry of entries) callbacks.get(entry.target)?.(entry.isIntersecting);
  }, init);
  return { observer, callbacks, key };
}

/**
 * The margin is a scroll margin: the browser grows every scrollport between
 * a card and the screen by it, the page's own and a scrolling row's or
 * tray's, which clips the cards inside it and which a margin around the
 * screen alone would not reach (Chromium and WebKit both; a root margin
 * as well would count twice, two screens ahead, as both were measured to).
 * Where a browser has no scroll margins, the rest are asked for as before,
 * all at once, and its own lazy loading decides.
 */
export const canWatchAhead = (): boolean =>
  typeof IntersectionObserver !== "undefined" && "scrollMargin" in IntersectionObserver.prototype;

function aheadWatching(): Watching {
  const y = Math.round(window.innerHeight * AHEAD_SCREENS);
  const x = Math.round(window.innerWidth * AHEAD_SCREENS * 0.5);
  const key = `${x}/${y}`;
  if (ahead === null || ahead.key !== key) {
    // scrollMargin is not in every DOM library's types yet.
    ahead = watching(key, { scrollMargin: `${y}px ${x}px` } as IntersectionObserverInit);
  }
  return ahead;
}

function watch(on: Watching, element: Element, callback: (near: boolean) => void): () => void {
  on.callbacks.set(element, callback);
  on.observer.observe(element);
  return () => {
    if (on.callbacks.get(element) !== callback) return;
    on.callbacks.delete(element);
    on.observer.unobserve(element);
  };
}

/**
 * The turn of the pictures inside `element`: "now" when it is on the screen
 * as the page opens, or comes onto it; once the screen's pictures have come,
 * when it is a screen away or nearer. "later" until then. Measured before
 * the browser draws, so a picture on the screen is asked for at once; once
 * "now", it stays so. With `all`, every one is "now" once the screen's have
 * come, as for a row of a few large tiles beside the screen.
 */
export function useTurn(
  element: RefObject<HTMLElement | null>,
  { all = false }: { all?: boolean } = {},
): Turn {
  const free = useSyncExternalStore(subscribe, isTurnOpen, () => true);
  const [seen, setSeen] = useState(false);
  const [near, setNear] = useState(false);
  // Read once: a browser does not change what it can do mid-visit.
  const [nearOnly] = useState(() => !all && canWatchAhead());
  const now = seen || (free && (!nearOnly || near));
  useLayoutEffect(() => {
    // Seen stays; where nothing is watched ahead, the open turn is enough.
    if (seen || (free && !nearOnly)) return;
    const see = () => setSeen(true);
    const target = element.current;
    const box = target?.getBoundingClientRect();
    // Not laid out (a test's page) or on the screen: now, before the browser draws.
    const here = !target || !box || (box.width === 0 && box.height === 0) || inView(box);
    if (here) {
      see();
      return;
    }
    if (!free) settleSoon();
    if (typeof IntersectionObserver === "undefined") return;
    // Scrolled to before the rest's turn: asked for at once.
    onScreen ??= watching("screen", {});
    const stops = [watch(onScreen, target, (on) => on && see())];
    // A screen away: asked for once the screen's have come, if it still is
    // then; told again as the turn opens, and kept from there, whatever a
    // list's fresh screen does after.
    if (nearOnly) {
      stops.push(
        watch(aheadWatching(), target, (on) => {
          setNear(on);
          if (on && isTurnOpen()) see();
        }),
      );
    }
    return () => stops.forEach((stop) => stop());
  }, [seen, free, element, nearOnly]);
  return now ? "now" : "later";
}

/** For tests: the shared observers made again with the next element. */
export function resetWatching(): void {
  onScreen?.observer.disconnect();
  ahead?.observer.disconnect();
  onScreen = null;
  ahead = null;
}

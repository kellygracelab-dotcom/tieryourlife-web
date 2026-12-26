import type { DataRouter } from "react-router";

/*
 * What Back closes before it leaves the page: windows, menus, sheets, a game.
 *
 * Behind a page reached from the site stands another page of the site's, and
 * the router stops Back itself (ui/useBackCloses). Who came by a link has none:
 * there the browser's Back leaves the site without asking. So on the first page
 * of a visit everything open has a step of its own in the history: Back takes
 * the top one and closes what it stood for, on the same page. Closed another
 * way it takes its step back, so Back afterwards goes where it went before.
 *
 * The router never learns of the steps: such an entry has the page's own
 * address, key and place, and its popstate stops here.
 */

interface Layer {
  close: () => void;
}

/** Everything open over the page, the top one last. */
const layers: Layer[] = [];
/** A page's own word that something is open, for when no layer has said so. */
let ofPage: Layer | null = null;

export const topLayer = (): (() => void) | undefined => layers.at(-1)?.close;

const open = (): readonly Layer[] => (layers.length > 0 ? layers : ofPage === null ? [] : [ofPage]);

/** A window, a menu, a sheet or a game stands over the page. */
export const somethingOpen = (): boolean => open().length > 0;

const read = (state: unknown, name: string): unknown =>
  (state as Record<string, unknown> | null)?.[name];
const depthOf = (state: unknown): number => {
  const depth = read(state, "backStep");
  return typeof depth === "number" ? depth : 0;
};

/** The history says who it belongs to only once the site has it (installBackSteps). */
let installed = false;
/** Our own way back is under way; its popstate is nobody's Back. */
let returning = false;
/** The page is on its way out (a reload, another site): a step back now would call that off. */
let unloading = false;
const onUnload = (): void => {
  unloading = true;
};
/** The router is about to go somewhere: no steps until it has. */
let leaving = 0;
let planned: { timer: ReturnType<typeof setTimeout>; soon: boolean } | null = null;
/** The entry the router shows: Back to the first page from another one is the router's. */
let shownKey = "default";
/** Who waits for the steps to be gone. */
let waiting: (() => void)[] = [];

/** How long the browser is given to go back; it takes a few milliseconds. */
const GO_BACK_MS = 500;

/**
 * How long a closed thing's step stays. What closes a window often leads
 * somewhere too, and a step back begun in the same moment calls that off.
 */
const STEP_STAYS_MS = 300;

function settleNow(): void {
  if (planned !== null) clearTimeout(planned.timer);
  planned = null;
  if (!installed || returning || unloading) return;
  const state: unknown = window.history.state;
  const depth = depthOf(state);
  // Only the first page of the visit needs them; the router's blocker has the rest.
  const wanted = leaving > 0 || read(state, "idx") !== 0 ? 0 : open().length;
  if (depth > wanted) {
    returning = true;
    window.history.go(wanted - depth);
    return;
  }
  for (let next = depth + 1; next <= wanted; next++) {
    window.history.pushState({ ...(state as object), backStep: next }, "");
  }
  // Listened for only while there are steps: Firefox keeps no page that listens for its end.
  if (wanted > 0) window.addEventListener("beforeunload", onUnload);
  else window.removeEventListener("beforeunload", onUnload);
  if (leaving > 0) {
    const gone = waiting;
    waiting = [];
    gone.forEach((go) => go());
  }
}

/** Once all that happens now has: a menu closing for the window it opens moves nothing. */
function settle(soon: boolean): void {
  if (!installed || (planned !== null && (planned.soon || !soon))) return;
  if (planned !== null) clearTimeout(planned.timer);
  planned = { timer: setTimeout(settleNow, soon ? 0 : STEP_STAYS_MS), soon };
}

function onPop(event: PopStateEvent): void {
  const depth = depthOf(event.state);
  if (returning) {
    returning = false;
    event.stopImmediatePropagation();
    settleNow();
    return;
  }
  const things = open();
  // Back in the moment after a window closed: it took a step nobody stands on, and goes on.
  const late = depth === 0 && things.length === 0 && planned !== null && !planned.soon;
  const stepped = read(event.state, "idx") === 0 && (depth > 0 || things.length > 0 || late);
  // The router calls an entry it gave no key "default".
  if (!stepped || shownKey !== (read(event.state, "key") ?? "default")) return;
  event.stopImmediatePropagation();
  if (late) {
    window.history.back();
    return;
  }
  // The top ones first. One that will not close now, busy with its work, gets its step again.
  [...things.slice(depth)].reverse().forEach((thing) => thing.close());
  settle(true);
}

/**
 * Before the router is made, so that its own popstate comes second. A page
 * reloaded with something open stands on a step with nothing on it: taken back
 * once the page has loaded, since Safari may take a way back for a stop to the load.
 */
export function installBackSteps(): void {
  if (installed) return;
  installed = true;
  window.addEventListener("popstate", onPop, { capture: true });
  if (document.readyState === "complete") settleNow();
  else window.addEventListener("load", () => settle(false), { once: true });
}

/**
 * The router's moves wait until the steps are gone: a page opened from a menu
 * or a window would otherwise stand after a step, and Back from it would stop
 * on the step first.
 */
export function withBackSteps(router: DataRouter): DataRouter {
  const track = () => {
    shownKey = router.state.location.key;
  };
  track();
  router.subscribe(track);
  const navigate = router.navigate.bind(router) as (...to: unknown[]) => Promise<void>;
  router.navigate = (async (...to: unknown[]) => {
    if (depthOf(window.history.state) === 0 && !returning) return navigate(...to);
    leaving++;
    try {
      await new Promise<void>((gone) => {
        waiting.push(gone);
        setTimeout(gone, GO_BACK_MS);
        settleNow();
      });
      await navigate(...to);
    } finally {
      leaving--;
      // Still on this page, with something still open: it has its step again.
      settle(true);
    }
  }) as DataRouter["navigate"];
  return router;
}

/** Says something is open over the page; the answer says it has closed. */
export function addLayer(close: () => void): () => void {
  const layer = { close };
  layers.push(layer);
  // Something opens, so the page has stayed after all.
  unloading = false;
  settle(true);
  return () => {
    const at = layers.indexOf(layer);
    if (at !== -1) layers.splice(at, 1);
    settle(false);
  };
}

/** The same said by a page about itself (a game, a sheet), counted while no layer is open. */
export function setPageLayer(close: () => void): () => void {
  const layer = { close };
  ofPage = layer;
  settle(true);
  return () => {
    if (ofPage === layer) ofPage = null;
    settle(false);
  };
}

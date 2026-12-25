/*
 * Back closes what lies over the page also for one who came by a link. With
 * no earlier page of the site's own behind it the browser's Back leaves the
 * site without asking (the router's blocker, ui/useBackCloses, is not heard),
 * so what is opened puts a step of its own into the history: Back takes the
 * step and closes it, on the same page. Closed another way it takes its step
 * back itself, so Back afterwards goes where it went before.
 *
 * The router never learns of these steps: the entry has the page's own
 * address, key and place, and its popstate stops here.
 */

interface Step {
  close: () => void;
}

/** What is open and has a step, the top one last. */
const steps: Step[] = [];
/** Our own way back is under way; its popstate is nobody's Back. */
let returning = false;
let planned = false;

const depthOf = (state: unknown): number => {
  const depth = (state as { backStep?: unknown } | null)?.backStep;
  return typeof depth === "number" ? depth : 0;
};
const keyOf = (state: unknown): unknown => (state as { key?: unknown } | null)?.key;

/** The page the steps stand on: another one is the router's to go to. */
let page: unknown = null;

/** The history is given as many steps as there are things open, once all that happens now has. */
function settle(): void {
  if (planned) return;
  planned = true;
  queueMicrotask(() => {
    planned = false;
    if (returning) return;
    const state: unknown = window.history.state;
    const depth = depthOf(state);
    if (depth > steps.length) {
      returning = true;
      window.history.go(steps.length - depth);
      return;
    }
    if (depth === 0) page = keyOf(state);
    for (let next = depth + 1; next <= steps.length; next++) {
      window.history.pushState({ ...(state as object | null), backStep: next }, "");
    }
  });
}

function onPop(event: PopStateEvent): void {
  const depth = depthOf(event.state);
  if (returning) {
    returning = false;
    if (keyOf(event.state) === page) {
      event.stopImmediatePropagation();
      settle();
      return;
    }
  }
  if (steps.length === 0 && depth === 0) return;
  // Gone further than the page itself, from the history's menu: the router's to answer.
  if (steps.length > 0 && keyOf(event.state) !== page) {
    steps.length = 0;
    return;
  }
  event.stopImmediatePropagation();
  // Back: what stood on the steps taken closes, the top one first.
  while (steps.length > depth) steps.pop()!.close();
  // Forward again, to a step whose picture is closed: there is nothing there.
  settle();
}

/** Before the router is made, so that its own popstate comes second. */
export function installBackSteps(): void {
  window.addEventListener("popstate", onPop, { capture: true });
}

/** Puts a step into the history for what has just opened; the answer takes it back. */
export function addBackStep(close: () => void): () => void {
  const step = { close };
  steps.push(step);
  settle();
  return () => {
    const at = steps.indexOf(step);
    if (at === -1) return;
    steps.splice(at, 1);
    settle();
  };
}

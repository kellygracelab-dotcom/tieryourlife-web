import { errorOf } from "../api/errors";
import { homeFirst } from "./homeFirst";
import { sitePath } from "./homePath";
import { reloadPage } from "./linkLanguage";
import { working } from "./work";

/*
 * A browser App Check turned away reads nothing from the proxy for as long as
 * the page stays open, yet the site's server puts a list, a ranking, a
 * section, a topic and Community's first screen into the page itself, for
 * everybody. So such a page opened inside the site and refused its data is
 * loaded at its own address instead, once; before that, every press on the
 * front page ended in "Couldn't check this browser", and so did Back
 * (27.12.2026). Nothing is asked of the proxy differently, and a page loaded
 * so and refused all the same says what it always said.
 */

/** The addresses the server answers with what they show. */
const SERVED = /^\/(?:(?:l|r)\/[^/]+|s\/[^/]+(?:\/t\/[^/]+)?)?\/?$/;

/** How long a page that is about to be replaced waits before it says the refusal after all. */
const LEAVE_MS = 10_000;

let moved = false;
let leaving = false;

/** The tab went on from the page it was loaded with: the next ones are drawn by the app alone. */
export function leftServedPage(): void {
  moved = true;
}

export interface ServedDeps {
  path: () => string;
  reload: () => void;
}

const site: ServedDeps = {
  path: () => sitePath(window.location.pathname),
  reload: reloadPage,
};

/** Whether this address, loaded whole, would bring what the page was just refused. */
function bringsMore(path: string): boolean {
  // Loaded whole already: again it would bring the same, round and round.
  if (!moved || !SERVED.test(path)) return false;
  // Community is still drawn from its first screen, kept from a moment ago.
  if (path === "/" && homeFirst() !== null) return false;
  // Something is on its way out, a picture or a publication: not cut short.
  return !working();
}

/** What a page shows, read; refused for want of the browser's check, the page is loaded from the server. */
export async function orServed<T>(read: Promise<T>, deps: ServedDeps = site): Promise<T> {
  try {
    return await read;
  } catch (reason: unknown) {
    if (errorOf(reason).kind !== "appUnverified") throw reason;
    if (!leaving) {
      if (!bringsMore(deps.path())) throw reason;
      leaving = true;
      deps.reload();
    }
    // The page stays as it is, waiting, until the one from the server replaces it.
    await new Promise((later) => setTimeout(later, LEAVE_MS));
    leaving = false;
    throw reason;
  }
}

export function resetServedPageForTests(): void {
  moved = false;
  leaving = false;
}

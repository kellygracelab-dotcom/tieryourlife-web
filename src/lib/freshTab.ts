import type { DataRouter } from "react-router";
import { somethingOpen } from "./backSteps";
import { CHUNK_RELEASE_KEY, entryOf, inTheMiddle, liveEntry } from "./freshChunk";
import { inTabLanguage, reloadPage } from "./linkLanguage";
import { sessionStorageStore, storageRefused, type KeyValueStore } from "./storage";
import { working } from "./work";

/*
 * A tab left open goes on running the release it was opened with, and only a
 * missing piece of it (freshChunk.ts) told it that another was out: a ranking
 * was sent hours after a fix by the code the fix replaced (26.12.2026). So a
 * tab looked at again asks the site now and then which release it serves. When
 * that is another one, the next move to another page loads that page whole,
 * and a person who stays is told, with a button. Nothing is ever reloaded
 * under someone's hands without a press.
 *
 * web-release.json is a few bytes, asked each time. A page does not know the
 * commit it was built from, so a commit not seen before is followed by one
 * look at the script the front page names: a release that changed nothing in
 * the site is no news.
 */

/** Asked at most this often, and not before a tab is this old. */
export const ASK_EVERY_MS = 5 * 60_000;
/** How soon a word that would have been in the way is tried again. */
export const SAY_AGAIN_MS = 10_000;

export interface FreshTabDeps {
  /** Says that a newer release is ready, with a way to load it. */
  say: (reload: () => void) => void;
  /** Something said that goes on to the next page, an Undo in it perhaps. */
  saying?: () => boolean;
  /** The commit the site serves now; null when that cannot be told. */
  liveCommit?: () => Promise<string | null>;
  store?: KeyValueStore;
  ownRelease?: () => string | null;
  liveRelease?: () => Promise<string | null>;
  load?: (to: string | null) => void;
  now?: () => number;
}

const loadTab = (to: string | null) => {
  if (to === null) reloadPage();
  else window.location.assign(inTabLanguage(to));
};

async function servedCommit(): Promise<string | null> {
  try {
    const response = await fetch("/web-release.json", { cache: "no-store" });
    const { sha } = (await response.json()) as { sha?: unknown };
    return response.ok && typeof sha === "string" ? sha : null;
  } catch {
    return null;
  }
}

/** A path of the site's own, from what a move was given; null for one that is not a plain new page. */
function pageOf(to: unknown, here: string): string | null {
  const {
    pathname,
    search = "",
    hash = "",
  } = typeof to === "string"
    ? to.startsWith("/")
      ? new URL(to, window.location.origin)
      : { pathname: undefined }
    : ((to ?? {}) as { pathname?: string; search?: string; hash?: string });
  return pathname === undefined || !pathname.startsWith("/") || pathname === here
    ? null
    : `${pathname}${search}${hash}`;
}

export function withFreshPages(
  router: DataRouter,
  {
    say,
    saying = () => false,
    liveCommit = servedCommit,
    store = sessionStorageStore,
    ownRelease = () => entryOf(),
    liveRelease = liveEntry,
    load = loadTab,
    now = Date.now,
  }: FreshTabDeps,
): DataRouter {
  let asked = now();
  let asking = false;
  /** The newer release this tab may load; null while there is none. */
  let newer: string | null = null;
  let again: ReturnType<typeof setTimeout> | undefined;
  let pressed = false;
  /** The commit last seen to serve the script this tab runs. */
  let same: string | null = null;
  /** Fields typed in, wherever the focus is now. */
  const fields = new Set<HTMLInputElement | HTMLTextAreaElement>();
  const typed = (): boolean => {
    for (const field of fields) if (!field.isConnected) fields.delete(field);
    return [...fields].some((field) => field.value.trim() !== "");
  };
  /** What a load would throw away: work on its way, a window, a game, words, a list only this visit holds. */
  const busy = (): boolean =>
    working() || somethingOpen() || inTheMiddle() || typed() || saying() || storageRefused();

  /**
   * Loads the page from the site, once for a release: a page the caches still
   * give in the old one would otherwise be loaded again at every move. A store
   * that will not keep that is a tab that stays as it is.
   */
  const change = (to: string | null): boolean => {
    if (newer === null) return false;
    if (store.write(CHUNK_RELEASE_KEY, newer) === false) return false;
    newer = null;
    clearTimeout(again);
    load(to);
    return true;
  };

  const tell = () => {
    clearTimeout(again);
    if (newer === null) return;
    const inTheWay =
      pressed ||
      document.visibilityState === "hidden" ||
      busy() ||
      // One word at a time: an Undo is not talked over.
      document.querySelector(".snackbar") !== null;
    if (inTheWay) again = setTimeout(tell, SAY_AGAIN_MS);
    else
      say(() => {
        if (!change(null)) load(null);
      });
  };

  const ask = async () => {
    if (asking || newer !== null || now() - asked < ASK_EVERY_MS) return;
    if (document.visibilityState === "hidden" || !navigator.onLine) return;
    const own = ownRelease();
    if (own === null) return;
    asked = now();
    asking = true;
    const commit = await liveCommit();
    const live = commit === null || commit === same ? null : await liveRelease();
    asking = false;
    if (live === own) same = commit;
    if (live === null || live === own) return;
    if (store.read(CHUNK_RELEASE_KEY) === live) return;
    newer = live;
    tell();
  };

  document.addEventListener("visibilitychange", () => void ask());
  // A tab never hidden is asked about as it is used.
  document.addEventListener(
    "pointerdown",
    () => {
      pressed = true;
      void ask();
    },
    { capture: true },
  );
  document.addEventListener(
    "input",
    ({ target }) => {
      if (
        target instanceof HTMLTextAreaElement ||
        (target instanceof HTMLInputElement &&
          !["checkbox", "radio", "range"].includes(target.type))
      )
        fields.add(target);
    },
    { capture: true },
  );
  for (const over of ["pointerup", "pointercancel", "dragend"])
    document.addEventListener(over, () => (pressed = false), { capture: true });

  const navigate = router.navigate.bind(router) as (
    to: unknown,
    opts?: { replace?: boolean; state?: unknown },
  ) => Promise<void>;
  router.navigate = (async (to: unknown, opts?: { replace?: boolean; state?: unknown }) => {
    // What the page is handed with the move does not come through a load, and a
    // replaced address is the page's own doing.
    const plain = opts?.replace !== true && (opts?.state ?? null) === null;
    const page = plain ? pageOf(to, router.state.location.pathname) : null;
    if (page !== null && !busy() && navigator.onLine && change(page)) return;
    await navigate(to, opts);
  }) as DataRouter["navigate"];
  return router;
}

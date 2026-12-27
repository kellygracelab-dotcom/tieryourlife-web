import { createBrowserRouter } from "react-router";
import { withPageTransitions } from "./app/pageTransitions";
import { installBackSteps, withBackSteps } from "./lib/backSteps";
import { installShownAddress } from "./lib/shownAddress";
import { routes } from "./app/routes";
import { SiteRouter } from "./app/SiteRouter";
import { SessionProvider } from "./app/SessionProvider";
import { ColourSync } from "./features/account/ColourSync";
import { BoardSyncProvider } from "./features/boards/BoardSyncProvider";
import { StartedSync } from "./features/started/StartedSyncRunner";
import { announceWith, reloadInto } from "./lib/freshChunk";
import { withFreshPages } from "./lib/freshTab";
import { spendPreload } from "./lib/preload";
import { leftServedPage } from "./lib/servedPage";
import { strings } from "./strings";
import { NameTip } from "./ui/NameTip";
import { Tips } from "./ui/Tips";
import { sayOnTheSite, siteNotice } from "./ui/siteNotice";
import type { SnackbarNotice } from "./ui/Snackbar";

installShownAddress();
installBackSteps();
let updated: SnackbarNotice | null = null;
const sayUpdated = (reload: () => void) => {
  updated = {
    text: strings.boot.updated,
    action: { text: strings.boot.reload, onClick: reload },
    long: true,
  };
  sayOnTheSite(updated);
};
/** Another word than this one goes on to the next page. */
const saying = () => siteNotice() !== null && siteNotice() !== updated;
const router = withBackSteps(
  withFreshPages(withPageTransitions(createBrowserRouter(routes)), { say: sayUpdated, saying }),
);

// A page's chunk a deploy took away reloads the tab into that page, the one
// that was asked for, rather than the one being left.
reloadInto(() => {
  const to = router.state.navigation.location;
  return to === undefined ? null : `${to.pathname}${to.search}${to.hash}`;
});
// A newer release found while someone is in the middle of something: the page
// stays, and the shell says a new version of the site is ready, with Reload.
announceWith(() => sayUpdated(() => window.location.reload()));

// The page's own copy of its list is good for that page only: once the tab
// has been anywhere else, coming back asks the proxy how the list is now.
const servedAt = router.state.location.pathname;
const stopWatching = router.subscribe((state) => {
  if (state.location.pathname !== servedAt) {
    spendPreload();
    leftServedPage();
    stopWatching();
  }
});

/** A board of one's own, at its address, and /about, which comes with its words in the page. */
const WAITED_FOR = /^\/(?:b\/[^/]+|about)\/?$/;

/**
 * Settles once a board opened at its address has its page's chunk, or after a
 * moment at most. Mounting then draws the board itself as the first frame: a
 * reload of a board goes from the board the browser still shows to the board,
 * never through the stand-in that waits for the chunk. Only a slow network
 * sees the header and the stand-in first. /about waits so too: its words stand
 * in the page, and the stand-in would take them away for a moment. Other pages
 * keep the header at once
 * and the stand-in: some of them still settle once the account is known, and
 * the stand-in is what keeps that from showing as a jump.
 */
export function opened(within = 1500): Promise<void> {
  if (router.state.initialized || !WAITED_FOR.test(router.state.location.pathname)) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      stop();
      resolve();
    };
    const timer = setTimeout(done, within);
    const stop = router.subscribe((state) => {
      if (state.initialized) done();
    });
  });
}

export function App() {
  return (
    <SessionProvider>
      {/* The boards follow the account from here, whatever page is open. */}
      <BoardSyncProvider>
        <SiteRouter router={router} />
        <NameTip />
        {/* A newcomer's tips, each by what it explains, on whatever page offers one. */}
        <Tips />
        {/* Continue follows the account too: the lists begun on the phone show here. */}
        <StartedSync />
        {/* The colour the site is drawn in follows the account too. */}
        <ColourSync />
      </BoardSyncProvider>
    </SessionProvider>
  );
}

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { boot, drawFailure, withoutFreshMark } from "./boot";
import { SIGN_IN_TAB_PATH } from "./lib/redirectPage";
import { recover } from "./lib/freshChunk";
import { markSamsung } from "./lib/samsung";
import { askHomeFirst } from "./lib/homeFirst";
import { watchLeavingAlways } from "./lib/leaving";
import { reloadAfresh } from "./lib/reloadAfresh";
import { installSidewaysWheel } from "./lib/sidewaysWheel";
import { installTranslatorGuard } from "./lib/translator";
import {
  applyLocale,
  choiceInAddress,
  LOCALE_PARAM,
  pickLocale,
  readLocale,
  unspokenLanguage,
} from "./lib/locale";
import { readHomePaint } from "./lib/homePaint";
import { localeOfAddress, sitePath } from "./lib/homePath";
import { openedIn } from "./lib/linkLanguage";
import { localStorageStore, sessionStorageStore } from "./lib/storage";
import { readerSpeaks } from "./lib/translated";
import { availableLocales, currentLocale, loadStrings, strings } from "./strings";
// Roboto from the site itself, every script it has, each fetched only when a page needs it.
import "@fontsource/roboto/400.css";
import "@fontsource/roboto/500.css";
import "./index.css";
// The error page's look, here for the screen boot.ts draws when the app itself did not come.
import "./app/RouteError.css";
import "./sharedStyles";

markSamsung(document.documentElement, navigator.userAgent);
// Before React draws anything a translator could take out of its hands.
installTranslatorGuard();

// Community's first screen, before the language and the app: Hosting asked
// for it with the page, and this takes it over (src/lib/homeFirst.ts).
if (sitePath(window.location.pathname) === "/") void askHomeFirst();

// App Check's first token and the account, before the language: lib/firebase
// says no words, and the backend's first answer waits on both, reCAPTCHA's
// check first. Started here they run while the dictionary and the app come,
// about a quarter of a second sooner on a laptop and more on a phone.
const firebase = import("./lib/firebase").then((module) => {
  if (window.location.pathname !== SIGN_IN_TAB_PATH) {
    module.warmAppCheck();
    module.getFirebaseAuth();
  }
  return module;
});
// A failed fetch of the chunk is met where boot() waits on it, as before.
firebase.catch(() => undefined);

const root = document.getElementById("root");
if (root === null) throw new Error("index.html has no #root");
const reload = () => void reloadAfresh();
// The page came after index.html's reload past the caches: the address goes back as it was.
const unmarked = withoutFreshMark(window.location.href);
if (unmarked !== null) window.history.replaceState(window.history.state, "", unmarked);
// A file a page's piece leans on, gone with a deploy: the same question to the
// site, asked once with the piece's own. The import goes on meanwhile: a module
// that is gone too fails there, and is answered by what is found here. Not
// before the site has started: boot() answers for its own files, and the two
// of them reloaded the page twice for one failure.
const answerForPieces = () => {
  watchLeavingAlways();
  window.addEventListener("vite:preloadError", (event) => {
    event.preventDefault();
    void recover();
  });
};

void boot({
  // The language first, the app after it. Several modules copy their texts when
  // they are imported (the names of the tiers a new list starts with, of the
  // reasons in a report), so the dictionary has to be in place before any of
  // them loads. Changing the language reloads the page for the same reason.
  load: async () => {
    // A language the address asks for wins for this page, as the server's
    // words and preview for the same address follow it (audit WB29): a link's
    // ?hl= stays, it is the link; a choice this device could not keep
    // (LanguageCard, ?lang=) leaves the address, which may be shared.
    const asked = openedIn(localeOfAddress(window.location));
    if (choiceInAddress(window.location.search) !== null) {
      const address = new URL(window.location.href);
      address.searchParams.delete(LOCALE_PARAM);
      window.history.replaceState(window.history.state, "", address);
    }
    const chosen = asked ?? readLocale(localStorageStore);
    readerSpeaks(unspokenLanguage(chosen, navigator.languages));
    // The browser's languages lend dates and numbers their region (audit WB25).
    await loadStrings(
      pickLocale(chosen, navigator.languages, availableLocales()),
      navigator.languages,
    );
    // What actually loaded: a dictionary that would not come leaves the page in English.
    applyLocale(currentLocale());
    readHomePaint(currentLocale());
    if (window.location.pathname === SIGN_IN_TAB_PATH) {
      const { openSignInPage } = await import("./app/signInPage");
      return { mount: () => void openSignInPage(root) };
    }
    // Usage statistics (Settings → Send usage statistics) start before the
    // app writes anything of its own: a browser that already held the site's
    // things came before them, and is no newcomer.
    const [{ countWith, defaultUsageDeps, startUsage }, { api }, { getFirebaseAuth }] =
      await Promise.all([import("./lib/usage"), import("./lib/api"), firebase]);
    countWith(
      startUsage(
        defaultUsageDeps(api, () => getFirebaseAuth().currentUser !== null),
        window,
      ),
    );
    const { App, opened } = await import("./App.tsx");
    await opened();
    installSidewaysWheel();
    return {
      mount: () =>
        createRoot(root).render(
          <StrictMode>
            <App />
          </StrictMode>,
        ),
    };
  },
  reload,
  // For as long as the tab lives: a reload must remember that it was one.
  store: sessionStorageStore,
  // In the person's language if the dictionary got here, in English if it did not.
  showFailure: () => drawFailure(root, strings.boot, reload),
}).then((outcome) => {
  if (outcome === "started") answerForPieces();
});

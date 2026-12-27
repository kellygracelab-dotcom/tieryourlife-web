/*
 * The strip that offers the Android app stands over the site's bar on an
 * Android phone (src/features/android/AppStrip.tsx). A list's page is drawn
 * before the app comes (functions/src/firstPaint.ts), so its room is said here,
 * ahead of that first paint, and android.css keeps it: nothing moves down when
 * the strip is drawn. The same rules as appStripOn() there, which the test
 * beside it holds this file to. A file, not a script in index.html: the pages'
 * policy names each of those by its hash, on the Web function too.
 *
 * The plain home page's first paint is one file for everybody, its words in
 * English (config/search-pages.ts): where the site will open in another
 * language they only keep their room (index.css), so nobody reads one and then
 * another. /uk is a file in its own language, and the site opens in that one.
 * Somebody signed in has Explore and Following over the sections, and the
 * sections they follow first: only the first line stands for them.
 *
 * /about offers the app on Google Play to everybody but an iPhone or an iPad.
 */
(function () {
  var HOME = /^\/(?:(?:uk|ru|es|pt-BR|de|fr|pl|tr|ja|ar)\/?)?$/;
  (function () {
    try {
      if (!/Android/.test(navigator.userAgent)) return;
      if (!HOME.test(location.pathname) && !/^\/[lr]\/[^/]+/.test(location.pathname)) return;
      if (Number(localStorage.getItem("tyl.appCard.hiddenUntil")) > Date.now()) return;
    } catch {
      // Storage that will not answer kept no "closed": the strip is shown.
    }
    document.documentElement.setAttribute("data-app-strip", "");
  })();
  (function () {
    if (!HOME.test(location.pathname)) return;
    try {
      if (localStorage.getItem("tyl:signedIn") !== null) {
        document.documentElement.setAttribute("data-signed-in", "");
      }
    } catch {
      // Storage that will not answer kept nobody.
    }
  })();
  (function () {
    var nav = navigator;
    if (
      location.pathname === "/about" &&
      (/iPhone|iPad|iPod/.test(nav.userAgent) ||
        (/Macintosh/.test(nav.userAgent) && nav.maxTouchPoints > 1))
    ) {
      document.documentElement.setAttribute("data-apple", "");
    }
  })();
  (function () {
    if (location.pathname !== "/") return;
    var kept = null;
    try {
      kept = localStorage.getItem("tyl:locale");
    } catch {
      // Storage that will not answer kept no language.
    }
    // A link's language, kept by the tab through a reload (src/lib/linkLanguage.ts).
    try {
      var entry = performance.getEntriesByType("navigation")[0];
      if (entry && (entry.type === "reload" || entry.type === "back_forward")) {
        kept = sessionStorage.getItem("tyl:tab-language") || kept;
      }
    } catch {
      // The same.
    }
    var asked = new URLSearchParams(location.search);
    var language = asked.get("hl") || asked.get("lang") || kept || navigator.language || "en";
    if (!/^en\b/i.test(language)) {
      document.documentElement.setAttribute("data-other-language", "");
    }
  })();
})();

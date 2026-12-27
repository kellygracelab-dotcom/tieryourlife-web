/*
 * The strip that offers the Android app stands over the site's bar on an
 * Android phone (src/features/android/AppStrip.tsx). A list's page is drawn
 * before the app comes (functions/src/firstPaint.ts), so its room is said here,
 * ahead of that first paint, and android.css keeps it: nothing moves down when
 * the strip is drawn. The same rules as appStripOn() there, which the test
 * beside it holds this file to. A file, not a script in index.html: the pages'
 * policy names each of those by its hash, on the Web function too.
 *
 * The home page's first paint is one file for everybody, its line in English
 * (config/search-pages.ts): where the site will open in another language that
 * line only keeps its room (index.css), so nobody reads one and then another.
 */
(function () {
  try {
    if (!/Android/.test(navigator.userAgent)) return;
    if (!/^\/$|^\/[lr]\/[^/]+/.test(location.pathname)) return;
    if (Number(localStorage.getItem("tyl.appCard.hiddenUntil")) > Date.now()) return;
  } catch {
    // Storage that will not answer kept no "closed": the strip is shown.
  }
  document.documentElement.setAttribute("data-app-strip", "");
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

/*
 * The strip that offers the Android app stands over the site's bar on an
 * Android phone (src/features/android/AppStrip.tsx). A list's page is drawn
 * before the app comes (functions/src/firstPaint.ts), so its room is said here,
 * ahead of that first paint, and android.css keeps it: nothing moves down when
 * the strip is drawn. The same rules as appStripOn() there, which the test
 * beside it holds this file to. A file, not a script in index.html: the pages'
 * policy names each of those by its hash, on the Web function too.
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

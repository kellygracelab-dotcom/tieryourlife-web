/**
 * The way to the Android app, by one switch, as Claude Design drew it on 27.10.2026.
 * Google Play has the app open to everyone, so each place links to it. With
 * "testing" none does, and a place says "coming soon" or stays away: for a day
 * when the app's page is closed, as it was before the launch.
 */
export type AppStatus = "testing" | "live";
export const APP_STATUS: AppStatus = "live";

export const appIsLive = (status: AppStatus = APP_STATUS): boolean => status === "live";

/** Where a link to the app stands, so Play Console can tell which place brings installs. */
export type PlaySlot = "header" | "strip" | "footer" | "about" | "menu" | "settings";

/** The developer's public address, as the privacy policy gives it: where Send feedback writes. */
export const FEEDBACK_EMAIL = "kellygracelab@gmail.com";

/** The site's one public address (Danylo, 20.11.2026): links people send go here. */
export const SITE_ORIGIN = "https://tieryourlife.com";

/**
 * Where a shared link points (QA 19.11): the public address on it, on www and
 * on any of Firebase's hosts (tieryourlife.web.app, a preview channel), and
 * the page's own elsewhere, so a local copy shares links to itself.
 */
export function siteOrigin(at: Pick<Location, "hostname" | "origin"> = window.location): string {
  const { hostname } = at;
  return hostname === "tieryourlife.com" ||
    hostname === "www.tieryourlife.com" ||
    hostname.endsWith(".web.app") ||
    hostname.endsWith(".firebaseapp.com")
    ? SITE_ORIGIN
    : at.origin;
}

/** The address without its scheme, as a ranking's code is read out: "tieryourlife.com". */
export const siteHost = (at?: Pick<Location, "hostname" | "origin">): string =>
  new URL(siteOrigin(at)).host;

const PACKAGE = "com.artiuillab.tieryourlife";

export const playUrl = (slot: PlaySlot): string =>
  `https://play.google.com/store/apps/details?id=${PACKAGE}` +
  `&referrer=utm_source%3Dweb%26utm_medium%3D${slot}`;

/** An Android phone or tablet, in any browser there, another app's own included. */
export const onAndroid = (nav: Pick<Navigator, "userAgent"> = navigator): boolean =>
  /Android/.test(nav.userAgent);

/** An iPhone or an iPad, which has no app to get; an iPad asks for the desktop site as a Mac with a touch screen. */
export function onApple(nav: Pick<Navigator, "userAgent" | "maxTouchPoints"> = navigator): boolean {
  return (
    /iPhone|iPad|iPod/.test(nav.userAgent) ||
    (/Macintosh/.test(nav.userAgent) && nav.maxTouchPoints > 1)
  );
}

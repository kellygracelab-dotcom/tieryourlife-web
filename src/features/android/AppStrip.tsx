import { useRef, useState } from "react";
import { appIsLive, onAndroid, playUrl } from "../../lib/links";
import { localStorageStore, type KeyValueStore } from "../../lib/storage";
import { strings } from "../../strings";
import { focusAfter } from "../../ui/focus";
import { Icon } from "../../ui/Icon";
import "./android.css";

/** The key of the card this strip took the place of: who closed the one is not shown the other. */
export const HIDDEN_UNTIL_KEY = "tyl.appCard.hiddenUntil";
export const HIDE_FOR_MS = 90 * 24 * 60 * 60 * 1000;

/** The pages people land on: Community, a published list, somebody's ranking of one. */
const STRIP_PAGES = /^\/$|^\/[lr]\/[^/]+/;

/**
 * Whether a phone's page has the strip: an Android browser, a page people land
 * on, not closed within 90 days. public/app-strip.js says the same before the
 * first paint, so what is drawn before the app leaves the strip its room.
 */
export function appStripOn(
  pathname: string,
  store: Pick<KeyValueStore, "read"> = localStorageStore,
  now: number = Date.now(),
  android: boolean = onAndroid(),
): boolean {
  return (
    appIsLive() &&
    android &&
    STRIP_PAGES.test(pathname) &&
    !(Number(store.read(HIDDEN_UNTIL_KEY)) > now)
  );
}

/**
 * The Android app offered over the site's bar on an Android phone (Designer,
 * 24.12.2026): one link to Google Play, its name the page's language's, and a
 * cross that puts it away for 90 days. It scrolls away with the page; the bar
 * under it sticks as before.
 */
export function AppStrip({
  pathname,
  store = localStorageStore,
}: {
  pathname: string;
  store?: KeyValueStore;
}) {
  const [closed, setClosed] = useState(false);
  const strip = useRef<HTMLElement>(null);
  if (closed || !appStripOn(pathname, store)) return null;

  const close = () => {
    store.write(HIDDEN_UNTIL_KEY, String(Date.now() + HIDE_FOR_MS));
    if (strip.current !== null) focusAfter(strip.current);
    setClosed(true);
  };

  return (
    <aside ref={strip} className="app-strip" aria-label={strings.android.title}>
      <a className="app-strip__link" href={playUrl("strip")} target="_blank" rel="noopener">
        <img className="app-strip__mark" src="/mark.png" alt="" width="28" height="28" />
        <span className="app-strip__text">{strings.android.title}</span>{" "}
        {/* The shop's name, the same in every language. */}
        <span className="app-strip__get" dir="ltr">
          Google Play
        </span>
      </a>
      <button
        type="button"
        className="app-strip__close"
        aria-label={strings.android.hide}
        onClick={close}
      >
        <Icon name="close" />
      </button>
    </aside>
  );
}

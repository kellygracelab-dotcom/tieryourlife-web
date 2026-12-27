import { describe, expect, it } from "vitest";
import html from "../../../index.html?raw";
import source from "../../../public/app-strip.js?raw";
import { sitePath } from "../../lib/homePath";
import { onApple } from "../../lib/links";
import { LOCALES } from "../../lib/locale";
import { SIGNED_IN_KEY } from "../../lib/signedInHint";
import { memoryStore } from "../../lib/storage";
import { appStripOn, HIDDEN_UNTIL_KEY } from "./AppStrip";

const PIXEL = "Mozilla/5.0 (Linux; Android 14; Pixel 7) Chrome/143.0.0.0 Mobile Safari/537.36";
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Version/18.0 Safari/604.1";
const COMPUTER = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/143.0.0.0 Safari/537.36";
const NOW = Date.UTC(2026, 11, 25);
const PAGES = [
  ...["/", "/l/a1", "/r/abc", "/l/", "/following", "/b", "/b/mine", "/s/films", "/about"],
  ...LOCALES.flatMap((locale) => [`/${locale}`, `/${locale}/`]),
];

/*
 * public/app-strip.js keeps the strip's room before the app comes. Were the two
 * to disagree, a list's page would jump by the strip's height as the app takes
 * over: the file is run here beside the app's own rule.
 */
describe("the script ahead of the first paint", () => {
  const marksOn = (
    agent: string,
    pathname: string,
    storage: { getItem(key: string): unknown },
    maxTouchPoints = 0,
  ) => {
    const marks: string[] = [];
    new Function("navigator", "location", "localStorage", "document", "Date", source)(
      { userAgent: agent, maxTouchPoints },
      { pathname },
      storage,
      { documentElement: { setAttribute: (name: string) => marks.push(name) } },
      { now: () => NOW },
    );
    return marks;
  };
  const saysOn = (agent: string, pathname: string, storage: { getItem(key: string): unknown }) =>
    marksOn(agent, pathname, storage).includes("data-app-strip");

  it("agrees with the app on every page, browser and time it was closed", () => {
    for (const agent of [PIXEL, IPHONE, COMPUTER]) {
      for (const pathname of PAGES) {
        for (const until of [null, "", "nonsense", String(NOW - 1), String(NOW), String(NOW + 1)]) {
          const store = memoryStore();
          if (until !== null) store.write(HIDDEN_UNTIL_KEY, until);
          expect(
            saysOn(agent, pathname, { getItem: (key) => store.read(key) }),
            `${agent} ${pathname} ${until}`,
          ).toBe(appStripOn(sitePath(pathname), store, NOW, agent === PIXEL));
        }
      }
    }
  });

  it("shows it where the storage throws, as the app does", () => {
    const blocked = {
      getItem: () => {
        throw new Error("blocked");
      },
    };
    expect(saysOn(PIXEL, "/", blocked)).toBe(true);
  });

  it("knows a home page somebody signed in here opens, in every language", () => {
    const store = memoryStore();
    const signedIn = (pathname: string) =>
      marksOn(PIXEL, pathname, { getItem: (key) => store.read(key) }).includes("data-signed-in");
    expect(PAGES.some(signedIn)).toBe(false);
    store.write(SIGNED_IN_KEY, "{}");
    for (const path of PAGES) expect(signedIn(path), path).toBe(sitePath(path) === "/");
  });

  it("offers no app to an iPhone or an iPad on /about, as the app does not", () => {
    const mac = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Version/18.0 Safari/605.1.15";
    const none = { getItem: () => null };
    for (const agent of [PIXEL, IPHONE, COMPUTER, mac]) {
      for (const touch of [0, 5]) {
        expect(marksOn(agent, "/about", none, touch).includes("data-apple")).toBe(
          onApple({ userAgent: agent, maxTouchPoints: touch }),
        );
      }
    }
    expect(marksOn(IPHONE, "/", none)).not.toContain("data-apple");
  });

  it("is asked in the page's head, before its body", () => {
    const at = html.indexOf('<script src="/app-strip.js"></script>');
    expect(at).toBeGreaterThan(0);
    expect(at).toBeLessThan(html.indexOf("</head>"));
  });
});

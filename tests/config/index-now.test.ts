import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { sitemapXml } from "../../functions/src/searchEngines";
// @ts-expect-error Release scripts are plain Node modules.
import { KEY, readSitemap, tellIndexNow, toSend } from "../../scripts/index-now.mjs";

const at = (hour: number) => Date.UTC(2026, 11, 26, hour);
const sitemap = (second = at(8)) =>
  sitemapXml([
    { path: "/", locales: ["en", "uk"], changedAt: second },
    { path: "/about", locales: ["en"] },
    { path: "/s/games", locales: ["en"], changedAt: second },
    { path: "/s/games/t/classic", locales: ["en"], changedAt: second },
    { path: "/l/house0001", locales: ["en"], changedAt: at(7) },
    { path: "/l/house0002", locales: ["en", "uk"], changedAt: second },
  ]);
const SENT = {
  house0001: "2026-12-26T07:00:00.000Z",
  house0002: "2026-12-26T08:00:00.000Z",
};

/** The site and IndexNow, which answers [status]; gives the bodies IndexNow was sent. */
function network(xml: string, status = 200, key: string = KEY) {
  const bodies: { host: string; key: string; urlList: string[] }[] = [];
  vi.stubGlobal("fetch", async (address: string, init?: RequestInit) => {
    const { host, pathname } = new URL(address);
    if (host === "api.indexnow.org") {
      bodies.push(JSON.parse(String(init?.body)) as (typeof bodies)[number]);
      return new Response(null, { status });
    }
    return new Response(pathname === "/sitemap.xml" ? xml : key);
  });
  return bodies;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("the site known to search engines, and IndexNow after a release", () => {
  it("has its key on the site, in a file of that name", () => {
    expect(KEY).toMatch(/^[a-f0-9]{32}$/);
    expect(readFileSync(`public/${KEY}.txt`, "utf8")).toBe(KEY);
  });

  it("keeps Google's file, without which Search Console no longer knows the site as ours", () => {
    const file = "google63c16d5f6bb3a9c2.html";
    expect(readFileSync(`public/${file}`, "utf8").trim()).toBe(`google-site-verification: ${file}`);
  });

  it("sends every address the first time, and keeps when each list changed", async () => {
    vi.spyOn(console, "log").mockReturnValue();
    const bodies = network(sitemap(), 202);
    expect(await tellIndexNow(() => undefined)).toEqual(SENT);
    expect(bodies).toHaveLength(1);
    expect(bodies[0]).toMatchObject({ host: "tieryourlife.com", key: KEY });
    expect(bodies[0]!.urlList).toEqual([
      "https://tieryourlife.com/",
      "https://tieryourlife.com/?hl=uk",
      "https://tieryourlife.com/about",
      "https://tieryourlife.com/s/games",
      "https://tieryourlife.com/s/games/t/classic",
      "https://tieryourlife.com/l/house0001",
      "https://tieryourlife.com/l/house0002",
      "https://tieryourlife.com/l/house0002?hl=uk",
    ]);
  });

  it("sends then only the lists that are new or changed, the same day too", () => {
    const now = readSitemap(sitemap(at(9)));
    const changed = [
      "https://tieryourlife.com/l/house0002",
      "https://tieryourlife.com/l/house0002?hl=uk",
    ];
    expect(toSend(now, SENT)).toEqual(changed);
    expect(toSend(now, { house0001: SENT.house0001 })).toEqual(changed);
  });

  it("asks IndexNow nothing when nothing changed", async () => {
    vi.spyOn(console, "log").mockReturnValue();
    const bodies = network(sitemap());
    expect(await tellIndexNow(() => SENT)).toEqual(SENT);
    expect(bodies).toEqual([]);
  });

  it("refuses a sitemap with a page of a person, of another site, or without the time", () => {
    for (const path of ["/u/someone", "/r/abc123", "/b/mine", "/settings", "/l/a/b"]) {
      expect(() => readSitemap(sitemapXml([{ path, locales: ["en"], changedAt: at(1) }]))).toThrow(
        "Not a page for search",
      );
    }
    const list = sitemapXml([{ path: "/l/house0001", locales: ["en"], changedAt: at(1) }]);
    expect(() => readSitemap(list.replace("tieryourlife.com", "example.com"))).toThrow(
      "Not a page for search",
    );
    expect(() => readSitemap(list.replace("T01:00:00.000Z", ""))).toThrow("No time of change");
    expect(() => readSitemap("<html></html>")).toThrow("empty");
  });

  it("keeps what was sent before, and fails no release, when IndexNow or the site does not answer", async () => {
    const said = vi.spyOn(console, "log").mockReturnValue();
    network(sitemap(at(9)), 429);
    expect(await tellIndexNow(() => SENT)).toEqual(SENT);
    const bodies = network(sitemap(at(9)), 200, "<!doctype html>");
    expect(await tellIndexNow(() => SENT)).toEqual(SENT);
    expect(bodies).toEqual([]);
    // Not known what was sent: nothing is, rather than all of it again.
    const gone = () => {
      throw Error("no GitHub");
    };
    expect(await tellIndexNow(gone)).toBeUndefined();
    expect(bodies).toEqual([]);
    expect(said).toHaveBeenCalledTimes(3);
  });
});

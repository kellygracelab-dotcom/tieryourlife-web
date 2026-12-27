import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import path from "node:path";
import { cache, readJson } from "./release-artifact.mjs";
import { gh, repo } from "./release-checks.mjs";
import { site } from "./release-scope.mjs";

/*
 * After a release, IndexNow (indexnow.org) is told which pages to read: Bing,
 * Yandex and the others that share it; Google takes no part. Once every
 * address of the sitemap, since the whole site opened to search at once
 * (25.12.2026), then only the house's lists that are new or changed: the
 * protocol asks not to send what has not changed. What was sent goes from
 * release to release in the receipt CI keeps.
 */

/** Not a secret: the protocol reads it from public/{key}.txt to know that the site is ours. */
export const KEY = "61d4c852c45c30b5f6170ae5f2443096";
const ENDPOINT = "https://api.indexnow.org/indexnow";
/** The protocol's own limit for one request. */
const AT_ONCE = 10_000;
/** So many releases back the last receipt is looked for. */
const RUNS_BACK = 20;

/** Home in each language, About, sections, topics and lists: a person's page or a ranking is none of these. */
const OPEN = /^\/(?:about|[a-z]{2}(?:-[A-Z]{2})?|l\/[\w-]+|s\/[\w-]+(?:\/t\/[\w-]+)?)?$/;

/** Every address of the sitemap [xml], and when each list on it last changed. */
export function readSitemap(xml) {
  const urls = [];
  const lists = {};
  for (const [, entry] of xml.matchAll(/<url>(.*?)<\/url>/gs)) {
    const url = /<loc>([^<]+)<\/loc>/.exec(entry)?.[1].replaceAll("&amp;", "&");
    const { origin, pathname } = new URL(url);
    if (origin !== site || !OPEN.test(pathname)) throw Error("Not a page for search: " + url);
    urls.push(url);
    if (!pathname.startsWith("/l/")) continue;
    // A day alone would hide a second change on it.
    const changed = /<lastmod>([^<]+T[^<]+)<\/lastmod>/.exec(entry)?.[1];
    if (changed === undefined) throw Error("No time of change: " + url);
    lists[pathname.slice(3)] = changed;
  }
  if (urls.length === 0) throw Error("The sitemap is empty.");
  return { urls, lists };
}

/** What to send, [sent] being the lists as they were last time, or undefined before the first. */
export function toSend({ urls, lists }, sent) {
  if (sent === undefined) return urls;
  return urls.filter((url) => {
    const { pathname } = new URL(url);
    const id = pathname.slice(3);
    return pathname.startsWith("/l/") && lists[id] !== sent[id];
  });
}

/** The lists as last sent, from the newest receipt that has them; undefined when none was sent yet. */
export function lastSent() {
  const { workflow_runs: runs } = gh(
    "api",
    `repos/${repo}/actions/workflows/ci.yml/runs?branch=main&event=push&per_page=${RUNS_BACK}`,
  );
  for (const run of runs) {
    const name = "web-verified-" + run.head_sha;
    const { artifacts } = gh("api", `repos/${repo}/actions/runs/${run.id}/artifacts?name=${name}`);
    if (!artifacts.some((one) => !one.expired)) continue;
    const dir = mkdtempSync(path.join(cache, "sent-"));
    execFileSync("gh", ["run", "download", String(run.id), "-R", repo, "-n", name, "-D", dir], {
      stdio: "pipe",
    });
    const { indexNow } = readJson(path.join(dir, "receipt.json"));
    if (indexNow !== undefined) return indexNow;
  }
  return undefined;
}

async function read(address) {
  // The edge keeps the sitemap an hour: a query of its own asks past it.
  const response = await fetch(`${site}${address}?release=${Date.now()}`, {
    redirect: "error",
    signal: AbortSignal.timeout(60_000),
  });
  if (!response.ok) throw Error(`${address} answered ${response.status}`);
  return response.text();
}

/**
 * Sends what is due and gives the lists as they are now, for the receipt; the
 * lists of last time when it could not. A release never fails for it: the
 * next one sends what this one did not.
 */
export async function tellIndexNow(before = lastSent) {
  let sent;
  try {
    sent = before();
    if ((await read(`/${KEY}.txt`)) !== KEY) throw Error("The site does not give its key.");
    const sitemap = readSitemap(await read("/sitemap.xml"));
    const urlList = toSend(sitemap, sent);
    for (let from = 0; from < urlList.length; from += AT_ONCE) {
      const response = await fetch(ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/json; charset=utf-8" },
        body: JSON.stringify({
          host: new URL(site).host,
          key: KEY,
          urlList: urlList.slice(from, from + AT_ONCE),
        }),
        signal: AbortSignal.timeout(30_000),
      });
      // 202: received, the key is still to be read.
      if (response.status !== 200 && response.status !== 202)
        throw Error("IndexNow answered " + response.status);
    }
    console.log(`IndexNow: ${urlList.length} of ${sitemap.urls.length} addresses sent.`);
    return sitemap.lists;
  } catch (error) {
    console.log("::warning::IndexNow not told, the next release tries again. " + error.message);
    return sent;
  }
}

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const ci = readFileSync(".github/workflows/ci.yml", "utf8");
const lock = JSON.parse(readFileSync("package-lock.json", "utf8")) as {
  packages: Record<string, { version: string }>;
};

describe("the browser shards' image", () => {
  it("is Playwright's own image of the locked version, pinned by digest", () => {
    const image =
      /image: mcr\.microsoft\.com\/playwright:v([\d.]+)-noble@sha256:[0-9a-f]{64}\n/.exec(ci);
    expect(
      image,
      "the browsers job runs in mcr.microsoft.com/playwright:v<version>-noble@sha256:…",
    ).not.toBeNull();
    // A newer @playwright/test needs the image of its own version: its browsers are the ones it drives.
    expect(image![1]).toBe(lock.packages["node_modules/@playwright/test"]!.version);
    expect(image![1]).toBe(lock.packages["node_modules/playwright"]!.version);
  });

  it("no longer installs the browsers' system packages in the shards", () => {
    const browsers = ci.slice(ci.indexOf("\n  browsers:"), ci.indexOf("\n  check:"));
    expect(browsers).toContain("npm run e2e -- --shard=");
    expect(browsers).not.toContain("playwright install");
  });

  // 04.12: apt hung the proxy job's browser install for ten minutes three times.
  it("runs the smokes against the proxy in the same image, without installing browsers", () => {
    const proxy = ci.slice(ci.indexOf("\n  proxy:"), ci.indexOf("\n  production:"));
    expect(proxy).toContain("npm run e2e:proxy");
    const image = /image: (\S+)\n/.exec(proxy);
    expect(image, "the proxy job runs in a container image").not.toBeNull();
    expect(image![1]).toBe(/image: (\S+)\n/.exec(ci)![1]);
    expect(proxy).not.toContain("playwright install");
  });

  // 04.12: apt hung the build job's browser install for ten minutes too.
  it("builds and smokes the release artifact in the same image, without installing browsers", () => {
    const build = ci.slice(ci.indexOf("\n  build:"), ci.indexOf("\n  browsers:"));
    expect(build).toContain("node scripts/smoke-build.mjs");
    const image = /image: (\S+)\n/.exec(build);
    expect(image, "the build job runs in a container image").not.toBeNull();
    const shards = ci.slice(ci.indexOf("\n  browsers:"), ci.indexOf("\n  check:"));
    expect(image![1]).toBe(/image: (\S+)\n/.exec(shards)![1]);
    expect(build).not.toContain("playwright install");
  });
});

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Google Play links to these two pages. They are written here, from the
// backend's CONTRACT.md ("Data the service keeps and shares"); the backend's
// public/ keeps only an old archive copy. Changing one is a deliberate act:
// update the digest.
const pages = {
  "public/privacy.html": "99b8f0ff6c4c3239d06f44df93578f42cbb43e5f723aadf6d94ef47e9981a4af",
  "public/delete-account.html": "178b8d6d076fe072a09cc08884efbece9059da3bf5f8f91d44bac9614efc74da",
};

const digestOf = (path: string) =>
  createHash("sha256").update(readFileSync(path, "utf8").replace(/\r\n/g, "\n")).digest("hex");

describe("the pages Google Play points at", () => {
  it.each(Object.entries(pages))("%s is the page Google Play was given", (path, digest) => {
    expect(digestOf(path)).toBe(digest);
  });

  // Play Console may link to delete-account.html#some-data, and the pages link
  // into each other by section (audit WB12): every such anchor must be there.
  const idsOf = (path: string) =>
    new Set([...readFileSync(path, "utf8").matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));

  it("keeps the section Play Console may link to", () => {
    expect(idsOf("public/delete-account.html").has("some-data")).toBe(true);
  });

  it.each(Object.keys(pages))("every anchor %s links to is there", (path) => {
    const html = readFileSync(path, "utf8");
    const links = [...html.matchAll(/href="((?:privacy|delete-account)\.html)?#([^"]+)"/g)];
    expect(links.length).toBeGreaterThan(0);
    for (const [, page, id] of links) {
      expect(idsOf(page ? `public/${page}` : path).has(id!), `${page ?? path}#${id}`).toBe(true);
    }
  });
});

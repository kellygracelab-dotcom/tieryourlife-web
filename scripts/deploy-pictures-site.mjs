// The pictures' own Hosting site (functions/src/publicMedia.ts PICTURES_SITE):
// only a rewrite of /img/** to the Web function. Every release of a site
// empties its CDN, so this one is released only when its own config changes,
// and its CDN keeps the pictures across the site's releases (QA N1, 29.11).
// The live site says which config it was released with at /site.json.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, mkdirSync, readFileSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const SITE = "https://tieryourlife-img.web.app";
const config = JSON.parse(readFileSync("firebase.json", "utf8"));
const rc = JSON.parse(readFileSync(".firebaserc", "utf8"));
const pictures = config.hosting.find((one) => one.target === "img");
if (
  pictures === undefined ||
  JSON.stringify(rc.targets.tieryourlife.hosting.img) !== '["tieryourlife-img"]' ||
  JSON.stringify(pictures.rewrites) !==
    JSON.stringify([{ source: "/img/**", function: { functionId: "web", region: "europe-west1" } }])
)
  throw Error("Unexpected pictures site");

const files = readFileSync(join(pictures.public, "robots.txt"));
const version = createHash("sha256")
  .update(JSON.stringify(pictures))
  .update(files)
  .digest("hex")
  .slice(0, 16);

async function liveVersion() {
  try {
    const answer = await fetch(`${SITE}/site.json`, { cache: "no-store" });
    return answer.ok ? (await answer.json()).version : null;
  } catch {
    return null;
  }
}

if ((await liveVersion()) === version) {
  console.log(`Pictures site already serves ${version}: not released again, its CDN keeps.`);
  process.exit(0);
}

const folder = ".firebase/pictures-site";
const temp = ".firebase-pictures.json";
rmSync(folder, { recursive: true, force: true });
mkdirSync(folder, { recursive: true });
cpSync(pictures.public, folder, { recursive: true });
writeFileSync(join(folder, "site.json"), JSON.stringify({ version }) + "\n");
writeFileSync(temp, JSON.stringify({ hosting: [{ ...pictures, public: folder }] }, null, 2));
try {
  console.log(`Releasing pictures site ${version}`);
  execFileSync(
    process.execPath,
    [
      process.env.npm_execpath,
      "run",
      "firebase:cli",
      "--",
      "deploy",
      "--only",
      "hosting:img",
      "--project",
      "tieryourlife",
      "--config",
      temp,
      "--non-interactive",
    ],
    { stdio: "inherit" },
  );
} finally {
  unlinkSync(temp);
  rmSync(folder, { recursive: true, force: true });
}

for (let attempt = 0; attempt < 10; attempt++) {
  if ((await liveVersion()) === version) {
    console.log(`Pictures site serves ${version}.`);
    process.exit(0);
  }
  await new Promise((done) => setTimeout(done, 3000));
}
throw Error(`Pictures site does not serve ${version} after its release`);

import { tellIndexNow } from "./index-now.mjs";
import { cache, readJson, saveJson } from "./release-artifact.mjs";
import { assertRevision } from "./release-checks.mjs";
import { deployedFunctions } from "./release-scope.mjs";

const m = readJson(cache + "/manifest.json");
assertRevision(".", m.sha);
const receipt = {
  schema: 1,
  sha: m.sha,
  run: m.run,
  inputs: m.inputs,
  versions: deployedFunctions(),
};
// First of all the proof of the release; what search engines were told is added to it.
saveJson(cache + "/receipt.json", receipt);
saveJson(cache + "/receipt.json", { ...receipt, indexNow: await tellIndexNow() });

import { describe, expect, it } from "vitest";
import { memoryStore } from "../../lib/storage";
import { gameTiersKey, loadGameTiers, saveGameTiers } from "./gameTiers";

describe("the tiers a game brought", () => {
  it("come back as they were written, and go", () => {
    const store = memoryStore();
    expect(loadGameTiers(store, "b")).toBeNull();
    const tiers = { startedAt: 5, added: ["s", "a"], left: "own" };
    saveGameTiers(store, "b", tiers);
    expect(loadGameTiers(store, "b")).toEqual(tiers);
    expect(loadGameTiers(store, "other")).toBeNull();
    saveGameTiers(store, "b", null);
    expect(store.read(gameTiersKey("b"))).toBeNull();
  });

  it("are nothing when the note is not one", () => {
    const store = memoryStore();
    for (const text of ["{", "null", "[]", '{"startedAt":1}', '{"startedAt":1,"added":[2]}']) {
      store.write(gameTiersKey("b"), text);
      expect(loadGameTiers(store, "b")).toBeNull();
    }
  });
});

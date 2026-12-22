import { describe, expect, it } from "vitest";
import { memoryStore, type KeyValueStore } from "../../lib/storage";
import { boardOwners } from "../boards/owners";
import {
  forgetStartedOf,
  moveStartedIn,
  settleStartedOwners,
  STARTED_SYNC_PREFIX,
  startedGoneIdsOf,
  startedGoneKey,
  startedIdsOf,
  startedKeysOf,
} from "../../lib/startedKeys";

/** A list begun here by `owner`, with a game over it when asked. */
function begun(store: KeyValueStore, listId: string, owner: string | null, game = false) {
  const [draft, play] = startedKeysOf(listId, owner);
  store.write(draft, JSON.stringify({ listId, rows: [[0]], itemCount: 3, updatedAt: 1 }));
  if (game) store.write(play, `game of ${listId}`);
}

const memoryOf = (store: KeyValueStore, account: string, lists: Record<string, object>) =>
  store.write(`${STARTED_SYNC_PREFIX}${account}`, JSON.stringify({ since: 5, lists }));

describe("whose begun lists are whose (audit WB03, W02)", () => {
  it("keeps each owner's under keys of its own, nobody's under the keys from before", () => {
    expect(startedKeysOf("L", null)).toEqual([
      "tyl:draft:L",
      "play:list:L",
      "tyl:started-changed:L",
    ]);
    expect(startedKeysOf("L", "a1")).toEqual([
      "tyl:draft@a1:L",
      "play:list@a1:L",
      "tyl:started-changed@a1:L",
    ]);
  });

  it("gives a begun list from before owners to the account whose sync has it, never to another", () => {
    const store = memoryStore();
    begun(store, "hers", null, true);
    begun(store, "both", null);
    begun(store, "nobodys", null);
    memoryOf(store, "a1", { hers: { updatedAt: 3, pushed: "x" }, both: { updatedAt: 4 } });
    memoryOf(store, "b2", { both: { updatedAt: 6 } });

    // B signs in first after the change.
    settleStartedOwners(store, "b2", ["a1", "b2"]);
    expect(startedIdsOf(store, "a1")).toEqual(["hers"]);
    expect(store.read("play:list@a1:hers")).toBe("game of hers");
    expect(startedIdsOf(store, "b2")).toEqual(["both"]);
    // Claimed by nobody while two accounts used this browser: it stays nobody's.
    expect(startedIdsOf(store, null)).toEqual(["nobodys"]);
    // A no longer counts on "both" here: its next run brings its copy down, not a discard.
    const a1 = JSON.parse(store.read(`${STARTED_SYNC_PREFIX}a1`)!) as { lists: object };
    expect(Object.keys(a1.lists)).toEqual(["hers"]);

    // Once only.
    begun(store, "later", null);
    settleStartedOwners(store, "a1", ["a1", "b2"]);
    expect(startedIdsOf(store, null).sort()).toEqual(["later", "nobodys"]);
  });

  it("gives the unclaimed ones to the account signed in only when it is the only one this browser knew", () => {
    const store = memoryStore();
    begun(store, "mine", null);
    settleStartedOwners(store, "a1", ["a1"]);
    expect(startedIdsOf(store, "a1")).toEqual(["mine"]);

    const guestOnly = memoryStore();
    begun(guestOnly, "mine", null);
    settleStartedOwners(guestOnly, null, []);
    expect(startedIdsOf(guestOnly, null)).toEqual(["mine"]);
  });

  it("moves a guest's begun lists in only when asked, and never over the account's own", () => {
    const store = memoryStore();
    begun(store, "new", null, true);
    begun(store, "same", null);
    store.write("tyl:draft@a1:same", "the account's");
    moveStartedIn(store, "a1");
    expect(startedIdsOf(store, "a1").sort()).toEqual(["new", "same"]);
    expect(store.read("play:list@a1:new")).toBe("game of new");
    expect(store.read("tyl:draft@a1:same")).toBe("the account's");
    // The guest's own of that list waits where it was.
    expect(startedIdsOf(store, null)).toEqual(["same"]);
  });

  it("forgets a deleted account's begun lists and what its sync knew, and nobody else's", () => {
    const store = memoryStore();
    begun(store, "x", "a1", true);
    begun(store, "x", "b2");
    memoryOf(store, "a1", { x: { updatedAt: 1 } });
    store.write(startedGoneKey("y", "a1"), "5");
    store.write(startedGoneKey("y", "b2"), "5");
    forgetStartedOf(store, "a1");
    expect(startedIdsOf(store, "a1")).toEqual([]);
    expect(startedGoneIdsOf(store, "a1")).toEqual([]);
    expect(startedGoneIdsOf(store, "b2")).toEqual(["y"]);
    expect(store.read("play:list@a1:x")).toBeNull();
    expect(store.read(`${STARTED_SYNC_PREFIX}a1`)).toBeNull();
    expect(startedIdsOf(store, "b2")).toEqual(["x"]);
  });

  it("goes with the boards: a guest turned account takes them, an account used before is asked", () => {
    const store = memoryStore();
    const owners = boardOwners(store);
    owners.arrived({ owner: null, guestUid: "g1" });
    begun(store, "L", null);
    // The guest became the account: the same person.
    owners.arrived({ owner: "g1", guestUid: null });
    expect(startedIdsOf(store, "g1")).toEqual(["L"]);

    owners.arrived({ owner: null, guestUid: "g2" });
    begun(store, "M", null);
    owners.arrived({ owner: "a1", guestUid: null });
    // Another account: nothing moves on its own.
    expect(startedIdsOf(store, "a1")).toEqual([]);
    owners.moveIn("a1");
    expect(startedIdsOf(store, "a1")).toEqual(["M"]);
    owners.forget("a1");
    expect(startedIdsOf(store, "a1")).toEqual([]);
  });
});

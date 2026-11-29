import { describe, expect, it, vi } from "vitest";
import { FRESH_FOR_MS, NOBODY, freshen, staleSince, type BoardSyncControls } from "./boardSync";

const controls = (over: Partial<BoardSyncControls>): BoardSyncControls => ({
  ...NOBODY,
  signedIn: true,
  syncNow: vi.fn(() => Promise.resolve()),
  ...over,
});

// Danylo's board, 29.11: a tab not read since the evening began a game over the phone's.
describe("freshen", () => {
  it("reads the account again before a game when the last run is a minute old or never was", () => {
    const old = controls({ lastSyncedAt: 1_000 });
    freshen(old, 1_000 + FRESH_FOR_MS);
    expect(old.syncNow).toHaveBeenCalledTimes(1);
    const never = controls({ lastSyncedAt: null });
    freshen(never, 5);
    expect(never.syncNow).toHaveBeenCalledTimes(1);
  });

  it("asks nothing after a recent run, during one, signed out or with the back-up off", () => {
    for (const one of [
      controls({ lastSyncedAt: 1_000 }),
      controls({ lastSyncedAt: null, status: "syncing" }),
      controls({ lastSyncedAt: null, signedIn: false }),
      controls({ lastSyncedAt: null, backUp: false }),
    ]) {
      freshen(one, 1_000 + FRESH_FOR_MS - 1);
      expect(one.syncNow).not.toHaveBeenCalled();
    }
  });

  it("calls a run a minute old stale", () => {
    expect(staleSince(0, FRESH_FOR_MS - 1)).toBe(false);
    expect(staleSince(0, FRESH_FOR_MS)).toBe(true);
    expect(staleSince(null, 0)).toBe(true);
  });
});

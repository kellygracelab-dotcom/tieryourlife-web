import { expect, it, vi } from "vitest";
import { leavingToShare, reloadToShare, takeShareAgain } from "./shareAgain";
import type { KeyValueStore } from "./storage";

const memoryStore = (): KeyValueStore => {
  const kept = new Map<string, string>();
  return {
    read: (key) => kept.get(key) ?? null,
    write: (key, value) => void kept.set(key, value),
    remove: (key) => void kept.delete(key),
  };
};

it("opens Share again once, for the list the page was loaded again for", () => {
  const store = memoryStore();
  const reload = vi.fn();
  expect(leavingToShare()).toBe(false);
  reloadToShare("a", store, reload);
  expect(leavingToShare()).toBe(true);
  expect(reload).toHaveBeenCalledOnce();
  expect(takeShareAgain("a", store)).toBe(true);
  expect(takeShareAgain("a", store)).toBe(false);
  reloadToShare("a", store, reload);
  expect(takeShareAgain("b", store)).toBe(false);
  expect(takeShareAgain("a", store)).toBe(false);
});

import { expect, it, vi } from "vitest";
import { reloadToShare, takeShareAgain } from "./shareAgain";
import type { KeyValueStore } from "./storage";

const memoryStore = (): KeyValueStore => {
  const kept = new Map<string, string>();
  return {
    read: (key) => kept.get(key) ?? null,
    write: (key, value) => void kept.set(key, value),
    remove: (key) => void kept.delete(key),
  };
};

it("opens Share again once, on the page that was loaded again for it", () => {
  const store = memoryStore();
  const reload = vi.fn();
  reloadToShare(store, reload, "/l/a");
  expect(reload).toHaveBeenCalledOnce();
  expect(takeShareAgain(store, "/l/a")).toBe(true);
  expect(takeShareAgain(store, "/l/a")).toBe(false);
  reloadToShare(store, reload, "/l/a");
  expect(takeShareAgain(store, "/l/b")).toBe(false);
  expect(takeShareAgain(store, "/l/a")).toBe(false);
});

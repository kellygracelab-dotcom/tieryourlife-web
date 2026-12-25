import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { addBackStep, installBackSteps } from "./backSteps";

const heard = vi.fn();
const depth = () => (window.history.state as { backStep?: number } | null)?.backStep ?? 0;

beforeAll(() => {
  installBackSteps();
  // As the router's own: it hears only what is not a step's.
  window.addEventListener("popstate", heard);
});
afterAll(() => window.removeEventListener("popstate", heard));
beforeEach(() => {
  window.history.pushState({ key: Math.random().toString(), idx: 0 }, "", "/l/one");
  heard.mockClear();
});

test("Back closes what is open, and the router hears nothing", async () => {
  const close = vi.fn();
  addBackStep(close);
  await vi.waitFor(() => expect(depth()).toBe(1));
  window.history.back();
  await vi.waitFor(() => expect(close).toHaveBeenCalledOnce());
  expect(depth()).toBe(0);
  expect(heard).not.toHaveBeenCalled();
});

test("two things open close one at a time, the top one first", async () => {
  const closed: string[] = [];
  addBackStep(() => closed.push("under"));
  addBackStep(() => closed.push("over"));
  await vi.waitFor(() => expect(depth()).toBe(2));
  window.history.back();
  await vi.waitFor(() => expect(closed).toEqual(["over"]));
  window.history.back();
  await vi.waitFor(() => expect(closed).toEqual(["over", "under"]));
  expect(heard).not.toHaveBeenCalled();
});

test("closed another way it takes its step back, and opened again at once it has one", async () => {
  const close = vi.fn();
  const leave = addBackStep(close);
  await vi.waitFor(() => expect(depth()).toBe(1));
  leave();
  await vi.waitFor(() => expect(depth()).toBe(0));
  const again = addBackStep(close);
  await vi.waitFor(() => expect(depth()).toBe(1));
  again();
  await Promise.resolve();
  const last = addBackStep(close);
  await vi.waitFor(() => expect(depth()).toBe(1));
  last();
  await vi.waitFor(() => expect(depth()).toBe(0));
  expect(close).not.toHaveBeenCalled();
  expect(heard).not.toHaveBeenCalled();
});

test("with nothing open Back is the router's", async () => {
  window.history.back();
  await vi.waitFor(() => expect(heard).toHaveBeenCalledOnce());
});

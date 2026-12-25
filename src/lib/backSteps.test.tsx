import { createBrowserRouter } from "react-router";
import { beforeAll, beforeEach, expect, test, vi } from "vitest";
import { addLayer, installBackSteps, setPageLayer, withBackSteps } from "./backSteps";

const depth = () => (window.history.state as { backStep?: number } | null)?.backStep ?? 0;
const settled = (wanted: number) => vi.waitFor(() => expect(depth()).toBe(wanted));
const later = (ms: number) => new Promise((done) => setTimeout(done, ms));

let router: ReturnType<typeof createBrowserRouter>;
const moves: string[] = [];

beforeAll(() => {
  window.history.replaceState(null, "", "/l/one");
  installBackSteps();
  const page = { element: null };
  router = createBrowserRouter([
    { path: "/l/one", ...page },
    { path: "/about", ...page },
  ]);
  withBackSteps(router);
  router.subscribe((state) => moves.push(`${state.historyAction} ${state.location.pathname}`));
});
beforeEach(async () => {
  await later(20);
  moves.length = 0;
});

test("Back closes what is open, the page stays and the router hears nothing", async () => {
  const close = vi.fn(() => leave());
  const leave = addLayer(close);
  await settled(1);
  window.history.back();
  await vi.waitFor(() => expect(close).toHaveBeenCalledOnce());
  await later(20);
  expect(depth()).toBe(0);
  expect(moves).toEqual([]);
});

test("two things open close one at a time, the top one first", async () => {
  const closed: string[] = [];
  const under = addLayer(() => (closed.push("under"), under()));
  const over = addLayer(() => (closed.push("over"), over()));
  await settled(2);
  window.history.back();
  await vi.waitFor(() => expect(closed).toEqual(["over"]));
  await settled(1);
  window.history.back();
  await vi.waitFor(() => expect(closed).toEqual(["over", "under"]));
  await settled(0);
  expect(moves).toEqual([]);
});

test("one closed for another takes no step; the last one closed takes its step back", async () => {
  const back = vi.spyOn(window.history, "go");
  const menu = addLayer(vi.fn());
  await settled(1);
  menu();
  const dialog = addLayer(vi.fn());
  await later(400);
  expect(back).not.toHaveBeenCalled();
  expect(depth()).toBe(1);
  dialog();
  // What closed it may lead somewhere: the way back waits until the page plainly stays.
  await later(100);
  expect(back).not.toHaveBeenCalled();
  await settled(0);
  back.mockRestore();
});

test("Back right after a window closed goes on past the step it left", async () => {
  const dialog = addLayer(vi.fn());
  await settled(1);
  const back = vi.spyOn(window.history, "back");
  dialog();
  window.history.go(-1);
  await vi.waitFor(() => expect(back).toHaveBeenCalledOnce());
  back.mockRestore();
  await later(400);
  expect(depth()).toBe(0);
  expect(moves).toEqual([]);
});

test("a page on its way out keeps its step: going back would call the way out off", async () => {
  const go = vi.spyOn(window.history, "go");
  const menu = addLayer(vi.fn());
  await settled(1);
  menu();
  window.dispatchEvent(new Event("beforeunload"));
  await later(400);
  expect(go).not.toHaveBeenCalled();
  // It stayed after all: the next window stands on the step left, and takes it along.
  const dialog = addLayer(vi.fn());
  await later(20);
  expect(depth()).toBe(1);
  dialog();
  await settled(0);
  go.mockRestore();
});

test("one that will not close now has its step again", async () => {
  const busy = vi.fn();
  const leave = addLayer(busy);
  await settled(1);
  window.history.back();
  await vi.waitFor(() => expect(busy).toHaveBeenCalledOnce());
  await settled(1);
  window.history.back();
  await vi.waitFor(() => expect(busy).toHaveBeenCalledTimes(2));
  leave();
  await settled(0);
});

test("a page's own word counts while no layer has said so, and not beside one", async () => {
  const quit = vi.fn(() => stop());
  const stop = setPageLayer(quit);
  const over = vi.fn(() => leave());
  const leave = addLayer(over);
  await settled(1);
  window.history.back();
  await vi.waitFor(() => expect(over).toHaveBeenCalledOnce());
  expect(quit).not.toHaveBeenCalled();
  await settled(1);
  window.history.back();
  await vi.waitFor(() => expect(quit).toHaveBeenCalledOnce());
  await settled(0);
});

test("a page opened from a menu stands right after this one, and has no steps of its own", async () => {
  const menu = addLayer(vi.fn());
  await settled(1);
  const length = window.history.length;
  menu();
  await router.navigate("/about");
  expect(window.location.pathname).toBe("/about");
  expect(window.history.length).toBe(length);
  // The router's blocker answers Back here: a page of the site's is behind.
  const dialog = addLayer(vi.fn());
  await later(20);
  expect(depth()).toBe(0);
  dialog();
  window.history.back();
  await vi.waitFor(() => expect(moves.at(-1)).toBe("POP /l/one"));
  expect(depth()).toBe(0);
});

import type { DataRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { addLayer } from "./backSteps";
import { CHUNK_RELEASE_KEY } from "./freshChunk";
import { ASK_EVERY_MS, SAY_AGAIN_MS, withFreshPages, type FreshTabDeps } from "./freshTab";
import { memoryStore } from "./storage";
import { beginWork } from "./work";

const settled = () => vi.advanceTimersByTimeAsync(0);

function tab(more: Partial<FreshTabDeps> = {}) {
  const went = vi.fn(async () => {});
  const say = vi.fn<(reload: () => void) => void>();
  const load = vi.fn<(to: string | null) => void>();
  const store = memoryStore();
  const site = { commit: "one", entry: "/a.js" };
  const liveCommit = vi.fn(async () => site.commit);
  const liveRelease = vi.fn(async () => site.entry);
  const router = withFreshPages(
    { state: { location: { pathname: "/l/abc" } }, navigate: went } as unknown as DataRouter,
    { say, load, store, liveCommit, liveRelease, ownRelease: () => "/a.js", ...more },
  );
  return { router, went, say, load, store, site, liveCommit, liveRelease };
}

const lookAgain = async () => {
  document.dispatchEvent(new Event("visibilitychange"));
  await settled();
};
/** The next release is out, and the tab is looked at some minutes later. */
async function released(it: ReturnType<typeof tab>, name = "b") {
  it.site.commit = name;
  it.site.entry = `/${name}.js`;
  vi.advanceTimersByTime(ASK_EVERY_MS);
  await lookAgain();
}

describe("a tab open over a release", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    // Each test's tab listens to the document of its own test only.
    const added: Parameters<typeof document.addEventListener>[] = [];
    const add = document.addEventListener.bind(document);
    vi.spyOn(document, "addEventListener").mockImplementation((...args: (typeof added)[number]) => {
      added.push(args);
      add(...args);
    });
    cleanup = () => added.forEach((args) => document.removeEventListener(...args));
  });
  let cleanup = () => {};
  afterEach(() => {
    cleanup();
    document.body.replaceChildren();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("asks when looked at again, at most once in some minutes, and looks at the page once a commit", async () => {
    const one = tab();
    await lookAgain();
    expect(one.liveCommit).not.toHaveBeenCalled();
    vi.advanceTimersByTime(ASK_EVERY_MS);
    await lookAgain();
    await lookAgain();
    expect(one.liveCommit).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(ASK_EVERY_MS);
    await lookAgain();
    expect(one.liveCommit).toHaveBeenCalledTimes(2);
    expect(one.liveRelease).toHaveBeenCalledTimes(1);
    // A release that left the site's own files as they were is no news.
    one.site.commit = "two";
    vi.advanceTimersByTime(ASK_EVERY_MS);
    await lookAgain();
    expect(one.liveRelease).toHaveBeenCalledTimes(2);
    expect(one.say).not.toHaveBeenCalled();
    await one.router.navigate("/search");
    expect(one.load).not.toHaveBeenCalled();
  });

  it("is asked as it is used, never hidden", async () => {
    const one = tab();
    one.site.commit = "b";
    one.site.entry = "/b.js";
    vi.advanceTimersByTime(ASK_EVERY_MS);
    document.dispatchEvent(new Event("pointerdown"));
    await settled();
    // Not under the finger that is down.
    expect(one.say).not.toHaveBeenCalled();
    document.dispatchEvent(new Event("pointerup"));
    await vi.advanceTimersByTimeAsync(SAY_AGAIN_MS);
    expect(one.say).toHaveBeenCalledTimes(1);
  });

  it("says so once, loads nothing by itself, and loads the page at the press", async () => {
    const one = tab();
    await released(one);
    await vi.advanceTimersByTimeAsync(10 * ASK_EVERY_MS);
    await lookAgain();
    expect(one.say).toHaveBeenCalledTimes(1);
    expect(one.load).not.toHaveBeenCalled();
    one.say.mock.calls[0]![0]();
    expect(one.load).toHaveBeenCalledExactlyOnceWith(null);
    expect(one.store.read(CHUNK_RELEASE_KEY)).toBe("/b.js");
  });

  it("loads the next page whole, once for a release", async () => {
    const one = tab();
    await one.router.navigate("/search");
    expect(one.went).toHaveBeenCalledTimes(1);
    await released(one);
    await one.router.navigate({ pathname: "/l/other", search: "?rankings=1" });
    expect(one.load).toHaveBeenCalledExactlyOnceWith("/l/other?rankings=1");
    expect(one.went).toHaveBeenCalledTimes(1);
    // The page came in the old release all the same: not again and again.
    const same = tab({ store: one.store });
    await released(same);
    await same.router.navigate("/search");
    expect(same.load).not.toHaveBeenCalled();
    expect(same.say).not.toHaveBeenCalled();
  });

  it("leaves alone a move that is not to a page, or hands it something", async () => {
    const one = tab();
    await released(one);
    await one.router.navigate("/l/abc?view=grid");
    await one.router.navigate({ search: "?view=grid" });
    await one.router.navigate("/r/code", { replace: true });
    await one.router.navigate("/b/new", { state: { cards: [1] } });
    await one.router.navigate(-1);
    expect(one.load).not.toHaveBeenCalled();
    expect(one.went).toHaveBeenCalledTimes(5);
  });

  it("waits for a write, a window, a game, typed words and an Undo", async () => {
    let saying = false;
    const one = tab({ saying: () => saying });
    const waits = async (free: () => void) => {
      await one.router.navigate("/search");
      await vi.advanceTimersByTimeAsync(SAY_AGAIN_MS);
      expect(one.load).not.toHaveBeenCalled();
      expect(one.say).not.toHaveBeenCalled();
      free();
    };
    const written = beginWork();
    await released(one);
    const closed = addLayer(() => {});
    await waits(written);
    const field = document.body.appendChild(document.createElement("input"));
    field.value = "A name half typ";
    field.dispatchEvent(new Event("input", { bubbles: true }));
    await waits(closed);
    saying = true;
    await waits(() => field.remove());
    await waits(() => (saying = false));
    await vi.advanceTimersByTimeAsync(SAY_AGAIN_MS);
    expect(one.say).toHaveBeenCalledTimes(1);
    await one.router.navigate("/search");
    expect(one.load).toHaveBeenCalledExactlyOnceWith("/search");
  });

  it("does nothing where the site does not say, or the browser would forget it had loaded", async () => {
    const quiet = tab({ liveCommit: async () => null });
    await released(quiet);
    expect(quiet.liveRelease).not.toHaveBeenCalled();
    const forgetful = tab({ store: { ...memoryStore(), write: () => false } });
    await released(forgetful);
    await forgetful.router.navigate("/search");
    expect(forgetful.load).not.toHaveBeenCalled();
    expect(forgetful.went).toHaveBeenCalled();
  });
});

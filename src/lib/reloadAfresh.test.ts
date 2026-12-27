import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { reloadAfresh } from "./reloadAfresh";

const preload = (href: string) => {
  const link = document.createElement("link");
  link.rel = "modulepreload";
  link.href = href;
  document.head.append(link);
};

describe("reloading for a file that did not come", () => {
  const reload = vi.fn();
  const assign = vi.fn();
  beforeEach(() => {
    vi.stubGlobal("location", { ...window.location, reload, assign });
    preload("/assets/App-1.js");
    preload("/assets/lib-2.js");
  });
  afterEach(() => {
    document.head.replaceChildren();
    vi.unstubAllGlobals();
    vi.useRealTimers();
    reload.mockReset();
    assign.mockReset();
  });

  it("asks for the page's files first, past the cache for one that is refused", async () => {
    const asked: string[] = [];
    vi.stubGlobal("fetch", (href: string, init?: RequestInit) => {
      expect(reload).not.toHaveBeenCalled();
      asked.push(`${new URL(href).pathname} ${init?.cache ?? "as kept"}`);
      const type = href.includes("App-1") ? "text/html" : "text/javascript";
      return Promise.resolve(new Response("", { headers: { "Content-Type": type } }));
    });
    await reloadAfresh();
    expect(asked).toEqual([
      "/assets/App-1.js as kept",
      "/assets/lib-2.js as kept",
      "/assets/App-1.js reload",
    ]);
    expect(reload).toHaveBeenCalledOnce();
  });

  it("reloads all the same when they cannot be had, and does not wait for ever", async () => {
    vi.stubGlobal("fetch", () => Promise.reject(new Error("offline")));
    await reloadAfresh("/b");
    expect(assign).toHaveBeenCalledExactlyOnceWith("/b");
    vi.useFakeTimers();
    vi.stubGlobal("fetch", () => new Promise(() => undefined));
    const done = reloadAfresh();
    await vi.advanceTimersByTimeAsync(3_000);
    await done;
    expect(reload).toHaveBeenCalledOnce();
  });
});

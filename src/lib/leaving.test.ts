import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { stillHere, watchLeaving } from "./leaving";
import { onApple } from "./links";

vi.mock("./links", () => ({ onApple: vi.fn(() => false) }));

const leave = () => window.dispatchEvent(new Event("beforeunload"));

const saysSo = () => {
  const said = vi.fn();
  void stillHere().then(said);
  return said;
};

describe("a page on its way out", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.mocked(onApple).mockReturnValue(false);
  });

  it("stays: a missing file is told of at once", async () => {
    const stop = watchLeaving();
    const said = saysSo();
    await vi.advanceTimersByTimeAsync(0);
    expect(said).toHaveBeenCalledOnce();
    stop();
  });

  it("leaves: nothing is said while it goes, and once it has stayed after all it is", async () => {
    const stop = watchLeaving();
    leave();
    const said = saysSo();
    await vi.advanceTimersByTimeAsync(9_000);
    expect(said).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(said).toHaveBeenCalledOnce();
    stop();
    const again = saysSo();
    await vi.advanceTimersByTimeAsync(0);
    expect(again).toHaveBeenCalledOnce();
  });

  it("is watched until the last of what loads has come, and no longer", async () => {
    const first = watchLeaving();
    const second = watchLeaving();
    first();
    first();
    const removed = vi.spyOn(window, "removeEventListener");
    second();
    expect(removed).toHaveBeenCalledWith("beforeunload", expect.any(Function));
    leave();
    const said = saysSo();
    await vi.advanceTimersByTimeAsync(0);
    expect(said).toHaveBeenCalledOnce();
  });

  it("on an iPhone, which does not say it leaves, gives it a moment", async () => {
    vi.mocked(onApple).mockReturnValue(true);
    const said = saysSo();
    await vi.advanceTimersByTimeAsync(900);
    expect(said).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(100);
    expect(said).toHaveBeenCalledOnce();
  });
});

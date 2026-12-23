import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { useBoardSize } from "./useBoardSize";

describe("useBoardSize", () => {
  const width = window.innerWidth;
  afterEach(() => {
    window.innerWidth = width;
  });

  it("follows the window across the board's sizes", () => {
    window.innerWidth = 1280;
    const { result } = renderHook(() => useBoardSize());
    expect(result.current).toBe("large");
    act(() => {
      window.innerWidth = 700;
      window.dispatchEvent(new Event("resize"));
    });
    expect(result.current).toBe("medium");
    act(() => {
      window.innerWidth = 390;
      window.dispatchEvent(new Event("resize"));
    });
    expect(result.current).toBe("small");
  });

  // Reading innerWidth lays the page out there and then: 2,000 cards, once more (23.12).
  it("reads the window once, however often it is drawn, until it is resized", () => {
    const read = vi.spyOn(window, "innerWidth", "get").mockReturnValue(1280);
    onTestFinished(() => read.mockRestore());
    const { result, rerender } = renderHook(() => [useBoardSize(), useBoardSize()]);
    rerender();
    rerender();
    expect(read).toHaveBeenCalledTimes(1);
    read.mockReturnValue(390);
    act(() => void window.dispatchEvent(new Event("resize")));
    expect(result.current).toEqual(["small", "small"]);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it("hears a window turned while no board is on screen", () => {
    window.innerWidth = 1280;
    renderHook(() => useBoardSize()).unmount();
    window.innerWidth = 390;
    window.dispatchEvent(new Event("resize"));
    expect(renderHook(() => useBoardSize()).result.current).toBe("small");
  });
});

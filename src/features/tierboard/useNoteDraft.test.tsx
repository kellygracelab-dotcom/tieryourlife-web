import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NOTE_SAVE_MS, useNoteDraft } from "./useNoteDraft";

const field = (uid: string, text: string, write: (uid: string, text: string) => boolean) =>
  renderHook((props: { uid: string; text: string }) => useNoteDraft(props.uid, props.text, write), {
    initialProps: { uid, text },
  });

describe("the words in a card's field", () => {
  beforeEach(() => void vi.useFakeTimers());

  it("keep themselves a moment after they are typed, however long the typing goes on", () => {
    const write = vi.fn(() => true);
    const { result } = field("a", "", write);
    expect(result.current.state).toBe("private");
    for (const words of ["M", "Mi", "Min", "Mine"]) {
      act(() => result.current.change(words));
      act(() => void vi.advanceTimersByTime(NOTE_SAVE_MS / 2));
    }
    expect(write).toHaveBeenCalledWith("a", "Mi");
    act(() => void vi.advanceTimersByTime(NOTE_SAVE_MS));
    expect(write).toHaveBeenLastCalledWith("a", "Mine");
    expect(result.current.state).toBe("saved");
  });

  it("go to the card they were typed for when another one is opened at once", () => {
    const write = vi.fn(() => true);
    const { result, rerender } = field("a", "", write);
    act(() => result.current.change("For a"));
    rerender({ uid: "b", text: "Of b" });
    expect(write.mock.calls).toEqual([["a", "For a"]]);
    expect(result.current.draft).toBe("Of b");
    expect(result.current.state).toBe("private");
  });

  it("stay in the field and are tried again when the browser would not keep them", () => {
    const write = vi.fn(() => false);
    const { result } = field("a", "", write);
    act(() => result.current.change("Mine"));
    act(() => result.current.flush());
    expect(result.current.draft).toBe("Mine");
    expect(result.current.state).toBe("private");
    write.mockReturnValue(true);
    act(() => result.current.flush());
    expect(write).toHaveBeenCalledTimes(2);
    expect(result.current.state).toBe("saved");
  });

  it("write nothing for spaces round them, nor for a field only looked at", () => {
    const write = vi.fn(() => true);
    const { result, unmount } = field("a", "Mine", write);
    act(() => result.current.change("Mine  \n"));
    unmount();
    expect(write).not.toHaveBeenCalled();
  });
});

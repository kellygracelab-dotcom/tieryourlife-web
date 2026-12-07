import { act, render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ownPictureRef } from "../lib/privatePictureRef";
import { MediaImage } from "./MediaImage";
import { PrivatePictureOwner } from "./privatePictureOwner";

const read = vi.hoisted(() => ({ times: 0, missing: false }));
vi.mock("../lib/privatePictureBytes", () => ({
  privatePictureBytes: async () => {
    read.times++;
    if (read.missing) return null;
    return new Blob(["pixels"], { type: "image/jpeg" });
  },
}));

afterEach(() => {
  read.missing = false;
  read.times = 0;
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const mine = (src: string) => (
  <PrivatePictureOwner.Provider value="me">
    <MediaImage src={src} alt="" />
  </PrivatePictureOwner.Provider>
);

describe("MediaImage", () => {
  it("reports an unavailable owned object and never fetches another owner’s object", async () => {
    read.missing = true;
    const failed = vi.fn();
    const view = (id: string) => (
      <PrivatePictureOwner.Provider value="me">
        <MediaImage src={ownPictureRef(id, "missing")} onError={failed} />
      </PrivatePictureOwner.Provider>
    );
    const { rerender } = render(view("other"));
    expect(read.times).toBe(0);
    rerender(view("me"));
    await waitFor(() => expect(failed).toHaveBeenCalledOnce());
    expect(read.times).toBe(1);
  });

  // Danylo, live, 04.12: a card of one's own picture moved to another row was
  // drawn anew, empty until its bytes were read again under a new address.
  it("draws one's own picture again from the first frame, at the address it is already shown by", async () => {
    let made = 0;
    URL.createObjectURL = vi.fn(() => `blob:own-${++made}`);
    URL.revokeObjectURL = vi.fn();
    const src = ownPictureRef("me", "p-moved");
    const first = render(mine(src));
    await waitFor(() =>
      expect(first.container.querySelector("img")).toHaveAttribute("src", "blob:own-1"),
    );
    // The card moves: drawn anew in its new row as the old one goes, in one commit.
    vi.useFakeTimers();
    first.unmount();
    const again = render(mine(src));
    expect(again.container.querySelector("img")).toHaveAttribute("src", "blob:own-1");
    expect(read.times).toBe(1);
    expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
    // Kept while shown; let go a moment after the last image showing it goes.
    act(() => vi.advanceTimersByTime(60_000));
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();
    again.unmount();
    act(() => vi.advanceTimersByTime(60_000));
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:own-1");
  });
});

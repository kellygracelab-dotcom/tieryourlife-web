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

describe("a picture a canvas may read", () => {
  const tmdb = "https://image.tmdb.org/t/p/w185/poster.jpg";
  const site = "https://tieryourlife.com/img/original/published/L1/p1";
  const image = (container: HTMLElement) => container.querySelector("img")!;

  it("is asked for so where its site allows it, and plainly anywhere else", () => {
    const asked = (src: string) => {
      const { container, unmount } = render(<MediaImage src={src} alt="" />);
      const how = image(container).getAttribute("crossorigin");
      unmount();
      return how;
    };
    expect(asked("/img/200/published/L1/p1?v=3")).toBe("anonymous");
    expect(asked(site)).toBe("anonymous");
    expect(asked(tmdb)).toBe("anonymous");
    expect(asked("https://images.igdb.com/igdb/image/upload/t_cover_big/a.webp")).toBe("anonymous");
    expect(asked("https://img.test/a.jpg")).toBeNull();
  });

  it("has an address of its own at TMDB, whose plain copies kept from before may not be read", () => {
    const { container } = render(
      <MediaImage src={tmdb} srcSet={`${tmdb} 1x, ${tmdb.replace("w185", "w342")} 2x`} alt="" />,
    );
    expect(image(container)).toHaveAttribute("src", `${tmdb}?cors=1`);
    expect(image(container)).toHaveAttribute(
      "srcset",
      `${tmdb}?cors=1 1x, https://image.tmdb.org/t/p/w342/poster.jpg?cors=1 2x`,
    );
  });

  it.each([tmdb, site])("comes plainly when it may not be read, and only then fails: %s", (src) => {
    const failed = vi.fn();
    const ref = { current: null as HTMLImageElement | null };
    const { container } = render(
      <MediaImage ref={ref} src={src} srcSet={`${src} 1x, ${src} 2x`} alt="" onError={failed} />,
    );
    const first = image(container);
    act(() => void first.dispatchEvent(new Event("error")));
    const second = image(container);
    expect(second).not.toBe(first);
    expect(second).not.toHaveAttribute("crossorigin");
    // At its ordinary address: the readable one never keeps a copy that may not be read.
    const ordinary = src.replace("https://tieryourlife.com", "");
    expect(second).toHaveAttribute("src", ordinary);
    expect(second).toHaveAttribute("srcset", `${src} 1x, ${src} 2x`);
    expect(ref.current).toBe(second);
    expect(failed).not.toHaveBeenCalled();
    act(() => void second.dispatchEvent(new Event("error")));
    expect(failed).toHaveBeenCalledTimes(1);
  });
});

import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { COLLAGE_RETRY_MS, FADED_IN_MS, ListArt } from "./ListArt";
import { resetSighting } from "./onceOnScreen";
import { PICTURE_WAIT_MS } from "../lib/pictureWait";
import {
  gluedKey,
  gluedSettled,
  resetGluedForTests,
  type GluedDrawing,
  type GluedShelf,
  type Shape,
} from "../lib/gluedCollage";

afterEach(() => {
  resetGluedForTests();
  resetSighting();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** A tile laid out at 240×132, as Your lists draws it on a phone. */
const laidOut = () =>
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
    width: 240,
    height: 132,
  } as DOMRect);

function keptOn(entries: Record<string, Blob> = {}): GluedShelf & { kept: Map<string, Blob> } {
  const kept = new Map(Object.entries(entries));
  return {
    kept,
    read: async (key) => kept.get(key) ?? null,
    keep: async (key, picture) => void kept.set(key, picture),
    drop: async (key) => void kept.delete(key),
    keepOnly: async () => undefined,
  };
}

const canvas = (): GluedDrawing & { written: number } => {
  const drawing = {
    written: 0,
    load: async () => ({ width: 4, height: 3, close: () => undefined }) as unknown as ImageBitmap,
    write: async () => {
      drawing.written++;
      return new Blob(["webp"], { type: "image/webp" });
    },
  };
  return drawing;
};

const boardPictures = ["https://img/a.jpg", "https://img/b.jpg", "https://img/c.jpg"];
const boardKey = (shape: Shape = { width: 240, height: 132 }) =>
  gluedKey(
    "me",
    "board-1",
    boardPictures.map((url) => ({ url, focus: null })),
    shape,
  );

describe("ListArt", () => {
  it("shows the cover when there is one", () => {
    const { container } = render(
      <ListArt
        cover="https://img/cover.jpg"
        previews={["https://img/1.jpg"]}
        tierColors={["#000"]}
      />,
    );
    expect(container.querySelector(".art--cover img")).toHaveAttribute(
      "src",
      "https://img/cover.jpg",
    );
    expect(container.querySelectorAll("img")).toHaveLength(1);
  });

  // Community, live, 28.11: a 314 × 132 cover took its 340 KB original.
  it("offers a published cover's copies, not only its original", () => {
    const { container } = render(
      <ListArt
        cover="https://tieryourlife.com/img/original/published/abc12345/w-1"
        previews={[]}
        tierColors={[]}
      />,
    );
    const image = container.querySelector(".art--cover img")!;
    // A browser that reads no srcset takes the copy twice the cover's longer side.
    expect(image).toHaveAttribute("src", "/img/1200/published/abc12345/w-1?v=3");
    expect(image.getAttribute("srcset")).toContain("/img/400/published/abc12345/w-1?v=3 400w");
    expect(image).toHaveAttribute("sizes", "450px");
  });

  it("falls back to a mosaic of at most six pictures", () => {
    const previews = Array.from({ length: 8 }, (_, i) => `https://img/${i}.jpg`);
    const { container } = render(<ListArt cover={null} previews={previews} tierColors={[]} />);
    expect(container.querySelector(".art--mosaic")).toHaveAttribute("data-count", "6");
    expect(container.querySelectorAll("img")).toHaveLength(6);
  });

  it("cuts each collage cell by the focus its card was given", () => {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
      width: 160,
      height: 150,
    } as DOMRect);
    const { container } = render(
      <ListArt
        cover={null}
        previews={["https://img/a.jpg", "https://img/b.jpg"]}
        tierColors={[]}
        cellFocus={new Map([["https://img/a.jpg", { x: 0.5, y: 0, zoom: 1 }]])}
      />,
    );
    const cells = container.querySelectorAll<HTMLImageElement>(".art__cell img");
    expect(cells).toHaveLength(2);
    for (const cell of cells) {
      Object.defineProperty(cell, "naturalWidth", { value: 1000 });
      Object.defineProperty(cell, "naturalHeight", { value: 1500 });
      fireEvent.load(cell);
    }
    // Both posters are tall: the one placed at the top, the other at its default y 0.35.
    expect(cells[0]!.style.top).toBe("0%");
    expect(cells[1]!.style.top).not.toBe("0%");
    vi.restoreAllMocks();
  });

  it("cuts a published list's collage by the focus sent for each preview, by its place", () => {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
      width: 160,
      height: 150,
    } as DOMRect);
    const { container } = render(
      <ListArt
        cover={null}
        previews={["https://img/a.jpg", "https://img/b.jpg"]}
        previewFocus={[null, { x: 0.5, y: 0, zoom: 1 }]}
        tierColors={[]}
      />,
    );
    const cells = container.querySelectorAll<HTMLImageElement>(".art__cell img");
    for (const cell of cells) {
      Object.defineProperty(cell, "naturalWidth", { value: 1000 });
      Object.defineProperty(cell, "naturalHeight", { value: 1500 });
      fireEvent.load(cell);
    }
    expect(cells[0]!.style.top).not.toBe("0%");
    expect(cells[1]!.style.top).toBe("0%");
    vi.restoreAllMocks();
  });

  // The Designer, 23.11: a picture that fails stays the tile's surface, with no
  // mark and no frame; only every picture failing falls back (night W7).
  it("keeps a picture that fails as the tile's surface, falling back only when all fail", () => {
    const { container } = render(
      <ListArt
        cover={null}
        previews={["https://img/a.jpg", "https://img/gone.jpg", "https://img/b.jpg"]}
        tierColors={["#000"]}
      />,
    );
    const mosaic = () => container.querySelector(".art--mosaic");
    expect(mosaic()).toHaveAttribute("data-count", "3");
    const images = Array.from(container.querySelectorAll("img"));
    fireEvent.error(images[1]!);
    expect(mosaic()).toHaveAttribute("data-count", "3");
    expect(images[1]!.parentElement).not.toHaveClass("art__shown");
    // Every one gone: the tier colours, as for a list without pictures.
    for (const img of images) fireEvent.error(img);
    expect(container.querySelector(".art--stripes")).not.toBeNull();
  });

  it("shimmers as one tile until every picture has come or failed, then shows them together", () => {
    const { container } = render(
      <ListArt
        cover={null}
        previews={["https://img/a.jpg", "https://img/b.jpg", "https://img/gone.jpg"]}
        tierColors={[]}
      />,
    );
    const mosaic = container.querySelector(".art--mosaic")!;
    const [a, b, gone] = Array.from(container.querySelectorAll("img"));
    expect(mosaic).toHaveClass("art--waiting");
    expect(container.querySelectorAll(".art__shown")).toHaveLength(0);
    fireEvent.load(a!);
    expect(a!.parentElement).not.toHaveClass("art__shown");
    expect(b!.parentElement).not.toHaveClass("art__shown");
    expect(mosaic).toHaveClass("art--waiting");
    fireEvent.load(b!);
    fireEvent.error(gone!);
    expect(mosaic).not.toHaveClass("art--waiting");
    expect(container.querySelectorAll(".art__shown")).toHaveLength(2);
  });

  it("shimmers over a cover until it has come, and stops when it fails", () => {
    const { container, rerender } = render(
      <ListArt cover="https://img/cover.jpg" previews={[]} tierColors={[]} />,
    );
    const art = () => container.querySelector(".art--cover")!;
    expect(art()).toHaveClass("art--waiting");
    fireEvent.load(container.querySelector("img")!);
    expect(art()).not.toHaveClass("art--waiting");
    expect(container.querySelector(".art__shown")).not.toBeNull();
    rerender(<ListArt cover="https://img/other.jpg" previews={[]} tierColors={[]} />);
    expect(art()).toHaveClass("art--waiting");
    fireEvent.error(container.querySelector("img")!);
    expect(art()).not.toHaveClass("art--waiting");
    expect(container.querySelector(".art__shown")).toBeNull();
  });

  it("draws a published list's collage as one picture when there is no cover", () => {
    const { container } = render(
      <ListArt
        cover={null}
        previews={["https://img/a.jpg", "https://img/b.jpg", "https://img/c.jpg"]}
        collage="/img/collage/list-0001.webp?v=5"
        tierColors={["#000"]}
      />,
    );
    expect(container.querySelector(".art--mosaic")).toBeNull();
    const images = container.querySelectorAll(".art--collage img");
    expect(images).toHaveLength(1);
    expect(images[0]).toHaveAttribute("src", "/img/collage/list-0001.webp?v=5&render=2");
    expect(container.querySelectorAll("img")).toHaveLength(1);
    expect(container.querySelector(".art--collage")).toHaveClass("art--waiting");
    fireEvent.load(images[0]!);
    expect(container.querySelector(".art--collage")).not.toHaveClass("art--waiting");
    expect(images[0]!.parentElement).toHaveClass("art__shown");
  });

  it("keeps the collage it showed until an Update's new one has come and faded in, never a grey tile", () => {
    vi.useFakeTimers();
    const art = (version: number) => (
      <ListArt
        cover={null}
        previews={["https://img/a.jpg", "https://img/b.jpg", "https://img/c.jpg"]}
        collage={`/img/collage/list-0009.webp?v=${version}`}
        tierColors={["#000"]}
      />
    );
    const view = render(art(5));
    const first = view.container.querySelector(".art--collage img")!;
    fireEvent.load(first);
    // The list was sent again: the server draws its new collage when first asked.
    view.rerender(art(6));
    const sources = () =>
      [...view.container.querySelectorAll(".art--collage img")].map((img) =>
        img.getAttribute("src"),
      );
    expect(sources()).toEqual([
      "/img/collage/list-0009.webp?v=5&render=2",
      "/img/collage/list-0009.webp?v=6&render=2",
    ]);
    expect(view.container.querySelector(".art__before")).toHaveClass("art__shown");
    expect(view.container.querySelector(".art--collage")).not.toHaveClass("art--waiting");
    // The same picture, not drawn anew: a new one was transparent until it came.
    expect(view.container.querySelector(".art__before img")).toBe(first);
    fireEvent.load(view.container.querySelectorAll(".art--collage img")[1]!);
    // The old one stays, the same picture, under the new one while it fades in
    // (QA W2, 29.11: drawn anew or taken away at once, the tile blinked grey).
    expect(sources()).toEqual([
      "/img/collage/list-0009.webp?v=5&render=2",
      "/img/collage/list-0009.webp?v=6&render=2",
    ]);
    act(() => vi.advanceTimersByTime(FADED_IN_MS));
    expect(sources()).toEqual(["/img/collage/list-0009.webp?v=6&render=2"]);
    view.unmount();
    // A tile drawn afresh on this visit (the feed met again) starts from the one last shown.
    const again = render(art(7));
    expect(
      [...again.container.querySelectorAll(".art--collage img")].map((img) =>
        img.getAttribute("src"),
      ),
    ).toEqual([
      "/img/collage/list-0009.webp?v=6&render=2",
      "/img/collage/list-0009.webp?v=7&render=2",
    ]);
  });

  it("still shows the cover over a collage", () => {
    const { container } = render(
      <ListArt
        cover="https://img/cover.jpg"
        previews={["https://img/a.jpg", "https://img/b.jpg"]}
        collage="/img/collage/list-0001.webp?v=5"
        tierColors={[]}
      />,
    );
    expect(container.querySelector(".art--collage")).toBeNull();
    expect(container.querySelector(".art--cover img")).toHaveAttribute(
      "src",
      "https://img/cover.jpg",
    );
  });

  // A new browser's first page wakes the site's function with every collage at
  // once, and a few may fail: each is asked for once more before the tile falls
  // back to its pictures one by one (Danylo, 27.11).
  /** To be read by a canvas, then plainly: only then has a picture failed (MediaImage.tsx). */
  const failTwice = (container: HTMLElement) => {
    for (let time = 0; time < 2; time++)
      fireEvent.error(container.querySelector(".art--collage img")!);
  };

  it("asks for a collage once more before going back to the pictures one by one", () => {
    vi.useFakeTimers();
    const { container } = render(
      <ListArt
        cover={null}
        previews={["https://img/a.jpg", "https://img/b.jpg"]}
        collage="/img/collage/list-0001.webp?v=5"
        tierColors={[]}
      />,
    );
    failTwice(container);
    // Still the collage's tile, waiting, not the mosaic.
    expect(container.querySelector(".art--collage")).not.toBeNull();
    expect(container.querySelector(".art--mosaic")).toBeNull();
    act(() => vi.advanceTimersByTime(COLLAGE_RETRY_MS));
    const again = container.querySelector(".art--collage img")!;
    expect(again).toHaveAttribute("src", "/img/collage/list-0001.webp?v=5&render=2&again=1");
    failTwice(container);
    expect(container.querySelector(".art--collage")).toBeNull();
    expect(container.querySelector(".art--mosaic")).toHaveAttribute("data-count", "2");
    expect(Array.from(container.querySelectorAll("img"), (img) => img.getAttribute("src"))).toEqual(
      ["https://img/a.jpg", "https://img/b.jpg"],
    );
  });

  it("keeps the collage that came on its second try", () => {
    vi.useFakeTimers();
    const { container } = render(
      <ListArt
        cover={null}
        previews={["https://img/a.jpg", "https://img/b.jpg"]}
        collage="/img/collage/list-0002.webp?v=1"
        tierColors={[]}
      />,
    );
    failTwice(container);
    act(() => vi.advanceTimersByTime(COLLAGE_RETRY_MS));
    fireEvent.load(container.querySelector(".art--collage img")!);
    expect(container.querySelector(".art--collage")).not.toHaveClass("art--waiting");
    expect(container.querySelector(".art--mosaic")).toBeNull();
  });

  // Danylo, 15.12: a first open of Your lists showed rainbow tier stripes over
  // boards whose pictures were only slow, then the pictures one by one, the
  // mosaic changing its layout with each.
  // Danylo, 15.12: a first open of Your lists showed rainbow tier stripes over
  // boards whose pictures were only slow, then the pictures one by one, the
  // mosaic changing its layout with each. The Designer, 15.12: wait for all up
  // to 8 s in the final layout, show them together, an empty place for one
  // that has not come, stripes only when there are no pictures or all failed.
  describe("a tile while its pictures come", () => {
    const glue = { owner: "me", board: "cold" };
    const six = Array.from({ length: 6 }, (_, i) => `https://img/cold-${i}.jpg`);
    const ownMosaic = (pictures: string[] = six) =>
      render(<ListArt cover={null} previews={pictures} tierColors={["#aa22cc"]} glue={glue} />);
    const mosaicOf = (container: HTMLElement) => container.querySelector(".art--mosaic")!;
    const shownIn = (container: HTMLElement) =>
      container.querySelectorAll(".art--mosaic > .art__cell.art__shown").length;
    const layoutOf = (container: HTMLElement) => [
      mosaicOf(container).getAttribute("data-slots"),
      mosaicOf(container).getAttribute("data-count"),
      mosaicOf(container).querySelectorAll(":scope > .art__cell").length,
    ];
    /** Each picture of a board's own is asked for readable first, then once more plainly. */
    const failAt = (container: HTMLElement, at: number) => {
      fireEvent.error(container.querySelectorAll(".art--mosaic img")[at]!);
      fireEvent.error(container.querySelectorAll(".art--mosaic img")[at]!);
    };

    /** An observer the test moves onto the screen; none is on it until then. */
    class Screen {
      static made: Screen[] = [];
      readonly targets: Element[] = [];
      private readonly report: IntersectionObserverCallback;
      constructor(report: IntersectionObserverCallback) {
        this.report = report;
        Screen.made.push(this);
      }
      observe(target: Element) {
        this.targets.push(target);
      }
      unobserve(target: Element) {
        this.targets.splice(this.targets.indexOf(target), 1);
      }
      disconnect() {
        this.targets.length = 0;
      }
      static showAll() {
        for (const observer of Screen.made)
          observer.report(
            observer.targets.map((target) => ({ target, isIntersecting: true })) as never,
            observer as never,
          );
      }
    }

    it("lays a board's tile out for all its pictures at once and shows them together, never one by one", () => {
      vi.useFakeTimers();
      try {
        const { container } = ownMosaic();
        const images = Array.from(container.querySelectorAll("img"));
        expect(images).toHaveLength(6);
        expect(mosaicOf(container)).toHaveClass("art--waiting");
        expect(layoutOf(container)).toEqual(["6", "6", 6]);
        for (const image of images.slice(0, 5)) {
          fireEvent.load(image);
          expect(shownIn(container)).toBe(0);
          expect(layoutOf(container)).toEqual(["6", "6", 6]);
          expect(mosaicOf(container)).toHaveClass("art--waiting");
        }
        fireEvent.load(images[5]!);
        expect(shownIn(container)).toBe(6);
        expect(layoutOf(container)).toEqual(["6", "6", 6]);
        expect(mosaicOf(container)).not.toHaveClass("art--waiting");
        expect(container.querySelector(".art--stripes")).toBeNull();
      } finally {
        vi.useRealTimers();
      }
    });

    it("after 8 s shows those come in the same grid, the missing one an empty place it fades into later", () => {
      vi.useFakeTimers();
      try {
        const { container } = ownMosaic();
        const images = Array.from(container.querySelectorAll("img"));
        for (const image of images.slice(0, 5)) fireEvent.load(image);
        act(() => vi.advanceTimersByTime(PICTURE_WAIT_MS - 1));
        expect(shownIn(container)).toBe(0);
        expect(mosaicOf(container)).toHaveClass("art--waiting");
        act(() => vi.advanceTimersByTime(1));
        expect(shownIn(container)).toBe(5);
        expect(images[4]!.parentElement).toHaveClass("art__shown");
        expect(images[5]!.parentElement).not.toHaveClass("art__shown");
        expect(layoutOf(container)).toEqual(["6", "6", 6]);
        expect(mosaicOf(container)).not.toHaveClass("art--waiting");
        // The late one comes into its own place; the grid stays.
        fireEvent.load(images[5]!);
        expect(images[5]!.parentElement).toHaveClass("art__shown");
        expect(layoutOf(container)).toEqual(["6", "6", 6]);
      } finally {
        vi.useRealTimers();
      }
    });

    it("with nothing come in 8 s and nothing failed, stops shimmering on a quiet surface and still shows them as they come", () => {
      vi.useFakeTimers();
      try {
        const { container } = ownMosaic(six.slice(0, 3));
        const [a, b] = Array.from(container.querySelectorAll("img"));
        act(() => vi.advanceTimersByTime(PICTURE_WAIT_MS * 3));
        expect(container.querySelector(".art--stripes")).toBeNull();
        expect(mosaicOf(container)).not.toHaveClass("art--waiting");
        expect(shownIn(container)).toBe(0);
        expect(layoutOf(container)).toEqual(["3", "3", 3]);
        fireEvent.load(a!);
        expect(a!.parentElement).toHaveClass("art__shown");
        fireEvent.load(b!);
        expect(shownIn(container)).toBe(2);
        expect(layoutOf(container)).toEqual(["3", "3", 3]);
      } finally {
        vi.useRealTimers();
      }
    });

    it("keeps a failed picture's place empty and shows the rest together once the others have come", () => {
      const { container } = ownMosaic(six.slice(0, 3));
      const images = Array.from(container.querySelectorAll("img"));
      failAt(container, 1);
      fireEvent.load(images[0]!);
      expect(shownIn(container)).toBe(0);
      fireEvent.load(container.querySelectorAll(".art--mosaic img")[2]!);
      expect(shownIn(container)).toBe(2);
      expect(container.querySelectorAll(".art__cell")[1]).not.toHaveClass("art__shown");
      expect(layoutOf(container)).toEqual(["3", "3", 3]);
      expect(mosaicOf(container)).not.toHaveClass("art--waiting");
    });

    it("shows the tier colours only once every picture has failed, not for a slow line", () => {
      vi.useFakeTimers();
      try {
        const { container } = ownMosaic(six.slice(0, 3));
        act(() => vi.advanceTimersByTime(PICTURE_WAIT_MS * 2));
        failAt(container, 0);
        failAt(container, 1);
        expect(container.querySelector(".art--stripes")).toBeNull();
        failAt(container, 2);
        expect(container.querySelector(".art--stripes")).not.toBeNull();
      } finally {
        vi.useRealTimers();
      }
    });

    it("counts its 8 s from when it is first on the screen, not from when it was drawn", () => {
      vi.useFakeTimers();
      Screen.made = [];
      vi.stubGlobal("IntersectionObserver", Screen);
      try {
        const cover = render(
          <ListArt
            cover="https://img/slow-cover.jpg"
            previews={["https://img/x.jpg", "https://img/y.jpg"]}
            tierColors={[]}
            glue={{ owner: "me", board: "below" }}
          />,
        );
        const mosaic = ownMosaic(six.slice(0, 2));
        fireEvent.load(mosaic.container.querySelector("img")!);
        // Below the screen for a while: the cover is not given up, nothing shown half.
        act(() => vi.advanceTimersByTime(PICTURE_WAIT_MS * 2));
        expect(cover.container.querySelector(".art__fallback")).toBeNull();
        expect(cover.container.querySelector(".art--cover")).toHaveClass("art--waiting");
        expect(shownIn(mosaic.container)).toBe(0);
        act(() => Screen.showAll());
        act(() => vi.advanceTimersByTime(PICTURE_WAIT_MS - 1));
        expect(cover.container.querySelector(".art__fallback")).toBeNull();
        expect(shownIn(mosaic.container)).toBe(0);
        act(() => vi.advanceTimersByTime(1));
        // On the screen 8 s: the cards stand in for the cover, the one come shows.
        expect(cover.container.querySelector(".art__fallback")).not.toBeNull();
        expect(shownIn(mosaic.container)).toBe(1);
        expect(layoutOf(mosaic.container)).toEqual(["2", "2", 2]);
      } finally {
        vi.useRealTimers();
      }
    });

    it("keeps a published board's collage waiting until it fails or 8 s have gone, not 2.5 s", () => {
      vi.useFakeTimers();
      try {
        const { container } = render(
          <ListArt
            cover={null}
            previews={["https://img/x.jpg", "https://img/y.jpg"]}
            collage="/img/collage/slow.webp?v=1"
            tierColors={[]}
            glue={{ owner: "me", board: "published" }}
          />,
        );
        act(() => vi.advanceTimersByTime(PICTURE_WAIT_MS - 1));
        expect(container.querySelector(".art__fallback")).toBeNull();
        expect(container.querySelector(".art--collage")).toHaveClass("art--waiting");
        act(() => vi.advanceTimersByTime(1));
        expect(container.querySelector(".art__fallback .art--mosaic")).not.toBeNull();
      } finally {
        vi.useRealTimers();
      }
    });

    it("lets a feed cover that has not come in 8 s rest on a quiet surface, and still fades it in", () => {
      vi.useFakeTimers();
      try {
        const { container } = render(
          <ListArt cover="https://img/slow-cover.jpg" previews={[]} tierColors={["#aa22cc"]} />,
        );
        expect(container.querySelector(".art--cover")).toHaveClass("art--waiting");
        act(() => vi.advanceTimersByTime(PICTURE_WAIT_MS));
        expect(container.querySelector(".art--cover")).not.toHaveClass("art--waiting");
        expect(container.querySelector(".art--stripes")).toBeNull();
        fireEvent.load(container.querySelector("img")!);
        expect(container.querySelector(".art--cover > .art__shown")).not.toBeNull();
      } finally {
        vi.useRealTimers();
      }
    });

    it("draws a feed tile's mosaic the same way: its pictures together, in their final layout", () => {
      const { container } = render(<ListArt cover={null} previews={six} tierColors={[]} />);
      const images = Array.from(container.querySelectorAll("img"));
      fireEvent.load(images[0]!);
      expect(shownIn(container)).toBe(0);
      expect(layoutOf(container)).toEqual(["6", "6", 6]);
      expect(mosaicOf(container)).toHaveClass("art--waiting");
      for (const image of images.slice(1)) fireEvent.load(image);
      expect(shownIn(container)).toBe(6);
    });
  });

  it("uses the board photos when its chosen cover fails and restores a late chosen cover", () => {
    const { container } = render(
      <ListArt
        cover="https://img/missing-cover"
        previews={["https://img/missing-cover", "https://img/available"]}
        tierColors={[]}
        glue={{ owner: "me", board: "manual" }}
      />,
    );
    const cover = container.querySelector("img")!;
    fireEvent.error(cover);
    const other = container.querySelector(".art__fallback img")!;
    expect(other).toHaveAttribute("src", "https://img/available");
    fireEvent.load(other);
    expect(other.parentElement).toHaveClass("art__shown");
    fireEvent.load(cover);
    expect(container.querySelector(".art__fallback")).toBeNull();
    expect(container.querySelector(".art__shown img")).toBe(cover);
  });

  it("draws a feed tile's mosaic from its cards' small copies, a board's own from the originals", () => {
    const own = "https://tieryourlife.com/img/original/published/L1/p1";
    const { container } = render(
      <ListArt cover={null} previews={[own, "https://img/b.jpg"]} tierColors={[]} />,
    );
    expect(container.querySelector(".art--mosaic img")).toHaveAttribute(
      "src",
      "/img/400/published/L1/p1?v=3",
    );
  });

  it("falls back to a titled tile with at most five tier colours along the bottom", () => {
    render(
      <ListArt
        cover={null}
        previews={[]}
        tierColors={["#b03a32", "#c06a25", "#a98b1f", "#3f7f55", "#3c6e99", "#000000"]}
        title="Every A24 film, ranked"
      />,
    );
    const tile = screen.getByRole("img", { name: "Every A24 film, ranked" });
    expect(tile).toHaveClass("art--titled");
    expect(tile.querySelector(".art__title")).toHaveTextContent("Every A24 film, ranked");
    expect(tile.querySelectorAll(".art__bars span")).toHaveLength(5);
    expect(tile.querySelectorAll(".art__bars span")[0]).toHaveStyle({ backgroundColor: "#b03a32" });
    // B's old olive is drawn as the new gold (artboard 54).
    expect(tile.querySelectorAll(".art__bars span")[2]).toHaveStyle({ backgroundColor: "#B88A00" });
  });

  it("is a bare tile when a list has nothing at all, not even a title", () => {
    render(<ListArt cover={null} previews={[]} tierColors={[]} />);
    const tile = screen.getByRole("img", { name: "No picture" });
    expect(tile).toHaveClass("art--titled");
    expect(tile.querySelector(".art__title")).toBeNull();
    expect(tile.querySelector(".art__bars")).toBeNull();
  });

  it("asks for a first tile's pictures at once, the lead's before the rest, the others when near", () => {
    const pictures = ["https://img/a.jpg", "https://img/b.jpg"];
    const { container, rerender } = render(
      <ListArt cover={null} previews={pictures} tierColors={[]} first lead />,
    );
    for (const img of Array.from(container.querySelectorAll("img"))) {
      expect(img).toHaveAttribute("loading", "eager");
      expect(img).toHaveAttribute("fetchpriority", "high");
    }
    // A first tile after the lead: at once, but not with the lead's priority (audit WB28).
    rerender(<ListArt cover={null} previews={pictures} tierColors={[]} first />);
    for (const img of Array.from(container.querySelectorAll("img"))) {
      expect(img).toHaveAttribute("loading", "eager");
      expect(img).not.toHaveAttribute("fetchpriority");
    }
    rerender(<ListArt cover={null} previews={pictures} tierColors={[]} />);
    for (const img of Array.from(container.querySelectorAll("img"))) {
      expect(img).toHaveAttribute("loading", "lazy");
      expect(img).not.toHaveAttribute("fetchpriority");
    }
    rerender(
      <ListArt cover="https://img/c.jpg" previews={[]} collage={null} tierColors={[]} first lead />,
    );
    expect(container.querySelector("img")).toHaveAttribute("fetchpriority", "high");
  });

  describe("a board's mosaic glued on this device", () => {
    let made = 0;
    const objectUrls = () => {
      URL.createObjectURL = vi.fn(() => `blob:glued-${++made}`);
      URL.revokeObjectURL = vi.fn();
    };

    it("shows the kept picture alone, asking for none of the board's pictures", async () => {
      objectUrls();
      laidOut();
      resetGluedForTests({
        shelf: keptOn({ [boardKey()]: new Blob(["webp"]) }),
        drawing: canvas(),
      });
      const { container } = render(
        <ListArt
          cover={null}
          previews={boardPictures}
          tierColors={[]}
          glue={{ owner: "me", board: "board-1" }}
        />,
      );
      // Looking for it: the quiet surface, no picture asked for.
      expect(container.querySelector(".art")).toHaveClass("art--waiting");
      expect(container.querySelectorAll("img")).toHaveLength(0);
      await waitFor(() => expect(container.querySelectorAll("img")).toHaveLength(1));
      const glued = container.querySelector("img")!;
      expect(glued.getAttribute("src")).toMatch(/^blob:glued-/);
      expect(container.querySelector(".art--collage")).toHaveClass("art--waiting");
      fireEvent.load(glued);
      expect(container.querySelector(".art--collage")).not.toHaveClass("art--waiting");
    });

    it("shows the mosaic when none is kept, and glues it once every picture has come", async () => {
      objectUrls();
      laidOut();
      const shelf = keptOn();
      const drawing = canvas();
      resetGluedForTests({ shelf, drawing });
      const { container } = render(
        <ListArt
          cover={null}
          previews={boardPictures}
          tierColors={[]}
          glue={{ owner: "me", board: "board-1" }}
        />,
      );
      await waitFor(() => expect(container.querySelectorAll(".art--mosaic img")).toHaveLength(3));
      const [a, b, c] = Array.from(container.querySelectorAll("img"));
      fireEvent.load(a!);
      fireEvent.load(b!);
      await act(gluedSettled);
      expect(drawing.written).toBe(0);
      fireEvent.load(c!);
      await act(gluedSettled);
      expect(drawing.written).toBe(1);
      expect(shelf.kept.has(boardKey())).toBe(true);
      // The tile stays as it is; the picture is for the next time.
      expect(container.querySelectorAll(".art--mosaic img")).toHaveLength(3);
    });

    /** A collage kept for a tile 240 wide at 1x is on the screen; `change` makes the tile another. */
    const redrawnAfter = async (
      change: (tile: { width: number; height: number }, tell: () => void) => void,
      expected: { width: number; height: number; scale?: number },
    ) => {
      objectUrls();
      const tile = { width: 240, height: 132 };
      vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
        () => ({ ...tile }) as DOMRect,
      );
      const watching: (() => void)[] = [];
      vi.stubGlobal(
        "ResizeObserver",
        class {
          constructor(told: () => void) {
            watching.push(told);
          }
          observe() {}
          disconnect() {}
        },
      );
      const shelf = keptOn({ [boardKey()]: new Blob(["webp"]) });
      const drawing = canvas();
      resetGluedForTests({ shelf, drawing });
      const { container } = render(
        <ListArt
          cover={null}
          previews={boardPictures}
          tierColors={[]}
          glue={{ owner: "me", board: "board-1" }}
        />,
      );
      await waitFor(() => expect(container.querySelectorAll("img")).toHaveLength(1));
      const small = container.querySelector("img")!;
      fireEvent.load(small);
      act(() => change(tile, () => watching.forEach((told) => told())));
      // The one there was stands in while the board's pictures come anew, sharp enough for the tile.
      await waitFor(() => expect(container.querySelectorAll(".art__cell img")).toHaveLength(3));
      expect(container.querySelector(".art__before img")).toHaveAttribute(
        "src",
        small.getAttribute("src"),
      );
      expect(drawing.written).toBe(0);
      for (const cell of container.querySelectorAll(".art__cell img")) fireEvent.load(cell);
      await act(gluedSettled);
      expect(drawing.written).toBe(1);
      expect(shelf.kept.has(boardKey(expected))).toBe(true);
      await waitFor(() => expect(container.querySelector(".art__before")).toBeNull());
    };

    it("draws its collage anew when its window grows, not the narrow one stretched", async () => {
      await redrawnAfter(
        (tile, tell) => {
          tile.width = 400;
          tile.height = 220;
          tell();
        },
        { width: 400, height: 220 },
      );
    });

    it("draws its collage anew when the page is zoomed from 1x to 2x", async () => {
      await redrawnAfter(
        () => {
          vi.stubGlobal("devicePixelRatio", 2);
          window.dispatchEvent(new Event("resize"));
        },
        { width: 240, height: 132, scale: 2 },
      );
    });

    it("goes back to the mosaic when the kept picture will not show", async () => {
      objectUrls();
      laidOut();
      const shelf = keptOn({ [boardKey()]: new Blob(["bad"]) });
      resetGluedForTests({ shelf, drawing: canvas() });
      const { container } = render(
        <ListArt
          cover={null}
          previews={boardPictures}
          tierColors={[]}
          glue={{ owner: "me", board: "board-1" }}
        />,
      );
      await waitFor(() => expect(container.querySelectorAll("img")).toHaveLength(1));
      fireEvent.error(container.querySelector("img")!);
      expect(container.querySelectorAll(".art--mosaic img")).toHaveLength(3);
      await waitFor(() => expect(shelf.kept.size).toBe(0));
    });

    // Danylo, live, 04.12: films added to a board, its tile on Your lists went
    // grey and loaded its pictures one by one, its collage drawn anew.
    it("keeps the board's collage until the one for its changed pictures has come whole, never a grey tile", async () => {
      objectUrls();
      laidOut();
      resetGluedForTests({
        shelf: keptOn({ [boardKey()]: new Blob(["webp"]) }),
        drawing: canvas(),
      });
      const glue = { owner: "me", board: "board-1" };
      const first = render(
        <ListArt cover={null} previews={boardPictures} tierColors={[]} glue={glue} />,
      );
      await waitFor(() => expect(first.container.querySelectorAll("img")).toHaveLength(1));
      const kept = first.container.querySelector("img")!.getAttribute("src");
      fireEvent.load(first.container.querySelector("img")!);
      first.unmount();
      // A film added on the board: Your lists draws its tile for the new pictures.
      const added = [...boardPictures, "https://img/d.jpg"];
      const { container } = render(
        <ListArt cover={null} previews={added} tierColors={[]} glue={glue} />,
      );
      // Looking for a picture kept for them: the board's collage meanwhile.
      expect(container.querySelector(".art")).not.toHaveClass("art--waiting");
      expect(container.querySelector(".art__before img")).toHaveAttribute("src", kept);
      // None kept: the new mosaic comes under it, its pictures shown together once all have.
      await waitFor(() => expect(container.querySelectorAll(".art__cell img")).toHaveLength(4));
      expect(container.querySelector(".art__before img")).toHaveAttribute("src", kept);
      expect(container.querySelector(".art--mosaic")).not.toHaveClass("art--waiting");
      const cells = [...container.querySelectorAll(".art__cell img")];
      for (const cell of cells.slice(0, 3)) fireEvent.load(cell);
      expect(container.querySelectorAll(".art__cell.art__shown")).toHaveLength(0);
      fireEvent.load(cells[3]!);
      expect(container.querySelectorAll(".art__cell.art__shown")).toHaveLength(4);
      expect(container.querySelector(".art__before img")).toHaveAttribute("src", kept);
      // The old one goes once the new one has faded in over it.
      await waitFor(() => expect(container.querySelector(".art__before")).toBeNull());
      expect(container.querySelectorAll(".art__cell.art__shown")).toHaveLength(4);
    });

    it("keeps a published board's collage, the same picture, while its edited pictures are drawn", async () => {
      objectUrls();
      laidOut();
      resetGluedForTests({ shelf: keptOn(), drawing: canvas() });
      const glue = { owner: "me", board: "board-1" };
      const view = render(
        <ListArt
          cover={null}
          previews={boardPictures}
          collage="/img/collage/pub-1.webp?v=5"
          tierColors={[]}
          glue={glue}
        />,
      );
      const published = view.container.querySelector("img")!;
      fireEvent.load(published);
      // A card added: the board is ahead of its publication, its own pictures drawn instead.
      view.rerender(
        <ListArt
          cover={null}
          previews={[...boardPictures, "https://img/d.jpg"]}
          tierColors={[]}
          glue={glue}
        />,
      );
      expect(view.container.querySelector(".art")).not.toHaveClass("art--waiting");
      expect(view.container.querySelector(".art__before img")).toBe(published);
      await waitFor(() =>
        expect(view.container.querySelectorAll(".art__cell img")).toHaveLength(4),
      );
      expect(view.container.querySelector(".art__before img")).toBe(published);
    });

    it("draws nothing anew when the board changes but its collage's pictures do not", async () => {
      objectUrls();
      laidOut();
      resetGluedForTests({
        shelf: keptOn({ [boardKey()]: new Blob(["webp"]) }),
        drawing: canvas(),
      });
      const glue = { owner: "me", board: "board-1" };
      const view = render(
        <ListArt cover={null} previews={boardPictures} tierColors={[]} glue={glue} />,
      );
      await waitFor(() => expect(view.container.querySelectorAll("img")).toHaveLength(1));
      const glued = view.container.querySelector("img")!;
      fireEvent.load(glued);
      // A card moved further down: the first pictures are the same, in the same order.
      view.rerender(
        <ListArt cover={null} previews={[...boardPictures]} tierColors={[]} glue={glue} />,
      );
      expect(view.container.querySelectorAll("img")).toHaveLength(1);
      expect(view.container.querySelector("img")).toBe(glued);
      expect(glued.parentElement).toHaveClass("art__shown");
    });

    it("keeps the cover, one picture or a tile not laid out as they were", () => {
      resetGluedForTests({ shelf: keptOn(), drawing: canvas() });
      const glue = { owner: "me", board: "board-1" };
      const { container, rerender } = render(
        <ListArt cover={null} previews={boardPictures} tierColors={[]} glue={glue} />,
      );
      expect(container.querySelectorAll(".art--mosaic img")).toHaveLength(3);
      rerender(
        <ListArt
          cover="https://img/cover.jpg"
          previews={boardPictures}
          tierColors={[]}
          glue={glue}
        />,
      );
      expect(container.querySelector(".art--cover img")).not.toBeNull();
      laidOut();
      rerender(
        <ListArt cover={null} previews={["https://img/a.jpg"]} tierColors={[]} glue={glue} />,
      );
      expect(container.querySelectorAll(".art--mosaic img")).toHaveLength(1);
    });

    /**
     * The browser's own canvas, as far as gluing uses it: every image has come
     * at 4 × 3 once [came] is called, a bitmap is made of it, and the canvas
     * writes a picture. Nothing is asked of the network: a fetch is counted.
     */
    function browserCanvas() {
      const fetched = vi.fn(async () => {
        throw new Error("Asked for again");
      });
      vi.stubGlobal("fetch", fetched);
      const bitmaps = vi.fn(
        async (_from: unknown) =>
          ({ width: 4, height: 3, close: () => undefined }) as unknown as ImageBitmap,
      );
      vi.stubGlobal("createImageBitmap", bitmaps);
      vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
        drawImage: () => undefined,
      } as unknown as CanvasRenderingContext2D);
      vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((done) =>
        done(new Blob(["webp"], { type: "image/webp" })),
      );
      const came = () => {
        vi.spyOn(HTMLImageElement.prototype, "complete", "get").mockReturnValue(true);
        vi.spyOn(HTMLImageElement.prototype, "naturalWidth", "get").mockReturnValue(4);
        vi.spyOn(HTMLImageElement.prototype, "naturalHeight", "get").mockReturnValue(3);
      };
      return { fetched, bitmaps, came };
    }

    // QA, 04.12: a board of four films on Your lists asked for eight pictures,
    // each poster twice and at w500, once by the tile and once more to glue it.
    it("glues the collage from the pictures its tile shows, each asked for once at a cell's size", async () => {
      objectUrls();
      laidOut();
      const { fetched, bitmaps, came } = browserCanvas();
      const shelf = keptOn();
      resetGluedForTests({ shelf });
      const films = ["a", "b", "c", "d"].map((id) => `https://image.tmdb.org/t/p/w500/${id}.jpg`);
      const { container } = render(
        <ListArt
          cover={null}
          previews={films}
          tierColors={[]}
          glue={{ owner: "me", board: "board-1" }}
        />,
      );
      await waitFor(() => expect(container.querySelectorAll(".art--mosaic img")).toHaveLength(4));
      const cells = [...container.querySelectorAll("img")];
      came();
      for (const cell of cells) fireEvent.load(cell);
      await act(gluedSettled);
      // Glued from the tile's own images, none asked for again.
      expect(fetched).not.toHaveBeenCalled();
      expect(bitmaps.mock.calls.map(([from]) => from)).toEqual(cells);
      expect(shelf.kept.size).toBe(1);
      // A cell's copy, not the full poster, asked for so a canvas may read it.
      expect(cells.map((cell) => cell.getAttribute("src"))).toEqual(
        ["a", "b", "c", "d"].map((id) => `https://image.tmdb.org/t/p/w342/${id}.jpg?cors=1`),
      );
      for (const cell of cells) expect(cell).toHaveAttribute("crossorigin", "anonymous");
    });

    it("asks once more plainly for a picture its site will not let be read, shows it and glues nothing", async () => {
      objectUrls();
      laidOut();
      const { fetched, bitmaps, came } = browserCanvas();
      const shelf = keptOn();
      resetGluedForTests({ shelf });
      const closed = ["https://closed.test/1.jpg", "https://closed.test/2.jpg"];
      const glue = { owner: "me", board: "board-1" };
      const first = render(<ListArt cover={null} previews={closed} tierColors={[]} glue={glue} />);
      await waitFor(() =>
        expect(first.container.querySelectorAll(".art--mosaic img")).toHaveLength(2),
      );
      const [refused, other] = [...first.container.querySelectorAll("img")];
      expect(refused).toHaveAttribute("crossorigin", "anonymous");
      fireEvent.error(refused!);
      // A new image for the plain try, the tile still waiting for it, no cell broken.
      const again = first.container.querySelector("img")!;
      expect(again).not.toBe(refused);
      expect(again).not.toHaveAttribute("crossorigin");
      expect(again).toHaveAttribute("src", closed[0]);
      expect(first.container.querySelector(".art--mosaic")).toHaveClass("art--waiting");
      came();
      fireEvent.load(again);
      fireEvent.error(other!);
      const otherAgain = first.container.querySelectorAll("img")[1]!;
      fireEvent.load(otherAgain);
      expect(first.container.querySelectorAll(".art__cell.art__shown")).toHaveLength(2);
      await act(gluedSettled);
      expect(fetched).not.toHaveBeenCalled();
      expect(bitmaps).not.toHaveBeenCalled();
      expect(shelf.kept.size).toBe(0);
      first.unmount();
      // Another tile of the same site on this visit asks for it plainly at once.
      const { container } = render(
        <ListArt
          cover={null}
          previews={["https://closed.test/3.jpg", "https://image.tmdb.org/t/p/w500/a.jpg"]}
          tierColors={[]}
          glue={{ owner: "me", board: "board-2" }}
        />,
      );
      await waitFor(() => expect(container.querySelectorAll(".art--mosaic img")).toHaveLength(2));
      const [plainly, readable] = [...container.querySelectorAll("img")];
      expect(plainly).not.toHaveAttribute("crossorigin");
      expect(readable).toHaveAttribute("crossorigin", "anonymous");
    });
  });
});

import { fireEvent, render } from "@testing-library/react";
import { Profiler } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FocusedPicture } from "./FocusedPicture";

describe("FocusedPicture", () => {
  afterEach(() => vi.restoreAllMocks());

  // Danylo, 29.11: some tiles wore the browser's broken-picture frame while loading.
  it("is transparent until its picture has come, and stays so when it fails", () => {
    const { container, rerender } = render(<FocusedPicture src="https://img/a.jpg" focus={null} />);
    const picture = container.querySelector("img")!;
    expect(picture.style.opacity).toBe("0");
    fireEvent.error(picture);
    expect(picture.style.opacity).toBe("0");
    rerender(<FocusedPicture src="https://img/b.jpg" focus={null} />);
    const next = container.querySelector("img")!;
    expect(next.style.opacity).toBe("0");
    Object.defineProperty(next, "naturalWidth", { value: 600 });
    Object.defineProperty(next, "naturalHeight", { value: 900 });
    fireEvent.load(next);
    expect(next.style.opacity).toBe("");
  });

  it("is drawn once until its picture comes, whatever shape its box takes", () => {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
      width: 160,
      height: 100,
    } as DOMRect);
    const draws = vi.fn();
    render(
      <Profiler id="picture" onRender={draws}>
        <FocusedPicture src="https://img/c.jpg" focus={null} />
      </Profiler>,
    );
    expect(draws).toHaveBeenCalledTimes(1);
  });

  it("covers its box as before without a focus, a wide picture in the middle", () => {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
      width: 160,
      height: 100,
    } as DOMRect);
    const { container } = render(<FocusedPicture src="https://img/c.jpg" focus={null} />);
    const picture = container.querySelector("img")!;
    expect(picture).toHaveAttribute("src", "https://img/c.jpg");
    Object.defineProperty(picture, "naturalWidth", { value: 1600 });
    Object.defineProperty(picture, "naturalHeight", { value: 900 });
    fireEvent.load(picture);
    expect(picture.style.position).toBe("");
  });

  it("shows a tall picture without a focus high, at y 0.35 (SPEC, second round)", () => {
    // A 16:10 tile, 160 × 100, over a 1000 × 1500 portrait: a frame 1000 × 625,
    // its middle 525 down, so it starts 212.5 down: 34% of its height above the box.
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
      width: 160,
      height: 100,
    } as DOMRect);
    const { container } = render(<FocusedPicture src="https://img/c.jpg" focus={null} />);
    const picture = container.querySelector("img")!;
    Object.defineProperty(picture, "naturalWidth", { value: 1000 });
    Object.defineProperty(picture, "naturalHeight", { value: 1500 });
    fireEvent.load(picture);
    expect(picture.style.top).toBe("-34%");
    expect(picture.style.position).toBe("absolute");
  });

  it("cuts the picture by the shared formula for its box's shape, its class on the box", () => {
    // A 16:10 tile, 160 × 100.
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
      width: 160,
      height: 100,
    } as DOMRect);
    const { container } = render(
      <FocusedPicture
        src="https://img/c.jpg"
        className="topic-art"
        focus={{ x: 0.5, y: 0.15, zoom: 1 }}
      />,
    );
    const box = container.querySelector(".focused-picture");
    expect(box).toHaveClass("topic-art");
    const picture = container.querySelector("img")!;
    expect(picture).not.toHaveClass("topic-art");
    // A 1000 × 1500 portrait: the frame is the whole width, 625 high, from the top.
    Object.defineProperty(picture, "naturalWidth", { value: 1000 });
    Object.defineProperty(picture, "naturalHeight", { value: 1500 });
    fireEvent.load(picture);
    expect(picture.style.left).toBe("0%");
    expect(picture.style.top).toBe("0%");
    expect(picture.style.width).toBe("100%");
    expect(picture.style.height).toBe("240%");
    expect(picture.style.position).toBe("absolute");
  });
  // Danylo, live, 04.12: a card moved to another row, or lifted under the
  // pointer, is drawn anew, and its picture went grey until its load event.
  it("draws a picture that has come again at once, placed at the size it came at", () => {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
      width: 160,
      height: 100,
    } as DOMRect);
    const first = render(<FocusedPicture src="https://img/d.jpg" focus={null} loading="lazy" />);
    const picture = first.container.querySelector("img")!;
    Object.defineProperty(picture, "naturalWidth", { value: 1000 });
    Object.defineProperty(picture, "naturalHeight", { value: 1500 });
    fireEvent.load(picture);
    first.unmount();
    const again = render(<FocusedPicture src="https://img/d.jpg" focus={null} loading="lazy" />);
    const drawn = again.container.querySelector("img")!;
    expect(drawn.style.opacity).toBe("");
    expect(drawn.style.top).toBe("-34%");
    // In the browser already: asked for at once, not when a lazy picture's turn comes.
    expect(drawn).not.toHaveAttribute("loading");
    // Another address waits for its own load as before.
    again.rerender(<FocusedPicture src="https://img/e.jpg" focus={null} loading="lazy" />);
    const other = again.container.querySelector("img")!;
    expect(other.style.opacity).toBe("0");
    expect(other).toHaveAttribute("loading", "lazy");
  });

  it("waits again for a picture that failed after it had come", () => {
    const first = render(<FocusedPicture src="https://img/f.jpg" focus={null} />);
    fireEvent.load(first.container.querySelector("img")!);
    first.unmount();
    const again = render(<FocusedPicture src="https://img/f.jpg" focus={null} />);
    fireEvent.error(again.container.querySelector("img")!);
    expect(again.container.querySelector("img")!.style.opacity).toBe("0");
    again.unmount();
    const third = render(<FocusedPicture src="https://img/f.jpg" focus={null} />);
    expect(third.container.querySelector("img")!.style.opacity).toBe("0");
  });

  // Danylo, live, 24.12: a card just added went black for a second as its address changed.
  it("goes on showing the picture from its old address until the new one has come", () => {
    const old = { src: "https://img/moved-from.jpg" };
    const { container, rerender } = render(<FocusedPicture {...old} focus={null} />);
    const first = container.querySelector("img")!;
    Object.defineProperty(first, "naturalWidth", { value: 600 });
    Object.defineProperty(first, "naturalHeight", { value: 900 });
    fireEvent.load(first);
    rerender(<FocusedPicture src="https://img/moved-to.jpg" before={old} focus={null} />);
    const [still, next] = container.querySelectorAll("img");
    expect(still).toBe(first);
    expect(still!.style.opacity).toBe("");
    expect(next!.style.opacity).toBe("0");
    fireEvent.load(next!);
    expect([...container.querySelectorAll("img")]).toEqual([next]);
    expect(next!.style.opacity).toBe("");
  });

  it("draws nothing from an old address that never came", () => {
    const before = { src: "https://img/never-came.jpg" };
    const { container } = render(
      <FocusedPicture src="https://img/new.jpg" before={before} focus={null} />,
    );
    expect(container.querySelectorAll("img")).toHaveLength(1);
  });
});

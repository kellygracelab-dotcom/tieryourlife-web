import { act, fireEvent, render } from "@testing-library/react";
import { useRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MediaImage } from "./MediaImage";
import { AT_MOST_MS, freshScreen, PictureTurn, resetPictureTurn, useTurn } from "./pictureTurn";

/** A card at a height on the page, its picture inside. */
function Card({ top, name }: { top: number; name: string }) {
  const box = useRef<HTMLDivElement>(null);
  const turn = useTurn(box);
  return (
    <PictureTurn value={turn}>
      <div ref={box} data-top={top}>
        <MediaImage src={`https://example.com/${name}.jpg`} alt={name} />
      </div>
    </PictureTurn>
  );
}

const asked = (view: ReturnType<typeof render>, name: string) =>
  view.getByAltText(name).getAttribute("src");

describe("pictures on the screen first", () => {
  beforeEach(() => {
    resetPictureTurn();
    vi.useFakeTimers();
    // Laid out: each card 200 high at its top, on a 390 × 800 screen.
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
      this: HTMLElement,
    ) {
      const top = Number(this.dataset.top ?? Number.NaN);
      return Number.isNaN(top) ? new DOMRect(0, 0, 0, 0) : new DOMRect(0, top, 180, 200);
    });
    vi.stubGlobal("innerWidth", 390);
    vi.stubGlobal("innerHeight", 800);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    resetPictureTurn();
  });

  it("asks for those below the screen only once those on it have come (QA W4, 29.11)", () => {
    const view = render(
      <>
        <Card top={100} name="seen" />
        <Card top={1600} name="below" />
      </>,
    );
    expect(asked(view, "seen")).toBe("https://example.com/seen.jpg");
    expect(asked(view, "below")).toBeNull();
    act(() => vi.advanceTimersByTime(10));
    expect(asked(view, "below")).toBeNull();
    fireEvent.load(view.getByAltText("seen"));
    act(() => vi.advanceTimersByTime(0));
    expect(asked(view, "below")).toBe("https://example.com/below.jpg");
    // The rest of the visit asks for every picture at once.
    const later = render(<Card top={3000} name="next page" />);
    expect(asked(later, "next page")).toBe("https://example.com/next page.jpg");
  });

  it("does not keep the rest back longer than a while for a slow one, nor when it fails", () => {
    const slow = render(
      <>
        <Card top={0} name="slow" />
        <Card top={1200} name="below" />
      </>,
    );
    act(() => vi.advanceTimersByTime(AT_MOST_MS - 1));
    expect(asked(slow, "below")).toBeNull();
    act(() => vi.advanceTimersByTime(1));
    expect(asked(slow, "below")).toBe("https://example.com/below.jpg");
    slow.unmount();
    resetPictureTurn();
    const failing = render(
      <>
        <Card top={0} name="broken" />
        <Card top={1200} name="below" />
      </>,
    );
    fireEvent.error(failing.getByAltText("broken"));
    act(() => vi.advanceTimersByTime(0));
    expect(asked(failing, "below")).toBe("https://example.com/below.jpg");
  });

  // Coordinator, 29.11: a list's 117 cards were asked for at once when one
  // came from Community, its screen's among them, and a new region waited 5-6 s.
  it("gives a list's page its own first screen after Community opened the way", () => {
    const home = render(
      <>
        <Card top={100} name="home seen" />
        <Card top={1600} name="home below" />
      </>,
    );
    const left = home.getByAltText("home seen");
    act(() => vi.advanceTimersByTime(0));
    fireEvent.load(left);
    act(() => vi.advanceTimersByTime(0));
    expect(asked(home, "home below")).toBe("https://example.com/home below.jpg");
    home.unmount();

    freshScreen("list:a");
    const list = render(
      <>
        <Card top={100} name="card on screen" />
        <Card top={1600} name="card below" />
      </>,
    );
    expect(asked(list, "card on screen")).toBe("https://example.com/card on screen.jpg");
    expect(asked(list, "card below")).toBeNull();
    // A picture of the page left behind coming late does not let the rest go.
    fireEvent.load(left);
    act(() => vi.advanceTimersByTime(0));
    expect(asked(list, "card below")).toBeNull();
    fireEvent.load(list.getByAltText("card on screen"));
    act(() => vi.advanceTimersByTime(0));
    expect(asked(list, "card below")).toBe("https://example.com/card below.jpg");
    // The same list drawn again changes nothing.
    freshScreen("list:a");
    expect(asked(list, "card below")).toBe("https://example.com/card below.jpg");
  });

  it("asks at once when nothing is on the screen to wait for, or beside it in a row", () => {
    const view = render(<Card top={2000} name="alone below" />);
    expect(asked(view, "alone below")).toBeNull();
    act(() => vi.advanceTimersByTime(0));
    expect(asked(view, "alone below")).toBe("https://example.com/alone below.jpg");
  });
});

import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useInSight } from "./stickyBar";
import { usePoolBelow } from "./usePoolBelow";

/** An observer the test moves by hand: jsdom has no layout to cross. */
class FakeObserver {
  static last: FakeObserver | null = null;
  readonly observed: Element[] = [];
  private readonly report: IntersectionObserverCallback;
  constructor(report: IntersectionObserverCallback) {
    this.report = report;
    FakeObserver.last = this;
  }
  observe(target: Element) {
    this.observed.push(target);
  }
  disconnect() {}
  unobserve() {}
  takeRecords() {
    return [];
  }
  /** The card now `top` from the window's top, the window 600 high; several are told of at once, oldest first. */
  move(...tops: number[]) {
    const target = this.observed[0]!;
    this.report(
      tops.map(
        (top) =>
          ({
            target,
            isIntersecting: top < 600,
            intersectionRatio: top < 600 ? 1 : 0,
            boundingClientRect: { top } as DOMRectReadOnly,
            rootBounds: { bottom: 600 } as DOMRectReadOnly,
          }) as IntersectionObserverEntry,
      ),
      this as unknown as IntersectionObserver,
    );
  }
}

function Board({ active = true }: { active?: boolean }) {
  const pool = useRef<HTMLDivElement>(null);
  const { below, goToPool } = usePoolBelow(pool, active, 0);
  return (
    <>
      <p>{below ? <button onClick={goToPool}>Pick a card</button> : "0 of 2 placed"}</p>
      <div ref={pool}>
        <button data-item="0">Maths</button>
        <button data-item="1">Physics</button>
      </div>
    </>
  );
}

function Bar() {
  const pool = useRef<HTMLDivElement>(null);
  const seen = useInSight(pool, ".pool__add");
  return (
    <>
      <p>{String(seen)}</p>
      <div ref={pool}>
        <button className="pool__add">Add</button>
      </div>
    </>
  );
}

// A window resized and scrolled within one frame: + Add was missing from the head, or stayed in it (27.12.2026).
describe("several sightings told of at once", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    FakeObserver.last = null;
  });

  it("the pool's own Add is where the last of them says", () => {
    vi.stubGlobal("IntersectionObserver", FakeObserver);
    render(<Bar />);
    act(() => FakeObserver.last!.move(100, 700));
    expect(screen.getByText("false")).toBeInTheDocument();
    act(() => FakeObserver.last!.move(700, 100));
    expect(screen.getByText("true")).toBeInTheDocument();
  });

  it("and so is the pool's first card", () => {
    vi.stubGlobal("IntersectionObserver", FakeObserver);
    render(<Board />);
    act(() => FakeObserver.last!.move(100, 700));
    expect(screen.getByRole("button", { name: "Pick a card" })).toBeInTheDocument();
    act(() => FakeObserver.last!.move(700, 100));
    expect(screen.getByText("0 of 2 placed")).toBeInTheDocument();
  });
});

describe("Pick a card ↓ (audit WU05, designer D01)", () => {
  const scrollIntoView = HTMLElement.prototype.scrollIntoView;
  afterEach(() => {
    vi.unstubAllGlobals();
    FakeObserver.last = null;
    HTMLElement.prototype.scrollIntoView = scrollIntoView;
  });

  it("stands in for the count while the pool's first card is under the window, and takes the focus to it", async () => {
    vi.stubGlobal("IntersectionObserver", FakeObserver);
    const scrolled = vi.fn();
    HTMLElement.prototype.scrollIntoView = scrolled;
    render(<Board />);
    expect(screen.getByText("0 of 2 placed")).toBeInTheDocument();
    expect(FakeObserver.last?.observed[0]).toBe(screen.getByRole("button", { name: "Maths" }));

    act(() => FakeObserver.last!.move(900));
    await userEvent.click(screen.getByRole("button", { name: "Pick a card" }));
    expect(scrolled).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Maths" })).toHaveFocus();

    // In sight, the count is a count again.
    act(() => FakeObserver.last!.move(300));
    expect(screen.queryByRole("button", { name: "Pick a card" })).toBeNull();
    expect(screen.getByText("0 of 2 placed")).toBeInTheDocument();
  });

  it("says nothing of a card above the window, nor watches a pool with nothing to place", () => {
    vi.stubGlobal("IntersectionObserver", FakeObserver);
    const { rerender } = render(<Board />);
    act(() => FakeObserver.last!.move(-200));
    expect(screen.queryByRole("button", { name: "Pick a card" })).toBeNull();
    FakeObserver.last = null;
    rerender(<Board active={false} />);
    expect(FakeObserver.last).toBeNull();
    expect(screen.getByText("0 of 2 placed")).toBeInTheDocument();
  });
});

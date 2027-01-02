import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PublishedList } from "../../api/types";
import { TOUCH_HOLD_MS } from "./drag";
import { MemoryRouter } from "react-router";
import { RankingBoard } from "./RankingBoard";

vi.mock("../../lib/api", () => ({
  noteTake: vi.fn(),
  keepListRanking: vi.fn(async () => undefined),
  rearrangeRanking: vi.fn(async () => ({ code: "abcdefgh" })),
  rankingStillThere: vi.fn(async () => true),
}));
import type { HitTest } from "./useTileDrag";

const list: PublishedList = {
  id: "abc",
  title: "Films",
  authorUid: "u1",
  authorName: "danylo",
  authorPhotoUrl: null,
  category: "film_tv",
  itemCount: 2,
  coverImageUrl: null,
  previewImages: [],
  tierColors: [],
  updatedAt: 0,
  takeCount: 0,
  tiers: [
    { label: "S", caption: null, colorLight: "#b03a32", colorDark: "#f1948c" },
    { label: "A", caption: null, colorLight: "#c06a25", colorDark: "#e9a867" },
  ],
  items: [
    { title: "Anora", imageUrl: "https://img/anora.jpg", tierIndex: null },
    { title: "Conclave", imageUrl: null, tierIndex: null },
  ],
};

// jsdom has no layout, so the hit test is told what lies under the pointer.
let under: Element | null = null;
const hitTest: HitTest = () => under;

const tierRow = (label: string) => screen.getByRole("list", { name: label }).parentElement!;
const poolBox = () => screen.getByRole("heading", { level: 2 }).closest(".pool")!;
const card = (title: string) => screen.getByRole("button", { name: title });

// jsdom has no PointerEvent, so a mouse event carries the pointer type by hand.
const pointer = (
  type: string,
  target: Element | Window,
  x: number,
  y: number,
  extra: { button?: number; pointerType?: string; pointerId?: number } = {},
) => {
  const event = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    clientX: x,
    clientY: y,
    button: extra.button ?? 0,
  });
  Object.defineProperty(event, "pointerType", { value: extra.pointerType ?? "mouse" });
  if (extra.pointerId !== undefined) {
    Object.defineProperty(event, "pointerId", { value: extra.pointerId });
  }
  return fireEvent(target, event);
};

beforeEach(() => {
  vi.useFakeTimers();
  under = null;
});

afterEach(() => {
  // What a test left for later runs now, as the next task would: the guard on the click after a drag.
  vi.runOnlyPendingTimers();
  vi.useRealTimers();
});

describe("dragging a card", () => {
  it("drops a card on a tier with the mouse and lifts it while it travels", () => {
    render(
      <MemoryRouter>
        <RankingBoard list={list} hitTest={hitTest} />
      </MemoryRouter>,
    );
    pointer("pointerdown", card("Anora"), 10, 10, { button: 0 });
    pointer("pointermove", window, 12, 10);
    expect(card("Anora")).not.toHaveClass("tile--lifted");

    under = tierRow("S");
    pointer("pointermove", window, 40, 40);
    expect(card("Anora")).toHaveClass("tile--lifted");
    expect(tierRow("S")).toHaveClass("tier--target");
    // Grabbed 10px into a tile that jsdom lays out at the origin, so the ghost trails by that much.
    expect(document.querySelector(".ghost")).toHaveStyle({
      transform: "translate(30px, 30px) rotate(-4deg) scale(1.06)",
    });

    pointer("pointerup", window, 40, 40);
    expect(
      within(screen.getByRole("list", { name: "S" })).getByRole("button", { name: "Anora" }),
    ).toBeInTheDocument();
    expect(document.querySelector(".ghost")).toBeNull();
    expect(screen.getByText(/of 2 placed/)).toHaveTextContent("1 of 2 placed");
  });

  it("follows only the pointer that took the card up", () => {
    render(
      <MemoryRouter>
        <RankingBoard list={list} hitTest={hitTest} />
      </MemoryRouter>,
    );
    pointer("pointerdown", card("Anora"), 10, 10, { pointerId: 7 });
    under = tierRow("S");
    pointer("pointermove", window, 40, 40, { pointerId: 7 });
    expect(tierRow("S")).toHaveClass("tier--target");
    // The mouse, moved by the browser as the page scrolled under a finger: the card stays.
    under = tierRow("A");
    pointer("pointermove", window, 200, 90, { pointerId: 1 });
    expect(tierRow("S")).toHaveClass("tier--target");
    expect(document.querySelector(".ghost")).toHaveStyle({
      transform: "translate(30px, 30px) rotate(-4deg) scale(1.06)",
    });
    pointer("pointerup", window, 200, 90, { pointerId: 1 });
    expect(document.querySelector(".ghost")).not.toBeNull();
    under = tierRow("S");
    pointer("pointerup", window, 40, 40, { pointerId: 7 });
    expect(
      within(screen.getByRole("list", { name: "S" })).getByRole("button", { name: "Anora" }),
    ).toBeInTheDocument();
  });

  // A quick flick: the move that starts the drag and the release arrive before
  // React has committed anything. The card used to fall back into the pool.
  it("drops the card even when the release comes before React has drawn the drag", async () => {
    render(
      <MemoryRouter>
        <RankingBoard list={list} hitTest={hitTest} />
      </MemoryRouter>,
    );
    pointer("pointerdown", card("Anora"), 10, 10, { button: 0 });
    under = tierRow("S");
    const raw = (type: string, x: number, y: number) => {
      const event = new MouseEvent(type, { bubbles: true, clientX: x, clientY: y, button: 0 });
      Object.defineProperty(event, "pointerType", { value: "mouse" });
      window.dispatchEvent(event);
    };
    await act(async () => {
      raw("pointermove", 40, 40);
      raw("pointermove", 60, 60);
      raw("pointerup", 60, 60);
    });
    expect(
      within(screen.getByRole("list", { name: "S" })).getByRole("button", { name: "Anora" }),
    ).toBeInTheDocument();
    expect(document.querySelector(".ghost")).toBeNull();
  });

  it("moves a card along its own row, the other making room for it as it goes", () => {
    render(
      <MemoryRouter>
        <RankingBoard list={list} hitTest={hitTest} />
      </MemoryRouter>,
    );
    // Both cards in S, Anora first; jsdom is told where each tile is.
    for (const title of ["Anora", "Conclave"]) {
      pointer("pointerdown", card(title), 10, 10, { button: 0 });
      under = tierRow("S");
      pointer("pointermove", window, 300, 40);
      pointer("pointerup", window, 300, 40);
    }
    const order = () =>
      within(screen.getByRole("list", { name: "S" }))
        .getAllByRole("button")
        .map((tile) => tile.getAttribute("aria-label"));
    expect(order()).toEqual(["Anora", "Conclave"]);
    const lay = (title: string, left: number) => {
      within(screen.getByRole("list", { name: "S" })).getByRole("button", {
        name: title,
      }).getBoundingClientRect = () => ({ left, right: left + 64, top: 0, bottom: 90 }) as DOMRect;
    };
    lay("Anora", 0);
    lay("Conclave", 74);

    // Anora picked up and carried past Conclave's middle: it stands there at
    // once, faded, before it is let go; no bar marks the place.
    pointer("pointerdown", within(tierRow("S")).getByRole("button", { name: "Anora" }), 10, 10);
    under = tierRow("S");
    pointer("pointermove", window, 120, 40);
    expect(order()).toEqual(["Conclave", "Anora"]);
    expect(within(tierRow("S")).getByRole("button", { name: "Anora" })).toHaveClass("tile--lifted");
    pointer("pointerup", window, 120, 40);
    expect(order()).toEqual(["Conclave", "Anora"]);
    const anora = within(tierRow("S")).getByRole("button", { name: "Anora" });
    expect(anora).not.toHaveClass("tile--lifted");
    // The release was over Anora itself, and the browser's click after it picks nothing.
    fireEvent.click(anora);
    expect(anora).toHaveAttribute("aria-pressed", "false");

    // And back to the start, before Conclave.
    lay("Conclave", 0);
    lay("Anora", 74);
    pointer("pointerdown", within(tierRow("S")).getByRole("button", { name: "Anora" }), 80, 10);
    under = tierRow("S");
    pointer("pointermove", window, 5, 40);
    expect(order()).toEqual(["Anora", "Conclave"]);
    pointer("pointerup", window, 5, 40);
    expect(order()).toEqual(["Anora", "Conclave"]);
  });

  it("stands a card from elsewhere faded where it would land, as a card moved along its row", () => {
    render(
      <MemoryRouter>
        <RankingBoard list={list} hitTest={hitTest} />
      </MemoryRouter>,
    );
    const inA = () => within(screen.getByRole("list", { name: "A" })).queryAllByRole("button");
    const inPool = () => [...poolBox().querySelectorAll<HTMLElement>(".pool__items [data-item]")];
    const named = (tiles: HTMLElement[]) => tiles.map((tile) => tile.getAttribute("aria-label"));
    pointer("pointerdown", card("Anora"), 10, 10, { button: 0 });
    under = tierRow("A");
    pointer("pointermove", window, 300, 40);
    // In the row, faded, and gone from the pool it came from.
    expect(named(inA())).toEqual(["Anora"]);
    expect(inA()[0]).toHaveClass("tile--lifted");
    expect(named(inPool())).not.toContain("Anora");
    // Back over the pool, it is back there and gone from the row.
    under = poolBox();
    pointer("pointermove", window, 300, 400);
    expect(inA()).toEqual([]);
    expect(named(inPool())).toContain("Anora");
    // Over nothing, between two rows, it stays out of them all: had it come
    // back to the pool there, the pool would move at every crossing.
    under = null;
    pointer("pointermove", window, 900, 900);
    expect(inA()).toEqual([]);
    expect(named(inPool())).not.toContain("Anora");
    under = tierRow("A");
    pointer("pointermove", window, 300, 40);
    pointer("pointerup", window, 300, 40);
    expect(named(inA())).toEqual(["Anora"]);
    expect(inA()[0]).not.toHaveClass("tile--lifted");
    expect(named(inPool())).not.toContain("Anora");
  });

  it("reads again what is under a still pointer once the board is drawn for the drag", () => {
    // The rows move as the card stands in: under the same point, now the pool.
    let reads = 0;
    const shifting: HitTest = () => (reads++ === 0 ? tierRow("A") : poolBox());
    render(
      <MemoryRouter>
        <RankingBoard list={list} hitTest={shifting} />
      </MemoryRouter>,
    );
    pointer("pointerdown", card("Anora"), 10, 10, { button: 0 });
    pointer("pointermove", window, 300, 40);
    expect(poolBox()).toHaveClass("pool--target");
    expect(tierRow("A")).not.toHaveClass("tier--target");
    // Once for a place of the pointer: the drawings cannot take turns.
    const after = reads;
    expect(after).toBeLessThanOrEqual(3);
    pointer("pointerup", window, 300, 40);
    expect(within(screen.getByRole("list", { name: "A" })).queryAllByRole("button")).toEqual([]);
  });

  it("does nothing when let go outside every target, or on a right button", () => {
    render(
      <MemoryRouter>
        <RankingBoard list={list} hitTest={hitTest} />
      </MemoryRouter>,
    );
    pointer("pointerdown", card("Anora"), 10, 10, { button: 2 });
    pointer("pointermove", window, 80, 80);
    expect(document.querySelector(".ghost")).toBeNull();

    pointer("pointerdown", card("Anora"), 10, 10, { button: 0 });
    pointer("pointermove", window, 80, 80);
    expect(document.querySelector(".ghost")).not.toBeNull();
    pointer("pointerup", window, 80, 80);
    expect(screen.getByText(/of 2 placed/)).toHaveTextContent("0 of 2 placed");
  });

  it("sends a placed card back to the pool when dropped there, and cancels cleanly", () => {
    render(
      <MemoryRouter>
        <RankingBoard list={list} hitTest={hitTest} />
      </MemoryRouter>,
    );
    fireEvent.click(card("Conclave"));
    fireEvent.click(tierRow("A"));
    expect(screen.getByText(/of 2 placed/)).toHaveTextContent("1 of 2 placed");

    pointer("pointerdown", card("Conclave"), 10, 10, { button: 0 });
    under = poolBox();
    pointer("pointermove", window, 50, 300);
    expect(poolBox()).toHaveClass("pool--target");
    pointer("pointerup", window, 50, 300);
    expect(screen.getByText(/of 2 placed/)).toHaveTextContent("0 of 2 placed");

    pointer("pointerdown", card("Conclave"), 10, 10, { button: 0 });
    pointer("pointermove", window, 50, 300);
    pointer("pointercancel", window, 50, 300);
    expect(document.querySelector(".ghost")).toBeNull();
    expect(screen.getByText(/of 2 placed/)).toHaveTextContent("0 of 2 placed");
  });

  it("lets a finger scroll but drags after a hold", () => {
    render(
      <MemoryRouter>
        <RankingBoard list={list} hitTest={hitTest} />
      </MemoryRouter>,
    );
    pointer("pointerdown", card("Anora"), 10, 10, { button: 0, pointerType: "touch" });
    pointer("pointermove", window, 10, 40);
    act(() => {
      vi.advanceTimersByTime(TOUCH_HOLD_MS + 10);
    });
    expect(document.querySelector(".ghost")).toBeNull();

    under = tierRow("A");
    const touchedTile = card("Anora");
    pointer("pointerdown", touchedTile, 10, 10, { button: 0, pointerType: "touch" });
    act(() => {
      vi.advanceTimersByTime(TOUCH_HOLD_MS + 10);
    });
    expect(document.querySelector(".ghost")).not.toBeNull();
    const touchMove = new Event("touchmove", { bubbles: true, cancelable: true });
    touchedTile.dispatchEvent(touchMove);
    expect(touchMove.defaultPrevented).toBe(true);

    pointer("pointermove", window, 12, 50);
    pointer("pointerup", window, 12, 50);
    expect(
      within(screen.getByRole("list", { name: "A" })).getByRole("button", { name: "Anora" }),
    ).toBeInTheDocument();
  });

  it.each(["touchend", "touchcancel"])(
    "never leaves a card in the air: %s ends a drag whose pointerup did not come",
    (type) => {
      vi.useFakeTimers();
      let under: Element | null = null;
      render(
        <MemoryRouter>
          <RankingBoard list={list} hitTest={() => under} />
        </MemoryRouter>,
      );
      under = tierRow("A");
      const tile = card("Anora");
      pointer("pointerdown", tile, 10, 10, { button: 0, pointerType: "touch" });
      act(() => {
        vi.advanceTimersByTime(TOUCH_HOLD_MS + 10);
      });
      pointer("pointermove", window, 12, 50);
      expect(document.querySelector(".ghost")).not.toBeNull();
      // Another finger still on the card: the drag goes on.
      const ended = (fingers: number) =>
        act(() => {
          const event = new Event(type, { bubbles: true });
          Object.defineProperty(event, "targetTouches", { value: { length: fingers } });
          tile.dispatchEvent(event);
        });
      ended(1);
      expect(document.querySelector(".ghost")).not.toBeNull();
      ended(0);
      expect(document.querySelector(".ghost")).toBeNull();
      const inA = within(screen.getByRole("list", { name: "A" }));
      // Let go, it lies where the finger was; taken away by the phone, it is back in its place.
      expect(inA.queryAllByRole("button", { name: "Anora" })).toHaveLength(
        type === "touchend" ? 1 : 0,
      );
    },
  );
});

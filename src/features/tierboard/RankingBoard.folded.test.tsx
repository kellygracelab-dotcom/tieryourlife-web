import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PublishedList } from "../../api/types";
import { memoryStore } from "../../lib/storage";
import { RankingBoard } from "./RankingBoard";

// The tray of a phone with every card placed (UX review of 23.12, item 7).

const list: PublishedList = {
  id: "folded",
  title: "Films",
  authorUid: "u1",
  authorName: "danylo",
  authorPhotoUrl: null,
  category: "other",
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
  items: ["Alien", "Brazil"].map((title) => ({ title, imageUrl: null, tierIndex: null })),
};

const had = { width: window.innerWidth, height: window.innerHeight };
/** A finger for its pointer, as a phone; a mouse otherwise. */
const pointer = (finger: boolean) =>
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: finger && query.includes("coarse"),
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
beforeEach(() => {
  Object.assign(window, { innerWidth: 390, innerHeight: 780 });
  pointer(true);
});
afterEach(() => {
  Object.assign(window, { innerWidth: had.width, innerHeight: had.height });
  vi.unstubAllGlobals();
});

const line = () => document.querySelector<HTMLElement>(".tray-line");
/** What the board says aloud, the card's move first and then the tray. */
const said = () =>
  [...document.querySelectorAll("p.visually-hidden[aria-live=polite]")].map((p) => p.textContent);
const card = (name: string) => screen.getByRole("button", { name });
const open = () =>
  render(
    <MemoryRouter>
      <RankingBoard list={list} store={memoryStore()} trayShare={<button>Share</button>} />
    </MemoryRouter>,
  );

/** Both cards into S. */
async function placeAll() {
  await userEvent.click(card("Alien"));
  await userEvent.keyboard("11");
  expect(line()).not.toBeNull();
}

describe("a phone's tray with every card placed", () => {
  it("is one line: All placed, with no number, and Undo, said aloud as it folds", async () => {
    open();
    expect(line()).toBeNull();
    expect(said()).not.toContain("All placed");
    await placeAll();
    expect(line()).toHaveTextContent(/All placed/);
    expect(line()).not.toHaveTextContent(/\d/);
    expect(said()).toEqual(expect.arrayContaining(["Brazil in S", "All placed"]));
    // One Undo on the page: the bar's moved into the line.
    expect(screen.getAllByRole("button", { name: "Undo" })).toHaveLength(1);
    expect(within(line()!).getByRole("button", { name: "Undo" })).toBeInTheDocument();
  });

  it("opens again as Undo brings a card back, and the focus stays on Undo", async () => {
    open();
    await placeAll();
    within(line()!).getByRole("button", { name: "Undo" }).focus();
    await userEvent.keyboard("{Enter}");
    expect(line()).toBeNull();
    expect(screen.getByRole("heading", { name: /Cards left · 1/ })).toBeInTheDocument();
    // The one in the bar now.
    expect(screen.getByRole("button", { name: "Undo" })).toHaveFocus();
    expect(said()).not.toContain("All placed");
  });

  it("keeps the page's Share hidden while the head's own shows", async () => {
    open();
    expect(screen.queryByRole("button", { name: "Share" })).toBeNull();
    await placeAll();
    const slot = document.querySelector(".tray-line__share");
    expect(slot).not.toHaveClass("tray-line__share--on");
  });

  it("has Undo in the line for a mouse too: the tray is docked in any narrow window", async () => {
    pointer(false);
    open();
    await placeAll();
    expect(within(line()!).getByRole("button", { name: "Undo" })).toBeEnabled();
  });

  it("leaves Undo in the bar of a low window with a mouse, whose tray is down the page", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query === "(max-height: 420px)",
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    open();
    await placeAll();
    expect(within(line()!).queryByRole("button", { name: "Undo" })).toBeNull();
    expect(
      within(document.querySelector<HTMLElement>(".ranking__bar")!).getByRole("button", {
        name: "Undo",
      }),
    ).toBeEnabled();
  });

  it("does not fold on a computer", async () => {
    Object.assign(window, { innerWidth: 1280, innerHeight: 900 });
    open();
    await userEvent.click(card("Alien"));
    await userEvent.keyboard("11");
    expect(line()).toBeNull();
    expect(screen.getByText("All 2 placed")).toBeInTheDocument();
  });
});

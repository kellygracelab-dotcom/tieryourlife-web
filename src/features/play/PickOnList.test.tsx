import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { boardOf, type PlayTier } from "./board";
import { MIN_CHOSEN } from "./chosen";
import { PickOnList } from "./PickOnList";

const tier = (id: string, caption: string | null, cardIds: string[]): PlayTier => ({
  id,
  label: id.toUpperCase(),
  caption,
  colorLight: "#b03a32",
  colorDark: "#f1948c",
  cardIds,
});
const cards = Array.from({ length: 9 }, (_, i) => ({
  id: `c${i}`,
  name: `Card ${i}`,
  imageUrl: null,
}));
// S: 0 to 3, A: 4 and 5, B empty, Cards left: 6 to 8.
const board = boardOf(cards, [
  tier("s", "Masterpieces", ["c0", "c1", "c2", "c3"]),
  tier("a", null, ["c4", "c5"]),
  tier("b", null, []),
]);

function show(initial: string[] = []) {
  const onPlay = vi.fn();
  const onLeave = vi.fn();
  render(<PickOnList board={board} initial={new Set(initial)} onPlay={onPlay} onLeave={onLeave} />);
  return { onPlay, onLeave };
}
const card = (n: number) => screen.getByRole("button", { name: `Card ${n}` });
const s = () => screen.getByRole("button", { name: "S · Masterpieces · 4 cards" });
const play = () => screen.getByRole("button", { name: /^Play/ });
const picked = () =>
  screen
    .queryAllByRole("button", { pressed: true })
    .map((el) => el.getAttribute("aria-label"))
    .filter((name) => name?.startsWith("Card"));

describe("Pick on the list", () => {
  it("picks cards by a press and lets them go by another", async () => {
    show();
    expect(screen.getByRole("dialog", { name: "Pick cards to play" })).toBeInTheDocument();
    expect(card(0)).toHaveAttribute("aria-pressed", "false");
    await userEvent.click(card(0));
    await userEvent.click(card(7));
    expect(picked()).toEqual(["Card 0", "Card 7"]);
    expect(screen.getByRole("status")).toHaveTextContent("2 selected");
    await userEvent.click(card(0));
    expect(picked()).toEqual(["Card 7"]);
  });

  it("takes a whole tier by its letter, completing it first", async () => {
    show(["c1"]);
    expect(s()).toHaveAttribute("aria-pressed", "mixed");
    await userEvent.click(s());
    expect(s()).toHaveAttribute("aria-pressed", "true");
    expect(picked()).toHaveLength(4);
    await userEvent.click(s());
    expect(s()).toHaveAttribute("aria-pressed", "false");
    expect(picked()).toHaveLength(0);
    // A tier with no caption is a Tier; an empty one is nothing to press.
    expect(screen.getByRole("button", { name: "Tier A · 2 cards" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Tier B/ })).not.toBeInTheDocument();
  });

  it("takes all of Cards left, and all of the board, and lets them go", async () => {
    show();
    const pool = within(screen.getByRole("region", { name: "Cards left" }));
    await userEvent.click(pool.getByRole("button", { name: "Select all 3" }));
    expect(picked()).toEqual(["Card 6", "Card 7", "Card 8"]);
    await userEvent.click(screen.getByRole("button", { name: "Select all" }));
    expect(screen.getByRole("status")).toHaveTextContent("9 selected");
    await userEvent.click(pool.getByRole("button", { name: "Clear selection" }));
    expect(screen.getByRole("status")).toHaveTextContent("6 selected");
  });

  it("says the usual hint at none, the rule at too few, and starts from enough", async () => {
    const { onPlay } = show();
    const few = `Pick at least ${MIN_CHOSEN} cards.`;
    expect(screen.getByText(/^(Tap|Click) cards, or a tier/)).toBeInTheDocument();
    expect(play()).toHaveTextContent(/^Play$/);
    expect(play()).toBeDisabled();
    await userEvent.click(card(0));
    expect(screen.getByText(few)).toBeInTheDocument();
    await userEvent.click(card(4));
    expect(screen.getByText(few)).toBeInTheDocument();
    expect(play()).toBeDisabled();
    expect(play()).toHaveAccessibleDescription(few);
    await userEvent.click(card(8));
    expect(screen.queryByText(few)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Play 3 cards" }));
    expect([...onPlay.mock.lastCall![0]].sort()).toEqual(["c0", "c4", "c8"]);
  });

  it("picks the run from the card pressed last with Shift, over the tiers too", async () => {
    show();
    const user = userEvent.setup();
    await user.click(card(2));
    await user.keyboard("{Shift>}");
    await user.click(card(5));
    await user.keyboard("{/Shift}");
    expect(picked()).toEqual(["Card 2", "Card 3", "Card 4", "Card 5"]);
    // The run only adds, and the next one starts where this one ended.
    await user.keyboard("{Shift>}");
    await user.click(card(3));
    await user.keyboard("{/Shift}");
    expect(picked()).toHaveLength(4);
  });

  it("is all in reach of the keyboard, and no key of it gets to the page", async () => {
    const page = vi.fn();
    window.addEventListener("keydown", page);
    const { onLeave } = show();
    await userEvent.tab();
    expect(screen.getByRole("button", { name: "Close" })).toHaveFocus();
    await userEvent.tab();
    expect(screen.getByRole("button", { name: "Select all" })).toHaveFocus();
    await userEvent.tab();
    expect(s()).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    expect(s()).toHaveAttribute("aria-pressed", "true");
    await userEvent.tab();
    expect(card(0)).toHaveFocus();
    await userEvent.keyboard("{ArrowRight}");
    expect(card(1)).toHaveFocus();
    await userEvent.keyboard(" ");
    expect(card(1)).toHaveAttribute("aria-pressed", "false");
    const keys = page.mock.calls.map(([event]) => (event as KeyboardEvent).key);
    expect(keys.every((key) => key === "Tab")).toBe(true);
    await userEvent.keyboard("{Escape}");
    expect(onLeave).toHaveBeenCalled();
    window.removeEventListener("keydown", page);
  });
});

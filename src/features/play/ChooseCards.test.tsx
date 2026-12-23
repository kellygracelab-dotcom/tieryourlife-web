import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { boardOf, type PlayCard, type PlayTier } from "./board";
import { ChooseCards } from "./ChooseCards";
import { EVERYTHING, type Chosen } from "./chosen";

const many = (prefix: string, n: number): PlayCard[] =>
  Array.from({ length: n }, (_, i) => ({
    id: `${prefix}${i}`,
    name: `${prefix} ${i}`,
    imageUrl: null,
  }));

const tier = (id: string, label: string, caption: string | null, cards: PlayCard[]): PlayTier => ({
  id,
  label,
  caption,
  colorLight: "#b03a32",
  colorDark: "#f1948c",
  cardIds: cards.map((card) => card.id),
});

// The deck 22, S 142 (too many for a game), A 30, B empty: 194 cards.
const pool = many("p", 22);
const s = many("s", 142);
const a = many("a", 30);
const board = boardOf(
  [...pool, ...s, ...a],
  [tier("S", "S", "Masterpieces", s), tier("A", "A", null, a), tier("B", "B", null, [])],
);

function show(chosen: Chosen = { kind: "rows", tiers: [], pool: false, keepTier: true }) {
  const onDone = vi.fn();
  const onPick = vi.fn();
  const onCancel = vi.fn();
  render(
    <ChooseCards
      board={board}
      chosen={chosen}
      onDone={onDone}
      onPick={onPick}
      onCancel={onCancel}
    />,
  );
  return { onDone, onPick, onCancel };
}

const continueButton = () => screen.getByRole("button", { name: "Continue" });

describe("choosing cards", () => {
  it("lists the pool, occupied tiers and the exact whole-board count", () => {
    show();
    expect(screen.getByRole("dialog", { name: "Choose cards" })).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Cards left · 22" })).not.toBeChecked();
    expect(screen.getByRole("checkbox", { name: /S Masterpieces/ })).toHaveAccessibleName(
      expect.stringContaining("142 cards"),
    );
    expect(screen.getByRole("checkbox", { name: /^Tier A/ })).toBeInTheDocument();
    expect(screen.queryByRole("checkbox", { name: /^Tier B/ })).not.toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Everything · 194 cards" })).toBeEnabled();
    // Nothing chosen yet on a board too big for one game.
    expect(screen.getByText("0 selected")).toBeInTheDocument();
    expect(continueButton()).toBeDisabled();
  });

  it("counts what is ticked, and goes on with those rows", async () => {
    const { onDone } = show();
    await userEvent.click(screen.getByRole("checkbox", { name: "Cards left · 22" }));
    await userEvent.click(screen.getByRole("checkbox", { name: /^Tier A/ }));
    expect(screen.getByText("52 selected")).toBeInTheDocument();
    // Two rows: no keeping them in a tier.
    expect(screen.queryByRole("switch")).not.toBeInTheDocument();
    await userEvent.click(continueButton());
    expect(onDone).toHaveBeenCalledWith({
      kind: "rows",
      tiers: ["A"],
      pool: true,
      keepTier: false,
    });
  });

  it("samples without replacement from the selected tier and previews the fixed members", async () => {
    const { onDone } = show();
    await userEvent.click(screen.getByRole("checkbox", { name: /S Masterpieces/ }));
    expect(screen.getByText("142 selected")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "128" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "64" }));
    await userEvent.click(screen.getByText("64 picked"));
    const names = screen
      .getAllByRole("listitem")
      .filter((el) => el.closest("details"))
      .map((el) => el.textContent);
    expect(new Set(names).size).toBe(64);
    expect(names.every((n) => n?.startsWith("s "))).toBe(true);
    await userEvent.click(continueButton());
    const selection = onDone.mock.lastCall![0];
    expect(selection.ids).toEqual(names.map((n) => n?.replace(" ", "")));
  });

  it("keeps one tier's cards in it, with no switch to re-tier them", async () => {
    const { onDone } = show();
    await userEvent.click(screen.getByRole("checkbox", { name: /^Tier A/ }));
    expect(screen.queryByRole("switch")).not.toBeInTheDocument();
    await userEvent.click(continueButton());
    expect(onDone).toHaveBeenLastCalledWith({
      kind: "rows",
      tiers: ["A"],
      pool: false,
      keepTier: true,
    });
  });

  it("offers the ranked tiers as one area, written as the tiers that hold a card", async () => {
    const { onDone } = show();
    const ranked = screen.getByRole("checkbox", { name: "Placed · 172 cards" });
    await userEvent.click(ranked);
    expect(screen.getByText("172 selected")).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: /^Tier A/ })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Cards left · 22" })).not.toBeChecked();
    // Random sizes double on, each below the cards there are.
    for (const size of ["16", "32", "64", "128"]) {
      expect(screen.getByRole("button", { name: size })).toBeInTheDocument();
    }
    expect(screen.queryByRole("button", { name: "256" })).not.toBeInTheDocument();
    await userEvent.click(continueButton());
    expect(onDone).toHaveBeenLastCalledWith({
      kind: "rows",
      tiers: ["S", "A"],
      pool: false,
      keepTier: false,
    });
  });

  it("hands what is chosen over to the board for picking", async () => {
    const { onPick, onDone } = show();
    await userEvent.click(screen.getByRole("checkbox", { name: /^Tier A/ }));
    await userEvent.click(screen.getByRole("button", { name: "Pick on the list" }));
    expect(onPick).toHaveBeenCalledWith({
      kind: "rows",
      tiers: ["A"],
      pool: false,
      keepTier: true,
    });
    expect(onDone).not.toHaveBeenCalled();
    // The text list of cards is gone.
    expect(screen.queryByRole("button", { name: "Pick cards" })).not.toBeInTheDocument();
  });

  it("shows the cards picked on the board as a part of it, and lets the whole be taken again", async () => {
    const ids = ["a0", "s0", "p0"];
    const { onDone } = show({ kind: "sample", source: { kind: "all" }, ids });
    expect(screen.getByText("3 selected")).toBeInTheDocument();
    expect(screen.getByText("3 picked")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /^Everything/ }));
    expect(screen.getByText("194 selected")).toBeInTheDocument();
    await userEvent.click(continueButton());
    expect(onDone).toHaveBeenCalledWith({ kind: "all" });
  });

  it("accepts an existing manual selection above 64", async () => {
    const ids = s.slice(0, 91).map((c) => c.id);
    const { onDone } = show({ kind: "picked", tier: "S", ids, keepTier: true });
    expect(screen.getByText("91 selected")).toBeInTheDocument();
    await userEvent.click(continueButton());
    expect(onDone.mock.lastCall![0].ids).toEqual(ids);
  });

  it("starts from everything on a board that fits, and goes on with all of it", async () => {
    const small = boardOf(a.slice(0, 5), [tier("A", "A", null, a.slice(0, 2))]);
    const onDone = vi.fn();
    render(
      <ChooseCards
        board={small}
        chosen={EVERYTHING}
        onDone={onDone}
        onPick={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    expect(screen.getByRole("checkbox", { name: "Everything · 5 cards" })).toBeChecked();
    expect(screen.getByText("5 selected")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("checkbox", { name: "Everything · 5 cards" }));
    expect(screen.getByText("0 selected")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("checkbox", { name: "Everything · 5 cards" }));
    await userEvent.click(continueButton());
    expect(onDone).toHaveBeenCalledWith({ kind: "all" });
  });

  it("cancels, once the sheet has gone out", async () => {
    const { onCancel } = show();
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(onCancel).toHaveBeenCalled());
  });

  it("has a back arrow only when the picker opened it", async () => {
    show();
    expect(screen.queryByRole("button", { name: "Back" })).not.toBeInTheDocument();
    const onBack = vi.fn();
    render(
      <ChooseCards
        board={board}
        chosen={EVERYTHING}
        onDone={vi.fn()}
        onPick={vi.fn()}
        onBack={onBack}
        onCancel={vi.fn()}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(onBack).toHaveBeenCalled();
  });

  it("names a tier by its caption, or as Tier and its letter, beside its band", () => {
    show();
    const named = screen.getByRole("checkbox", { name: /Masterpieces/ }).closest("li")!;
    expect(named.querySelector(".play-row__swatch")).toHaveTextContent("S");
    expect(screen.getByRole("checkbox", { name: /^Tier A/ })).toHaveAccessibleName(
      expect.stringContaining("30 cards"),
    );
  });
});

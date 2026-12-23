import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { boardOf } from "./board";
import { TierPreview } from "./TierPreview";

const ids = Array.from({ length: 40 }, (_, i) => `c${i}`);
const cards = ids.map((id) => ({ id, name: id, imageUrl: null }));
const labels = ["S", "A", "B", "C", "D", "E"];
const board = boardOf(
  cards,
  labels.map((label) => ({
    id: label,
    label,
    caption: null,
    colorLight: "#b03a32",
    colorDark: "#f1948c",
    cardIds: [],
  })),
);
/** The rows drawn with one card dashed, and whether the line about it is there. */
const says = (rows: string[][], dashed: string) => {
  const { unmount } = render(
    <TierPreview rows={rows} board={board} dashed={new Set([dashed])} unsure="Dashed" />,
  );
  const said = screen.queryByText("Dashed") !== null;
  unmount();
  return said;
};

describe("what stands under a game's tiers", () => {
  it("explains a dashed card only while one is in sight", () => {
    const one = [ids.slice(0, 12)];
    expect(says(one, "c0")).toBe(true);
    // Behind the row's "+7".
    expect(says(one, "c11")).toBe(false);
    // In a tier under "and 2 more tiers".
    const six = labels.map((_, i) => [ids[i]!]);
    expect(says(six, "c0")).toBe(true);
    expect(says(six, "c5")).toBe(false);
  });

  it("counts the cards that stay in Cards left, and says nothing of none", () => {
    const show = (left: number) =>
      render(<TierPreview rows={[["c0"]]} board={board} dashed={new Set()} left={left} />);
    show(0);
    expect(screen.queryByText(/Cards left/)).toBeNull();
    show(1);
    expect(screen.getByText("1 card stays in Cards left.")).toBeInTheDocument();
    show(4);
    expect(screen.getByText("4 cards stay in Cards left.")).toBeInTheDocument();
  });
});

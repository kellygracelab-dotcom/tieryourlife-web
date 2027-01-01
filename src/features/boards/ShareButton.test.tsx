import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { addToPool, liveItems, moveItem, newBoard, rankedTiers, type Board } from "./model";
import { hookLine, ShareButton } from "./ShareButton";

const uids = () => {
  let n = 0;
  return () => `u${n++}`;
};

/** Four games in S, one in A. */
const games = (): Board => {
  const next = uids();
  let board = addToPool(
    newBoard("b", "Games", 1, next),
    ["Baldur's Gate 3", "The Witcher 3", "Elden Ring", "Portal 2", "Doom"].map((title) => ({
      title,
      imageUrl: null,
    })),
    1,
    next,
  );
  const [s, a] = rankedTiers(board);
  liveItems(board).forEach((item, n) => {
    board = moveItem(board, item.uid, n < 4 ? s!.uid : a!.uid, 99, 2);
  });
  return board;
};

describe("hookLine", () => {
  it("names the top tier's first three cards and asks", () => {
    expect(hookLine(games())).toBe(
      "My S tier: Baldur's Gate 3, The Witcher 3, Elden Ring. What’s yours?",
    );
  });

  it("asks alone when nothing is placed", () => {
    expect(hookLine(newBoard("b", "Empty", 1, uids()))).toBe("What’s yours?");
  });
});

describe("ShareButton", () => {
  it("is filled for a list that is out, and takes the focus the window hands back (Safari)", async () => {
    const onOpen = vi.fn();
    const { rerender } = render(<ShareButton filled open={false} onOpen={onOpen} />);
    const button = screen.getByRole("button", { name: "Share" });
    expect(button).toHaveClass("btn--filled");
    expect(button).toHaveAttribute("aria-haspopup", "dialog");
    await userEvent.click(button);
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(button).toHaveFocus();
    rerender(<ShareButton filled={false} open onOpen={onOpen} />);
    expect(button).toHaveClass("btn--outlined");
    expect(button).toHaveAttribute("aria-expanded", "true");
  });
});

import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { PublishedItem, PublishedTier } from "../../api/types";
import { viewedCards } from "./cardViewing";
import { PictureView } from "./PictureView";

const tiers: PublishedTier[] = [
  { label: "S", caption: null, colorLight: "#b03a32", colorDark: "#f1948c" },
  { label: "A", caption: null, colorLight: "#c06a25", colorDark: "#e9a867" },
];
const item = (title: string, pictured = true): PublishedItem => ({
  title,
  imageUrl: pictured ? `https://img.test/${title}.jpg` : null,
  tierIndex: null,
});
const items = [item("Fox"), item("Owl"), item("Name only", false), item("Hare")];
// On the board: Owl in S, Name only and Fox in A, Hare left.
const cards = viewedCards(items, tiers, [[1], [2, 0]], [3]);

function open(start = 1) {
  const onClose = vi.fn();
  const tile = document.createElement("button");
  document.body.append(tile);
  render(<PictureView cards={cards} start={start} tileOf={() => tile} onClose={onClose} />);
  return { onClose, view: screen.getByRole("dialog") };
}

describe("a card's picture over the window", () => {
  it("goes by the board's order, tiers first, and passes over a card without a picture", () => {
    expect(cards.map((card) => [card.title, card.tier?.label ?? null])).toEqual([
      ["Owl", "S"],
      ["Fox", "A"],
      ["Hare", null],
    ]);
  });

  it("says the card, its tier and its place, and turns by the arrows no further than its ends", () => {
    const { view } = open();
    expect(view).toHaveAccessibleName("Owl, S, 1 of 3");
    const next = within(view).getByRole("button", { name: "Next picture" });
    const previous = within(view).getByRole("button", { name: "Previous picture" });
    expect(previous).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(previous);
    expect(view).toHaveAccessibleName("Owl, S, 1 of 3");
    fireEvent.click(next);
    expect(view).toHaveAccessibleName("Fox, A, 2 of 3");
    fireEvent.keyDown(next, { key: "ArrowRight" });
    expect(view).toHaveAccessibleName("Hare, Cards left, 3 of 3");
    expect(next).toHaveAttribute("aria-disabled", "true");
    fireEvent.keyDown(next, { key: "ArrowRight" });
    expect(view).toHaveAccessibleName("Hare, Cards left, 3 of 3");
    fireEvent.keyDown(next, { key: "ArrowLeft" });
    expect(view).toHaveAccessibleName("Fox, A, 2 of 3");
  });

  it("keeps its keys from the board under it, and closes by Escape and the cross", () => {
    const heard = vi.fn();
    window.addEventListener("keydown", heard);
    const { view, onClose } = open();
    const cross = within(view).getByRole("button", { name: "Close" });
    expect(cross).toHaveFocus();
    for (const key of ["1", "5", "ArrowRight", "Escape"]) fireEvent.keyDown(cross, { key });
    expect(heard).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.click(cross);
    expect(onClose).toHaveBeenCalledTimes(2);
    window.removeEventListener("keydown", heard);
  });

  it("lets the second click of the double click that opened it go by", () => {
    const { view, onClose } = open();
    const cross = within(view).getByRole("button", { name: "Close" });
    fireEvent.click(cross, { detail: 2 });
    expect(onClose).not.toHaveBeenCalled();
  });

  it("says the card's name where its picture cannot be shown", () => {
    const { view } = open();
    const picture = view.querySelector<HTMLImageElement>(`img[src="https://img.test/Owl.jpg"]`)!;
    fireEvent.error(picture);
    expect(view.querySelector(".picture-view__no-picture")).toHaveTextContent("Owl");
  });
});

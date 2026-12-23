import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { boardOf } from "./board";
import { TierPreview } from "./TierPreview";

/** A card as wide as play.css draws it, letters 0.6 of the type's size; three words to a line's three lines. */
function drawn() {
  const box = HTMLElement.prototype;
  const size = (el: HTMLElement) =>
    parseFloat(el.closest<HTMLElement>(".tier-preview__name")!.style.fontSize);
  vi.spyOn(box, "clientWidth", "get").mockImplementation(function (this: HTMLElement) {
    return this.matches(".tier-preview__name") ? 42 : 0;
  });
  vi.spyOn(box, "offsetWidth", "get").mockImplementation(function (this: HTMLElement) {
    return this.dataset.word === undefined ? 0 : this.textContent.length * 0.6 * size(this);
  });
  vi.spyOn(box, "offsetTop", "get").mockImplementation(function (this: HTMLElement) {
    if (this.dataset.word === undefined) return 0;
    return [...this.parentElement!.children].indexOf(this) * (size(this) + 2);
  });
}

function show(name: string, mini = false) {
  const tier = {
    ...{ id: "s", label: "S", caption: null, colorLight: "#b03a32", colorDark: "#f1948c" },
    cardIds: ["a"],
  };
  const board = boardOf([{ id: "a", name, imageUrl: null }], [tier]);
  render(<TierPreview rows={[["a"]]} board={board} dashed={new Set()} mini={mini} />);
  return document.querySelector<HTMLElement>(".tier-preview__name");
}

afterEach(() => vi.restoreAllMocks());

describe("a name on a small card with no picture", () => {
  it("stands at the design's size while its words fit", () => {
    drawn();
    const name = show("Dune Part Two")!;
    expect(name.style.fontSize).toBe("9px");
    expect(name).toHaveTextContent("Dune Part Two");
  });

  it("is set smaller for a word wider than the card, which stays whole", () => {
    drawn();
    const name = show("Everything Everywhere")!;
    expect(name.style.fontSize).toBe("7px");
    expect(name).toHaveTextContent("Everything Everywhere");
    expect(document.querySelector(".tier-preview__cut")).toBeNull();
  });

  it("ends in the word too long even so, and is read out whole", () => {
    drawn();
    const name = show("Die Unendlichkeitsgeschichte von Ende")!;
    expect(name.style.fontSize).toBe("7px");
    expect(name).toHaveTextContent(/^Die Unendlichkeitsgeschichte$/);
    expect(document.querySelector(".tier-preview__cut")).toHaveTextContent(
      "Unendlichkeitsgeschichte",
    );
    expect(name).toHaveAttribute("aria-hidden", "true");
    expect(screen.getByText("Die Unendlichkeitsgeschichte von Ende")).toHaveClass("play-hidden");
  });

  it("is not set smaller for a word that would be under its last line", () => {
    drawn();
    expect(show("One of the Unendlichkeitsgeschichte")!.style.fontSize).toBe("9px");
  });

  it("is a letter alone on the saved game's card", () => {
    drawn();
    expect(show("Everything", true)).toBeNull();
    expect(screen.getByText("E")).toBeInTheDocument();
  });
});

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

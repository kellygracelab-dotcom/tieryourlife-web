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

import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { boardOf, type PlayTier } from "./board";
import { EVERYTHING } from "./chosen";
import type { Game } from "./game";
import { SIDEWAYS } from "./media";
import { cardToSort, newQuickGame, skipCard } from "./quickGame";
import { BOUNCE_MS, SortLayer } from "./SortLayer";

const tier = (id: string, label: string, caption: string | null = null): PlayTier => ({
  ...{ id, label, caption, colorLight: "#b03a32", colorDark: "#f1948c" },
  cardIds: [],
});
const names = ["Arrival", "Blade Runner", "", "Dune", "Heat"];
const boardWith = (tiers: PlayTier[]) =>
  boardOf(
    names.map((name, i) => ({
      id: `c${i}`,
      name,
      imageUrl: i === 1 ? "https://example.org/b.jpg" : null,
    })),
    tiers,
  );
const TIERS = [tier("s", "S", "Masterpiece"), tier("a", "A"), tier("u", "U")];

function show(tiers = TIERS, paused = false) {
  const board = boardWith(tiers);
  const seen: Game[] = [];
  const onPause = vi.fn();
  const start = newQuickGame(
    names.map((_, i) => `c${i}`),
    EVERYTHING,
    tiers.map(({ id }) => id),
    3,
    1,
  );
  function Harness() {
    const [game, setGame] = useState(start);
    return (
      <SortLayer
        game={game}
        board={board}
        onChange={(next) => {
          seen.push(next);
          setGame(next);
        }}
        onPause={onPause}
        onQuit={() => undefined}
        paused={paused}
      />
    );
  }
  render(<Harness />);
  return { seen, onPause, start, last: () => seen.at(-1)?.sorted };
}
const press = (key: string, more: object = {}) =>
  fireEvent.keyDown(document.activeElement ?? document.body, { key, ...more });
const button = (name: RegExp) => screen.getByRole("button", { name });

afterEach(() => vi.unstubAllGlobals());

describe("sorting cards", () => {
  it("shows one card, where it stands of how many, and the tiers with their counts", async () => {
    const { start, last } = show();
    expect(screen.getByRole("dialog", { name: "Quick sort" })).toBeInTheDocument();
    const title = screen.getByRole("heading", { name: "Card 1 of 5" });
    expect(title).toHaveFocus();
    expect(screen.getByText("Quick sort · into S–U")).toBeInTheDocument();
    const first = names[cardToSort(start)!]!;
    // A card with no name is said as one.
    expect(title).toHaveAccessibleDescription(first === "" ? "Card" : first);
    expect(button(/^Undo last pick$/)).toBeDisabled();
    expect(screen.getByText("Not sure? Skip — it stays where it is.")).toBeInTheDocument();

    await userEvent.click(button(/^S, Masterpiece, 0 cards$/));
    expect(last()).toEqual([0]);
    expect(button(/^S, Masterpiece, 1 card$/)).toHaveFocus();
    expect(screen.getByRole("heading", { name: "Card 2 of 5" })).toBeInTheDocument();
    expect(document.querySelector("[aria-live]")?.textContent).toMatch(/^Card 2 of 5\. \S/);
    await userEvent.click(button(/^Skip$/));
    expect(last()).toEqual([0, -1]);
    await userEvent.click(button(/^Undo last pick$/));
    expect(last()).toEqual([0]);
  });

  it("sorts by a tier's number and by its letter, whatever the keyboard types", () => {
    const { last } = show();
    press("2", { code: "Digit2" });
    // A French keyboard's row of digits, and a Russian one's S.
    press("&", { code: "Digit1" });
    press("ы", { code: "KeyS" });
    press("A", { code: "KeyA", shiftKey: true });
    expect(last()).toEqual([1, 0, 0, 1]);
    press("4", { code: "Digit4" });
    press("q", { code: "KeyQ" });
    expect(last()).toHaveLength(4);
  });

  it("skips with ↓ and takes back with Backspace, Z and Ctrl+Z; a tier named U keeps its letter", () => {
    const { last, seen } = show();
    press("ArrowDown");
    press("u", { code: "KeyU" });
    expect(last()).toEqual([-1, 2]);
    press("Backspace");
    expect(last()).toEqual([-1]);
    press("z", { code: "KeyZ", ctrlKey: true });
    expect(last()).toEqual([]);
    press("z", { code: "KeyZ" });
    expect(seen).toHaveLength(4);
  });

  it.each(["U", "u", "Z", "z"])(
    "sorts into a tier named %s by that letter, small or capital, and Backspace takes back",
    (label) => {
      const { last } = show([tier("s", "S"), tier("own", label)]);
      const code = `Key${label.toUpperCase()}`;
      press(label.toLowerCase(), { code });
      press(label.toUpperCase(), { code, shiftKey: true });
      expect(last()).toEqual([1, 1]);
      press("Backspace");
      expect(last()).toEqual([1]);
      // With Ctrl it is the browser's own Undo, whatever the tiers are named.
      press("z", { code: "KeyZ", ctrlKey: true });
      expect(last()).toEqual([]);
    },
  );

  it("takes U back where no tier is named so", () => {
    const { last } = show(TIERS.slice(0, 2));
    press("1", { code: "Digit1" });
    press("u", { code: "KeyU" });
    expect(last()).toEqual([]);
  });

  it("counts a key held down once, and nothing with another key held or under Paused", () => {
    const { seen } = show();
    press("1", { code: "Digit1", repeat: true });
    press("1", { code: "Digit1", ctrlKey: true });
    press("s", { code: "KeyS", metaKey: true });
    expect(seen).toEqual([]);
  });

  it("leaves the keys to Paused over it", () => {
    const { seen } = show(TIERS, true);
    press("1", { code: "Digit1" });
    expect(seen).toEqual([]);
  });

  it("goes along the tiers with ← and →, and stays at the ends", () => {
    const { seen } = show();
    button(/^S,/).focus();
    press("ArrowRight");
    expect(button(/^A,/)).toHaveFocus();
    press("ArrowLeft");
    press("ArrowLeft");
    expect(button(/^S,/)).toHaveFocus();
    expect(seen).toEqual([]);
  });

  it("takes a bounced press for one, and two quick keys for two", () => {
    const { last } = show();
    let now = 1_000;
    vi.spyOn(performance, "now").mockImplementation(() => now);
    fireEvent.click(button(/^A,/), { detail: 1 });
    now += BOUNCE_MS - 1;
    fireEvent.click(button(/^A,/), { detail: 2 });
    expect(last()).toEqual([1]);
    now += BOUNCE_MS;
    fireEvent.click(button(/^A,/), { detail: 1 });
    press("1", { code: "Digit1" });
    expect(last()).toEqual([1, 1, 0]);
    vi.restoreAllMocks();
  });

  it("pauses with ✕ and Escape", async () => {
    const { onPause } = show();
    await userEvent.click(button(/^Quit$/));
    await userEvent.keyboard("{Escape}");
    expect(onPause).toHaveBeenCalledTimes(2);
  });

  it("keeps a card's place and its name's lines whatever the card has", () => {
    const { start } = show();
    let game = start;
    for (let i = 0; i < names.length; i++) {
      const name = names[cardToSort(game)!]!;
      const card = screen.getByRole("img", { name: name === "" ? "Card" : name });
      // Under a picture its name; on a card without one, inside it, the line under it empty.
      const under = document.querySelector(".sort__name");
      expect(under?.textContent).toBe(name === "Blade Runner" ? name : "");
      expect(card.textContent).toBe(name === "Blade Runner" ? "" : name);
      if (i === names.length - 1) break;
      press("ArrowDown");
      game = skipCard(game);
    }
  });

  it("stands the tiers beside the card on a phone held sideways", () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query === SIDEWAYS,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    show();
    const panel = document.querySelector<HTMLElement>(".sort__panel")!;
    expect(panel).toContainElement(screen.getByRole("heading", { name: "Card 1 of 5" }));
    expect(panel).toContainElement(button(/^S,/));
    expect(document.querySelector(".duel__strip")).toContainElement(button(/^Quit$/));
    act(() => button(/^S,/).focus());
  });
});

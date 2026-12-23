import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { boardOf, type PlayTier } from "./board";
import { EVERYTHING } from "./chosen";
import {
  DuelLayer,
  PICK_DONE_MS,
  PICK_FADE_AT_MS,
  REDUCED_MS,
  RESULT_AFTER_MS,
  SKIP_DONE_MS,
} from "./DuelLayer";
import { currentPair, newGame, pick, type Game } from "./game";
import { SIDEWAYS } from "./media";

const cards = [
  { id: "a", name: "Arrival", imageUrl: null },
  { id: "b", name: "Blade Runner", imageUrl: "https://example.org/b.jpg" },
  { id: "c", name: "Contact", imageUrl: null },
  { id: "d", name: "Dune: Part Two", imageUrl: null },
];
const s: PlayTier = {
  id: "s",
  label: "S",
  caption: null,
  colorLight: "#b03a32",
  colorDark: "#f1948c",
  cardIds: [],
};
const board = boardOf(cards, [s]);
const nameOf = (game: Game, card: number) => cards.find((c) => c.id === game.ids[card])!.name;

/** The window as a media query would find it: these queries hold, no others. */
const windowWhere = (...holding: string[]) =>
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: holding.includes(query),
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));

/** A browser that welcomes motion: the design's full timing. */
const FULL_MOTION = "(prefers-reduced-motion: no-preference)";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** The layer over a game it plays for real, with every change seen. */
function Harness({
  start,
  onChange,
  onPause,
  paused = false,
}: {
  start: Game;
  onChange: (g: Game) => void;
  onPause: () => void;
  paused?: boolean;
}) {
  const [game, setGame] = useState(start);
  return (
    <DuelLayer
      game={game}
      board={board}
      onChange={(next) => {
        onChange(next);
        setGame(next);
      }}
      onPause={onPause}
      onQuit={() => undefined}
      paused={paused}
    >
      <p>The result</p>
    </DuelLayer>
  );
}

function play(game = newGame("bracket", ["a", "b", "c", "d"], EVERYTHING, 3, 0)) {
  const onChange = vi.fn<(g: Game) => void>();
  const onPause = vi.fn();
  const { rerender } = render(<Harness start={game} onChange={onChange} onPause={onPause} />);
  const hold = (paused: boolean) =>
    rerender(<Harness start={game} onChange={onChange} onPause={onPause} paused={paused} />);
  return { game, onChange, onPause, hold, last: () => onChange.mock.lastCall![0] };
}

/** A pick or a skip still playing out on the stage. */
const moving = () =>
  document.querySelector(".duel-card--chosen, .duel__slot--fade, .duel__slot--drop") !== null;

/** Presses a key and waits for the game to take the answer and the stage to settle. */
async function answer(key: string, onChange: { mock: { calls: unknown[] } }) {
  const before = onChange.mock.calls.length;
  await userEvent.keyboard(key);
  await waitFor(() => expect(onChange.mock.calls.length).toBe(before + 1));
  await waitFor(() => expect(moving()).toBe(false));
}

describe("the duel layer", () => {
  it("shows the duel, the game's line, and two cards to pick by name", () => {
    const { game } = play();
    const [first, second] = currentPair(game)!;
    expect(screen.getByRole("dialog", { name: "Bracket" })).toBeInTheDocument();
    expect(screen.getAllByText("Duel 1 of 3")).toHaveLength(2); // the header and the live region
    expect(screen.getByRole("heading", { name: "Duel 1 of 3" })).toBeInTheDocument();
    expect(screen.getByText("Bracket")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: `Pick ${nameOf(game, first)}` })).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: `Pick ${nameOf(game, second)}` }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Undo last pick" })).toBeDisabled();
    expect(screen.getByText("Skip if you can’t choose. Nothing is recorded.")).toBeInTheDocument();
  });

  it("draws a card without a picture on its own surface, a pictured one by its picture", () => {
    // A seed whose first duel puts Blade Runner, the one pictured card, against a word.
    const seeded = Array.from({ length: 64 }, (_, seed) =>
      newGame("bracket", ["a", "b", "c", "d"], EVERYTHING, seed, 0),
    ).find((game) => currentPair(game)!.some((card) => game.ids[card] === "b"))!;
    const { game } = play(seeded);
    const [first, second] = currentPair(game)!.map((card) => nameOf(game, card));
    const worded = first === "Blade Runner" ? second! : first!;
    expect(screen.getByRole("button", { name: `Pick ${worded}` })).toHaveClass("duel-card--text");
    expect(screen.getByRole("button", { name: "Pick Blade Runner" })).not.toHaveClass(
      "duel-card--text",
    );
  });

  it("picks with a click, taken at once while the picked card shows its ring and check", async () => {
    const { game, onChange } = play();
    const [first] = currentPair(game)!;
    const card = screen.getByRole("button", { name: `Pick ${nameOf(game, first)}` });
    await userEvent.click(card);
    expect(card).toHaveClass("duel-card--chosen");
    expect(card.querySelector(".duel-card__check")).not.toBeNull();
    // Taken before the motion ends, so a Quit in the middle of it keeps the pick.
    expect(onChange).toHaveBeenCalledWith(pick(game, first));
    await waitFor(() => expect(moving()).toBe(false));
  });

  it("takes a pick stopped in the middle of its motion", async () => {
    const { game, onChange, onPause } = play();
    const [first] = currentPair(game)!;
    await userEvent.keyboard("{ArrowLeft}{Escape}");
    expect(onPause).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith(pick(game, first));
  });

  it("picks the left card with ← and the right with →", async () => {
    const { game, onChange, last } = play();
    const [first] = currentPair(game)!;
    await answer("{ArrowLeft}", onChange);
    expect(last().history).toEqual([[...currentPair(game)!, first]]);
    const afterOne = last();
    const [, second] = currentPair(afterOne)!;
    await answer("{ArrowRight}", onChange);
    expect(last().history[1]).toEqual([...currentPair(afterOne)!, second]);
    // The bracket's last duel is its final, the count under it.
    expect(screen.getByRole("heading", { name: "Final" })).toBeInTheDocument();
    expect(screen.getByText("Bracket · duel 3 of 3")).toBeInTheDocument();
  });

  it("skips with ↓ and the Skip button, recording no winner", async () => {
    const { last, onChange } = play();
    await answer("{ArrowDown}", onChange);
    expect(last().history[0]![2]).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: /Skip/ }));
    await waitFor(() => expect(last().history).toHaveLength(2));
    expect(last().history[1]![2]).toBeNull();
  });

  it("takes the last answer back with Z, Backspace and the button", async () => {
    const { last, onChange } = play();
    await answer("{ArrowDown}", onChange);
    await answer("{ArrowDown}", onChange);
    expect(last().history).toHaveLength(2);
    await userEvent.keyboard("z");
    expect(last().history).toHaveLength(1);
    await userEvent.keyboard("{Backspace}");
    expect(last().history).toHaveLength(0);
    await answer("{ArrowDown}", onChange);
    await userEvent.click(screen.getByRole("button", { name: "Undo last pick" }));
    expect(last().history).toHaveLength(0);
  });

  // QA 19.11: Ctrl+Z did nothing while the button worked.
  it("takes the last answer back with Ctrl+Z and ⌘Z too, but not from a field being typed in", async () => {
    const { last, onChange } = play();
    await answer("{ArrowDown}", onChange);
    await answer("{ArrowDown}", onChange);
    await userEvent.keyboard("{Control>}z{/Control}");
    expect(last().history).toHaveLength(1);
    // Ctrl+Shift+Z is no undo, nor Ctrl+Z in a field.
    await userEvent.keyboard("{Control>}{Shift>}z{/Shift}{/Control}");
    const field = document.createElement("input");
    document.body.append(field);
    field.dispatchEvent(new KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true }));
    field.remove();
    expect(last().history).toHaveLength(1);
    await userEvent.keyboard("{Meta>}z{/Meta}");
    expect(last().history).toHaveLength(0);
  });

  it("takes every quick key, cutting the last motion short (artboard 16)", () => {
    windowWhere(FULL_MOTION);
    vi.useFakeTimers();
    const { game, onChange } = play();
    const [first] = currentPair(game)!;
    // Three answers inside one pick's 340 ms: none is lost.
    act(() => void window.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft" })));
    act(() => vi.advanceTimersByTime(50));
    act(() => void window.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight" })));
    act(() => vi.advanceTimersByTime(50));
    act(() => void window.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown" })));
    expect(onChange).toHaveBeenCalledTimes(3);
    const answers = onChange.mock.lastCall![0].history;
    expect(answers).toHaveLength(3);
    expect(answers[0]![2]).toBe(first);
    act(() => vi.advanceTimersByTime(SKIP_DONE_MS));
    expect(moving()).toBe(false);
  });

  it("lets a card tapped while a pick plays out go: it is the old pair's", () => {
    windowWhere(FULL_MOTION);
    vi.useFakeTimers();
    const { game, onChange } = play();
    const [first] = currentPair(game)!;
    const card = screen.getByRole("button", { name: `Pick ${nameOf(game, first)}` });
    act(() => card.click());
    act(() => vi.advanceTimersByTime(100));
    act(() => card.click());
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("says the skip line for the first three duels, then keeps its place unseen", async () => {
    const { onChange } = play(newGame("swiss", ["a", "b", "c", "d"], EVERYTHING, 3, 0));
    const help = () => screen.getByText(/Skip if you can’t choose/);
    await answer("{ArrowDown}", onChange);
    await answer("{ArrowDown}", onChange);
    expect(help()).not.toHaveClass("duel__help--spent");
    await answer("{ArrowDown}", onChange);
    // Still there, so the cards above it do not move; hidden from sight and from a screen reader.
    expect(help()).toHaveClass("duel__help--spent");
    expect(help()).toHaveAttribute("aria-hidden", "true");
  });

  it("says losers stay's round on the line under the count", () => {
    play(newGame("swiss", ["a", "b", "c", "d"], EVERYTHING, 3, 0));
    expect(screen.getByText("Losers stay · Round 1 of 4")).toBeInTheDocument();
  });

  it("says the last duel by its name, the count beside the game's", async () => {
    const { onChange } = play(newGame("hill", ["a", "b", "c", "d"], EVERYTHING, 3, 0));
    expect(screen.getByText("King of the hill")).toBeInTheDocument();
    await answer("{ArrowLeft}", onChange);
    expect(screen.getByRole("heading", { name: "Duel 2 of 3" })).toBeInTheDocument();
    await answer("{ArrowLeft}", onChange);
    expect(screen.getByRole("heading", { name: "Last duel" })).toBeInTheDocument();
    expect(screen.getByText("King of the hill · duel 3 of 3")).toBeInTheDocument();
  });

  it("lets go of its keys while Paused is over it", async () => {
    const { onChange, hold } = play();
    hold(true);
    await userEvent.keyboard("{ArrowLeft}{ArrowDown}z");
    expect(onChange).not.toHaveBeenCalled();
    hold(false);
    await answer("{ArrowLeft}", onChange);
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("stops with Escape and with its cross", async () => {
    const { onPause } = play();
    await userEvent.keyboard("{Escape}");
    expect(onPause).toHaveBeenCalledTimes(1);
    await userEvent.click(screen.getByRole("button", { name: "Quit" }));
    expect(onPause).toHaveBeenCalledTimes(2);
  });

  it("keeps its keys from the board underneath, Escape aside", async () => {
    const heard: string[] = [];
    const underneath = (event: KeyboardEvent) => heard.push(event.key);
    window.addEventListener("keydown", underneath);
    try {
      play();
      await userEvent.keyboard("{ArrowDown}z1{Escape}");
    } finally {
      window.removeEventListener("keydown", underneath);
    }
    expect(heard).toEqual(["Escape"]);
  });

  it("keeps the focus inside", async () => {
    play();
    expect(screen.getByRole("heading", { name: "Duel 1 of 3" })).toHaveFocus();
    for (let i = 0; i < 8; i++) {
      await userEvent.tab();
      expect(screen.getByRole("dialog").contains(document.activeElement)).toBe(true);
    }
  });

  it("shows the result in place of the duels once the game is over, with nothing to undo", async () => {
    const { last, onChange } = play(newGame("hill", ["a", "b", "c"], EVERYTHING, 3, 0));
    await answer("{ArrowDown}", onChange);
    await answer("{ArrowDown}", onChange);
    expect(last().history).toHaveLength(2);
    expect(await screen.findByText("The result")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Pick/ })).not.toBeInTheDocument();
    expect(screen.queryByText(/^Duel/)).not.toBeInTheDocument();
    // The result has its own header: the duels' Undo and keys mean nothing there.
    expect(screen.queryByRole("button", { name: "Undo last pick" })).not.toBeInTheDocument();
    await userEvent.keyboard("{ArrowLeft}z");
    expect(onChange).toHaveBeenCalledTimes(2);
  });

  it("puts Quit and Undo in a strip and the count and Skip between the cards, held sideways", () => {
    windowWhere(SIDEWAYS);
    play();
    expect(document.querySelector(".duel")).toHaveClass("duel--side");
    expect(document.querySelector(".duel__head")).toBeNull();
    const strip = document.querySelector(".duel__strip")!;
    expect(strip.querySelectorAll("button")).toHaveLength(2);
    const centre = document.querySelector<HTMLElement>(".duel__centre")!;
    expect(centre).toHaveTextContent("Duel 1 of 3");
    expect(centre).toHaveTextContent("Bracket");
    expect(centre.querySelector(".duel__skip")).not.toBeNull();
    expect(screen.getByRole("heading", { name: "Duel 1 of 3" })).toHaveFocus();
  });

  it("times a pick the design's way: the ring, the fade from 220 ms, the next pair at 340", () => {
    windowWhere(FULL_MOTION);
    vi.useFakeTimers();
    const { game, onChange } = play();
    const [first] = currentPair(game)!;
    act(() => screen.getByRole("button", { name: `Pick ${nameOf(game, first)}` }).click());
    act(() => vi.advanceTimersByTime(PICK_FADE_AT_MS - 1));
    expect(document.querySelectorAll(".duel__slot--fade")).toHaveLength(0);
    act(() => vi.advanceTimersByTime(1));
    expect(document.querySelectorAll(".duel__slot--fade")).toHaveLength(2);
    act(() => vi.advanceTimersByTime(PICK_DONE_MS - PICK_FADE_AT_MS - 1));
    expect(moving()).toBe(true);
    act(() => vi.advanceTimersByTime(1));
    expect(moving()).toBe(false);
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("keeps the hill's champion in place while the challenger goes", () => {
    windowWhere(FULL_MOTION);
    vi.useFakeTimers();
    const { game, onChange } = play(newGame("hill", ["a", "b", "c", "d"], EVERYTHING, 3, 0));
    const [champion] = currentPair(game)!;
    const card = screen.getByRole("button", { name: `Pick ${nameOf(game, champion)}` });
    act(() => card.click());
    act(() => vi.advanceTimersByTime(PICK_FADE_AT_MS));
    expect(document.querySelectorAll(".duel__slot--fade")).toHaveLength(1);
    expect(card.closest(".duel__slot")).not.toHaveClass("duel__slot--fade");
    act(() => vi.advanceTimersByTime(PICK_DONE_MS));
    expect(onChange).toHaveBeenCalledTimes(1);
    // The same card, still on the stage: it did not leave and come back.
    expect(card).toBeInTheDocument();
  });

  it("drops both cards on a skip, then moves on", () => {
    windowWhere(FULL_MOTION);
    vi.useFakeTimers();
    const { onChange } = play();
    act(() => screen.getByRole("button", { name: /Skip/ }).click());
    expect(document.querySelectorAll(".duel__slot--drop")).toHaveLength(2);
    act(() => vi.advanceTimersByTime(SKIP_DONE_MS - 1));
    expect(moving()).toBe(true);
    act(() => vi.advanceTimersByTime(1));
    expect(moving()).toBe(false);
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("fills the bar before the result comes", () => {
    windowWhere(FULL_MOTION);
    vi.useFakeTimers();
    play(newGame("hill", ["a", "b", "c"], EVERYTHING, 3, 0));
    for (let i = 0; i < 2; i++) {
      act(() => screen.getByRole("button", { name: /Skip/ }).click());
      act(() => vi.advanceTimersByTime(SKIP_DONE_MS));
    }
    expect(document.querySelector(".duel__bar")).toHaveClass("duel__bar--full");
    expect(screen.queryByText("The result")).not.toBeInTheDocument();
    act(() => vi.advanceTimersByTime(RESULT_AFTER_MS));
    expect(screen.getByText("The result")).toBeInTheDocument();
  });

  it("shows a finished game's result at once", () => {
    let game = newGame("hill", ["a", "b", "c"], EVERYTHING, 3, 0);
    for (let pair = currentPair(game); pair !== null; pair = currentPair(game)) {
      game = pick(game, pair[0]);
    }
    play(game);
    expect(screen.getByText("The result")).toBeInTheDocument();
  });

  it("settles in one short cross-fade with less motion", () => {
    windowWhere("(prefers-reduced-motion: reduce)");
    vi.useFakeTimers();
    const { onChange } = play();
    act(() => screen.getAllByRole("button", { name: /^Pick/ })[0]!.click());
    expect(document.querySelectorAll(".duel__slot--fade")).toHaveLength(2);
    act(() => vi.advanceTimersByTime(REDUCED_MS - 1));
    expect(moving()).toBe(true);
    act(() => vi.advanceTimersByTime(1));
    expect(moving()).toBe(false);
    expect(onChange).toHaveBeenCalledTimes(1);
  });
});

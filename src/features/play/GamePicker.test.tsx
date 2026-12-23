import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { boardOf } from "./board";
import { EVERYTHING, MIN_CHOSEN } from "./chosen";
import { currentPair, newGame, pick, skip, type Game } from "./game";
import { GamePicker, type SavedOnBoard } from "./GamePicker";

const NOW = new Date(2026, 9, 28, 12, 0).getTime();
const day = (n: number) => new Date(2026, 9, n, 20, 0).getTime();

function show(props: Partial<Parameters<typeof GamePicker>[0]> = {}) {
  const handlers = {
    onKind: vi.fn(),
    onChooseCards: vi.fn(),
    onResume: vi.fn(),
    onPutSaved: vi.fn(),
    onStartOver: vi.fn(),
    onStartAgain: vi.fn(),
    onDiscard: vi.fn(),
    onStart: vi.fn(),
    onCancel: vi.fn(),
  };
  render(
    <GamePicker
      from="Sci-fi films"
      count={34}
      kind="swiss"
      saved={null}
      theirs={false}
      now={NOW}
      {...handlers}
      {...props}
    />,
  );
  return handlers;
}

const ids = ["a", "b", "c", "d", "e", "f"];
const board = boardOf(
  ids.map((id) => ({ id, name: `Card ${id}`, imageUrl: null })),
  ["S", "A", "B"].map((label) => ({
    id: label,
    label,
    caption: null,
    colorLight: "#b03a32",
    colorDark: "#f1948c",
    cardIds: [],
  })),
);

/** A game over six cards with `n` duels answered, kept on the board. */
function kept(kind: "swiss" | "hill" | "bracket", n = 2, more: Partial<SavedOnBoard> = {}) {
  let game: Game = newGame(kind, ids, EVERYTHING, 1, day(20));
  for (let i = 0; i < n; i++) game = pick(game, currentPair(game)![0]);
  return {
    resume: { kind: "ready", game },
    board,
    savedAt: day(26),
    canStartAgain: true,
    ...more,
  } satisfies SavedOnBoard;
}

const start = () => screen.getByRole("button", { name: /^Start (?!over|again)/ });
const tile = (name: RegExp) => screen.getByRole("radio", { name }).closest("label")!;

describe("the game picker", () => {
  it("says what the game is over on a chip that opens the choice of cards, and what Start starts", async () => {
    const { onChooseCards } = show();
    expect(screen.getByRole("dialog", { name: "Play" })).toBeInTheDocument();
    expect(
      screen.getByText("Pick your favourite in each pair. The game fills the tiers for you."),
    ).toBeInTheDocument();
    const chip = screen.getByRole("button", { name: /Choose cards/ });
    expect(chip).toHaveTextContent("34 cards from Sci-fi films");
    // The number and its unit are one word to a line's end.
    expect(start().textContent).toBe("Start Losers stay · 9\u00a0min");
    expect(start()).toBeEnabled();
    expect(screen.getByText("Progress is saved after your first pick.")).toBeInTheDocument();
    await userEvent.click(chip);
    expect(onChooseCards).toHaveBeenCalled();
  });

  it("offers four games in the design's order, each with its time and one line", async () => {
    const { onKind } = show({ kind: "hill", count: 25 });
    const names = screen
      .getAllByRole("radio")
      .map((radio) => radio.closest("label")!.querySelector(".play-tile__name")!.textContent);
    expect(names).toEqual(["Smart", "Losers stay", "King of the hill", "Bracket"]);
    expect(tile(/Smart/)).toHaveTextContent("Fills every tier · 63 duels, never more");
    expect(tile(/Losers stay/)).toHaveTextContent("Everyone plays. Precise tiers.");
    expect(tile(/King of the hill/)).toHaveTextContent("Winner stays. Rough tiers.");
    expect(tile(/Bracket/)).toHaveTextContent("Knockout to a winner. Rough tiers.");
    expect(screen.queryByText("Best tiers")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("radio", { name: /Bracket/ }));
    expect(onKind).toHaveBeenCalledWith("bracket");
  });

  it("ticks the chosen game in place of its icon", () => {
    show({ kind: "bracket" });
    expect(screen.getByRole("radio", { name: /Bracket/ })).toBeChecked();
    expect(document.querySelectorAll(".play-tile__tick")).toHaveLength(1);
    expect(tile(/Bracket/).querySelector(".play-tile__tick")).toHaveTextContent("check");
    expect(tile(/Bracket/).querySelector(".play-tile__icon")).toBeNull();
    expect(tile(/Smart/).querySelector(".play-tile__icon")).toHaveTextContent("auto_awesome");
  });

  it("starts, and cancels once the sheet has gone out", async () => {
    const { onStart, onCancel } = show();
    await userEvent.click(start());
    expect(onStart).toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onCancel).not.toHaveBeenCalled();
    await waitFor(() => expect(onCancel).toHaveBeenCalled());
  });

  describe("says what the game will move", () => {
    const note = () => document.querySelector(".play-warning")?.textContent ?? null;

    it("all the cards, only when every one of them is placed", () => {
      show({ count: 25, placed: 25 });
      expect(note()).toContain(
        "Play will rearrange all 25 cards. Use Undo to restore your ranking.",
      );
      expect(start()).toHaveAccessibleDescription(/Play will rearrange all 25 cards\./);
    });

    it("the placed ones otherwise, one of them too", () => {
      show({ count: 34, placed: 12 });
      expect(note()).toContain("Play will rearrange your 12 placed cards.");
    });

    it("one placed card of many", () => {
      show({ count: 23, placed: 1 });
      expect(note()).toContain("Play will rearrange your 1 placed card.");
    });

    it("nothing on one's own board with nothing placed", () => {
      show({ placed: 0 });
      expect(note()).toBeNull();
      expect(start()).not.toHaveAttribute("aria-describedby");
    });

    it("whose version changes on somebody else's list, and never an author", () => {
      show({ theirs: true, placed: 15 });
      expect(note()).toContain(
        "Only your version changes. Play rearranges 15 cards. Undo restores their order.",
      );
      expect(screen.queryByText(/author/i)).not.toBeInTheDocument();
    });

    it("only that much there with nothing placed", () => {
      show({ theirs: true, placed: 0 });
      expect(note()).toMatch(/Only your version changes\.$/);
    });
  });

  it("says a game needs more cards, and Start cannot start", () => {
    show({ count: 2, placed: 2 });
    // The words take the rule's own number (MIN_CHOSEN; QA 22.12, Д3).
    expect(screen.getByText(`Play needs at least ${MIN_CHOSEN} cards.`)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Start" })).toBeDisabled();
    expect(screen.queryByText("Progress is saved after your first pick.")).not.toBeInTheDocument();
    expect(screen.queryByText(/rearrange/)).not.toBeInTheDocument();
  });

  it("starts a game over three chosen cards, with no word of needing more", () => {
    show({ count: MIN_CHOSEN });
    expect(screen.queryByText(/Play needs at least/)).not.toBeInTheDocument();
    expect(start()).toBeEnabled();
  });

  it("offers S–D to a board of one tier in place of the row of letters", async () => {
    const onChoose = vi.fn();
    const at = { count: 500, placed: 500, kind: "smart" as const };
    show({ ...at, into: ["Films"], keeps: true, standard: { from: "S", to: "D", onChoose } });
    expect(tile(/Smart/)).toHaveTextContent(/Fills Films · [\d,]+ duels$/);
    expect(screen.getByText("Play will rearrange all 500 cards.")).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Place into" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Place into S–D" }));
    expect(onChoose).toHaveBeenCalled();
  });

  describe("Place into", () => {
    const row = (from: number, to: number, leaveRest: boolean | null = null) => ({
      tiers: board.tiers,
      run: { from, to },
      onPress: vi.fn(),
      leaveRest,
      onLeaveRest: vi.fn(),
    });
    const letters = () => within(screen.getByRole("group", { name: "Place into" }));
    const pressedOnes = () =>
      letters()
        .getAllByRole("button", { pressed: true })
        .map((one) => one.textContent);

    it("has the board's letters as buttons, the chosen ones pressed, and says the run", async () => {
      const placeInto = row(0, 1, true);
      show({ count: 25, placed: 12, kind: "smart", into: ["S", "A"], placeInto });
      expect(letters().getAllByRole("button")).toHaveLength(3);
      expect(pressedOnes()).toEqual(["S", "A"]);
      const hint = screen.getByText("S to A · 2 tiers. Tap a letter to move the edge.");
      expect(hint).toHaveAttribute("aria-live", "polite");
      expect(tile(/Smart/)).toHaveTextContent("Fills S and A · 63 duels");
      expect(screen.getByText("Play will rearrange 25 cards into S and A.")).toBeInTheDocument();
      const b = letters().getByRole("button", { name: "Tier B" });
      await userEvent.click(b);
      expect(placeInto.onPress).toHaveBeenCalledWith(2);
      expect(b).toHaveFocus();
      const rest = screen.getByRole("switch", {
        name: "Cards that don’t make A stay in Cards left",
      });
      expect(rest).toBeChecked();
      await userEvent.click(rest);
      expect(placeInto.onLeaveRest).toHaveBeenCalledWith(false);
    });

    it("names one tier alone, and has no switch where the run ends at the bottom", () => {
      show({ kind: "smart", into: ["B"], placeInto: row(2, 2) });
      expect(screen.getByText("Only B. Tap a letter to move the edge.")).toBeInTheDocument();
      expect(screen.queryByRole("switch")).toBeNull();
      cleanup();
      show({ kind: "smart", placeInto: row(0, 2) });
      expect(tile(/Smart/)).toHaveTextContent(/^.*Fills every tier/);
      expect(screen.queryByRole("switch")).toBeNull();
    });

    it("says nothing of moving where nothing is placed, and whose version changes on another's list", () => {
      show({ placed: 0, into: ["S", "A"], placeInto: row(0, 1, true) });
      expect(screen.queryByText(/rearrange/)).toBeNull();
      cleanup();
      show({ placed: 5, theirs: true, into: ["S", "A"], placeInto: row(0, 1, true) });
      expect(document.querySelector(".play-warning")).toHaveTextContent(
        "Only your version changes. Play rearranges 5 cards. Undo restores their order.",
      );
    });
  });

  it("names a part with no name of its own by its number", () => {
    show({ count: 8, from: null, part: true });
    expect(screen.getByRole("button", { name: /Choose cards/ })).toHaveTextContent(
      "8 chosen cards",
    );
  });

  it("names Cards left in words of its own on the chip", () => {
    show({ count: 22, fromPool: true, from: null });
    expect(screen.getByRole("button", { name: /Choose cards/ })).toHaveTextContent(
      "22 cards from Cards left",
    );
  });

  it("lets its foot scroll after the games beside a saved game or S–D, and only then", () => {
    const flows = () => screen.getByRole("dialog").classList.contains("play-sheet--flow");
    show();
    expect(flows()).toBe(false);
    cleanup();
    show({ saved: kept("hill") });
    expect(flows()).toBe(true);
    cleanup();
    show({ standard: { from: "S", to: "D", onChoose: vi.fn() } });
    expect(flows()).toBe(true);
  });

  it("goes when its handle is pulled down far enough, and comes back up otherwise", async () => {
    const { onCancel } = show();
    const handle = document.querySelector<HTMLElement>(".play-sheet__handle")!;
    const sheet = document.querySelector<HTMLElement>(".play-sheet")!;
    const pull = (by: number) => {
      fireEvent.pointerDown(handle, { clientY: 100, pointerId: 1 });
      fireEvent.pointerMove(handle, { clientY: 100 + by, pointerId: 1 });
      expect(sheet.style.transform).toBe(`translateY(${by}px)`);
      fireEvent.pointerUp(handle, { clientY: 100 + by, pointerId: 1 });
    };
    pull(30);
    expect(sheet.style.transform).toBe("");
    expect(document.querySelector(".play-scrim--leaving")).toBeNull();
    pull(120);
    expect(document.querySelector(".play-scrim--leaving")).not.toBeNull();
    await waitFor(() => expect(onCancel).toHaveBeenCalledTimes(1));
  });

  it("closes on Escape, once, after its exit", async () => {
    const { onCancel } = show();
    await userEvent.keyboard("{Escape}");
    expect(document.querySelector(".play-scrim--leaving")).not.toBeNull();
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(onCancel).toHaveBeenCalledTimes(1));
  });

  it("comes in as it opens", () => {
    show();
    expect(document.querySelector(".play-scrim--arriving")).not.toBeNull();
  });
});

describe("a saved game in the picker", () => {
  it("comes first: what it is, how far, its tiers so far, and the ways on", async () => {
    const { onResume, onPutSaved } = show({ saved: kept("bracket", 4) });
    const card = document.querySelector<HTMLElement>(".play-saved")!;
    expect(within(card).getByText("Your game · saved 2 days ago")).toBeInTheDocument();
    // Six cards: three duels, then three left, one duel.
    expect(within(card).getByText("Bracket · round 3 of 3 · 0 of 1")).toBeInTheDocument();
    expect(card.querySelector(".play-saved__bar > span")).toHaveStyle({ width: "80%" });
    expect(card.querySelectorAll(".tier-preview__tier").length).toBeGreaterThan(0);
    const said = card.querySelector(".play-saved__counts")!.textContent!;
    expect(said).toMatch(/^So far: S \d/);
    const counted = [...said.matchAll(/[SAB] (\d+)/g)].reduce((sum, [, n]) => sum + Number(n), 0);
    expect(counted).toBe(6);

    const resume = screen.getByRole("button", { name: "Continue" });
    expect(resume).toHaveClass("btn--filled", "play-main");
    await userEvent.click(resume);
    expect(onResume).toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Put on my list now" }));
    expect(onPutSaved).toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: /^Start over/ })).not.toBeInTheDocument();

    // The games under it are the other way to go.
    expect(screen.getByText("Or a new game")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Start new · Losers stay · 9\u00a0min" }),
    ).toHaveClass("btn--outlined");
  });

  it("starts the saved game over with the button that starts a new one", async () => {
    const { onStart } = show({ saved: kept("bracket", 4), kind: "bracket", startsOver: true });
    const start = screen.getByRole("button", { name: "Start over: Bracket" });
    expect(start).toHaveClass("btn--outlined");
    await userEvent.click(start);
    expect(onStart).toHaveBeenCalled();
  });

  it("counts only the cards it has met", () => {
    show({ saved: kept("hill", 1) });
    expect(screen.getByText("King of the hill · 1 of 5")).toBeInTheDocument();
    const said = document.querySelector(".play-saved__counts")!.textContent!;
    expect(said.match(/\d+/g)!.map(Number)).toEqual([1, 1]);
  });

  it("says when it was started where another device answered it last", () => {
    show({ saved: kept("swiss", 2, { savedAt: null }) });
    expect(screen.getByText("Your game · started 8 days ago")).toBeInTheDocument();
  });

  it("has no tiers to put anywhere while every duel was skipped", () => {
    const saved = kept("hill", 0);
    const skipped = { ...saved, resume: { ...saved.resume, game: skip(saved.resume.game) } };
    show({ saved: skipped });
    expect(screen.getByRole("button", { name: "Continue" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Put on my list now" })).not.toBeInTheDocument();
    expect(document.querySelector(".tier-preview")).toBeNull();
  });

  it("starts again a game whose board changed under it", async () => {
    const saved = kept("hill");
    const { onStartAgain } = show({
      saved: { ...saved, resume: { ...saved.resume, kind: "changed" } },
    });
    expect(screen.getByText("The list changed, so this game can’t go on")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Continue" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Put on my list now" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Start again" }));
    expect(onStartAgain).toHaveBeenCalled();
  });

  it("only lets go of a game a tier of whose area is gone, as the app does", async () => {
    const saved = kept("hill", 2, { canStartAgain: false });
    const { onStartAgain, onDiscard } = show({
      saved: { ...saved, resume: { ...saved.resume, kind: "changed" } },
    });
    expect(screen.queryByRole("button", { name: "Start again" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Discard" }));
    expect(onDiscard).toHaveBeenCalled();
    expect(onStartAgain).not.toHaveBeenCalled();
  });

  it("has the cards chip by the title, or by the new-game line once there is one", () => {
    const chip = () => screen.getByRole("button", { name: /Choose cards/ }).parentElement;
    show();
    expect(screen.queryByText("Or a new game")).not.toBeInTheDocument();
    expect(chip()).toContainElement(screen.getByRole("heading", { name: "Play" }));
    cleanup();
    show({ saved: kept("hill") });
    expect(chip()).toContainElement(screen.getByText("Or a new game"));
  });
});

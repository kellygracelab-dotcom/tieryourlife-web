import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { memoryStore, type KeyValueStore } from "../../lib/storage";
import { usage } from "../../lib/usage";
import type { SnackbarNotice } from "../../ui/Snackbar";
import { boardOf, type PlayCard, type PlayTier } from "./board";
import { EVERYTHING } from "./chosen";
import { withCloseCalls } from "./closeCalls.fixture";
import { currentPair, isOver, newGame, pick, type Game } from "./game";
import { PlayButton } from "./PlayButton";
import { newPlacedGame } from "./placedGame";
import { newQuickGame, sortInto } from "./quickGame";
import { localGames, playKey } from "./savedGames";
import { loadPlayScreens, usePlay, type PlayOptions } from "./usePlay";

/**
 * The Play window says this part: its cards chip the cards ("All 3 cards",
 * "3 cards from Cards left"), its Start the game ("Start Bracket · 2 min").
 */
const inSummary = (part: string) => (_: string, element: Element | null) => {
  const text = element?.textContent ?? "";
  if (element?.matches(".play-cards > span") === true)
    return text === part || text === `All ${part}`;
  return element?.matches(".play-start") === true && text.includes(part);
};

const NOW = new Date(2026, 9, 28, 12, 0).getTime();

const cardsOf = (n: number): PlayCard[] =>
  Array.from({ length: n }, (_, i) => ({ id: `c${i}`, name: `Card ${i}`, imageUrl: null }));

const tier = (id: string, cardIds: string[] = []): PlayTier => ({
  id,
  label: id.toUpperCase(),
  caption: null,
  colorLight: "#b03a32",
  colorDark: "#f1948c",
  cardIds,
});

const THREE = cardsOf(3);
const TIERS = [tier("s"), tier("a"), tier("b")];

interface PageProps {
  cards?: readonly PlayCard[];
  tiers?: readonly PlayTier[];
  store: KeyValueStore;
  boardKey?: string;
  onApply?: PlayOptions["onApply"];
  notify?: (notice: SnackbarNotice) => void;
  withdraw?: PlayOptions["withdraw"];
  theirs?: boolean;
  offersPlaced?: boolean;
  share?: PlayOptions["share"];
  standardTiers?: PlayOptions["standardTiers"];
  rankings?: PlayOptions["rankings"];
}

function Page({
  cards = THREE,
  tiers = TIERS,
  store,
  boardKey = "b1",
  onApply = () => undefined,
  notify = () => undefined,
  withdraw,
  theirs,
  offersPlaced,
  share,
  standardTiers,
  rankings,
}: PageProps) {
  const play = usePlay(boardKey, cards, tiers, store, {
    title: "Films",
    theirs,
    offersPlaced,
    onApply,
    notify,
    withdraw,
    share,
    standardTiers,
    rankings,
    now: () => NOW,
    random: () => 0.5,
  });
  return (
    <>
      <PlayButton {...play.button} />
      {play.playing && <p>playing</p>}
      {play.view}
    </>
  );
}

const playButton = () => screen.getByRole("button", { name: "Play" });

/** Picks a game: all four are on the window as tiles (Designer's variant B). */
async function pickGame(name: RegExp) {
  await userEvent.click(screen.getByRole("radio", { name }));
}

/** Opens the picker and starts the game named. */
async function startGame(name: RegExp) {
  await userEvent.click(playButton());
  await pickGame(name);
  await userEvent.click(screen.getByRole("button", { name: /^Start (?!over|again)/ }));
}

/** Answers with a key, ← by default, and waits for the next duel or the end. */
async function pickLeft(times: number, key = "{ArrowLeft}") {
  for (let i = 0; i < times; i++) {
    const label = () => document.querySelector(".duel__title")?.textContent;
    const before = label();
    await userEvent.keyboard(key);
    await waitFor(() => expect(label()).not.toBe(before));
  }
}

const shownReady = () => screen.findByRole("dialog", { name: "Your ranking is ready" });

describe("Play on a page", () => {
  // The screens come as a chunk of their own; fetched here, Play opens in the frame it is pressed.
  beforeAll(() => loadPlayScreens());
  afterEach(() => vi.restoreAllMocks());

  it("is not offered below three cards", async () => {
    render(<Page store={memoryStore()} cards={cardsOf(2)} />);
    expect(playButton()).toHaveAttribute("aria-disabled", "true");
    await userEvent.click(playButton());
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("plays a game from the picker to the board", async () => {
    const store = memoryStore();
    const onApply = vi.fn<PlayOptions["onApply"]>();
    const notify = vi.fn();
    const count = vi.spyOn(usage, "count");
    const step = vi.spyOn(usage, "step");
    render(<Page store={store} onApply={onApply} notify={notify} />);

    await userEvent.click(playButton());
    expect(screen.getByText(inSummary("3 cards"))).toBeInTheDocument();
    await pickGame(/King of the hill/);
    await userEvent.click(screen.getByRole("button", { name: /^Start (?!over|again)/ }));
    // Counted as the phone names it: the hill is King of the hill.
    expect(count.mock.calls).toEqual([["game.king.start"]]);
    expect(step).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog", { name: "King of the hill" })).toBeInTheDocument();
    expect(screen.getByText("playing")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Duel 1 of 2" })).toHaveFocus();
    expect(screen.getByText("King of the hill")).toBeInTheDocument();

    await pickLeft(2);
    // The last duel puts the result on the board: no result screen, nothing to confirm.
    await waitFor(() => expect(onApply).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole("heading", { name: "Your result" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^(Apply|Refine)$/ })).toBeNull();

    const [rows, played] = onApply.mock.lastCall!;
    expect(rows).toHaveLength(3);
    expect(rows.flat().sort()).toEqual(["c0", "c1", "c2"]);
    expect(played).toEqual({ kind: "hill", cards: 3, duels: 2, startedAt: NOW });
    expect(store.read(playKey("b1"))).toBeNull();
    // Played to its result: done, and the newcomer's first game, once.
    expect(count.mock.calls).toEqual([["game.king.start"], ["game.king.done"]]);
    expect(step.mock.calls).toEqual([["first_game"]]);

    // The result in a window over the board (artboard 35), not a corner's notice.
    const ready = await screen.findByRole("dialog", { name: "Your ranking is ready" });
    expect(within(ready).getByText("3 cards placed from 2 duels")).toBeInTheDocument();
    expect(within(ready).getByRole("button", { name: "See my list" })).toHaveFocus();
    expect(notify).not.toHaveBeenCalled();
    expect(screen.getByText("playing")).toBeInTheDocument();
    await userEvent.click(within(ready).getByRole("button", { name: "See my list" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.queryByText("playing")).not.toBeInTheDocument();
  });

  it("ends on the result's tiers and the ways on: a picture, the rankings, another game", async () => {
    const onApply = vi.fn<PlayOptions["onApply"]>();
    const share = vi.fn();
    const show = vi.fn();
    const { rerender } = render(
      <Page
        store={memoryStore()}
        onApply={onApply}
        theirs
        share={share}
        rankings={{ signedIn: false, show }}
      />,
    );
    await userEvent.click(playButton());
    expect(screen.getByText("Only your version changes.")).toBeInTheDocument();
    await pickGame(/Bracket/);
    await userEvent.click(screen.getByRole("button", { name: /^Start (?!over|again)/ }));
    await pickLeft(2);
    let ready = await screen.findByRole("dialog", { name: "Your ranking is ready" });
    // The first tiers with cards in them, by their letters.
    const [rows] = onApply.mock.lastCall!;
    const filled = TIERS.filter((_, index) => (rows[index] ?? []).length > 0);
    for (const one of filled.slice(0, 3)) {
      expect(within(ready).getByText(one.label)).toBeInTheDocument();
    }
    // A guest is asked to sign in to show it.
    await userEvent.click(
      within(ready).getByRole("button", { name: "Sign in to show it in Rankings" }),
    );
    expect(show).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    rerender(
      <Page
        store={memoryStore()}
        onApply={onApply}
        theirs
        share={share}
        rankings={{ signedIn: true, show }}
      />,
    );
    await userEvent.click(playButton());
    await userEvent.click(screen.getByRole("button", { name: /^Start (?!over|again)/ }));
    await pickLeft(2);
    ready = await screen.findByRole("dialog", { name: "Your ranking is ready" });
    expect(within(ready).getByRole("button", { name: "Show in Rankings" })).toBeInTheDocument();
    await userEvent.click(within(ready).getByRole("button", { name: "Share" }));
    expect(share).toHaveBeenCalledTimes(1);

    await userEvent.click(playButton());
    await userEvent.click(screen.getByRole("button", { name: /^Start (?!over|again)/ }));
    await pickLeft(2);
    ready = await screen.findByRole("dialog", { name: "Your ranking is ready" });
    // Play again: the picker, for the next game.
    await userEvent.click(within(ready).getByRole("button", { name: "Play again" }));
    expect(await screen.findByRole("button", { name: /^Start/ })).toBeInTheDocument();
  });

  it("puts nothing anywhere when every duel was skipped, and says so", async () => {
    const store = memoryStore();
    const notify = vi.fn();
    const onApply = vi.fn<PlayOptions["onApply"]>(() => undefined);
    const count = vi.spyOn(usage, "count");
    const step = vi.spyOn(usage, "step");
    render(<Page store={store} notify={notify} onApply={onApply} />);
    await startGame(/King of the hill/);
    await pickLeft(2, "{ArrowDown}");
    await waitFor(() =>
      expect(notify).toHaveBeenCalledWith({
        text: "Every duel was skipped, so there is nothing to apply.",
      }),
    );
    expect(onApply).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(store.read(playKey("b1"))).toBeNull();
    // Started, never played to a result.
    expect(count.mock.calls).toEqual([["game.king.start"]]);
    expect(step).not.toHaveBeenCalledWith("first_game");
  });

  it("keeps the game on Continue later, says so, and resumes it from the picker", async () => {
    const store = memoryStore();
    const notify = vi.fn();
    render(<Page store={store} notify={notify} />);
    await startGame(/King of the hill/);
    await pickLeft(1);
    await userEvent.click(screen.getByRole("button", { name: "Quit" }));
    const paused = screen.getByRole("dialog", { name: "Paused" });
    expect(within(paused).getByText("Duel 2 of 2 · your tiers so far")).toBeInTheDocument();
    await userEvent.click(within(paused).getByRole("button", { name: "Continue later" }));

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect((notify.mock.lastCall![0] as SnackbarNotice).text).toBe("Game saved · 1 of 2");
    expect(store.read(playKey("b1"))).not.toBeNull();
    expect(playButton()).toHaveAccessibleDescription("A game is saved.");

    await userEvent.click(playButton());
    expect(screen.getByText("King of the hill · 1 of 2")).toBeInTheDocument();
    expect(screen.getByText("Your game · saved today")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(screen.getByRole("heading", { name: "Last duel" })).toBeInTheDocument();
  });

  it("discards the saved game from the receipt", async () => {
    const store = memoryStore();
    const notify = vi.fn();
    render(<Page store={store} notify={notify} />);
    await startGame(/Bracket/);
    await pickLeft(1);
    await userEvent.keyboard("{Escape}");
    await userEvent.click(screen.getByRole("button", { name: "Continue later" }));
    const saved = notify.mock.lastCall![0] as SnackbarNotice;
    expect(saved.action!.text).toBe("Discard");
    act(() => saved.action!.onClick());
    expect(store.read(playKey("b1"))).toBeNull();
    expect(playButton()).not.toHaveAttribute("aria-describedby");
  });

  describe("“Game saved · Discard” once that game is no longer just saved", () => {
    /** A game stopped after its first duel, and what the notice's Discard would then do. */
    async function stopped() {
      const store = memoryStore();
      const notify = vi.fn<(notice: SnackbarNotice) => void>();
      const withdraw = vi.fn<(notice: SnackbarNotice) => void>();
      const onApply = vi.fn<PlayOptions["onApply"]>();
      render(<Page store={store} notify={notify} withdraw={withdraw} onApply={onApply} />);
      await startGame(/King of the hill/);
      await pickLeft(1);
      await userEvent.click(screen.getByRole("button", { name: "Quit" }));
      await userEvent.click(screen.getByRole("button", { name: "Continue later" }));
      const [notice] = notify.mock.lastCall!;
      expect(notice.text).toBe("Game saved · 1 of 2");
      expect(withdraw).not.toHaveBeenCalled();
      return {
        ...{ store, notify, withdraw, onApply, notice },
        kept: () => localGames(store, () => NOW).load("b1"),
        discard: () => act(() => notice.action!.onClick()),
      };
    }

    it("goes as the game goes on, and cannot discard it", async () => {
      const { withdraw, notice, kept, discard } = await stopped();
      await userEvent.click(playButton());
      await userEvent.click(screen.getByRole("button", { name: "Continue" }));
      expect(withdraw.mock.calls).toEqual([[notice]]);
      discard();
      expect(kept()?.history).toHaveLength(1);
      expect(screen.getByRole("heading", { name: "Last duel" })).toBeInTheDocument();
    });

    it("is gone when the game ends, and takes neither its result nor the next game", async () => {
      const { withdraw, notice, onApply, kept, discard } = await stopped();
      await userEvent.click(playButton());
      await userEvent.click(screen.getByRole("button", { name: "Continue" }));
      await pickLeft(1);
      const ready = await screen.findByRole("dialog", { name: "Your ranking is ready" });
      expect(withdraw.mock.calls).toEqual([[notice]]);
      discard();
      expect(onApply).toHaveBeenCalledTimes(1);
      await userEvent.click(within(ready).getByRole("button", { name: "Play again" }));
      await userEvent.click(screen.getByRole("button", { name: /^Start (?!over|again)/ }));
      await pickLeft(1);
      discard();
      expect(kept()?.history).toHaveLength(1);
    });

    it("goes as the game is put on the list, which it stays saved after", async () => {
      const { withdraw, notice, onApply, kept, discard } = await stopped();
      await userEvent.click(playButton());
      await userEvent.click(screen.getByRole("button", { name: "Put on my list now" }));
      await screen.findByRole("dialog", { name: "Your ranking is ready" });
      expect(onApply).toHaveBeenCalledTimes(1);
      expect(withdraw.mock.calls).toEqual([[notice]]);
      discard();
      expect(kept()?.history).toHaveLength(1);
    });

    it("goes as another game starts, and cannot discard that one", async () => {
      const { notify, withdraw, notice, kept, discard } = await stopped();
      await startGame(/Bracket/);
      expect(withdraw.mock.calls).toEqual([[notice]]);
      expect(notify.mock.lastCall![0].text).toBe("Saved game discarded");
      await pickLeft(1);
      discard();
      expect(kept()?.spec.kind).toBe("bracket");
    });

    it("goes as the window's own Discard lets the game go", async () => {
      const store = memoryStore();
      const ids = ["c0", "c1", "c2"];
      const inA = { kind: "picked", tier: "a", ids, keepTier: true } as const;
      const game = newGame("hill", ids, inA, 4, NOW);
      localGames(store, () => NOW).save("b1", { ...game, history: [[0, 1, 0] as const] });
      const notify = vi.fn<(notice: SnackbarNotice) => void>();
      const withdraw = vi.fn<(notice: SnackbarNotice) => void>();
      const page = (tiers: PlayTier[]) => (
        <Page store={store} notify={notify} withdraw={withdraw} tiers={tiers} />
      );
      const { rerender } = render(page([tier("s"), tier("a", ids)]));
      await userEvent.click(playButton());
      await userEvent.click(screen.getByRole("button", { name: "Continue" }));
      await userEvent.click(screen.getByRole("button", { name: "Quit" }));
      await userEvent.click(screen.getByRole("button", { name: "Continue later" }));
      // A is deleted: the window can only let the game go.
      rerender(page([tier("s"), tier("b")]));
      await userEvent.click(playButton());
      expect(withdraw).not.toHaveBeenCalled();
      await userEvent.click(screen.getByRole("button", { name: "Discard" }));
      expect(withdraw.mock.calls).toEqual(notify.mock.calls);
      expect(store.read(playKey("b1"))).toBeNull();
    });

    it("leaves a game played on in another tab meanwhile", async () => {
      const { store, kept, discard } = await stopped();
      const games = localGames(store, () => NOW);
      const further = pick(kept()!, currentPair(kept()!)![0]);
      games.save("b1", further);
      discard();
      expect(kept()?.history).toHaveLength(2);
    });
  });

  it("discards a saved game when another starts, with a way back to it", async () => {
    const store = memoryStore();
    const old = {
      ...newGame("swiss", ["c0", "c1", "c2"], EVERYTHING, 4, NOW),
      history: [[0, 1, 0] as const],
    };
    localGames(store, () => NOW).save("b1", old);
    const notify = vi.fn();
    render(<Page store={store} notify={notify} />);
    expect(playButton()).toHaveAccessibleDescription("A game is saved.");

    await startGame(/Bracket/);
    const receipt = notify.mock.lastCall![0] as SnackbarNotice;
    expect(receipt.text).toBe("Saved game discarded");
    // The new game is kept from its first answer on.
    expect(localGames(store, () => NOW).load("b1")).toBeNull();

    act(() => receipt.action!.onClick());
    expect(localGames(store, () => NOW).load("b1")).toEqual(old);
    // Back to the picker, where the old game waits.
    expect(screen.getByRole("button", { name: "Continue" })).toBeInTheDocument();
  });

  it("opens the game picker with the full board above 64", async () => {
    render(<Page store={memoryStore()} cards={cardsOf(91)} />);
    await userEvent.click(playButton());
    expect(screen.getByText(inSummary("91 cards"))).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Start (?!over|again)/ })).toBeEnabled();
  });

  it("goes from the picker to the choice of cards and back with the choice", async () => {
    const cards = cardsOf(5);
    const tiers = [tier("s", ["c0", "c1"]), tier("a")];
    render(<Page store={memoryStore()} cards={cards} tiers={tiers} />);
    await userEvent.click(playButton());
    await userEvent.click(screen.getByRole("button", { name: /Choose cards/ }));
    await userEvent.click(screen.getByRole("checkbox", { name: /Everything/ }));
    await userEvent.click(screen.getByRole("checkbox", { name: /Cards left/ }));
    await userEvent.click(screen.getByRole("button", { name: "Continue" }));
    // The deck alone: the picker names it, as the app does.
    expect(screen.getByText(inSummary("3 cards from Cards left"))).toBeInTheDocument();
    // Cancel there goes back to the picker, not out.
    // The arrow goes back to the picker; Cancel there closes the whole sheet, as on the app.
    await userEvent.click(screen.getByRole("button", { name: /Choose cards/ }));
    await userEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByRole("dialog", { name: "Play" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /Choose cards/ }));
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("resumes the same participants after a card was added to the board", async () => {
    const store = memoryStore();
    const old = { ...newGame("swiss", ["c0", "c1", "c2"], EVERYTHING, 4, NOW), history: [] };
    localGames(store, () => NOW).save("b1", old);
    render(<Page store={store} cards={cardsOf(4)} />);
    await userEvent.click(playButton());
    expect(screen.getByText(inSummary("4 cards"))).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(screen.getByRole("dialog", { name: "Losers stay" })).toBeInTheDocument();
  });

  it("starts a hill again when a card left the board under it", async () => {
    const store = memoryStore();
    const old = {
      ...newGame("hill", ["c0", "c1", "c2", "c3"], EVERYTHING, 4, NOW),
      history: [[0, 1, 0] as const],
    };
    localGames(store, () => NOW).save("b1", old);
    render(<Page store={store} />);
    await userEvent.click(playButton());
    expect(screen.getByText("The list changed, so this game can’t go on")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Continue" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Start again" }));
    expect(screen.getByRole("dialog", { name: "King of the hill" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Duel 1 of 2" })).toBeInTheDocument();
  });

  it("only lets go of a game whose tier was deleted, and offers the whole board (QA W-GS2)", async () => {
    const store = memoryStore();
    const inA = { kind: "picked", tier: "a", ids: ["c0", "c1", "c2"], keepTier: true } as const;
    const old = {
      ...newGame("hill", ["c0", "c1", "c2"], inA, 4, NOW),
      history: [[0, 1, 0] as const],
    };
    localGames(store, () => NOW).save("b1", old);
    // A was deleted: its cards went to the pool.
    render(<Page store={store} tiers={[tier("s"), tier("b")]} />);
    await userEvent.click(playButton());
    expect(screen.getByText("The list changed, so this game can’t go on")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Start again" })).not.toBeInTheDocument();
    // Never "0 cards" with Start off: a new game is over the whole board.
    expect(screen.getByText(inSummary("3 cards"))).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Start (?!over|again)/ })).toBeEnabled();
    await userEvent.click(screen.getByRole("button", { name: "Discard" }));
    expect(
      screen.queryByText("The list changed, so this game can’t go on"),
    ).not.toBeInTheDocument();
    expect(store.read(playKey("b1"))).toBeNull();
  });

  /** A hill over three cards another device began, going into A and B with the rest left. */
  const placing = {
    ...newGame("hill", ["c0", "c1", "c2"], EVERYTHING, 4, NOW),
    history: [[0, 1, 0] as const],
    into: ["a", "b"],
    leaveRest: true as const,
  };

  it("ends a game in the tiers it names, by their own letters, the rest in no row", async () => {
    const store = memoryStore();
    const onApply = vi.fn<PlayOptions["onApply"]>();
    localGames(store, () => NOW).save("b1", placing);
    render(
      <Page store={store} onApply={onApply} tiers={[tier("s", ["c2"]), tier("a"), tier("b")]} />,
    );
    await userEvent.click(playButton());
    await userEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(localGames(store, () => NOW).load("b1")).toMatchObject({ into: ["a", "b"] });
    await userEvent.keyboard("{ArrowLeft}");
    await waitFor(() => expect(onApply).toHaveBeenCalledTimes(1));
    const [rows] = onApply.mock.lastCall!;
    // S keeps nothing: its card played and left it.
    expect(rows[0]).toEqual([]);
    expect(rows[1]!.length).toBeGreaterThan(0);
    expect(rows.flat().length).toBeLessThan(3);
    const ready = await screen.findByRole("dialog", { name: "Your ranking is ready" });
    const letters = [...ready.querySelectorAll(".tier-preview__band")].map(
      (one) => one.textContent,
    );
    expect(letters).toEqual(["S", "A", "B"].filter((_, i) => rows[i]!.length > 0));
  });

  it("only lets go of a game one of whose tiers to place into was deleted", async () => {
    const store = memoryStore();
    localGames(store, () => NOW).save("b1", placing);
    render(<Page store={store} tiers={[tier("s"), tier("a")]} />);
    await userEvent.click(playButton());
    expect(screen.getByText("The list changed, so this game can’t go on")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^(Continue|Start again)$/ })).toBeNull();
    expect(screen.getByRole("button", { name: /^Start/ })).toBeEnabled();
  });

  it("begins no game with tiers to place into, not even again after one", async () => {
    const store = memoryStore();
    localGames(store, () => NOW).save("b1", {
      ...placing,
      ...newGame("hill", ["c0", "c1", "c2", "gone"], EVERYTHING, 4, NOW),
      history: placing.history,
    });
    render(<Page store={store} />);
    await userEvent.click(playButton());
    await userEvent.click(screen.getByRole("button", { name: "Start again" }));
    await pickLeft(1);
    const saved = JSON.parse(store.read(playKey("b1"))!) as { game: object };
    expect(saved.game).not.toHaveProperty("into");
    expect(saved.game).not.toHaveProperty("leaveRest");
  });

  it("starts the next game from the whole board once a result is applied (QA W-GS1)", async () => {
    const onApply = vi.fn<PlayOptions["onApply"]>(() => undefined);
    render(
      <Page
        store={memoryStore()}
        onApply={onApply}
        cards={cardsOf(4)}
        tiers={[tier("s", ["c0"]), tier("a")]}
      />,
    );
    await userEvent.click(playButton());
    await userEvent.click(screen.getByRole("button", { name: /Choose cards/ }));
    await userEvent.click(screen.getByRole("checkbox", { name: /Everything/ }));
    await userEvent.click(screen.getByRole("checkbox", { name: /Cards left/ }));
    await userEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(screen.getByText(inSummary("3 cards from Cards left"))).toBeInTheDocument();
    await pickGame(/King of the hill/);
    await userEvent.click(screen.getByRole("button", { name: /^Start (?!over|again)/ }));
    await pickLeft(2);
    await waitFor(() => expect(onApply).toHaveBeenCalled());
    await userEvent.click(await screen.findByRole("button", { name: "See my list" }));
    await userEvent.click(playButton());
    expect(screen.getByText(inSummary("4 cards"))).toBeInTheDocument();
  });

  it("remembers the last game on this device", async () => {
    const store = memoryStore();
    const { unmount } = render(<Page store={store} />);
    await startGame(/Bracket/);
    await userEvent.keyboard("{Escape}");
    unmount();
    render(<Page store={store} boardKey="b2" />);
    await userEvent.click(playButton());
    // A game other than Smart opens with the choice unfolded, and says itself in the summary.
    expect(screen.getByText(inSummary("Bracket"))).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /Bracket/ })).toBeChecked();
  });

  it("keeps nothing of a game quit before any answer, and says nothing", async () => {
    const store = memoryStore();
    const notify = vi.fn();
    render(<Page store={store} notify={notify} />);
    await startGame(/Bracket/);
    await userEvent.click(screen.getByRole("button", { name: "Quit" }));
    expect(notify).not.toHaveBeenCalled();
    expect(store.read(playKey("b1"))).toBeNull();
    expect(playButton()).not.toHaveAttribute("aria-describedby");
  });

  it("sees a game kept in another tab, and Start says it goes", async () => {
    const store = memoryStore();
    const notify = vi.fn();
    render(<Page store={store} notify={notify} />);
    expect(playButton()).not.toHaveAttribute("aria-describedby");
    const elsewhere = {
      ...newGame("swiss", ["c0", "c1", "c2"], EVERYTHING, 4, NOW),
      history: [[0, 1, 0] as const],
    };
    localGames(store, () => NOW).save("b1", elsewhere);
    act(() => window.dispatchEvent(new StorageEvent("storage", { key: "play:b1" })));
    expect(playButton()).toHaveAccessibleDescription("A game is saved.");
    await userEvent.click(playButton());
    expect(screen.getByRole("button", { name: "Continue" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /^Start (?!over|again)/ }));
    expect((notify.mock.lastCall![0] as SnackbarNotice).text).toBe("Saved game discarded");
  });

  it("shows no saved dot on a Play that cannot open", () => {
    const store = memoryStore();
    const old = {
      ...newGame("swiss", ["c0", "c1", "c2"], EVERYTHING, 4, NOW),
      history: [[0, 1, 0] as const],
    };
    localGames(store, () => NOW).save("b1", old);
    render(<Page store={store} cards={cardsOf(2)} />);
    expect(playButton()).toHaveAccessibleDescription("Play needs at least 3 cards.");
    expect(document.querySelector(".play-button__dot")).toBeNull();
  });

  it("keeps its keys from the board behind the sheet", async () => {
    const heard = vi.fn();
    window.addEventListener("keydown", heard);
    try {
      render(<Page store={memoryStore()} />);
      await userEvent.click(playButton());
      // 1 places a picked card, the arrows move it and Ctrl+Z undoes, on the board.
      await userEvent.keyboard("1{ArrowRight}{Control>}z{/Control}");
      expect(heard).not.toHaveBeenCalled();
      expect(screen.getByRole("dialog", { name: "Play" })).toBeInTheDocument();
      await userEvent.keyboard("{Escape}");
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    } finally {
      window.removeEventListener("keydown", heard);
    }
  });

  describe("stopped part way (design brief of 22.12)", () => {
    const five = cardsOf(5);

    it("puts the tiers so far on the board and keeps the game for the same duel", async () => {
      const store = memoryStore();
      const onApply = vi.fn<PlayOptions["onApply"]>();
      const notify = vi.fn();
      const count = vi.spyOn(usage, "count");
      // c3 and c4 stand in A already; the rest wait in Cards left.
      render(
        <Page
          store={store}
          cards={five}
          tiers={[tier("s"), tier("a", ["c3", "c4"]), tier("b")]}
          onApply={onApply}
          notify={notify}
        />,
      );
      await startGame(/King of the hill/);
      await pickLeft(1);
      const met = localGames(store, () => NOW).load("b1")!;
      const placed = met.history[0]!.slice(0, 2).map((card) => met.ids[card!]);
      await userEvent.click(screen.getByRole("button", { name: "Quit" }));
      const paused = screen.getByRole("dialog", { name: "Paused" });
      expect(within(paused).getByRole("button", { name: "Put on my list" })).toHaveFocus();
      expect(within(paused).getByText("Dashed cards are still unsure.")).toBeInTheDocument();
      expect(paused.querySelectorAll(".tier-preview__card--dashed")).toHaveLength(2);
      await userEvent.click(within(paused).getByRole("button", { name: "Put on my list" }));

      expect(onApply).toHaveBeenCalledTimes(1);
      const [rows, played] = onApply.mock.lastCall!;
      expect(played).toEqual({ kind: "hill", cards: 2, duels: 1, startedAt: NOW });
      // The cards it has not met are where they were: in A, or in no row at all.
      const there = new Set(["c3", "c4", ...placed]);
      expect(new Set(rows.flat())).toEqual(there);
      for (const id of ["c3", "c4"]) {
        if (!placed.includes(id)) expect(rows[1]).toContain(id);
      }
      expect(screen.queryByRole("dialog", { name: "King of the hill" })).not.toBeInTheDocument();
      const ready = screen.getByRole("dialog", { name: "Your ranking is ready" });
      expect(within(ready).getByText("2 cards placed from 1 of 4 duels")).toBeInTheDocument();
      // Not played to its end: not counted as done, and still there.
      expect(count.mock.calls).toEqual([["game.king.start"]]);
      expect(localGames(store, () => NOW).load("b1")).toEqual(met);

      await userEvent.click(within(ready).getByRole("button", { name: "See my list" }));
      await userEvent.click(playButton());
      await userEvent.click(screen.getByRole("button", { name: "Continue" }));
      expect(screen.getByRole("heading", { name: "Duel 2 of 4" })).toBeInTheDocument();
    });

    it("goes back to the duel on Keep playing, Escape and Back", async () => {
      const store = memoryStore();
      render(<Page store={store} cards={five} />);
      await startGame(/King of the hill/);
      await pickLeft(1);
      await userEvent.keyboard("{Escape}");
      expect(screen.getByRole("dialog", { name: "Paused" })).toBeInTheDocument();
      // The duel's keys are not its own here.
      await userEvent.keyboard("{ArrowLeft}");
      expect(localGames(store, () => NOW).load("b1")!.history).toHaveLength(1);
      await userEvent.keyboard("{Escape}");
      await waitFor(() =>
        expect(screen.queryByRole("dialog", { name: "Paused" })).not.toBeInTheDocument(),
      );
      expect(screen.getByRole("heading", { name: "Duel 2 of 4" })).toBeInTheDocument();
      expect(
        screen.getByRole("dialog", { name: "King of the hill" }).contains(document.activeElement),
      ).toBe(true);
      await userEvent.click(screen.getByRole("button", { name: "Quit" }));
      await userEvent.click(screen.getByRole("button", { name: "Keep playing" }));
      expect(screen.queryByRole("dialog", { name: "Paused" })).not.toBeInTheDocument();
      await pickLeft(1);
      expect(screen.getByRole("heading", { name: "Duel 3 of 4" })).toBeInTheDocument();
    });

    it("has nothing to pause over skips alone: the cross keeps the game and closes", async () => {
      const store = memoryStore();
      render(<Page store={store} cards={five} />);
      await startGame(/King of the hill/);
      await pickLeft(1, "{ArrowDown}");
      await userEvent.click(screen.getByRole("button", { name: "Quit" }));
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(localGames(store, () => NOW).load("b1")!.history).toHaveLength(1);
    });

    it("puts the saved game on the list from the Play window, and starts it over", async () => {
      const store = memoryStore();
      const onApply = vi.fn<PlayOptions["onApply"]>();
      const saved = {
        ...newGame("hill", ["c0", "c1", "c2", "c3"], EVERYTHING, 4, NOW),
        history: [[0, 1, 0] as const],
      };
      localGames(store, () => NOW).save("b1", saved);
      render(<Page store={store} cards={five} onApply={onApply} />);
      await userEvent.click(playButton());
      expect(screen.getByText("King of the hill · 1 of 3")).toBeInTheDocument();
      await userEvent.click(screen.getByRole("button", { name: "Put on my list now" }));
      expect(onApply.mock.lastCall![0].flat().sort()).toEqual(["c0", "c1"]);
      expect(localGames(store, () => NOW).load("b1")).toEqual(saved);

      await userEvent.click(screen.getByRole("button", { name: "Play again" }));
      await pickGame(/King of the hill/);
      await userEvent.click(screen.getByRole("button", { name: "Start over: King of the hill" }));
      // The same game over the same four cards, c4 still not one of them.
      expect(screen.getByRole("dialog", { name: "King of the hill" })).toBeInTheDocument();
      expect(screen.getByRole("heading", { name: "Duel 1 of 3" })).toBeInTheDocument();
    });
  });

  describe("Start with a saved game", () => {
    const four = ["c0", "c1", "c2", "c3"];
    const hill = (over: Partial<ReturnType<typeof newGame>> = {}) => ({
      ...newGame("hill", over.ids ?? four, EVERYTHING, 4, NOW),
      history: [[0, 1, 0] as const],
      ...over,
    });
    const keptIn = (store: KeyValueStore) => localGames(store, () => NOW).load("b1");
    const cardsChip = () => document.querySelector(".play-cards")!.textContent;

    it("starts the same game over, or another as a new one over the whole board", async () => {
      const store = memoryStore();
      localGames(store, () => NOW).save("b1", hill());
      render(<Page store={store} cards={cardsOf(5)} />);
      await userEvent.click(playButton());
      await pickGame(/King of the hill/);
      // What it says is what it starts: that game's four cards, not the fifth added since.
      expect(screen.getByRole("button", { name: "Start over: King of the hill" })).toBeEnabled();
      expect(cardsChip()).toContain("4 cards");
      await pickGame(/Bracket/);
      expect(
        screen.getByRole("button", { name: "Start new · Bracket · 1\u00a0min" }),
      ).toBeEnabled();
      expect(cardsChip()).toContain("5 cards");
    });

    it("lets the saved game go at once, with Undo, and keeps the new one from its first answer", async () => {
      const store = memoryStore();
      const notify = vi.fn<PlayOptions["notify"]>();
      const saved = hill();
      localGames(store, () => NOW).save("b1", saved);
      render(<Page store={store} cards={cardsOf(5)} notify={notify} />);
      await userEvent.click(playButton());
      await pickGame(/King of the hill/);
      await userEvent.click(screen.getByRole("button", { name: "Start over: King of the hill" }));
      expect(keptIn(store)).toBeNull();
      const notice = notify.mock.lastCall![0];
      expect(notice.text).toBe("Saved game discarded");
      act(() => notice.action!.onClick());
      expect(keptIn(store)).toEqual(saved);

      await userEvent.click(screen.getByRole("button", { name: "Start over: King of the hill" }));
      await pickLeft(1);
      expect(keptIn(store)).toMatchObject({ ids: four, chosen: EVERYTHING });
      expect(keptIn(store)!.history).toHaveLength(1);
    });

    it("keeps a game's area and leaves the tiers it named, as Start over always did", async () => {
      const store = memoryStore();
      const chosen = { kind: "rows", tiers: ["s"], pool: false, keepTier: false } as const;
      localGames(store, () => NOW).save(
        "b1",
        hill({ ids: ["c0", "c1", "c2"], chosen, into: ["a"], leaveRest: true }),
      );
      render(
        <Page
          store={store}
          cards={cardsOf(5)}
          tiers={[tier("s", ["c0", "c1", "c2"]), tier("a")]}
        />,
      );
      await userEvent.click(playButton());
      await pickGame(/King of the hill/);
      expect(screen.getByText("Play will rearrange all 3 cards.")).toBeInTheDocument();
      await userEvent.click(screen.getByRole("button", { name: "Start over: King of the hill" }));
      await pickLeft(1);
      expect(keptIn(store)).toMatchObject({ ids: ["c0", "c1", "c2"], chosen });
      expect(keptIn(store)).not.toHaveProperty("into");
    });

    it("begins a new game of the same kind over other cards chosen by hand", async () => {
      const store = memoryStore();
      localGames(store, () => NOW).save("b1", hill());
      render(<Page store={store} cards={cardsOf(5)} />);
      await userEvent.click(playButton());
      await pickGame(/King of the hill/);
      await userEvent.click(screen.getByRole("button", { name: /Choose cards/ }));
      await userEvent.click(
        within(screen.getByRole("dialog")).getByRole("button", { name: "Continue" }),
      );
      expect(cardsChip()).toContain("5 cards");
      await userEvent.click(screen.getByRole("button", { name: /^Start new · King of the hill/ }));
      await pickLeft(1);
      expect(keptIn(store)!.ids).toHaveLength(5);
    });

    it("has the old card and Start for a game that cannot go on", async () => {
      const store = memoryStore();
      localGames(store, () => NOW).save("b1", hill({ ids: [...four, "gone"] }));
      render(<Page store={store} cards={cardsOf(5)} />);
      await userEvent.click(playButton());
      await pickGame(/King of the hill/);
      expect(screen.getByRole("button", { name: "Start again" })).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /^Start over/ })).toBeNull();
      expect(screen.getByRole("button", { name: /^Start King of the hill/ })).toHaveClass(
        "btn--filled",
      );
    });
  });

  it("warns of a new order inside the one tier chosen", async () => {
    render(
      <Page
        store={memoryStore()}
        cards={cardsOf(5)}
        tiers={[tier("s", ["c0", "c1", "c2"]), tier("a", ["c3"])]}
      />,
    );
    await userEvent.click(playButton());
    expect(screen.getByText("Play will rearrange your 4 placed cards.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /Choose cards/ }));
    await userEvent.click(screen.getByRole("checkbox", { name: /Everything/ }));
    await userEvent.click(screen.getByRole("checkbox", { name: /^Tier S/ }));
    await userEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(screen.getByText(inSummary("3 cards from S"))).toBeInTheDocument();
    expect(screen.getByText(/^Fills S · /)).toBeInTheDocument();
    expect(screen.getByText("Play will rearrange all 3 cards.")).toBeInTheDocument();
    expect(screen.getByText("Use Undo to restore your ranking.")).toBeInTheDocument();
  });

  it("ends a bracket on its winner and rough tiers", async () => {
    render(<Page store={memoryStore()} cards={cardsOf(5)} />);
    await startGame(/Bracket/);
    await pickLeft(4);
    const ready = await screen.findByRole("dialog", { name: "Your ranking is ready" });
    expect(within(ready).getByText("5 cards placed from 4 duels")).toBeInTheDocument();
    expect(within(ready).getByText("Winner")).toBeInTheDocument();
    expect(within(ready).getByText("Rough tiers")).toBeInTheDocument();
    expect(ready.querySelectorAll(".tier-preview__card--dashed").length).toBeGreaterThan(0);
  });

  it("finishes a game kept with close calls still to ask", async () => {
    const store = memoryStore();
    const onApply = vi.fn<PlayOptions["onApply"]>();
    const over = {
      ...newGame("hill", ["c0", "c1", "c2", "c3"], EVERYTHING, 4, NOW),
    };
    let game: Game = over;
    while (!isOver(game)) game = pick(game, Math.min(...currentPair(game)!));
    const refining = withCloseCalls(game);
    const left = refining.refineFixed!.pairs.length;
    localGames(store, () => NOW).save("b1", refining);
    render(<Page store={store} cards={cardsOf(4)} onApply={onApply} />);
    await userEvent.click(playButton());
    await userEvent.click(screen.getByRole("button", { name: "Continue" }));
    await pickLeft(left);
    expect(await screen.findByRole("dialog", { name: "Your ranking is ready" })).toBeVisible();
    expect(onApply.mock.lastCall![0].flat()).toHaveLength(4);
  });

  describe("with fifty cards", () => {
    const fifty = cardsOf(50);
    /** Every card but the last `left` into a tier by its key, one after another; the rest skipped. */
    const sortAll = async (keys: string[], times = 50) => {
      for (let i = 0; i < times; i++) await userEvent.keyboard(keys[i % keys.length]!);
    };
    const start = async () => {
      await userEvent.click(playButton());
      await userEvent.click(screen.getByRole("button", { name: /^Start (?!over|again)/ }));
    };

    it("offers Quick sort first and chosen, in the knockout's place, and sorts to the board", async () => {
      const store = memoryStore();
      const onApply = vi.fn<PlayOptions["onApply"]>();
      const count = vi.spyOn(usage, "count");
      render(<Page store={store} cards={fifty} onApply={onApply} />);
      await userEvent.click(playButton());
      const names = screen
        .getAllByRole("radio")
        .map((radio) => radio.closest("label")!.textContent);
      expect(
        names.map((name) => /Quick sort|Smart(?! inside)|Losers|King|Bracket/.exec(name!)?.[0]),
      ).toEqual(["Quick sort", "Smart", "Losers", "King"]);
      expect(screen.getByRole("radio", { name: /Quick sort/ })).toBeChecked();
      expect(screen.getByText("One tap a card: its tier. Then Smart inside S.")).toBeVisible();
      await userEvent.click(screen.getByRole("button", { name: /^Start Quick sort · \d+.min$/ }));
      expect(screen.getByRole("heading", { name: "Card 1 of 50" })).toHaveFocus();
      expect(count.mock.calls).toEqual([["game.quick.start"]]);
      // Three into S and three into A; the others are skipped and stay where they are.
      await sortAll(["1", "2"], 6);
      await sortAll(["{ArrowDown}"], 44);
      // Three in S: duels to put them in order.
      expect(await screen.findByRole("heading", { name: /^Duel 1 of \d$/ })).toHaveFocus();
      expect(screen.getByText("Quick sort · Duels inside S")).toBeInTheDocument();
      expect(onApply).not.toHaveBeenCalled();
      while (onApply.mock.calls.length === 0) {
        await userEvent.keyboard("{ArrowLeft}");
        await act(() => new Promise((done) => setTimeout(done, 100)));
      }
      const [rows, played] = onApply.mock.lastCall!;
      expect(rows.map((row) => row.length)).toEqual([3, 3, 0]);
      expect(played).toMatchObject({ kind: "quick", cards: 6, startedAt: NOW });
      expect(played).not.toHaveProperty("keepsTiers");
      expect(within(await shownReady()).getByText(/^6 cards placed from \d duels?$/)).toBeVisible();
      expect(count.mock.calls).toEqual([["game.quick.start"], ["game.quick.done"]]);
      expect(store.read(playKey("b1"))).toBeNull();
    });

    it("plays the next tier too, by the same duels inside it, once it holds three cards", async () => {
      const onApply = vi.fn<PlayOptions["onApply"]>();
      function Live() {
        const [rows, setRows] = useState<string[][]>([[], [], []]);
        return (
          <Page
            store={memoryStore()}
            cards={fifty}
            tiers={TIERS.map((one, at) => ({ ...one, cardIds: rows[at] ?? [] }))}
            onApply={(next, played) => {
              onApply(next, played);
              setRows(next);
            }}
          />
        );
      }
      render(<Live />);
      await start();
      await sortAll(["2", "3"]);
      // Nothing in S: no duels, and the cards are where they were put.
      const ready = await shownReady();
      expect(within(ready).getByText("50 cards sorted into tiers")).toBeInTheDocument();
      expect(onApply.mock.lastCall![0].map((row) => row.length)).toEqual([0, 25, 25]);
      await userEvent.click(within(ready).getByRole("button", { name: "Play A too" }));
      expect(screen.getByRole("dialog", { name: "Smart" })).toBeInTheDocument();
      expect(screen.getByRole("heading", { name: /^Duel 1 of / })).toBeInTheDocument();
    });

    it("puts the tiers so far on the list, and goes on from the same card after it", async () => {
      const store = memoryStore();
      const onApply = vi.fn<PlayOptions["onApply"]>();
      render(<Page store={store} cards={fifty} onApply={onApply} />);
      await start();
      await sortAll(["1", "3", "{ArrowDown}"], 3);
      await userEvent.keyboard("{Escape}");
      const paused = screen.getByRole("dialog", { name: "Paused" });
      expect(within(paused).getByText("Card 4 of 50 · your tiers so far")).toBeInTheDocument();
      expect(paused.querySelector(".tier-preview__card--dashed")).toBeNull();
      await userEvent.click(within(paused).getByRole("button", { name: "Put on my list" }));
      expect(within(await shownReady()).getByText("2 cards sorted into tiers")).toBeVisible();
      const [rows, played] = onApply.mock.lastCall!;
      expect(rows.map((row) => row.length)).toEqual([1, 0, 1]);
      expect(played).toMatchObject({ kind: "quick", cards: 2, duels: 0, keepsTiers: true });

      cleanup();
      render(<Page store={store} cards={fifty} onApply={onApply} />);
      await userEvent.click(playButton());
      expect(screen.getByText("Quick sort · 3 of 50")).toBeInTheDocument();
      const stages = screen
        .getAllByRole("listitem")
        .filter((one) => /^\d · /.test(one.textContent));
      expect(stages.map((one) => one.textContent)).toEqual([
        "1 · Sort into tiers · 3/50",
        "2 · Duels inside S",
      ]);
      expect(stages[0]).toHaveAttribute("aria-current", "step");
      expect(screen.getByText("So far: S 1 · B 1")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Start over: Quick sort" })).toBeInTheDocument();
      await userEvent.click(screen.getByRole("button", { name: "Continue" }));
      expect(screen.getByRole("heading", { name: "Card 4 of 50" })).toBeInTheDocument();
      // Undo goes on over what was put on the list: the game is as it was.
      await userEvent.keyboard("{Backspace}");
      expect(screen.getByRole("heading", { name: "Card 3 of 50" })).toBeInTheDocument();
    });

    it("goes back from the first duel into the card sorted last", async () => {
      render(<Page store={memoryStore()} cards={fifty} />);
      await start();
      await sortAll(["1"]);
      expect(await screen.findByRole("heading", { name: /^Duel 1 of / })).toHaveFocus();
      await userEvent.keyboard("{Backspace}");
      expect(screen.getByRole("heading", { name: "Card 50 of 50" })).toHaveFocus();
      await userEvent.keyboard("2");
      expect(await screen.findByRole("heading", { name: /^Duel 1 of / })).toBeInTheDocument();
    });

    it("closes on skips alone with no Paused, and says so when nothing was sorted at all", async () => {
      const store = memoryStore();
      const notify = vi.fn();
      const onApply = vi.fn();
      render(<Page store={store} cards={fifty} notify={notify} onApply={onApply} />);
      await start();
      await sortAll(["{ArrowDown}"], 2);
      await userEvent.keyboard("{Escape}");
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(notify.mock.lastCall![0].text).toBe("Game saved · 2 of 50");
      await userEvent.click(playButton());
      // A card of skips alone: nothing to put anywhere.
      expect(screen.queryByRole("button", { name: "Put on my list now" })).toBeNull();
      await userEvent.click(screen.getByRole("button", { name: "Continue" }));
      await sortAll(["{ArrowDown}"], 48);
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      expect(onApply).not.toHaveBeenCalled();
      expect(store.read(playKey("b1"))).toBeNull();
    });

    it("is offered by the cards and the tiers there are, each time the window opens", async () => {
      const store = memoryStore();
      const chosen = () =>
        screen.getAllByRole<HTMLInputElement>("radio").find((radio) => radio.checked)!.labels![0]!
          .textContent;
      render(<Page store={store} cards={fifty} />);
      await userEvent.click(playButton());
      await pickGame(/Smart(?! inside)/);
      expect(chosen()).toMatch(/Smart/);
      await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      await userEvent.click(playButton());
      expect(chosen()).toMatch(/Quick sort/);
      await userEvent.click(screen.getByRole("button", { name: /^Start / }));
      cleanup();
      // Played last, but the board is small: smart is chosen, and all four duel games are there.
      render(<Page store={store} cards={cardsOf(49)} />);
      await userEvent.click(playButton());
      expect(screen.queryByRole("radio", { name: /Quick sort/ })).toBeNull();
      expect(screen.getByRole("radio", { name: /Bracket/ })).toBeInTheDocument();
      expect(chosen()).toMatch(/Smart/);
      cleanup();
      for (const tiers of [
        [tier("s")],
        ["s", "a", "b", "c", "d", "e", "f"].map((id) => tier(id)),
      ]) {
        render(<Page store={store} cards={fifty} tiers={tiers} />);
        await userEvent.click(playButton());
        expect(screen.queryByRole("radio", { name: /Quick sort/ })).toBeNull();
        cleanup();
      }
    });

    it("starts a saved one over into the tiers it named", async () => {
      const store = memoryStore();
      const ids = fifty.map((card) => card.id);
      const begun = sortInto(newQuickGame(ids, EVERYTHING, ["s", "b"], 4, NOW), 1);
      localGames(store, () => NOW).save("b1", begun);
      render(<Page store={store} cards={fifty} />);
      await userEvent.click(playButton());
      expect(screen.getByText("So far: B 1")).toBeInTheDocument();
      await userEvent.click(screen.getByRole("button", { name: "Start over: Quick sort" }));
      expect(screen.getByText("Quick sort · into S–B")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /^A,/ })).toBeNull();
    });
  });

  describe("on a board already placed", () => {
    // Five placed in S and B, A empty; two wait.
    const seven = cardsOf(7);
    const placedTiers = [tier("s", ["c0", "c1"]), tier("a"), tier("b", ["c2", "c3", "c4"])];
    const placedPage = { cards: seven, tiers: placedTiers };
    const place = () =>
      screen.queryByRole("button", { name: /^Place the .*new cards?, start, \d+.min$/ });
    const edges = () =>
      screen.queryByRole("button", { name: /^Check the tier edges, start, \d+.min$/ });
    /** The duels to the end, with the key given for each. */
    async function answerAll(key = "{ArrowLeft}") {
      while (document.querySelector(".duel__title")?.textContent) {
        await userEvent.keyboard(key);
        await act(() => new Promise((done) => setTimeout(done, 100)));
      }
      return shownReady();
    }

    it("offers its new cards and its edges first, and a new game under them", async () => {
      render(<Page store={memoryStore()} {...placedPage} />);
      await userEvent.click(playButton());
      expect(screen.getByText("5 cards are placed. 2 new ones wait in Cards left.")).toBeVisible();
      expect(screen.getByText(/^Up to 2 duels · each finds its place/)).toBeVisible();
      expect(screen.getByText(/^Up to 3 duels · a card moves only if/)).toBeVisible();
      expect(place()).toHaveClass("play-main");
      expect(place()).toHaveAccessibleDescription(/^Up to 2 duels/);
      expect(edges()).not.toHaveClass("play-main");
      expect(screen.getByText("Or a new game")).toBeVisible();
      const start = screen.getByRole("button", { name: /^Start Smart · \d+.min$/ });
      expect(start).toHaveClass("btn--outlined");
      expect(start).toHaveAccessibleDescription(/^Play will rearrange your 5 placed cards/);
    });

    it("offers the edges alone with nothing waiting, and neither where they do not apply", async () => {
      const five = seven.slice(0, 5);
      render(<Page store={memoryStore()} cards={five} tiers={placedTiers} />);
      await userEvent.click(playButton());
      expect(screen.getByText("5 cards are placed.")).toBeVisible();
      expect(place()).toBeNull();
      expect(edges()).toHaveClass("play-main");
      cleanup();
      for (const tiers of [
        // More wait than are placed.
        [tier("s", ["c0"]), tier("a", ["c1"])],
        // One tier with cards.
        [tier("s", ["c0", "c1", "c2", "c3"]), tier("a")],
      ]) {
        render(<Page store={memoryStore()} cards={seven} tiers={tiers} />);
        await userEvent.click(playButton());
        expect(screen.getByText(/^Pick your favourite/)).toBeVisible();
        expect(place() ?? edges()).toBeNull();
        expect(screen.getByRole("button", { name: /^Start Smart · / })).toBeVisible();
        cleanup();
      }
    });

    it("places the new cards and leaves the others be", async () => {
      const store = memoryStore();
      const onApply = vi.fn<PlayOptions["onApply"]>();
      const count = vi.spyOn(usage, "count");
      render(<Page store={store} {...placedPage} onApply={onApply} />);
      await userEvent.click(playButton());
      await userEvent.click(place()!);
      expect(screen.getByRole("dialog", { name: "Place the 2 new cards" })).toBeInTheDocument();
      expect(screen.getByRole("heading", { name: "Duel 1 of 2" })).toHaveFocus();
      // The first beats S's lowest; the second does not.
      await pickLeft(1);
      expect(screen.getByText("Place the 2 new cards · duel 2 of 2")).toBeInTheDocument();
      const ready = await answerAll("{ArrowRight}");
      expect(onApply.mock.calls).toEqual([
        [
          [["c0", "c5", "c1"], [], ["c2", "c3", "c4", "c6"]],
          { kind: "place", cards: 7, duels: 2, startedAt: NOW },
        ],
      ]);
      expect(within(ready).getByText("2 cards placed from 2 duels")).toBeVisible();
      expect(count.mock.calls).toEqual([["game.place.start"], ["game.place.done"]]);
      expect(store.read(playKey("b1"))).toBeNull();
      // Not the game the window opens on: it still opens on smart.
      expect(store.read("tyl:playKind")).toBeNull();
    });

    it("checks the edges: a card that lost goes down, and says how many did", async () => {
      const onApply = vi.fn<PlayOptions["onApply"]>();
      const count = vi.spyOn(usage, "count");
      render(<Page store={memoryStore()} {...placedPage} onApply={onApply} />);
      await userEvent.click(playButton());
      await userEvent.click(edges()!);
      await pickLeft(2, "{ArrowRight}");
      const ready = await answerAll();
      // c1 lost to c2 and c3, and stands right under them.
      expect(onApply.mock.lastCall![0]).toEqual([["c0"], [], ["c2", "c3", "c1", "c4"]]);
      expect(within(ready).getByText("1 card moved one tier down")).toBeVisible();
      expect(count.mock.calls).toEqual([["game.edges.start"], ["game.edges.done"]]);
    });

    it("leaves the board alone when every card held its tier, and says so", async () => {
      const onApply = vi.fn<PlayOptions["onApply"]>();
      const store = memoryStore();
      render(<Page store={store} {...placedPage} onApply={onApply} />);
      await userEvent.click(playButton());
      await userEvent.click(edges()!);
      const ready = await answerAll();
      expect(within(ready).getByText("Every card held its tier")).toBeVisible();
      // Nothing for the board's Undo to take back.
      expect(onApply).not.toHaveBeenCalled();
      expect(store.read(playKey("b1"))).toBeNull();
    });

    it("stops part way: Paused, on the list now, and on from the same duel", async () => {
      const store = memoryStore();
      const onApply = vi.fn<PlayOptions["onApply"]>();
      render(<Page store={store} {...placedPage} onApply={onApply} />);
      await userEvent.click(playButton());
      await userEvent.click(place()!);
      await pickLeft(1);
      await userEvent.keyboard("{Escape}");
      const paused = screen.getByRole("dialog", { name: "Paused" });
      expect(within(paused).getByText("Duel 2 of 2 · your tiers so far")).toBeInTheDocument();
      expect(paused.querySelector(".tier-preview__card--dashed")).toBeNull();
      await userEvent.click(within(paused).getByRole("button", { name: "Put on my list" }));
      const ready = await shownReady();
      expect(within(ready).getByText("1 card placed from 1 of 2 duels")).toBeVisible();
      expect(onApply.mock.lastCall![0]).toEqual([["c0", "c5", "c1"], [], ["c2", "c3", "c4"]]);
      cleanup();

      // The saved game comes first, and the offer waits for it to go.
      render(<Page store={store} {...placedPage} />);
      await userEvent.click(playButton());
      expect(screen.getByText("Place the 2 new cards · 1 of 2")).toBeInTheDocument();
      expect(screen.getByText("So far: S 3 · B 3")).toBeInTheDocument();
      expect(place() ?? edges()).toBeNull();
      expect(screen.getByRole("button", { name: /^Start new · Smart · / })).toBeInTheDocument();
      await userEvent.click(screen.getByRole("button", { name: "Continue" }));
      expect(screen.getByRole("heading", { name: "Last duel" })).toBeInTheDocument();
    });

    it("has nothing to put on the list while every card holds its tier, and says why", async () => {
      render(<Page store={memoryStore()} {...placedPage} />);
      await userEvent.click(playButton());
      await userEvent.click(edges()!);
      await pickLeft(1, "{ArrowRight}");
      await userEvent.keyboard("{Escape}");
      const put = screen.getByRole("button", { name: "Put on my list" });
      // Nothing moved yet: the button is there, says why, and does nothing.
      expect(put).toHaveAttribute("aria-disabled", "true");
      expect(put).toHaveAccessibleDescription("Every card held its tier");
      expect(screen.getByRole("button", { name: "Keep playing" })).toHaveFocus();
      await userEvent.click(put);
      expect(screen.getByRole("dialog", { name: "Paused" })).toBeInTheDocument();
      await userEvent.click(screen.getByRole("button", { name: "Continue later" }));

      await userEvent.click(playButton());
      expect(screen.getByText("Check the tier edges · 1 of 3")).toBeInTheDocument();
      expect(screen.queryByText(/^So far:/)).toBeNull();
      const now = screen.getByRole("button", { name: "Put on my list now" });
      expect(now).toHaveAttribute("aria-disabled", "true");
      expect(now).toHaveAccessibleDescription("Every card held its tier");
    });

    it("puts the edges on the list part way once a card has moved, and says how far it got", async () => {
      const threeTiers = [
        tier("s", ["c0", "c1"]),
        tier("a", ["c2", "c3"]),
        tier("b", ["c4", "c5", "c6"]),
      ];
      const onApply = vi.fn<PlayOptions["onApply"]>();
      render(<Page store={memoryStore()} cards={seven} tiers={threeTiers} onApply={onApply} />);
      await userEvent.click(playButton());
      await userEvent.click(edges()!);
      // c1 loses to c2 and c3; A's own edge is still to come.
      await pickLeft(2, "{ArrowRight}");
      await userEvent.keyboard("{Escape}");
      const put = screen.getByRole("button", { name: "Put on my list" });
      expect(put).toHaveFocus();
      expect(put).not.toHaveAttribute("aria-disabled");
      await userEvent.click(put);
      expect(
        within(await shownReady()).getByText(/^1 card moved one tier down · duel 2 of \d$/),
      ).toBeVisible();
      expect(onApply.mock.lastCall![0]).toEqual([["c0"], ["c2", "c3", "c1"], ["c4", "c5", "c6"]]);
    });

    it("only lets a saved one go once the board lost a card of it, and offers it anew", async () => {
      const store = memoryStore();
      const begun = newPlacedGame("place", boardOf(seven, placedTiers), 4, NOW)!;
      localGames(store, () => NOW).save("b1", { ...begun, history: [[0, 2, 0]] });
      // c1, S's lowest, has gone.
      const cards = seven.filter((card) => card.id !== "c1");
      render(<Page store={store} cards={cards} tiers={placedTiers} />);
      await userEvent.click(playButton());
      expect(screen.getByText("The list changed, so this game can’t go on")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Start again" })).toBeNull();
      await userEvent.click(screen.getByRole("button", { name: "Discard" }));
      expect(place()).toHaveClass("play-main");
    });

    it("is offered on somebody else's list once the version shown is one's own", async () => {
      const { rerender } = render(
        <Page store={memoryStore()} {...placedPage} theirs offersPlaced={false} />,
      );
      await userEvent.click(playButton());
      expect(place() ?? edges()).toBeNull();
      expect(screen.getByRole("button", { name: /^Start Smart · / })).toHaveClass("btn--filled");
      rerender(<Page store={memoryStore()} {...placedPage} theirs />);
      expect(place()).toBeInTheDocument();
      expect(screen.getByText("Only your version changes.")).toBeInTheDocument();
    });

    it("moves the cards chip to the new game, and gives it the focus back", async () => {
      render(<Page store={memoryStore()} {...placedPage} />);
      await userEvent.click(playButton());
      const chip = () => screen.getByRole("button", { name: /Choose cards$/ });
      expect(chip().parentElement).toHaveTextContent(/^Or a new game/);
      await userEvent.click(chip());
      await userEvent.click(screen.getByRole("checkbox", { name: /^Cards left/ }));
      await userEvent.click(screen.getByRole("button", { name: "Continue" }));
      expect(chip()).toHaveFocus();
      expect(screen.getByRole("button", { name: /^Start Smart · / })).toHaveClass("btn--outlined");
      expect(place()).toBeInTheDocument();
    });
  });

  describe("on a board of one tier", () => {
    const four = cardsOf(4);
    const own = tier(
      "own",
      four.map((card) => card.id),
    );
    const letters = ["S", "A", "B", "C", "D"].map((label) => tier(label));
    const into = () => screen.getByRole("button", { name: "Place into S–D" });
    /** The page's part: which game the tiers came for, and whether they are here. */
    const Board = ({
      onApply = vi.fn(),
      add,
      takeBack,
      store = memoryStore(),
      from = null,
    }: {
      onApply?: PlayOptions["onApply"];
      add: (at: number) => void;
      takeBack: () => void;
      store?: KeyValueStore;
      from?: number | null;
    }) => {
      const [game, setGame] = useState<number | null>(from);
      return (
        <Page
          store={store}
          cards={four}
          tiers={game === null ? [own] : [...letters, own]}
          standardTiers={{
            tiers: [...letters, own],
            left: "own",
            offered: true,
            game,
            add: (at) => {
              add(at);
              setGame(at);
              return letters.map((tier) => tier.id);
            },
            takeBack: () => {
              takeBack();
              setGame(null);
            },
          }}
          onApply={onApply}
        />
      );
    };

    it("sorts out of it into S–D, whose tiers come as the game starts", async () => {
      const store = memoryStore();
      const add = vi.fn();
      const onApply = vi.fn<PlayOptions["onApply"]>();
      render(<Board store={store} add={add} takeBack={vi.fn()} onApply={onApply} />);
      await userEvent.click(playButton());
      await userEvent.click(into());
      expect(add).not.toHaveBeenCalled();
      await userEvent.click(screen.getByRole("button", { name: /^Start (?!over|again)/ }));
      expect(add).toHaveBeenCalledWith(NOW);
      await pickLeft(1);
      await userEvent.keyboard("{Escape}");
      await userEvent.click(screen.getByRole("button", { name: "Put on my list" }));
      const [rows] = onApply.mock.lastCall!;
      expect(rows).toHaveLength(6);
      expect(rows.slice(0, 5).flat()).toHaveLength(2);
      // The two it has not met wait in the board's own tier.
      expect(rows[5]).toHaveLength(2);
      const { spec, chosen } = localGames(store, () => NOW).load("b1")!;
      expect(spec).toMatchObject({ kind: "smart", tiers: 4 });
      expect(chosen).toEqual(EVERYTHING);
    });

    it("takes them back from a game nobody answered", async () => {
      const takeBack = vi.fn();
      render(<Board add={vi.fn()} takeBack={takeBack} />);
      await userEvent.click(playButton());
      await userEvent.click(into());
      await userEvent.click(screen.getByRole("button", { name: /^Start (?!over|again)/ }));
      expect(takeBack).not.toHaveBeenCalled();
      await userEvent.click(screen.getByRole("button", { name: "Quit" }));
      expect(takeBack).toHaveBeenCalledTimes(1);
    });

    it("takes them back when the page opens with their game gone, and not while it is kept", () => {
      const store = memoryStore();
      const takeBack = vi.fn();
      const game = {
        ...newGame("smart", ["c0", "c1", "c2", "c3"], EVERYTHING, 4, NOW, 4),
        history: [[0, 1, 0] as const],
      };
      localGames(store, () => NOW).save("b1", game);
      render(<Board store={store} add={vi.fn()} takeBack={takeBack} from={NOW} />);
      expect(takeBack).not.toHaveBeenCalled();
      cleanup();
      render(<Board store={store} add={vi.fn()} takeBack={takeBack} from={NOW - 1} />);
      expect(takeBack).toHaveBeenCalledTimes(1);
    });

    it("orders the one tier until S–D is asked for", async () => {
      const store = memoryStore();
      const add = vi.fn();
      render(<Board store={store} add={add} takeBack={vi.fn()} />);
      await userEvent.click(playButton());
      expect(into()).toHaveAttribute("aria-pressed", "false");
      expect(screen.getByText("Play will rearrange all 4 cards.")).toBeInTheDocument();
      await userEvent.click(screen.getByRole("button", { name: /^Start (?!over|again)/ }));
      await pickLeft(1);
      expect(add).not.toHaveBeenCalled();
      expect(localGames(store, () => NOW).load("b1")!.chosen).toEqual({
        kind: "rows",
        tiers: ["own"],
        pool: false,
        keepTier: true,
      });
    });

    it("starts a game over as it was, in the one tier or into S–D", async () => {
      const store = memoryStore();
      const add = vi.fn();
      render(<Board store={store} add={add} takeBack={vi.fn()} />);
      const startOver = () => screen.queryByRole("button", { name: "Start over: Smart" });
      await userEvent.click(playButton());
      await userEvent.click(screen.getByRole("button", { name: /^Start Smart/ }));
      await pickLeft(1);
      await userEvent.keyboard("{Escape}");
      await userEvent.click(screen.getByRole("button", { name: "Continue later" }));
      await userEvent.click(playButton());
      expect(into()).toHaveAttribute("aria-pressed", "false");
      expect(screen.getByText(inSummary("4 cards"))).toBeInTheDocument();
      expect(startOver()).toBeInTheDocument();
      // Asked for now, S–D makes it another game.
      await userEvent.click(into());
      expect(startOver()).toBeNull();
      await userEvent.click(screen.getByRole("button", { name: /^Start new · Smart/ }));
      await pickLeft(1);
      await userEvent.keyboard("{Escape}");
      await userEvent.click(screen.getByRole("button", { name: "Continue later" }));
      expect(add).toHaveBeenCalledTimes(1);

      await userEvent.click(playButton());
      expect(into()).toHaveAttribute("aria-pressed", "true");
      expect(screen.getByText("Play will rearrange 4 cards into S–D.")).toBeInTheDocument();
      await userEvent.click(startOver()!);
      expect(add).toHaveBeenCalledTimes(2);
      await pickLeft(1);
      expect(localGames(store, () => NOW).load("b1")!.chosen).toEqual(EVERYTHING);
    });
  });
});

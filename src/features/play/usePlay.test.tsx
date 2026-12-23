import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { memoryStore, type KeyValueStore } from "../../lib/storage";
import { usage } from "../../lib/usage";
import type { SnackbarNotice } from "../../ui/Snackbar";
import type { PlayCard, PlayTier } from "./board";
import { EVERYTHING } from "./chosen";
import { newGame } from "./game";
import { PlayButton } from "./PlayButton";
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
  theirs?: boolean;
  share?: PlayOptions["share"];
  rankings?: PlayOptions["rankings"];
}

function Page({
  cards = THREE,
  tiers = TIERS,
  store,
  boardKey = "b1",
  onApply = () => undefined,
  notify = () => undefined,
  theirs,
  share,
  rankings,
}: PageProps) {
  const play = usePlay(boardKey, cards, tiers, store, {
    title: "Films",
    theirs,
    onApply,
    notify,
    share,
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
  await userEvent.click(screen.getByRole("button", { name: /^Start/ }));
}

/** Answers with a key, ← by default, and waits for the next duel or the end. */
async function pickLeft(times: number, key = "{ArrowLeft}") {
  for (let i = 0; i < times; i++) {
    const label = () => screen.queryAllByText(/^Duel/)[0]?.textContent;
    const before = label();
    await userEvent.keyboard(key);
    await waitFor(() => expect(label()).not.toBe(before));
  }
}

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
    await userEvent.click(screen.getByRole("button", { name: /^Start/ }));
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
    expect(played).toEqual({ kind: "hill", cards: 3, duels: 2 });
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
    expect(
      screen.getByText("The result goes into your version. The author’s ranking doesn’t change."),
    ).toBeInTheDocument();
    await pickGame(/Bracket/);
    await userEvent.click(screen.getByRole("button", { name: /^Start/ }));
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
    await userEvent.click(screen.getByRole("button", { name: /^Start/ }));
    await pickLeft(2);
    ready = await screen.findByRole("dialog", { name: "Your ranking is ready" });
    expect(within(ready).getByRole("button", { name: "Show in Rankings" })).toBeInTheDocument();
    await userEvent.click(within(ready).getByRole("button", { name: "Share as image" }));
    expect(share).toHaveBeenCalledTimes(1);

    await userEvent.click(playButton());
    await userEvent.click(screen.getByRole("button", { name: /^Start/ }));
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

  it("keeps the game on Quit, says so, and resumes it from the picker", async () => {
    const store = memoryStore();
    const notify = vi.fn();
    render(<Page store={store} notify={notify} />);
    await startGame(/King of the hill/);
    await pickLeft(1);
    await userEvent.click(screen.getByRole("button", { name: "Quit" }));

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect((notify.mock.lastCall![0] as SnackbarNotice).text).toBe("Game saved · 1 of 2");
    expect(store.read(playKey("b1"))).not.toBeNull();
    expect(playButton()).toHaveAccessibleDescription("A game is saved.");

    await userEvent.click(playButton());
    expect(screen.getByText("King of the hill · 1 of 2")).toBeInTheDocument();
    expect(screen.getByText("Your game · started today")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Resume" }));
    expect(screen.getAllByText("Duel 2 of 2")).not.toHaveLength(0);
  });

  it("discards the saved game from the receipt", async () => {
    const store = memoryStore();
    const notify = vi.fn();
    render(<Page store={store} notify={notify} />);
    await startGame(/Bracket/);
    await pickLeft(1);
    await userEvent.keyboard("{Escape}");
    const saved = notify.mock.lastCall![0] as SnackbarNotice;
    expect(saved.action!.text).toBe("Discard");
    act(() => saved.action!.onClick());
    expect(store.read(playKey("b1"))).toBeNull();
    expect(playButton()).not.toHaveAttribute("aria-describedby");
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
    expect(screen.getByRole("button", { name: "Resume" })).toBeInTheDocument();
  });

  it("opens the game picker with the full board above 64", async () => {
    render(<Page store={memoryStore()} cards={cardsOf(91)} />);
    await userEvent.click(playButton());
    expect(screen.getByText(inSummary("91 cards"))).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Start/ })).toBeEnabled();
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
    await userEvent.click(screen.getByRole("button", { name: "Resume" }));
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
    expect(screen.queryByRole("button", { name: "Resume" })).not.toBeInTheDocument();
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
    expect(screen.getByRole("button", { name: /^Start/ })).toBeEnabled();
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
    await userEvent.click(screen.getByRole("button", { name: "Resume" }));
    expect(localGames(store, () => NOW).load("b1")).toMatchObject({ into: ["a", "b"] });
    await userEvent.keyboard("{ArrowLeft}");
    await waitFor(() => expect(onApply).toHaveBeenCalledTimes(1));
    const [rows] = onApply.mock.lastCall!;
    // S keeps nothing: its card played and left it.
    expect(rows[0]).toEqual([]);
    expect(rows[1]!.length).toBeGreaterThan(0);
    expect(rows.flat().length).toBeLessThan(3);
    const ready = await screen.findByRole("dialog", { name: "Your ranking is ready" });
    const letters = [...ready.querySelectorAll(".game-ready__band")].map((one) => one.textContent);
    expect(letters).toEqual(["S", "A", "B"].filter((_, i) => rows[i]!.length > 0));
  });

  it("only lets go of a game one of whose tiers to place into was deleted", async () => {
    const store = memoryStore();
    localGames(store, () => NOW).save("b1", placing);
    render(<Page store={store} tiers={[tier("s"), tier("a")]} />);
    await userEvent.click(playButton());
    expect(screen.getByText("The list changed, so this game can’t go on")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^(Resume|Start again)$/ })).toBeNull();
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
    await userEvent.click(screen.getByRole("button", { name: /^Start/ }));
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
    expect(screen.getByRole("button", { name: "Resume" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /^Start/ }));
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
});

import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import {
  addToPool,
  arrangeItems,
  itemsIn,
  liveItems,
  newBoard,
  rankedTiers,
  setDisplayMode,
  type Board,
} from "../features/boards/model";
import { setNote } from "../features/boards/notes";
import type { PublishingDeps } from "../features/boards/BoardSettings";
import { boardsRepository, type BoardsRepository } from "../features/boards/repository";
import { NOTE_SAVE_MS } from "../features/tierboard/useNoteDraft";
import { loadPlayScreens } from "../features/play/usePlay";
import { memoryStore } from "../lib/storage";
import { usage } from "../lib/usage";
import type { PublishedList } from "../api/types";
import { BoardPage } from "./BoardPage";

vi.mock("../lib/api", async () => (await import("../test/apiMock")).apiStubs());

const POSTER = "https://image.tmdb.org/t/p/w500/a.jpg";
const WORDS = "Saw it with my brother.\n\nThe ending is still the best.";

const filmBoard = (notes: Record<string, string> = {}): Board => {
  let n = 0;
  const next = () => `u${n++}`;
  const made = addToPool(
    newBoard("films", "Films", 100, next),
    [
      { title: "Ex Machina", imageUrl: null },
      { title: "The Witch", imageUrl: POSTER },
      { title: "Climax", imageUrl: null },
    ],
    100,
    next,
  );
  const first = liveItems(made)[0]!.uid;
  return liveItems(made).reduce(
    (board, { uid, title }) => setNote(board, uid, notes[title] ?? "", 200),
    arrangeItems(made, [[first], [], [], [], []], 100),
  );
};

const refused = () => Promise.reject(new Error("not here"));
const noPublishing: PublishingDeps = {
  publish: refused,
  republish: refused,
  unpublish: refused,
  loadOriginal: refused,
  readList: () => Promise.resolve({} as PublishedList),
};

let clock = 1000;
const open = (repository: BoardsRepository) => {
  const router = createMemoryRouter(
    [
      {
        path: "/b/:uid",
        element: (
          <BoardPage
            repository={repository}
            now={() => ++clock}
            find={() => Promise.resolve({ items: [], hasMore: false, notices: [], rest: false })}
            upload={refused}
            linkWeb={refused}
            keepWeb={undefined}
            publishing={noPublishing}
            houseStore={memoryStore()}
            houseRepository={boardsRepository(memoryStore())}
          />
        ),
      },
      { path: "/b", element: <h1>boards page</h1> },
    ],
    { initialEntries: ["/b/films"] },
  );
  return render(<RouterProvider router={router} />);
};
const kept = (board = filmBoard()) => {
  const repository = boardsRepository(memoryStore());
  repository.save(board);
  return repository;
};
const wordsOn = (repository: BoardsRepository, title: string) =>
  repository.get("films")!.items.find((item) => item.title === title)?.note?.text ?? null;
const tile = (name: string) => screen.getByRole("button", { name });
const page = (name: string) => screen.getByRole("dialog", { name });
const field = (name: string) => screen.getByRole("textbox", { name: `Your thoughts on ${name}` });
const startWriting = (name: string) =>
  userEvent.click(screen.getByRole("button", { name: `Your thoughts on ${name}` }));

/** A window from 1200 px, where the card opens beside the board. */
const wideWindow = () => {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query === "(min-width: 1200px)" || query === "(hover: hover) and (pointer: fine)",
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  onTestFinished(() => void vi.unstubAllGlobals());
};

describe("a card's own page on a list of one's own", () => {
  it("opens on a double click, ready to read, and writing begins with a press on the words", async () => {
    const repository = kept();
    open(repository);
    await userEvent.dblClick(tile("The Witch"));
    const card = within(page("The Witch"));
    expect(card.getByRole("heading", { name: "The Witch" })).toBeInTheDocument();
    expect(card.getByText("Your thoughts…")).toBeInTheDocument();
    expect(card.getByText("Only you see this")).toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: /Your thoughts/ })).toBeNull();

    await userEvent.click(card.getByText("Your thoughts…"));
    expect(field("The Witch")).toHaveFocus();
    await userEvent.type(field("The Witch"), "Cold and slow");
    await userEvent.click(card.getByRole("button", { name: "Done" }));
    expect(wordsOn(repository, "The Witch")).toBe("Cold and slow");
    expect(card.getByText("Cold and slow")).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    // Heard on the board, and the card is no less itself for it.
    expect(tile("The Witch, has text")).toHaveClass("noted");
  });

  it("opens by Open under the picked card, with a picture or without", async () => {
    open(kept());
    for (const name of ["Climax", "The Witch"]) {
      await userEvent.click(tile(name));
      expect(screen.queryByRole("button", { name: "View picture" })).toBeNull();
      await userEvent.click(screen.getAllByRole("button", { name: "Open" })[0]!);
      expect(page(name)).toBeInTheDocument();
      await userEvent.keyboard("{Escape}");
      await userEvent.keyboard("{Escape}");
    }
  });

  it("has Open first in the card's menu, in place of View picture", async () => {
    open(kept());
    await userEvent.pointer({ keys: "[MouseRight]", target: tile("The Witch") });
    const menu = within(screen.getByRole("menu", { name: "The Witch" }));
    expect(menu.getAllByRole("menuitem")[0]).toHaveTextContent("Open");
    expect(menu.queryByRole("menuitem", { name: "View picture" })).toBeNull();
    await userEvent.click(menu.getByRole("menuitem", { name: "Open" }));
    expect(page("The Witch")).toBeInTheDocument();
  });

  it("goes through the cards by rows and then those left, no further than the ends", async () => {
    open(kept());
    await userEvent.dblClick(tile("Ex Machina"));
    const arrow = (name: string) => screen.getByRole("button", { name });
    expect(arrow("Previous card")).toHaveAttribute("aria-disabled", "true");
    await userEvent.click(arrow("Next card"));
    expect(page("The Witch")).toBeInTheDocument();
    await userEvent.keyboard("{ArrowRight}");
    expect(page("Climax")).toBeInTheDocument();
    expect(arrow("Next card")).toHaveAttribute("aria-disabled", "true");
    await userEvent.click(arrow("Next card"));
    expect(page("Climax")).toBeInTheDocument();
  });

  it("moves, renames and removes the card by ⋮, its words with it", async () => {
    const repository = kept(filmBoard({ "The Witch": WORDS }));
    open(repository);
    await userEvent.dblClick(tile("The Witch, has text"));
    const more = screen.getByRole("button", { name: "More for The Witch" });
    await userEvent.click(more);
    await userEvent.click(
      within(screen.getAllByRole("dialog", { name: "The Witch" }).at(-1)!).getByRole("button", {
        name: "A",
      }),
    );
    const now = repository.get("films")!;
    expect(itemsIn(now, rankedTiers(now)[1]!.uid).map((item) => item.title)).toEqual(["The Witch"]);
    expect(page("The Witch")).toBeInTheDocument();
    expect(wordsOn(repository, "The Witch")).toBe(WORDS);

    await userEvent.click(more);
    await userEvent.click(screen.getByRole("button", { name: "Remove from list" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(wordsOn(repository, "The Witch")).toBeNull();
    await userEvent.click(within(screen.getByRole("status")).getByRole("button", { name: "Undo" }));
    expect(wordsOn(repository, "The Witch")).toBe(WORDS);
  });
});

describe("the ranked list of one's own list", () => {
  it("opens a card's page from its window, and says which cards have words", async () => {
    const repository = kept(setDisplayMode(filmBoard({ "Ex Machina": WORDS }), "FLAT_RANKED", 300));
    open(repository);
    await userEvent.click(screen.getByRole("button", { name: /Ex Machina, has text/ }));
    await userEvent.click(screen.getByRole("button", { name: "Open" }));
    expect(page("Ex Machina")).toHaveTextContent("The ending is still the best.");
    await userEvent.click(screen.getByRole("button", { name: "Next card" }));
    await startWriting("The Witch");
    await userEvent.type(field("The Witch"), "Mine too");
    await userEvent.keyboard("{Escape}{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(wordsOn(repository, "The Witch")).toBe("Mine too");
  });
});

describe("a game over a list with words", () => {
  beforeAll(() => loadPlayScreens());

  it("moves the cards and leaves every word, its Undo too", async () => {
    const notes = { "Ex Machina": "One", "The Witch": WORDS, Climax: "Three" };
    const repository = kept(filmBoard(notes));
    open(repository);
    const all = () =>
      Object.fromEntries(Object.keys(notes).map((title) => [title, wordsOn(repository, title)]));
    await userEvent.click(screen.getByRole("button", { name: /^Play/ }));
    await userEvent.click(screen.getByRole("radio", { name: /King of the hill/ }));
    await userEvent.click(screen.getByRole("button", { name: /^Start/ }));
    for (const duel of ["Duel 1 of 2", "Last duel"]) {
      await screen.findByText(duel, { selector: "[aria-live] *, [aria-live]" });
      const [left] = await screen.findAllByRole("button", { name: /^Pick / });
      // The game has no corner and says nothing of the words.
      expect(left!.querySelector(".noted, .noted__fold")).toBeNull();
      await userEvent.click(left!);
    }
    const ready = await screen.findByRole(
      "dialog",
      { name: "Your ranking is ready" },
      { timeout: 3000 },
    );
    await userEvent.click(within(ready).getByRole("button", { name: "See my list" }));
    expect(await screen.findByText("3 of 3 placed")).toBeInTheDocument();
    expect(all()).toEqual(notes);
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(all()).toEqual(notes);
  });

  it("keeps words written after the game through the game's Undo", async () => {
    const repository = kept();
    open(repository);
    await userEvent.click(tile("The Witch"));
    await userEvent.keyboard("2");
    await userEvent.dblClick(tile("The Witch"));
    await startWriting("The Witch");
    await userEvent.type(field("The Witch"), "After");
    await userEvent.keyboard("{Escape}{Escape}");
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(wordsOn(repository, "The Witch")).toBe("After");
  });
});

describe("words typed on a card", () => {
  beforeEach(() => window.localStorage.removeItem("tyl:usage"));

  it("are kept when the tab is closed right after the last letter", async () => {
    const repository = kept();
    open(repository);
    await userEvent.dblClick(tile("Climax"));
    await startWriting("Climax");
    fireEvent.change(field("Climax"), { target: { value: "Too loud" } });
    expect(wordsOn(repository, "Climax")).toBeNull();
    fireEvent(window, new Event("pagehide"));
    expect(wordsOn(repository, "Climax")).toBe("Too loud");
  });

  it("are kept when the page of the card goes with them still on their way", async () => {
    const repository = kept();
    const { unmount } = open(repository);
    await userEvent.dblClick(tile("Climax"));
    await startWriting("Climax");
    fireEvent.change(field("Climax"), { target: { value: "Too loud" } });
    unmount();
    expect(wordsOn(repository, "Climax")).toBe("Too loud");
  });

  it("do not make the list edited, and are gone once erased", async () => {
    const repository = kept();
    const { editedAt } = repository.get("films")!;
    open(repository);
    await userEvent.dblClick(tile("Climax"));
    await startWriting("Climax");
    await userEvent.type(field("Climax"), "Too loud");
    await userEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(repository.get("films")!.editedAt).toBe(editedAt);
    await startWriting("Climax");
    await userEvent.clear(field("Climax"));
    await userEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(wordsOn(repository, "Climax")).toBeNull();
    expect(screen.getByText("Your thoughts…")).toBeInTheDocument();
    expect(repository.get("films")!.editedAt).toBe(editedAt);
  });

  it("take in what another tab wrote, and lose none of their own", async () => {
    const repository = kept(filmBoard({ Climax: "Loud." }));
    open(repository);
    await userEvent.dblClick(tile("Climax, has text"));
    await startWriting("Climax");
    fireEvent.change(field("Climax"), { target: { value: "Loud. And long." } });
    const there = repository.get("films")!;
    const uid = there.items.find((item) => item.title === "Climax")!.uid;
    act(() => void repository.save(setNote(there, uid, "Loud. From the phone.", 5000)));
    const { value } = field("Climax") as HTMLTextAreaElement;
    expect(value).toContain("And long.");
    expect(value).toContain("From the phone.");
    await userEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(wordsOn(repository, "Climax")).toBe(value);
  });

  it("say how near the limit they are, and that they are kept", async () => {
    open(kept());
    await userEvent.dblClick(tile("Climax"));
    await startWriting("Climax");
    expect(screen.getByText("Only you see this")).toBeInTheDocument();
    expect(field("Climax")).toHaveAttribute("maxlength", "4000");
    vi.useFakeTimers();
    fireEvent.change(field("Climax"), { target: { value: "a".repeat(3799) } });
    expect(screen.queryByText(/4,000/)).toBeNull();
    fireEvent.change(field("Climax"), { target: { value: "a".repeat(3950) } });
    act(() => void vi.advanceTimersByTime(NOTE_SAVE_MS));
    expect(screen.getByText("Saved")).toBeInTheDocument();
    expect(screen.getByText("3,950 / 4,000")).toBeInTheDocument();
  });

  it("say nothing of themselves to the statistics but that there are some, once", async () => {
    const count = vi.spyOn(usage, "step");
    onTestFinished(() => count.mockRestore());
    open(kept());
    await userEvent.dblClick(tile("Climax"));
    await startWriting("Climax");
    await userEvent.type(field("Climax"), "Secret words");
    await userEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(count).toHaveBeenCalledWith("first_note");
    expect(JSON.stringify(count.mock.calls)).not.toContain("Secret");
  });
});

describe("the same card beside the board, from 1200 px", () => {
  it("opens without taking the keys from the board, and follows the card picked", async () => {
    wideWindow();
    const repository = kept(filmBoard({ "The Witch": WORDS }));
    open(repository);
    await userEvent.dblClick(tile("The Witch, has text"));
    const panel = () => document.querySelector<HTMLElement>(".card-panel")!;
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(field("The Witch")).toHaveValue(WORDS);
    expect(field("The Witch")).not.toHaveFocus();
    await userEvent.keyboard("2");
    const now = repository.get("films")!;
    expect(itemsIn(now, rankedTiers(now)[1]!.uid).map((item) => item.title)).toEqual(["The Witch"]);

    await userEvent.click(tile("Ex Machina"));
    expect(within(panel()).getByRole("heading")).toHaveTextContent("Ex Machina");
    // Picked off, the last one stays; Escape leaves the words first and then the panel.
    await userEvent.click(tile("Ex Machina"));
    expect(within(panel()).getByRole("heading")).toHaveTextContent("Ex Machina");
    await userEvent.click(field("Ex Machina"));
    await userEvent.keyboard("3");
    expect(field("Ex Machina")).toHaveValue("3");
    await userEvent.keyboard("{Escape}");
    expect(panel()).not.toBeNull();
    expect(wordsOn(repository, "Ex Machina")).toBe("3");
    await userEvent.keyboard("{Escape}");
    expect(panel()).toBeNull();
  });
});

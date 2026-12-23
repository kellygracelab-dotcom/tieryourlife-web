import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PublishedList } from "../api/types";
import { ApiFailure } from "../api/errors";
import { addToPool, liveItems, newBoard } from "../features/boards/model";
import { boardsRepository, type BoardsRepository } from "../features/boards/repository";
import { memoryStore } from "../lib/storage";
import { BoardPage } from "./BoardPage";

const mocks = vi.hoisted(() => ({ loadStarterList: vi.fn(), loadList: vi.fn() }));
vi.mock("../lib/api", async () => ({
  ...(await import("../test/apiMock")).apiStubs(),
  ...mocks,
}));

/*
 * The popular cards of a list begun at "Start with" (UX review of 23.12, item
 * 6), on the board's page. jsdom's window is a wide one; the phone's tray and
 * what a press looks like are the smokes' (e2e/suggest-cards.spec.ts).
 */

const NAMES = ["Alien", "Heat", "Jaws"];
const films = {
  id: "U2agP2mKlTwD2H1srEMI",
  items: NAMES.map((title) => ({ title, imageUrl: `https://img/${title}.jpg`, tierIndex: 0 })),
} as unknown as PublishedList;

const FROM_FILMS = "/b/new1?new=5000&title=Films&category=film_tv&start=1";
let clock = 6000;

const open = (
  path = FROM_FILMS,
  repository: BoardsRepository = boardsRepository(memoryStore()),
) => {
  const router = createMemoryRouter(
    [
      {
        path: "/b/:uid",
        element: (
          <BoardPage
            repository={repository}
            now={() => ++clock}
            find={() => Promise.resolve({ items: [], hasMore: false, notices: [], rest: false })}
          />
        ),
      },
      { path: "/b", element: <h1>boards page</h1> },
    ],
    { initialEntries: [path] },
  );
  render(<RouterProvider router={router} />);
  return repository;
};

const row = () => screen.queryByRole("list", { name: /^Popular / });
const offered = (name: string) => screen.getByRole("button", { name: `Add ${name}` });
const titles = (repository: BoardsRepository) => {
  const board = repository.get("new1");
  return board === null ? null : liveItems(board).map((item) => item.title);
};
const addOwn = async (name: string) =>
  userEvent.type(screen.getByRole("textbox", { name: "Add a card" }), `${name}{Enter}`);

beforeEach(() => {
  localStorage.clear();
  mocks.loadStarterList.mockReset().mockResolvedValue(films);
  mocks.loadList.mockReset();
});
afterEach(cleanup);

describe("popular cards on a new list", () => {
  it("are offered to a list begun at Films, and none of them is on it", async () => {
    const repository = open();
    expect(await screen.findByRole("list", { name: "Popular films · click to add" })).toBeVisible();
    for (const name of NAMES) expect(offered(name)).toHaveAttribute("aria-pressed", "false");
    expect(mocks.loadStarterList).toHaveBeenCalledExactlyOnceWith("U2agP2mKlTwD2H1srEMI");
    expect(mocks.loadList).not.toHaveBeenCalled();
    // Nothing kept, nothing counted.
    expect(repository.all()).toEqual([]);
    expect(screen.getByText("0 of 0 placed")).toBeVisible();
  });

  it("come from the games' and the books' own lists", async () => {
    open("/b/new1?new=5000&title=Games&category=games&start=1");
    await waitFor(() =>
      expect(mocks.loadStarterList).toHaveBeenLastCalledWith("dASUJSZvXBH3RnsV3kr1"),
    );
    expect(await screen.findByRole("list", { name: "Popular games · click to add" })).toBeVisible();
    cleanup();
    open("/b/new1?new=5000&title=Books&category=books&start=1");
    await waitFor(() =>
      expect(mocks.loadStarterList).toHaveBeenLastCalledWith("BMqZt2LBLnabhNDGTpA9"),
    );
    expect(await screen.findByRole("list", { name: "Popular books · click to add" })).toBeVisible();
  });

  it("are not asked for by any other list, nor by one kept already", async () => {
    let n = 0;
    const kept = boardsRepository(memoryStore());
    kept.save({ ...newBoard("new1", "Films", 5000, () => `k${n++}`), category: "film_tv" });
    for (const [path, repository] of [
      ["/b/new1?new=5000&title=Films&category=film_tv", undefined],
      ["/b/new1?new=5000&title=Albums&category=music&start=1", undefined],
      ["/b/new1?new=5000&start=1", undefined],
      [FROM_FILMS, kept],
    ] as const) {
      open(path, repository);
      expect(await screen.findByRole("textbox", { name: "Add a card" })).toBeVisible();
      expect(document.querySelector(".suggested")).toBeNull();
      cleanup();
    }
    expect(mocks.loadStarterList).not.toHaveBeenCalled();
  });

  it("are added by a press and taken off by the next, the others staying in place", async () => {
    const repository = open();
    await screen.findByRole("list", { name: /^Popular films/ });
    await userEvent.click(offered("Heat"));
    expect(offered("Heat")).toHaveAttribute("aria-pressed", "true");
    // A computer has the card in the pool as well, and its One by one waits for the row to go.
    expect(screen.getByRole("button", { name: "Heat" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "One by one" })).toBeNull();
    await userEvent.click(offered("Alien"));
    expect(titles(repository)?.toSorted()).toEqual(["Alien", "Heat"]);
    expect(repository.get("new1")!.takenFrom).toBeNull();
    const names = () =>
      within(row()!)
        .getAllByRole("button")
        .map((button) => button.getAttribute("aria-label"));
    expect(names()).toEqual(["Add Alien", "Add Heat", "Add Jaws"]);

    const first = liveItems(repository.get("new1")!).find((item) => item.title === "Heat")!.uid;
    await userEvent.click(offered("Heat"));
    expect(offered("Heat")).toHaveAttribute("aria-pressed", "false");
    expect(titles(repository)).toEqual(["Alien"]);
    // No Undo is offered for it: another press is the way back, and it makes a card anew.
    expect(document.querySelector(".snackbar")).toBeNull();
    await userEvent.click(offered("Heat"));
    const again = liveItems(repository.get("new1")!).find((item) => item.title === "Heat")!.uid;
    expect(again).not.toBe(first);
  });

  it("go for good with a card of the person's own; the chosen ones stay", async () => {
    const repository = open();
    await screen.findByRole("list", { name: /^Popular films/ });
    await userEvent.click(offered("Heat"));
    await addOwn("My film");
    await waitFor(() => expect(row()).toBeNull());
    expect(titles(repository)?.toSorted()).toEqual(["Heat", "My film"]);
    // Its own card taken off again, the list is as it was; the row is not.
    const own = screen.getByRole("button", { name: "My film" });
    fireEvent.contextMenu(own);
    await userEvent.click(await screen.findByRole("menuitem", { name: "Remove from list" }));
    expect(titles(repository)).toEqual(["Heat"]);
    expect(row()).toBeNull();
  });

  it("go for good with the first card placed, and Undo does not bring them back", async () => {
    const repository = open();
    await screen.findByRole("list", { name: /^Popular films/ });
    await userEvent.click(offered("Heat"));
    await userEvent.click(screen.getByRole("button", { name: "Heat" }));
    await userEvent.keyboard("1");
    await waitFor(() => expect(row()).toBeNull());
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(
      within(document.querySelector<HTMLElement>(".pool")!).getByRole("button", { name: "Heat" }),
    ).toBeVisible();
    expect(row()).toBeNull();
    expect(titles(repository)).toEqual(["Heat"]);
  });

  it("say nothing while they are asked for, and are not shown once a card was added meanwhile", async () => {
    let answer!: (list: PublishedList) => void;
    mocks.loadStarterList.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    open();
    await waitFor(() => expect(mocks.loadStarterList).toHaveBeenCalled());
    expect(row()).toBeNull();
    expect(screen.queryByText(/^Popular/)).toBeNull();
    await addOwn("My film");
    await act(async () => answer(films));
    expect(document.querySelector(".suggested")).toBeNull();
  });

  it("are left out without a word when the answer fails or has none", async () => {
    for (const answer of [
      () => Promise.reject(new ApiFailure({ kind: "offline" })),
      () => Promise.reject(new ApiFailure({ kind: "notFound" })),
      () => Promise.resolve({ ...films, items: [] }),
    ]) {
      mocks.loadStarterList.mockImplementation(answer);
      open();
      // The pool then says what it says on any new list.
      expect(await screen.findByText(/^Add cards by name or from the catalogue/)).toBeVisible();
      expect(document.querySelector(".suggested, .snackbar, [role='alert']")).toBeNull();
      cleanup();
    }
  });

  it("whose picture does not come are not offered, and with none left the row goes", async () => {
    open();
    await screen.findByRole("list", { name: /^Popular films/ });
    const lose = (name: string) => fireEvent.error(offered(name).querySelector("img")!);
    lose("Alien");
    expect(screen.queryByRole("button", { name: "Add Alien" })).toBeNull();
    lose("Heat");
    lose("Jaws");
    await waitFor(() => expect(document.querySelector(".suggested")).toBeNull());
  });

  it("stay out of a list whose cards came from elsewhere meanwhile", async () => {
    const repository = open();
    await screen.findByRole("list", { name: /^Popular films/ });
    let n = 0;
    act(() => {
      const board = newBoard("new1", "Films", 5000, () => `o${n++}`);
      repository.save(addToPool(board, [{ title: "Other", imageUrl: null }], 7000, () => "other"));
    });
    await waitFor(() => expect(row()).toBeNull());
  });
});

describe("on a phone", () => {
  const was = window.innerWidth;
  beforeEach(() => {
    window.innerWidth = 390;
  });
  afterEach(() => {
    window.innerWidth = was;
  });
  const tray = () => within(document.querySelector<HTMLElement>(".pool")!);
  const oneByOne = () => tray().queryByRole("button", { name: "One by one" });

  it("a chosen card stands once, in the row; One by one ends the row and keeps it", async () => {
    const repository = open();
    await screen.findByRole("list", { name: /^Popular films/ });
    expect(oneByOne()).toBeNull();
    await userEvent.click(offered("Heat"));
    await userEvent.click(offered("Alien"));
    expect(tray().getByRole("heading")).toHaveTextContent("Cards left · 2");
    expect(tray().queryByRole("button", { name: "Heat" })).toBeNull();
    expect(oneByOne()).toHaveAttribute("aria-pressed", "false");

    // With the last check taken off there is nothing to place.
    await userEvent.click(offered("Heat"));
    await userEvent.click(offered("Alien"));
    expect(oneByOne()).toBeNull();
    await userEvent.click(offered("Heat"));

    await userEvent.click(oneByOne()!);
    expect(row()).toBeNull();
    expect(oneByOne()).toHaveAttribute("aria-pressed", "true");
    expect(document.querySelector(".one__name")).toHaveTextContent("Heat");
    await userEvent.click(oneByOne()!);
    expect(row()).toBeNull();
    expect(tray().getByRole("button", { name: "Heat" })).toBeVisible();
    expect(titles(repository)).toEqual(["Heat"]);
  });

  it("a device that keeps One by one is offered the cards first, and has it after them", async () => {
    localStorage.setItem("tyl.board.oneByOne", "1");
    open();
    await screen.findByRole("list", { name: /^Popular films/ });
    await userEvent.click(offered("Heat"));
    expect(row()).toBeVisible();
    expect(oneByOne()).toHaveAttribute("aria-pressed", "false");
    await userEvent.click(oneByOne()!);
    expect(row()).toBeNull();
    expect(document.querySelector(".one__name")).toHaveTextContent("Heat");
    expect(localStorage.getItem("tyl.board.oneByOne")).toBe("1");
  });
});

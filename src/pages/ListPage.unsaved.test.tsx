import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { PublishedList } from "../api/types";
import { routes } from "../app/routes";
import { SessionContext, type Session } from "../app/session";
import { itemsIn, liveItems, rankedTiers, trashBoard } from "../features/boards/model";
import { boards, owners } from "../features/boards/owners";
import { startedLists } from "../features/started/started";
import { loadPlayScreens } from "../features/play/usePlay";
import { localStorageStore, storageRefused } from "../lib/storage";
import { unsavedBoardKey, unsavedGameKey } from "../lib/unsavedKeys";

/*
 * Item 13 of the review of 23.12.2026: one's own version of somebody else's
 * list, and a game begun over it, wait on this device until they are saved.
 */

const mocks = vi.hoisted(() => ({
  loadList: vi.fn<(id: string) => Promise<PublishedList>>(),
}));
vi.mock("../lib/api", async () => ({
  ...(await import("../test/apiMock")).apiStubs(),
  followState: vi.fn(async () => ({ following: false, followers: 3 })),
  findPictures: vi.fn(async () => ({ items: [], hasMore: false, notices: [] })),
  loadList: mocks.loadList,
  loadListRankings: vi.fn(async () => ({ rankings: [], nextCursor: null })),
  preloadNeedsAccount: () => false,
  listAtHand: () => undefined,
  noteTake: vi.fn(async () => undefined),
}));

const LINE = "Picked up where you left off";

const list: PublishedList = {
  id: "abc",
  title: "Best pets",
  authorUid: "u1",
  authorName: "danylo",
  authorPhotoUrl: null,
  category: "other",
  itemCount: 4,
  coverImageUrl: null,
  previewImages: [],
  tierColors: [],
  updatedAt: 1,
  takeCount: 0,
  tiers: ["S", "A"].map((label) => ({
    label,
    caption: null,
    colorLight: "#b03a32",
    colorDark: "#f1948c",
  })),
  items: ["Dog", "Cat", "Fox", "Owl"].map((title, i) => ({
    title,
    imageUrl: null,
    tierIndex: i === 0 ? 1 : null,
  })),
};

const guest: NonNullable<Session["account"]> = { kind: "guest", uid: "g1" };
const person = (uid: string): NonNullable<Session["account"]> => ({
  kind: "signedIn",
  uid,
  displayName: "Reader",
  photoUrl: null,
});

/** The site with somebody at it; `become` signs them in or out over the open page, as the site does. */
function openAs(account: NonNullable<Session["account"]>, path = "/l/abc") {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const arrive = (who: NonNullable<Session["account"]>) =>
    owners.arrived({
      owner: who.kind === "signedIn" ? who.uid : null,
      guestUid: who.kind === "guest" ? who.uid : null,
    });
  // A change of account draws the whole page anew (BoardSyncProvider).
  const site = (who: NonNullable<Session["account"]>) => (
    <SessionContext.Provider
      value={{
        account: who,
        signIn: async () => ({ kind: "cancelled" }),
        signOut: async () => undefined,
        refresh: () => undefined,
      }}
    >
      <RouterProvider key={who.uid} router={router} />
    </SessionContext.Provider>
  );
  arrive(account);
  const view = render(site(account));
  return {
    router,
    become: (who: NonNullable<Session["account"]>) => {
      act(() => arrive(who));
      view.rerender(site(who));
    },
  };
}

const ready = () => screen.findByRole("heading", { level: 1, name: "Best pets" });
/** Gone from the page and back to it, the site as it was. */
const again = async (account: NonNullable<Session["account"]> = guest) => {
  cleanup();
  const site = openAs(account);
  await ready();
  return site;
};
const place = async (card: string, tier: string) => {
  await userEvent.click(screen.getByRole("button", { name: card }));
  await userEvent.click(screen.getByRole("button", { name: `Place ${card} in ${tier}` }));
};
const row = (tier: string) =>
  within(screen.getByRole("list", { name: tier }))
    .queryAllByRole("button")
    .map((card) => card.getAttribute("aria-label") ?? card.textContent);
const unsaved = () => screen.queryByRole("tab", { name: "Yours · Unsaved" });
const undo = () =>
  screen.getAllByRole("button", { name: "Undo" }).find((b) => b.closest(".snackbar") === null)!;
const startOver = () => screen.getByRole("button", { name: "Start over" });
const save = async (name: string) => userEvent.click(screen.getAllByRole("button", { name })[0]!);
const kept = (owner: string | null = null) => localStorage.getItem(unsavedBoardKey("abc", owner));

beforeEach(() => {
  mocks.loadList.mockReset();
  mocks.loadList.mockResolvedValue(list);
  localStorage.setItem("tyl:owners", "1");
  boards.reread();
});

describe("one's own version of somebody else's list, left unsaved", () => {
  it("writes nothing for a list only opened", async () => {
    openAs(guest);
    await ready();
    await userEvent.click(screen.getByRole("button", { name: "Cat" }));
    cleanup();
    expect(Object.keys(localStorage).filter((key) => key.startsWith("tyl:unsaved"))).toEqual([]);
  });

  it("is as it was on the way back, says so, and is in no list of one's own", async () => {
    openAs(guest);
    await ready();
    await place("Cat", "S");
    await place("Fox", "S");
    expect(screen.queryByText(LINE)).toBeNull();
    await again();
    expect(row("S")).toEqual(["Cat", "Fox"]);
    expect(row("A")).toEqual(["Dog"]);
    expect(unsaved()).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText(LINE)).toBeInTheDocument();
    expect(undo()).toBeDisabled();
    expect(boards.all()).toEqual([]);
    // In progress in Your lists leads back to it (27.12).
    expect(startedLists(localStorageStore, new Set())).toMatchObject([
      { listId: "abc", unsaved: true, game: false },
    ]);
  });

  it("drops the line at the first change, and Undo brings the version kept back", async () => {
    openAs(guest);
    await ready();
    await place("Cat", "S");
    await again();
    await place("Fox", "A");
    expect(screen.queryByText(LINE)).toBeNull();
    await userEvent.click(undo());
    expect(row("A")).toEqual(["Dog"]);
    expect(row("S")).toEqual(["Cat"]);
    expect(screen.getByText(LINE)).toBeInTheDocument();
    expect(undo()).toBeDisabled();
  });

  it("starts over at once, and Undo brings back the arrangement, the line and what is kept", async () => {
    openAs(guest);
    await ready();
    await place("Cat", "S");
    await again();
    const before = JSON.parse(kept()!) as { board: unknown };
    await userEvent.click(startOver());
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("region", { name: "Their ranking" })).toBeInTheDocument();
    expect(unsaved()).toBeNull();
    expect(kept()).toBeNull();
    expect(undo()).toHaveFocus();
    await userEvent.click(undo());
    expect(row("S")).toEqual(["Cat"]);
    expect(screen.getByText(LINE)).toBeInTheDocument();
    expect((JSON.parse(kept()!) as { board: unknown }).board).toEqual(before.board);
    // Started over and left: there is nothing to come back to.
    await userEvent.click(startOver());
    await again();
    expect(screen.getByRole("region", { name: "Their ranking" })).toBeInTheDocument();
    expect(screen.queryByText(LINE)).toBeNull();
  });

  it("is dropped once everything is undone", async () => {
    openAs(guest);
    await ready();
    await place("Cat", "S");
    await place("Fox", "S");
    await userEvent.click(undo());
    expect(kept()).not.toBeNull();
    await userEvent.click(undo());
    expect(kept()).toBeNull();
  });

  it("goes with Save, and starts over to the saved copy after it", async () => {
    openAs(guest);
    await ready();
    await place("Cat", "S");
    await save("Save my version");
    expect(kept()).toBeNull();
    await again();
    expect(unsaved()).toBeNull();
    expect(screen.queryByText(LINE)).toBeNull();
    await place("Fox", "S");
    await again();
    expect(row("S")).toEqual(["Cat", "Fox"]);
    await userEvent.click(startOver());
    expect(row("S")).toEqual(["Cat"]);
    await userEvent.click(undo());
    await save("Update saved copy");
    expect(kept()).toBeNull();
    const [copy, ...more] = boards.all();
    expect(more).toEqual([]);
    expect(itemsIn(copy!, rankedTiers(copy!)[0]!.uid).map((card) => card.title)).toEqual([
      "Cat",
      "Fox",
    ]);
  });

  it("gives a way back when it replaces a copy changed since, and touches nothing but its cards", async () => {
    openAs(guest);
    await ready();
    await save("Save a copy");
    await place("Cat", "S");
    cleanup();
    const copy = boards.all()[0]!;
    boards.save({ ...copy, title: "My pets", editedAt: copy.editedAt + 5 });
    openAs(guest);
    await ready();
    await save("Update saved copy");
    expect(boards.all()[0]).toMatchObject({ uid: copy.uid, title: "My pets" });
    const board = () => boards.all()[0]!;
    const inS = () => itemsIn(board(), rankedTiers(board())[0]!.uid).length;
    expect(inS()).toBe(1);
    const said = screen.getByText(/Saved to your lists/).closest<HTMLElement>(".snackbar")!;
    await userEvent.click(within(said).getByRole("button", { name: "Undo" }));
    expect(inS()).toBe(0);
    expect(row("S")).toEqual(["Cat"]);
    expect(unsaved()).toBeInTheDocument();
    expect(kept()).not.toBeNull();
  });

  it("is saved as a new list when the copy it was begun over is in the trash", async () => {
    openAs(guest);
    await ready();
    await save("Save a copy");
    await place("Cat", "S");
    cleanup();
    const copy = boards.all()[0]!;
    boards.save(trashBoard(copy, 99));
    openAs(guest);
    await ready();
    expect(row("S")).toEqual(["Cat"]);
    await save("Save my version");
    expect(boards.get(copy.uid)?.deletedAt).toBe(99);
    expect(boards.all().filter((board) => board.deletedAt === null)).toHaveLength(1);
  });

  it("takes the author's changes in: new cards to Cards left, removed ones gone", async () => {
    openAs(guest);
    await ready();
    await place("Cat", "S");
    await place("Fox", "S");
    const items = ["Eel", "Owl", "Cat", "Dog"].map((title) => ({
      title,
      imageUrl: null,
      tierIndex: null,
    }));
    mocks.loadList.mockResolvedValue({ ...list, updatedAt: 2, items });
    await again();
    expect(row("S")).toEqual(["Cat"]);
    expect(row("A")).toEqual(["Dog"]);
    const left = document.querySelectorAll(".pool .tile[data-item] .tile__name");
    expect([...left].map((name) => name.textContent)).toEqual(["Owl", "Eel"]);
    expect(screen.getByText(LINE)).toBeInTheDocument();
  });

  it("goes on for the visit in a browser that keeps nothing", async () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    try {
      openAs(guest);
      await ready();
      const before = storageRefused();
      await place("Cat", "S");
      await userEvent.click(undo());
      await place("Fox", "S");
      expect(row("S")).toEqual(["Fox"]);
      expect(storageRefused()).toBe(before);
    } finally {
      setItem.mockRestore();
    }
  });

  it("in two tabs the later change wins", async () => {
    openAs(guest);
    await ready();
    await place("Cat", "S");
    const other = kept()!;
    await place("Fox", "S");
    localStorage.setItem(unsavedBoardKey("abc", null), other);
    window.dispatchEvent(new StorageEvent("storage", { key: unsavedBoardKey("abc", null) }));
    expect(row("S")).toEqual(["Cat", "Fox"]);
    await place("Owl", "S");
    await again();
    expect(row("S")).toEqual(["Cat", "Fox", "Owl"]);
  });
});

describe("a card taken off one's own version", () => {
  const left = () =>
    [...document.querySelectorAll(".pool .tile[data-item] .tile__name")].map((n) => n.textContent);
  const drop = async (card: string) => {
    fireEvent.contextMenu(screen.getByRole("button", { name: card }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Remove from list" }));
  };
  const more = async () => userEvent.click(screen.getByLabelText("More about this list"));
  const back = () => screen.queryByRole("button", { name: /^Restore removed/ });

  it("goes by its menu and by Delete, and Undo brings it back where it was", async () => {
    openAs(guest);
    await ready();
    await place("Cat", "S");
    await drop("Cat");
    expect(row("S")).toEqual([]);
    expect(left()).toEqual(["Fox", "Owl"]);
    const said = screen.getByText("Removed Cat").closest<HTMLElement>(".snackbar")!;
    await userEvent.click(within(said).getByRole("button", { name: "Undo" }));
    expect(row("S")).toEqual(["Cat"]);
    await userEvent.click(screen.getByRole("button", { name: "Fox" }));
    await userEvent.keyboard("{Delete}");
    expect(left()).toEqual(["Owl"]);
    // Nothing is picked after it: a second press takes no other card.
    await userEvent.keyboard("{Delete}");
    expect(left()).toEqual(["Owl"]);
    await userEvent.click(undo());
    expect(left()).toEqual(["Fox", "Owl"]);
  });

  it("stays off on the way back and through Start from scratch, and the menu returns them all", async () => {
    openAs(guest);
    await ready();
    await place("Cat", "S");
    await drop("Fox");
    await drop("Dog");
    await again();
    expect(row("A")).toEqual([]);
    expect(left()).toEqual(["Owl"]);
    await more();
    await userEvent.click(screen.getByRole("button", { name: "Start from scratch" }));
    expect(left()).toEqual(["Owl", "Cat"]);
    await more();
    expect(back()).toHaveTextContent("Restore removed cards (2)");
    await userEvent.click(back()!);
    expect(left()).toEqual(["Owl", "Cat", "Dog", "Fox"]);
    await more();
    expect(back()).toBeNull();
  });

  it("does not come back with the author's next version, nor is a new card taken for one removed", async () => {
    openAs(guest);
    await ready();
    await drop("Fox");
    const items = ["Eel", "Fox", "Owl", "Cat", "Dog"].map((title) => ({
      title,
      imageUrl: null,
      tierIndex: null,
    }));
    mocks.loadList.mockResolvedValue({ ...list, updatedAt: 2, items });
    await again();
    expect(left()).toEqual(["Cat", "Owl", "Eel"]);
    await more();
    expect(back()).toHaveTextContent("(1)");
  });

  it("is not in the copy saved, whose page still offers it back", async () => {
    openAs(guest);
    await ready();
    await place("Cat", "S");
    await drop("Fox");
    await save("Save my version");
    expect(liveItems(boards.all()[0]!).map((card) => card.title)).toEqual(["Cat", "Dog", "Owl"]);
    await again();
    expect(left()).toEqual(["Owl"]);
    await more();
    expect(back()).toHaveTextContent("(1)");
  });
});

describe("whose unsaved version it is", () => {
  it("stays on the board through a sign-in, Undo too, and is the account's from then on", async () => {
    localStorage.setItem(unsavedBoardKey("other", null), '{"at":1}');
    const site = openAs(guest);
    await ready();
    await place("Cat", "S");
    await place("Fox", "S");
    site.become(person("u9"));
    await waitFor(() => expect(unsaved()).toBeInTheDocument());
    expect(row("S")).toEqual(["Cat", "Fox"]);
    // The same visit still: nothing was left and picked up.
    expect(screen.queryByText(LINE)).toBeNull();
    await userEvent.click(undo());
    expect(row("S")).toEqual(["Cat"]);
    expect(kept("u9")).not.toBeNull();
    expect(kept()).toBeNull();
    expect(localStorage.getItem(unsavedBoardKey("other", null))).not.toBeNull();
  });

  it("gives way to the account's own, and stays the guest's", async () => {
    openAs(person("u9"));
    await ready();
    await place("Owl", "S");
    cleanup();
    const site = openAs(guest);
    await ready();
    expect(unsaved()).toBeNull();
    await place("Cat", "S");
    const guests = kept();
    site.become(person("u9"));
    await screen.findByText(LINE);
    expect(row("S")).toEqual(["Owl"]);
    expect(kept()).toBe(guests);
    // Signed out, the account's waits unseen, and the guest has theirs again.
    site.become(guest);
    await waitFor(() => expect(screen.getByRole("list", { name: "S" })).toHaveTextContent("Cat"));
    expect(row("S")).toEqual(["Cat"]);
    expect(kept("u9")).not.toBeNull();
  });

  it("is not the account's when the guest signed in somewhere else", async () => {
    openAs(guest);
    await ready();
    await place("Cat", "S");
    cleanup();
    openAs(guest, "/about").become(person("u9"));
    await again(person("u9"));
    expect(unsaved()).toBeNull();
    expect(kept()).not.toBeNull();
  });

  it("goes with a deleted account", async () => {
    openAs(person("u9"));
    await ready();
    await place("Owl", "S");
    cleanup();
    expect(kept("u9")).not.toBeNull();
    owners.forget("u9");
    expect(kept("u9")).toBeNull();
  });
});

describe("a game begun over somebody else's list", () => {
  beforeAll(() => loadPlayScreens());

  const begin = async () => {
    await userEvent.click(screen.getByRole("button", { name: "Play" }));
    await userEvent.click(screen.getByRole("radio", { name: /King of the hill/ }));
    await userEvent.click(screen.getByRole("button", { name: /^Start .+ · / }));
    await screen.findByRole("heading", { name: /^Duel|duel/ });
  };
  const answerAndLeave = async () => {
    await begin();
    await userEvent.keyboard("{ArrowLeft}");
    await userEvent.keyboard("{Escape}");
    await userEvent.click(await screen.findByRole("button", { name: "Continue later" }));
  };
  /** What Play's window says as it opens. */
  const playSays = async () => {
    await userEvent.click(screen.getByRole("button", { name: "Play" }));
    const said = screen.getByRole("dialog", { name: "Play" }).textContent;
    await userEvent.keyboard("{Escape}");
    return said;
  };
  const game = (owner: string | null = null) => localStorage.getItem(unsavedGameKey("abc", owner));

  it("is not kept before its first answer", async () => {
    openAs(guest);
    await ready();
    await begin();
    expect(game()).toBeNull();
  });

  it("waits in Play with nothing arranged: the ordinary page, and no line", async () => {
    openAs(guest);
    await ready();
    await answerAndLeave();
    await again();
    expect(screen.getByRole("region", { name: "Their ranking" })).toBeInTheDocument();
    expect(screen.queryByText(LINE)).toBeNull();
    expect(kept()).toBeNull();
    expect(await playSays()).toContain("Continue");
    expect(startedLists(localStorageStore, new Set())).toEqual([]);
  });

  it("outlives Start over, its Undo and Save", async () => {
    openAs(guest);
    await ready();
    await place("Cat", "S");
    await answerAndLeave();
    await again();
    await userEvent.click(startOver());
    expect(await playSays()).toContain("Continue");
    await userEvent.click(undo());
    expect(await playSays()).toContain("Continue");
    await save("Save my version");
    expect(await playSays()).toContain("Continue");
    await again();
    expect(await playSays()).toContain("Continue");
  });

  it("does not go on once one of its cards left the list, and says so", async () => {
    openAs(guest);
    await ready();
    await answerAndLeave();
    mocks.loadList.mockResolvedValue({ ...list, updatedAt: 2, items: list.items.slice(1) });
    await again();
    await userEvent.click(screen.getByRole("button", { name: "Play" }));
    expect(screen.getByText("The list changed, so this game can’t go on")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Continue" })).toBeNull();
  });

  it("goes with the guest who signs in, and an account's is not a guest's", async () => {
    const site = openAs(guest);
    await ready();
    await answerAndLeave();
    site.become(person("u9"));
    await waitFor(() => expect(game("u9")).not.toBeNull());
    expect(game()).toBeNull();
    await again(person("u9"));
    expect(await playSays()).toContain("Continue");
    await again(guest);
    expect(await playSays()).not.toContain("Continue");
  });
});

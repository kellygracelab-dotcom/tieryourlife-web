import { actionAuth } from "../test/actionAccount";

const drawOn = vi.hoisted(() =>
  vi.fn((_canvas: unknown, _ranking: Shared) => new Promise<never>(() => undefined)),
);
vi.mock("../features/ranking/share", async (original) => ({
  ...(await original<typeof import("../features/ranking/share")>()),
  drawOn,
}));
vi.mock("../lib/firebase", async (original) => ({
  ...(await original<typeof import("../lib/firebase")>()),
  getFirebaseAuth: () => actionAuth,
}));
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useEffect, useState, type ReactElement } from "react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import {
  addToPool,
  arrangeItems,
  editTier,
  itemsIn,
  liveItems,
  moveItem,
  newBoard,
  poolTier,
  rankedTiers,
  removeTier,
  setDisplayMode,
  setPictureFocus,
  type Board,
} from "../features/boards/model";
import { boardOwners, type BoardOwners } from "../features/boards/owners";
import { boardsRepository, type BoardsRepository } from "../features/boards/repository";
import type { PublishingDeps } from "../features/boards/BoardSettings";
import type { Shared } from "../features/ranking/share";
import type { FindPictures } from "../features/editor/usePictures";
import { BoardSyncContext, type BoardSyncControls } from "../features/boards/boardSync";
import { SIGNED_IN_KEY } from "../lib/signedInHint";
import { TIER_PRESETS } from "../features/editor/model";
import { TIER_HOLD_MS } from "../features/tierboard/useTierMove";
import { SessionContext, type Session } from "../app/session";
import type { SectionStats } from "../api/sections";
import type { PublishedList } from "../api/types";
import type { Keep, LinkKeep, Upload } from "../features/editor/AddCardBox";
import { createSectionsStore, type SectionsStore } from "../features/sections/useSections";
import { memoryStore, type KeyValueStore } from "../lib/storage";
import { ApiFailure } from "../api/errors";
import type { HouseSending } from "../features/admin/HouseBar";
import {
  hasUnsentEdits,
  houseLinkOf,
  linkToHouse,
  houseRevisionOf,
  listChangedSince,
  markHouseRevision,
} from "../features/boards/houseList";
import { publishRequestOf } from "../features/boards/publish";
import { resetRunsForTests } from "../features/boards/publicationRuns";

import {
  noteReports,
  resetModeratorForTests,
  type LoadReports,
} from "../features/moderation/useModerator";
import { loadPlayScreens } from "../features/play/usePlay";
import { usage } from "../lib/usage";
import { BOARD_WAIT_MS } from "../features/boards/boardOnItsWay";
import { BoardPage } from "./BoardPage";

vi.mock("../lib/api", async () => (await import("../test/apiMock")).apiStubs());
vi.mock("../lib/pictures", async (original) => ({
  ...(await original<typeof import("../lib/pictures")>()),
  uploadPicture: vi.fn(),
}));

const uids = () => {
  let n = 0;
  return () => `u${n++}`;
};

/** jsdom has no matchMedia, as a phone has no mouse: this window has one. */
const withMouse = () => {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query === "(hover: hover) and (pointer: fine)",
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  onTestFinished(() => void vi.unstubAllGlobals());
};

const filmBoard = () => {
  const next = uids();
  const b = addToPool(
    newBoard("films", "Films", 100, next),
    ["Ex Machina", "The Witch", "Climax"].map((title) => ({ title, imageUrl: null })),
    100,
    next,
  );
  const [ia] = liveItems(b).map((item) => item.uid);
  return arrangeItems(b, [[ia!], [], [], [], []], 100);
};

let clock = 1000;
const noPublishing: PublishingDeps = {
  publish: () => Promise.reject(new Error("no publishing here")),
  republish: () => Promise.reject(new Error("no publishing here")),
  unpublish: () => Promise.reject(new Error("no publishing here")),
  loadOriginal: () => Promise.reject(new Error("no lists here")),
  // A server that says no revision: an Update is not checked, as before (audit WB08).
  readList: () => Promise.resolve({} as PublishedList),
};
const member: Session["account"] = {
  kind: "signedIn",
  uid: "me",
  displayName: "Danylo",
  photoUrl: null,
};
const open = (
  repository: BoardsRepository,
  path: string,
  extra: {
    publishing?: PublishingDeps;
    account?: Session["account"];
    upload?: Upload;
    linkWeb?: LinkKeep;
    keepWeb?: Keep;
    find?: FindPictures;
    signIn?: Session["signIn"];
    store?: SectionsStore;
    house?: HouseSending;
    houseStore?: KeyValueStore;
    houseRepository?: BoardsRepository;
    loadReports?: LoadReports;
    owners?: BoardOwners;
    /** Holds the page under a session of the test's own, in place of a fixed account. */
    session?: (page: ReactElement) => ReactElement;
  } = {},
) => {
  const router = createMemoryRouter(
    [
      {
        path: "/b/:uid",
        element: (
          <BoardPage
            repository={repository}
            now={() => ++clock}
            find={
              extra.find ??
              (() => Promise.resolve({ items: [], hasMore: false, notices: [], rest: false }))
            }
            upload={extra.upload ?? (() => Promise.reject(new Error("no uploads here")))}
            linkWeb={extra.linkWeb ?? (() => Promise.reject(new Error("no links here")))}
            keepWeb={extra.keepWeb}
            publishing={extra.publishing ?? noPublishing}
            store={extra.store}
            house={extra.house}
            houseStore={extra.houseStore ?? memoryStore()}
            houseRepository={extra.houseRepository ?? boardsRepository(memoryStore())}
            loadReports={extra.loadReports}
            owners={extra.owners}
          />
        ),
      },
      { path: "/b", element: <h1>boards page</h1> },
      { path: "/admin/house", element: <h1>house lists pane</h1> },
      { path: "/trash", element: <h1>trash page</h1> },
      { path: "/l/:id", element: <h1>list page</h1> },
    ],
    { initialEntries: [path] },
  );
  const page = <RouterProvider router={router} />;
  render(
    extra.session !== undefined ? (
      extra.session(page)
    ) : extra.account === undefined ? (
      page
    ) : (
      <SessionContext.Provider
        value={{
          account: extra.account,
          signIn: extra.signIn ?? (() => Promise.resolve({ kind: "cancelled" })),
          signOut: () => Promise.resolve(),
          refresh: () => undefined,
        }}
      >
        {page}
      </SessionContext.Provider>
    ),
  );
  return router;
};

const tier = (label: string) => screen.getByRole("list", { name: label });
/**
 * Names the board the way a computer does: a new board's name waits on a wide
 * window (jsdom's is), edited with the pencil; the field selects it whole. The
 * page opened last, where a test opens several.
 */
const rename = async (title: string) => {
  await userEvent.click(screen.getAllByRole("button", { name: "Edit list name" }).at(-1)!);
  await userEvent.keyboard(`${title}{Enter}`);
};
/** The thin settings window the ⋮ menu's Cover opens. */
const coverDialog = () => screen.getByRole("dialog", { name: "Cover" });
/** The Publish window, by its heading: Publish “Films” until the list is out. */
const publishWindow = (name = "Publish “Films”") => screen.getByRole("dialog", { name });
/** The header's Publish, Update, Published or Show in Rankings beside Play, if any. */
const headerPublish = () => document.querySelector<HTMLButtonElement>(".list-head .publish-button");
/** Share, where Published stood once the list is out (the Designer, 23.11). */
const shareButton = () => document.querySelector<HTMLButtonElement>(".list-head .share-button");
/** The Share window, and what its picture was drawn from last. */
const openShare = async () => {
  await userEvent.click(shareButton()!);
  return within(screen.getByRole("dialog", { name: "Share your ranking" }));
};
const drawnFrom = () => drawOn.mock.lastCall![1];
/** The Publish window of a list that is out: Publishing settings in ⋮. */
const openSettings = async () => {
  await userEvent.click(screen.getByLabelText("More about this list"));
  await userEvent.click(menuItem("Publishing settings"));
};
/** The page's snackbar, where a publish is said, with View on it. */
const said = () => document.querySelector<HTMLElement>(".snackbar");
/** The board's ⋮ menu, beside the view button's own. */
const moreMenu = () =>
  screen.getByLabelText("More about this list").closest("details")!.querySelector("ul")!;
/** An item of the board's ⋮ menu, once it is open. */
const menuItem = (name: string) => within(moreMenu()).getByRole("button", { name });
/** The ⋮ menu's Cover, which opens the thin settings window. */
const openCover = async () => {
  await userEvent.click(screen.getByLabelText("More about this list"));
  await userEvent.click(menuItem("Cover"));
  return within(coverDialog());
};
/** The header's view button's own menu; ⋮ carries the same choices for a phone (artboard 18). */
const viewMenu = () => within(screen.getByLabelText(/^Display: /).closest("details")!);
/** The header's view button and one of its modes. */
const chooseView = async (mode: "Rows" | "Single strip" | "Ranked list") => {
  await userEvent.click(screen.getByLabelText(/^Display: /));
  await userEvent.click(viewMenu().getByRole("menuitemradio", { name: new RegExp(`^${mode}`) }));
};
const bandOf = (label: string) => tier(label).closest(".tier")!.querySelector(".tier__band")!;

// jsdom has no PointerEvent and no layout: a pointer is a mouse event that
// says what made it, and the tier rows are laid out by hand, 100 px apart and
// 92 tall, top to bottom.
const pointer = (type: string, target: Element | Window, y: number, kind = "mouse") => {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientY: y, button: 0 });
  Object.defineProperty(event, "pointerType", { value: kind });
  fireEvent(target, event);
};
const layOutTiers = () =>
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
    this: HTMLElement,
  ) {
    const row = /^tier:(\d+)$/.exec(this.dataset.drop ?? "");
    const top = row === null ? 0 : Number(row[1]) * 100;
    const height = row === null ? 0 : 92;
    return { top, bottom: top + height, height, left: 0, right: 0, width: 0 } as DOMRect;
  });

describe("BoardPage", () => {
  it("shows the board as it is kept, and keeps every move at once", async () => {
    const repository = boardsRepository(memoryStore());
    repository.save(filmBoard());
    open(repository, "/b/films");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Films");
    expect(screen.getByText("1 of 3 placed")).toBeInTheDocument();
    expect(within(tier("S")).getByRole("button", { name: "Ex Machina" })).toBeInTheDocument();
    // No Save and no Discard: the board on screen is the board.
    expect(screen.queryByRole("button", { name: /Publish changes|Save|Discard/ })).toBeNull();

    await userEvent.click(screen.getByRole("button", { name: "The Witch" }));
    await userEvent.keyboard("2");
    expect(within(tier("A")).getByRole("button", { name: "The Witch" })).toBeInTheDocument();
    const kept = repository.get("films")!;
    const [s, a] = rankedTiers(kept);
    expect(itemsIn(kept, s!.uid).map((item) => item.title)).toEqual(["Ex Machina"]);
    expect(itemsIn(kept, a!.uid).map((item) => item.title)).toEqual(["The Witch"]);
    expect(itemsIn(kept, poolTier(kept)!.uid).map((item) => item.title)).toEqual(["Climax"]);
    expect(kept.editedAt).toBeGreaterThan(100);
    expect(screen.getByText("2 of 3 placed")).toBeInTheDocument();

    // Undo on the board is kept too.
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(itemsIn(repository.get("films")!, a!.uid)).toEqual([]);
  });

  it("draws the same cards after a move along a row, and keeps them in that order", async () => {
    const repository = boardsRepository(memoryStore());
    const next = uids();
    const b = addToPool(
      newBoard("films", "Films", 100, next),
      ["Ex Machina", "The Witch", "Climax"].map((title) => ({ title, imageUrl: null })),
      100,
      next,
    );
    repository.save(arrangeItems(b, [liveItems(b).map((item) => item.uid), [], [], [], []], 100));
    open(repository, "/b/films");
    const order = () =>
      within(tier("S"))
        .getAllByRole("button")
        .flatMap((tile) =>
          tile.dataset.item === undefined ? [] : [tile.getAttribute("aria-label")],
        );
    expect(order()).toEqual(["Ex Machina", "The Witch", "Climax"]);
    // Climax picked and moved twice to the left by its keys.
    await userEvent.click(within(tier("S")).getByRole("button", { name: "Climax" }));
    await userEvent.keyboard("{ArrowLeft}{ArrowLeft}");
    expect(order()).toEqual(["Climax", "Ex Machina", "The Witch"]);
    const kept = repository.get("films")!;
    expect(itemsIn(kept, rankedTiers(kept)[0]!.uid).map((item) => item.title)).toEqual([
      "Climax",
      "Ex Machina",
      "The Witch",
    ]);
  });

  it("draws a move made in another tab, and the next move here keeps it", async () => {
    const repository = boardsRepository(memoryStore());
    repository.save(filmBoard());
    open(repository, "/b/films");
    expect(within(tier("S")).queryByRole("button", { name: "The Witch" })).toBeNull();
    // Another tab puts The Witch in S.
    const there = repository.get("films")!;
    const [s, a] = rankedTiers(there);
    const witch = liveItems(there).find((item) => item.title === "The Witch")!;
    act(() => {
      repository.save(moveItem(there, witch.uid, s!.uid, 1, 500));
    });
    expect(within(tier("S")).getByRole("button", { name: "The Witch" })).toBeInTheDocument();

    // This tab's move lands on top of it, not over it.
    await userEvent.click(screen.getByRole("button", { name: "Climax" }));
    await userEvent.keyboard("2");
    const kept = repository.get("films")!;
    expect(itemsIn(kept, s!.uid).map((item) => item.title)).toEqual(["Ex Machina", "The Witch"]);
    expect(itemsIn(kept, a!.uid).map((item) => item.title)).toEqual(["Climax"]);
  });

  it("starts a new board with the name a search brought along", async () => {
    const repository = boardsRepository(memoryStore());
    open(repository, "/b/fresh?new=100&title=Cheeses");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Cheeses");
  });

  it("asks a guest to sign in at the first picture, and sends none when they do not", async () => {
    const repository = boardsRepository(memoryStore());
    repository.save(filmBoard());
    const upload = vi.fn<Upload>();
    const signIn = vi.fn<Session["signIn"]>().mockResolvedValue({ kind: "cancelled" });
    open(repository, "/b/films", { account: { kind: "guest", uid: "g1" }, upload, signIn });
    await userEvent.upload(screen.getByLabelText("Upload images"), [
      new File(["a"], "a.png", { type: "image/png" }),
      new File(["b"], "b.png", { type: "image/png" }),
    ]);
    expect(signIn).toHaveBeenCalledTimes(1);
    expect(upload).not.toHaveBeenCalled();
    expect(await screen.findByRole("alert")).toHaveTextContent("Sign in to add your own pictures");
  });

  it("puts an uploaded picture on a card without a name, named later from its menu (Danylo, 25.11)", async () => {
    const repository = boardsRepository(memoryStore());
    repository.save(filmBoard());
    const upload = vi.fn<Upload>(async (file) => ({
      pictureId: file.name,
      previewUrl: `https://dl.test/${file.name}`,
    }));
    open(repository, "/b/films", { account: member, upload });
    await userEvent.upload(
      screen.getByLabelText("Upload images"),
      new File(["a"], "garden.png", { type: "image/png" }),
    );
    const card = () =>
      liveItems(repository.get("films")!).find((item) => item.pictureId === "garden.png");
    // A picture alone, no name until one is given (Danylo, 23.11), and no panel asking for one.
    await vi.waitFor(() => expect(card()?.title).toBe(""));
    expect(screen.queryByRole("textbox", { name: "Card name" })).toBeNull();
    expect(screen.queryByRole("group", { name: /Name the/ })).toBeNull();

    fireEvent.contextMenu(screen.getByRole("button", { name: "Card" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Rename" }));
    await userEvent.type(
      screen.getByRole("textbox", { name: "Card name" }),
      "Grandma's garden{Enter}",
    );
    expect(card()?.title).toBe("Grandma's garden");
  });

  it("renames the board where it stands", async () => {
    const repository = boardsRepository(memoryStore());
    repository.save(filmBoard());
    open(repository, "/b/films");
    await userEvent.click(screen.getByRole("button", { name: "Edit list name" }));
    const field = screen.getByRole("textbox", { name: "Title" });
    await userEvent.clear(field);
    await userEvent.type(field, "Films I make people watch{Enter}");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      "Films I make people watch",
    );
    expect(repository.get("films")?.title).toBe("Films I make people watch");
    // The field goes, and the keyboard carries on from the pencil rather than the page's top.
    expect(screen.getByRole("button", { name: "Edit list name" })).toHaveFocus();

    // Escape puts the old name back, and so does an emptied one, as on the phone.
    await userEvent.click(screen.getByRole("button", { name: "Edit list name" }));
    await userEvent.type(screen.getByRole("textbox", { name: "Title" }), "x{Escape}");
    expect(repository.get("films")?.title).toBe("Films I make people watch");
    expect(screen.getByRole("button", { name: "Edit list name" })).toHaveFocus();
    await userEvent.click(screen.getByRole("button", { name: "Edit list name" }));
    await userEvent.clear(screen.getByRole("textbox", { name: "Title" }));
    await userEvent.keyboard("{Enter}");
    expect(repository.get("films")?.title).toBe("Films I make people watch");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      "Films I make people watch",
    );
  });

  it("adds a card by name into the pool, and removes one for good, with Undo", async () => {
    const repository = boardsRepository(memoryStore());
    repository.save(filmBoard());
    open(repository, "/b/films");
    await userEvent.type(screen.getByRole("textbox", { name: "Add a card" }), "Heat{Enter}");
    expect(screen.getByRole("button", { name: "Heat" })).toBeInTheDocument();
    const kept = repository.get("films")!;
    expect(itemsIn(kept, poolTier(kept)!.uid).map((item) => item.title)).toEqual([
      "Heat",
      "The Witch",
      "Climax",
    ]);

    // Off the list from the card's menu, a right click away: nothing on the card itself.
    await userEvent.pointer({
      keys: "[MouseRight]",
      target: screen.getByRole("button", { name: "Climax" }),
    });
    const menu = within(screen.getByRole("menu", { name: "Climax" }));
    await userEvent.click(menu.getByRole("menuitem", { name: "Remove from list" }));
    expect(screen.queryByRole("button", { name: "Climax" })).toBeNull();
    // The focus went with the card's menu; it lands on the next card or on Undo, not the page.
    expect(document.activeElement).not.toBe(document.body);
    // Gone from the board, not to the trash: only lists go there.
    expect(repository.get("films")?.items.some((item) => item.title === "Climax")).toBe(false);
    const notice = screen.getByRole("status");
    expect(notice).toHaveTextContent("Removed Climax");
    await userEvent.click(within(notice).getByRole("button", { name: "Undo" }));
    expect(screen.getByRole("button", { name: "Climax" })).toBeInTheDocument();
    expect(
      repository.get("films")?.items.find((item) => item.title === "Climax")?.deletedAt,
    ).toBeNull();
  });

  it("renames a card of one's own from its menu, and keeps the new name at once (W22)", async () => {
    const repository = boardsRepository(memoryStore());
    repository.save(filmBoard());
    open(repository, "/b/films");
    const before = repository.get("films")!.editedAt;

    fireEvent.contextMenu(screen.getByRole("button", { name: "Climax" }));
    await userEvent.click(
      within(screen.getByRole("menu", { name: "Climax" })).getByRole("menuitem", {
        name: "Rename",
      }),
    );
    const dialog = within(screen.getByRole("dialog", { name: "Rename card" }));
    const field = dialog.getByRole("textbox", { name: "Card name" });
    expect(field).toHaveValue("Climax");
    expect(field).toHaveFocus();
    // Emptied, the name stays as it was.
    await userEvent.clear(field);
    await userEvent.click(dialog.getByRole("button", { name: "Save" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(repository.get("films")!.editedAt).toBe(before);

    fireEvent.contextMenu(screen.getByRole("button", { name: "Climax" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Rename" }));
    await userEvent.clear(screen.getByRole("textbox", { name: "Card name" }));
    await userEvent.type(
      screen.getByRole("textbox", { name: "Card name" }),
      "Climax (2018){Enter}",
    );
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("button", { name: "Climax (2018)" })).toBeInTheDocument();
    const kept = repository.get("films")!;
    expect(itemsIn(kept, poolTier(kept)!.uid).map((item) => item.title)).toEqual([
      "The Witch",
      "Climax (2018)",
    ]);
    expect(kept.editedAt).toBeGreaterThan(before);

    // Escape leaves the name as it is.
    fireEvent.contextMenu(screen.getByRole("button", { name: "Climax (2018)" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Rename" }));
    await userEvent.type(screen.getByRole("textbox", { name: "Card name" }), "x");
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("button", { name: "Climax (2018)" })).toBeInTheDocument();
  });

  it("starts the line under the title with the pool while nothing is ranked", () => {
    const repository = boardsRepository(memoryStore());
    const next = uids();
    repository.save(
      addToPool(
        newBoard("films", "Films", 100, next),
        [{ title: "Heat", imageUrl: null }],
        100,
        next,
      ),
    );
    open(repository, "/b/films");
    expect(screen.getByText("0 of 1 placed")).toBeInTheDocument();
  });
  it("sends the whole board to the trash and goes back to the boards", async () => {
    const repository = boardsRepository(memoryStore());
    repository.save(filmBoard());
    const router = open(repository, "/b/films");
    await userEvent.click(screen.getByLabelText("More about this list"));
    await userEvent.click(screen.getByRole("button", { name: "Delete list" }));
    expect(repository.get("films")?.deletedAt).toBe(clock);
    expect(router.state.location.pathname).toBe("/b");
    expect(router.state.location.state).toEqual({ trashed: ["films"] });
    // In the board's place: Back does not open it again.
    expect(router.state.historyAction).toBe("REPLACE");
  });

  it("opens a list in the trash as that, with Restore, and no board to edit", async () => {
    const repository = boardsRepository(memoryStore());
    repository.save({ ...filmBoard(), deletedAt: 500 });
    open(repository, "/b/films");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("“Films” is in the trash.");
    expect(screen.queryByRole("list", { name: "S" })).toBeNull();
    expect(screen.queryByLabelText("More about this list")).toBeNull();

    await userEvent.click(screen.getByRole("button", { name: "Restore" }));
    expect(repository.get("films")?.deletedAt).toBeNull();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Films");
    expect(within(tier("S")).getByRole("button", { name: "Ex Machina" })).toBeInTheDocument();
  });

  it("takes a published board's copy down before the trash, and keeps the board while it cannot", async () => {
    const repository = boardsRepository(memoryStore());
    repository.save({ ...filmBoard(), publishedId: "out", authorName: "Danylo" });
    const unpublish = vi
      .fn<(id: string) => Promise<void>>()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(undefined);
    const router = open(repository, "/b/films", {
      publishing: { ...noPublishing, unpublish },
    });
    const del = async () => {
      await userEvent.click(screen.getByLabelText("More about this list"));
      await userEvent.click(screen.getByRole("button", { name: "Delete list" }));
    };

    await del();
    expect(unpublish).toHaveBeenCalledWith("out");
    expect(await screen.findByRole("status")).toHaveTextContent("Kept, not deleted");
    expect(repository.get("films")?.deletedAt).toBeNull();
    expect(router.state.location.pathname).toBe("/b/films");

    await del();
    await vi.waitFor(() => expect(router.state.location.pathname).toBe("/b"));
    expect(repository.get("films")).toMatchObject({
      deletedAt: clock,
      publishedId: null,
      authorName: null,
    });
  });

  describe("deleted while its first publish is on its way (audit WB07)", () => {
    const publishThenDelete = async (unpublish: PublishingDeps["unpublish"]) => {
      const repository = boardsRepository(memoryStore());
      repository.save({ ...filmBoard(), category: "film_tv" });
      let answer: (published: { id: string; topicId: null }) => void = () => undefined;
      const publishing: PublishingDeps = {
        ...noPublishing,
        publish: vi.fn(
          () => new Promise<{ id: string; topicId: null }>((resolve) => (answer = resolve)),
        ),
        unpublish,
      };
      const router = open(repository, "/b/films", { publishing, account: member });
      await userEvent.click(headerPublish()!);
      await userEvent.click(within(publishWindow()).getByRole("button", { name: "Publish" }));
      expect(headerPublish()).toHaveTextContent("Publishing…");
      await userEvent.click(screen.getByLabelText("More about this list"));
      await userEvent.click(screen.getByRole("button", { name: "Delete list" }));
      await act(async () => answer({ id: "L1", topicId: null }));
      return { repository, router };
    };

    it("takes down the list the publish brings once it arrives, then sends the board to the trash", async () => {
      const unpublish = vi.fn<(id: string) => Promise<void>>(() => Promise.resolve());
      const { repository, router } = await publishThenDelete(unpublish);
      await vi.waitFor(() => expect(router.state.location.pathname).toBe("/b"));
      expect(unpublish).toHaveBeenCalledExactlyOnceWith("L1");
      expect(repository.get("films")).toMatchObject({ publishedId: null });
      expect(repository.get("films")?.deletedAt).not.toBeNull();
    });

    it("keeps the board out of the trash, still knowing its list, and says so when that list cannot be taken down", async () => {
      const unpublish = vi.fn<(id: string) => Promise<void>>(() =>
        Promise.reject(new ApiFailure({ kind: "offline" })),
      );
      const { repository, router } = await publishThenDelete(unpublish);
      await vi.waitFor(() => expect(said()).toHaveTextContent("Kept, not deleted"));
      expect(unpublish).toHaveBeenCalledExactlyOnceWith("L1");
      expect(repository.get("films")).toMatchObject({ deletedAt: null, publishedId: "L1" });
      expect(router.state.location.pathname).toBe("/b/films");
    });
  });

  it("makes a new board with the phone's five tiers, and keeps it only once it is touched", async () => {
    withMouse();
    const repository = boardsRepository(memoryStore());
    const router = open(repository, "/b/fresh?new=777");
    // On a computer the name waits, and the cursor is in the field that adds
    // cards (Danylo, 25.11): nothing to press Enter on before the first card.
    expect(screen.queryByRole("textbox", { name: "Title" })).toBeNull();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Untitled list");
    expect(screen.getByRole("list", { name: "S" })).toBeInTheDocument();
    await vi.waitFor(() =>
      expect(screen.getByRole("textbox", { name: "Add a card" })).toHaveFocus(),
    );
    await userEvent.click(screen.getAllByRole("link", { name: "Your lists" })[0]!);
    expect(router.state.location.pathname).toBe("/b");
    expect(repository.get("fresh")).toBeNull();

    open(repository, "/b/named?new=778");
    // A click on the name edits it, selected whole, so typing replaces it.
    await userEvent.click(screen.getAllByRole("heading", { level: 1 }).at(-1)!);
    expect(screen.getByRole("textbox", { name: "Title" })).toHaveFocus();
    await userEvent.keyboard("Ramen{Enter}");
    const kept = repository.get("named");
    expect(kept?.title).toBe("Ramen");
    expect(kept?.editedAt).toBeGreaterThan(778);
    expect(rankedTiers(kept!).map((t) => t.label)).toEqual(["S", "A", "B", "C", "D"]);
  });

  it("says so when there is no such board", () => {
    open(boardsRepository(memoryStore()), "/b/nowhere");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("This is a personal list");
    // Back above the head on a wide window, an arrow in it on a phone: both to Your lists.
    for (const back of screen.getAllByRole("link", { name: "Your lists" }))
      expect(back).toHaveAttribute("href", "/b");
  });

  it("writes nothing for being opened, though its places count on through its tiers", () => {
    const repository = boardsRepository(memoryStore());
    const board = filmBoard();
    // As a phone may keep them: 0, 1, 2 over the whole board, not from nought in each tier.
    repository.save({
      ...board,
      items: board.items.map((item, at) => ({ ...item, position: at + 5 })),
    });
    const kept = repository.get("films");
    const save = vi.spyOn(repository, "save");
    open(repository, "/b/films");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Films");
    expect(save).not.toHaveBeenCalled();
    expect(repository.get("films")).toBe(kept);
  });
});

// A list of one's own on a device that does not hold it yet read "List not
// found" for as long as the account's boards took to come (CI, 23.12).
describe("BoardPage: a board that may still come", () => {
  const guest: Session["account"] = { kind: "guest", uid: "g1" };
  const controls = (over: Partial<BoardSyncControls> = {}): BoardSyncControls => ({
    signedIn: true,
    backUp: true,
    setBackUp: () => Promise.resolve(),
    status: "syncing",
    settled: false,
    lastSyncedAt: null,
    refusals: [],
    syncNow: () => Promise.resolve(),
    ...over,
  });
  /** The page at an address of no board here; the setter changes who is here and how the sync goes. */
  const openMissing = (
    account: Session["account"],
    sync: BoardSyncControls | null,
    path = "/b/films",
  ) => {
    const repository = boardsRepository(memoryStore());
    let set: (next: { account: Session["account"]; sync: BoardSyncControls | null }) => void;
    function Held({ page }: { page: ReactElement }) {
      const [held, setHeld] = useState({ account, sync });
      useEffect(() => {
        set = setHeld;
      }, []);
      const session: Session = {
        account: held.account,
        signIn: () => Promise.resolve({ kind: "cancelled" }),
        signOut: () => Promise.resolve(),
        refresh: () => undefined,
      };
      const inside = <SessionContext.Provider value={session}>{page}</SessionContext.Provider>;
      return held.sync === null ? (
        inside
      ) : (
        <BoardSyncContext.Provider value={held.sync}>{inside}</BoardSyncContext.Provider>
      );
    }
    open(repository, path, { session: (page) => <Held page={page} /> });
    return {
      repository,
      become: (next: Session["account"], how: BoardSyncControls | null) =>
        act(() => set({ account: next, sync: how })),
    };
  };
  const opening = () => screen.queryByText("Opening the list…");
  const notFound = () => screen.queryByRole("heading", { name: "This is a personal list" });

  it("is on its way while the session is being read, on a device somebody was signed in on", () => {
    window.localStorage.setItem(SIGNED_IN_KEY, "1");
    const { become } = openMissing(null, null);
    expect(opening()).toBeInTheDocument();
    expect(notFound()).toBeNull();
    // Nobody after all: signed out elsewhere, and no such board.
    become(guest, null);
    expect(opening()).toBeNull();
    expect(notFound()).toBeInTheDocument();
  });

  it("promises no list to a guest with a wrong link: the page opens, then says so", () => {
    const { become } = openMissing(null, null);
    expect(opening()).toBeNull();
    expect(notFound()).toBeNull();
    expect(screen.getByText("Opening the page…")).toBeInTheDocument();
    become(guest, null);
    expect(opening()).toBeNull();
    expect(notFound()).toBeInTheDocument();
  });

  it("is on its way until the first run of the visit ends, and opens as soon as it is here", () => {
    const { repository, become } = openMissing(member, controls({ status: "idle" }));
    expect(opening()).toBeInTheDocument();
    become(member, controls());
    expect(opening()).toBeInTheDocument();
    expect(notFound()).toBeNull();
    act(() => repository.save(filmBoard()));
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Films");
    expect(opening()).toBeNull();
  });

  it.each([
    ["the account answered without it", { status: "idle", settled: true }],
    ["the run failed", { status: "stuck", settled: true }],
    ["the back-up is off", { status: "idle", backUp: false }],
  ] as const)("is not found once %s", (_, how) => {
    const { become } = openMissing(member, controls());
    expect(opening()).toBeInTheDocument();
    become(member, controls(how));
    expect(opening()).toBeNull();
    expect(notFound()).toBeInTheDocument();
  });

  it("stays as it was told through the runs that follow the first", () => {
    openMissing(member, controls({ status: "syncing", settled: true }));
    expect(opening()).toBeNull();
    expect(notFound()).toBeInTheDocument();
  });

  it("is not found while the browser is offline, and on its way again once it is back", () => {
    let online = false;
    const spy = vi.spyOn(window.navigator, "onLine", "get").mockImplementation(() => online);
    onTestFinished(() => spy.mockRestore());
    openMissing(member, controls());
    expect(notFound()).toBeInTheDocument();
    online = true;
    act(() => void window.dispatchEvent(new Event("online")));
    expect(opening()).toBeInTheDocument();
    online = false;
    act(() => void window.dispatchEvent(new Event("offline")));
    expect(notFound()).toBeInTheDocument();
  });

  it("does not wait for ever, and still opens a board that comes later", () => {
    vi.useFakeTimers();
    const { repository } = openMissing(member, controls());
    act(() => void vi.advanceTimersByTime(BOARD_WAIT_MS - 1));
    expect(opening()).toBeInTheDocument();
    act(() => void vi.advanceTimersByTime(1));
    expect(opening()).toBeNull();
    expect(notFound()).toBeInTheDocument();
    act(() => repository.save(filmBoard()));
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Films");
  });

  it("holds up no new board", () => {
    openMissing(member, controls(), "/b/fresh?new=100");
    expect(opening()).toBeNull();
    expect(screen.getByRole("list", { name: "S" })).toBeInTheDocument();
  });
});

// QA's Б3 (23.12): a guest signed in over their own list, and "List not found"
// stood under the question and after "Keep them in this browser only". The page
// reads the account's boards from the sign-in on, and its address names one
// that belongs to nobody.
describe("BoardPage: a list made without an account, once somebody is signed in", () => {
  const guest: Session["account"] = { kind: "guest", uid: "g1" };
  const arrive = (path = "/b/films") => {
    const owners = boardOwners(memoryStore());
    owners.arrived({ owner: null, guestUid: "g1" });
    owners.boards.save(filmBoard());
    let set: (next: Session["account"]) => void;
    function Held({ page }: { page: ReactElement }) {
      const [account, setAccount] = useState(guest);
      useEffect(() => {
        set = setAccount;
      }, []);
      const session: Session = {
        account,
        signIn: () => Promise.resolve({ kind: "cancelled" }),
        signOut: () => Promise.resolve(),
        refresh: () => undefined,
      };
      return <SessionContext.Provider value={session}>{page}</SessionContext.Provider>;
    }
    open(owners.boards, path, { owners, session: (page) => <Held page={page} /> });
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Films");
    const kept = owners.of(null).get("films");
    // The boards change hands a moment before the page hears who is here.
    act(() => owners.arrived({ owner: "me", guestUid: null }));
    expect(notFound()).toBeNull();
    act(() => set(member));
    return {
      owners,
      kept,
      signOut: () =>
        act(() => {
          owners.arrived({ owner: null, guestUid: "g2" });
          set({ kind: "guest", uid: "g2" });
        }),
    };
  };
  const opening = () => screen.queryByText("Opening the list…");
  const notFound = () => screen.queryByRole("heading", { name: "This is a personal list" });

  it("is on its way while the question waits, and opens once it is moved in", () => {
    const { owners, kept } = arrive();
    expect(owners.question()).not.toBeNull();
    expect(opening()).toBeInTheDocument();
    expect(notFound()).toBeNull();
    act(() => owners.moveIn("me"));
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Films");
    expect(screen.getByRole("list", { name: "S" })).toHaveTextContent("Ex Machina");
    expect(owners.of("me").all()).toEqual([kept]);
    expect(owners.of(null).all()).toEqual([]);
  });

  it.each(["/b/films", "/b/films?new=100"])(
    "says at %s that it stays in this browser once kept there, and opens again signed out",
    (path) => {
      window.sessionStorage.setItem("tyl:publishAfterSignIn", "films");
      const { owners, kept, signOut } = arrive(path);
      act(() => owners.keepHere());
      expect(opening()).toBeNull();
      expect(notFound()).toBeNull();
      expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Films");
      expect(screen.getByText(/^Kept in this browser, they show whenever/)).toBeInTheDocument();
      expect(screen.getByRole("link", { name: "Your lists" })).toHaveAttribute("href", "/b");
      // Nobody's board is no board of the account's: not to edit, not to begin again under its uid.
      expect(screen.queryByRole("list", { name: "S" })).toBeNull();
      expect(owners.of("me").all()).toEqual([]);
      expect(owners.of(null).all()).toEqual([kept]);
      // The Publish a guest signed in for is over: kept here, it is not to go out by itself later.
      expect(window.sessionStorage.getItem("tyl:publishAfterSignIn")).toBeNull();
      signOut();
      expect(screen.getByRole("list", { name: "S" })).toHaveTextContent("Ex Machina");
      expect(owners.of(null).all()).toEqual([kept]);
    },
  );
});

describe("BoardPage: tiers and settings", () => {
  it("changes a tier on the board itself: a double click or the pencil opens it, Save keeps it", async () => {
    const repository = boardsRepository(memoryStore());
    repository.save(filmBoard());
    open(repository, "/b/films");
    const kept = () => rankedTiers(repository.get("films")!)[0]!;

    // Two quick clicks on the band with a mouse.
    const band = bandOf("S");
    for (let i = 0; i < 2; i++) {
      pointer("pointerdown", band, 50);
      pointer("pointerup", window, 50);
    }
    const dialog = screen.getByRole("dialog", { name: "Edit tier" });
    const name = within(dialog).getByRole("textbox", { name: "Label" });
    await userEvent.clear(name);
    // A tier needs a name; the board keeps the old one meanwhile.
    expect(within(dialog).getByRole("button", { name: "Save" })).toBeDisabled();
    await userEvent.type(name, "Top");
    await userEvent.type(within(dialog).getByRole("textbox", { name: "Caption" }), "the best");
    await userEvent.click(within(dialog).getByRole("button", { name: TIER_PRESETS[4]!.light }));
    // Nothing changes until Save.
    expect(kept().label).toBe("S");
    await userEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(kept()).toMatchObject({
      label: "Top",
      caption: "the best",
      colorLight: TIER_PRESETS[4]!.light,
      colorDark: TIER_PRESETS[4]!.dark,
    });
    expect(screen.getByRole("list", { name: "Top" })).toBeInTheDocument();

    // The pencil, for a keyboard; Cancel leaves the tier as it was.
    await userEvent.click(screen.getByRole("button", { name: "Edit tier Top" }));
    await userEvent.type(screen.getByRole("textbox", { name: "Label" }), "!!");
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(kept().label).toBe("Top");

    // And a tier taken away from its own editor comes back with Undo, cards and all.
    await userEvent.click(screen.getByRole("button", { name: "Edit tier Top" }));
    await userEvent.click(screen.getByRole("button", { name: "Remove tier" }));
    expect(rankedTiers(repository.get("films")!).map((t) => t.label)).toEqual(["A", "B", "C", "D"]);
    expect(screen.getByRole("status")).toHaveTextContent(
      "Tier Top removed · 1 card back in Cards left",
    );
    // The tier's pencil went with it: the keyboard is handed the way back.
    expect(within(screen.getByRole("status")).getByRole("button", { name: "Undo" })).toHaveFocus();
    await userEvent.click(within(screen.getByRole("status")).getByRole("button", { name: "Undo" }));
    expect(kept().label).toBe("Top");
  });

  it("takes a removed tier back with the header's Undo too, after the moves made since (W15)", async () => {
    const repository = boardsRepository(memoryStore());
    repository.save(filmBoard());
    open(repository, "/b/films");
    const labels = () => rankedTiers(repository.get("films")!).map((t) => t.label);
    const headerUndo = () =>
      screen
        .getAllByRole("button", { name: "Undo" })
        .find((button) => button.closest("[role='status']") === null)!;
    expect(headerUndo()).toBeDisabled();

    await userEvent.click(screen.getByRole("button", { name: "Edit tier S" }));
    await userEvent.click(screen.getByRole("button", { name: "Remove tier" }));
    expect(labels()).toEqual(["A", "B", "C", "D"]);
    expect(headerUndo()).toBeEnabled();

    // A move made after it is undone first, then the tier.
    await userEvent.click(screen.getByRole("button", { name: "The Witch" }));
    await userEvent.keyboard("1");
    expect(within(tier("A")).getByRole("button", { name: "The Witch" })).toBeInTheDocument();
    await userEvent.click(headerUndo());
    expect(within(tier("A")).queryByRole("button", { name: "The Witch" })).toBeNull();
    expect(labels()).toEqual(["A", "B", "C", "D"]);

    await userEvent.click(headerUndo());
    expect(labels()).toEqual(["S", "A", "B", "C", "D"]);
    expect(within(tier("S")).getByRole("button", { name: "Ex Machina" })).toBeInTheDocument();
    // Nothing older to take back.
    expect(headerUndo()).toBeDisabled();
  });

  it("takes a removed tier back with Ctrl+Z when the board has no move of its own to undo (W15)", async () => {
    const repository = boardsRepository(memoryStore());
    repository.save(filmBoard());
    open(repository, "/b/films");
    await userEvent.click(screen.getByRole("button", { name: "Edit tier S" }));
    await userEvent.click(screen.getByRole("button", { name: "Remove tier" }));
    expect(rankedTiers(repository.get("films")!)).toHaveLength(4);
    await userEvent.click(screen.getByRole("button", { name: "The Witch" }));
    await userEvent.keyboard("{Control>}z{/Control}");
    expect(rankedTiers(repository.get("films")!).map((t) => t.label)).toEqual([
      "S",
      "A",
      "B",
      "C",
      "D",
    ]);
  });

  it("names a tier in words, as the phone does, and counts the characters near the limit", async () => {
    const repository = boardsRepository(memoryStore());
    repository.save(filmBoard());
    open(repository, "/b/films");
    await userEvent.click(screen.getByRole("button", { name: "Edit tier S" }));
    const dialog = within(screen.getByRole("dialog", { name: "Edit tier" }));
    const label = dialog.getByRole("textbox", { name: "Label" });
    const caption = dialog.getByRole("textbox", { name: "Caption" });
    // The backend's limits, not three letters and sixteen.
    expect(label).toHaveAttribute("maxLength", "80");
    expect(caption).toHaveAttribute("maxLength", "60");
    await userEvent.clear(label);
    await userEvent.type(label, "Good stuff");
    await userEvent.type(caption, "A caption that is quite a bit longer");
    // Far from either limit, no counter.
    expect(dialog.queryByText(/\/80$|\/60$/)).toBeNull();
    // Fifteen characters left: the counter says how many are used.
    await userEvent.type(caption, " and more");
    expect(dialog.getByText("45/60")).toBeInTheDocument();
    await userEvent.click(dialog.getByRole("button", { name: "Save" }));
    expect(rankedTiers(repository.get("films")!)[0]).toMatchObject({
      label: "Good stuff",
      caption: "A caption that is quite a bit longer and more",
    });
    expect(screen.getByRole("list", { name: "Good stuff" })).toBeInTheDocument();
  });

  it("opens a card's menu on a right click on the card, not its tier's", async () => {
    const repository = boardsRepository(memoryStore());
    repository.save(filmBoard());
    open(repository, "/b/films");
    const card = within(tier("S")).getByRole("button", { name: "Ex Machina" });
    await userEvent.pointer({ keys: "[MouseRight]", target: card });
    const menu = within(screen.getByRole("menu", { name: "Ex Machina" }));
    expect(screen.queryByRole("dialog", { name: "Edit tier" })).toBeNull();
    await userEvent.click(menu.getByRole("menuitem", { name: "Back to Cards left" }));
    expect(within(tier("S")).queryByRole("button", { name: "Ex Machina" })).toBeNull();
    const kept = repository.get("films")!;
    expect(itemsIn(kept, poolTier(kept)!.uid).map((item) => item.title)).toContain("Ex Machina");
  });

  it.each(["mouse", "touch"])(
    "places the picked card by a press on a tier's letter, and opens the tier with none picked (%s)",
    async (by) => {
      const repository = boardsRepository(memoryStore());
      repository.save(filmBoard());
      open(repository, "/b/films");
      const pressOn = (label: string) => {
        pointer("pointerdown", bandOf(label), 150, by);
        pointer("pointerup", window, 150, by);
        fireEvent.click(bandOf(label));
      };
      const climax = () => screen.getByRole("button", { name: "Climax" });
      const inA = () =>
        itemsIn(repository.get("films")!, rankedTiers(repository.get("films")!)[1]!.uid).map(
          (item) => item.title,
        );

      await userEvent.click(climax());
      pressOn("A");
      expect(inA()).toContain("Climax");
      expect(screen.queryByRole("dialog")).toBeNull();

      // Picked again, its own tier's letter lets it go, as in the app: no window then either.
      if (climax().getAttribute("aria-pressed") !== "true") await userEvent.click(climax());
      pressOn("A");
      expect(climax()).toHaveAttribute("aria-pressed", "false");
      expect(inA()).toContain("Climax");
      expect(screen.queryByRole("dialog")).toBeNull();

      pressOn("A");
      const dialog = screen.getByRole("dialog", { name: "Edit tier" });
      expect(within(dialog).getByRole("textbox", { name: "Label" })).toHaveValue("A");
    },
  );

  it("keeps the letter's two buttons for the keyboard and a screen reader while a card waits", async () => {
    const repository = boardsRepository(memoryStore());
    repository.save(filmBoard());
    open(repository, "/b/films");
    await userEvent.click(screen.getByRole("button", { name: "Climax" }));
    await userEvent.click(screen.getByRole("button", { name: "Edit tier A" }));
    const dialog = screen.getByRole("dialog", { name: "Edit tier" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));

    const a = rankedTiers(repository.get("films")!)[1]!;
    await userEvent.click(screen.getByRole("button", { name: "Place Climax in A" }));
    expect(itemsIn(repository.get("films")!, a.uid).map((item) => item.title)).toContain("Climax");
  });

  it("lets the second tap of a finger's double tap fall on nothing in the tier's editor", async () => {
    const repository = boardsRepository(memoryStore());
    repository.save(filmBoard());
    open(repository, "/b/films");
    const before = rankedTiers(repository.get("films")!)[1]!;
    pointer("pointerdown", bandOf("A"), 150, "touch");
    pointer("pointerup", window, 150, "touch");
    const dialog = screen.getByRole("dialog", { name: "Edit tier" });

    // The second tap lands on the first swatch, where the band was.
    const swatch = within(dialog).getByRole("button", { name: TIER_PRESETS[0]!.light });
    pointer("pointerdown", swatch, 150, "touch");
    pointer("pointerup", swatch, 150, "touch");
    fireEvent.click(swatch);
    await userEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(rankedTiers(repository.get("films")!)[1]).toMatchObject({
      colorLight: before.colorLight,
      colorDark: before.colorDark,
    });
  });

  it("moves a tier from its own editor, and by Alt and an arrow on its band, the keyboard staying with it", async () => {
    const repository = boardsRepository(memoryStore());
    repository.save(filmBoard());
    open(repository, "/b/films");
    const labels = () => rankedTiers(repository.get("films")!).map((t) => t.label);
    await userEvent.click(screen.getByRole("button", { name: "Edit tier S" }));
    const editor = () => within(screen.getByRole("dialog", { name: "Edit tier" }));
    expect(editor().getByRole("button", { name: "Move S up" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    await userEvent.click(editor().getByRole("button", { name: "Move S down" }));
    expect(labels()).toEqual(["A", "S", "B", "C", "D"]);
    // The editor stays open on the same tier, now second.
    await userEvent.click(editor().getByRole("button", { name: "Move S up" }));
    expect(labels()).toEqual(["S", "A", "B", "C", "D"]);
    // At the top it is greyed out, not taken from the keyboard, and does nothing.
    const up = editor().getByRole("button", { name: "Move S up" });
    expect(up).toHaveFocus();
    expect(up).toHaveAttribute("aria-disabled", "true");
    expect(up).toBeEnabled();
    await userEvent.click(up);
    expect(labels()).toEqual(["S", "A", "B", "C", "D"]);
    await userEvent.click(editor().getByRole("button", { name: "Cancel" }));

    screen.getByRole("button", { name: "Edit tier B" }).focus();
    await userEvent.keyboard("{Alt>}{ArrowUp}{/Alt}");
    expect(labels()).toEqual(["S", "B", "A", "C", "D"]);
    expect(screen.getByRole("button", { name: "Edit tier B" })).toHaveFocus();
    await userEvent.keyboard("{Alt>}{ArrowDown}{ArrowDown}{/Alt}");
    expect(labels()).toEqual(["S", "A", "C", "B", "D"]);
    expect(screen.getByRole("button", { name: "Edit tier B" })).toHaveFocus();
    // An arrow alone, or a move off the end, changes nothing.
    await userEvent.keyboard("{ArrowDown}");
    screen.getByRole("button", { name: "Edit tier S" }).focus();
    await userEvent.keyboard("{Alt>}{ArrowUp}{/Alt}");
    expect(labels()).toEqual(["S", "A", "C", "B", "D"]);
  });

  it("adds a tier under the last one, from the board, only once its editor says Add tier", async () => {
    const repository = boardsRepository(memoryStore());
    repository.save(filmBoard());
    open(repository, "/b/films");
    const labels = () => rankedTiers(repository.get("films")!).map((t) => t.label);
    await userEvent.click(screen.getByRole("button", { name: "Add tier" }));
    let dialog = within(screen.getByRole("dialog", { name: "New tier" }));
    // The next letter offered; Cancel makes nothing.
    expect(dialog.getByRole("textbox", { name: "Label" })).toHaveValue("E");
    expect(dialog.queryByRole("button", { name: "Remove tier" })).toBeNull();
    await userEvent.click(dialog.getByRole("button", { name: "Cancel" }));
    expect(labels()).toEqual(["S", "A", "B", "C", "D"]);

    await userEvent.click(screen.getByRole("button", { name: "Add tier" }));
    dialog = within(screen.getByRole("dialog", { name: "New tier" }));
    await userEvent.type(dialog.getByRole("textbox", { name: "Caption" }), "meh");
    await userEvent.click(dialog.getByRole("button", { name: "Add tier" }));
    expect(screen.queryByRole("dialog", { name: "New tier" })).toBeNull();
    expect(rankedTiers(repository.get("films")!).at(-1)).toMatchObject({
      label: "E",
      caption: "meh",
    });
    expect(labels()).toEqual(["S", "A", "B", "C", "D", "E"]);
    expect(screen.getByRole("list", { name: "E" })).toBeInTheDocument();
  });

  it("carries a tier by its band with a mouse, the others standing aside, and moves it on release", () => {
    const layout = layOutTiers();
    onTestFinished(() => layout.mockRestore());
    const repository = boardsRepository(memoryStore());
    repository.save(filmBoard());
    open(repository, "/b/films");
    const row = bandOf("S").closest(".tier")!;
    pointer("pointerdown", bandOf("S"), 50);
    // Less than the slop is still a press.
    pointer("pointermove", window, 53);
    expect(row).not.toHaveClass("tier--lifted");
    pointer("pointermove", window, 260);
    expect(row).toHaveClass("tier--lifted");
    expect(row).toHaveStyle({ transform: "translateY(210px)" });
    // A and B make room above it; nothing is kept yet.
    expect(bandOf("A").closest(".tier")).toHaveStyle({ transform: "translateY(-92px)" });
    expect(bandOf("C").closest(".tier")).not.toHaveStyle({ transform: "translateY(-92px)" });
    expect(rankedTiers(repository.get("films")!)[0]?.label).toBe("S");

    pointer("pointerup", window, 260);
    const after = repository.get("films")!;
    expect(rankedTiers(after).map((t) => t.label)).toEqual(["A", "B", "S", "C", "D"]);
    // Its card went with it.
    expect(itemsIn(after, rankedTiers(after)[2]!.uid).map((i) => i.title)).toEqual(["Ex Machina"]);
  });

  it("lifts a tier under a finger only after a long press; a finger that moves sooner scrolls", () => {
    vi.useFakeTimers();
    const layout = layOutTiers();
    onTestFinished(() => layout.mockRestore());
    try {
      const repository = boardsRepository(memoryStore());
      repository.save(filmBoard());
      open(repository, "/b/films");
      pointer("pointerdown", bandOf("S"), 50, "touch");
      pointer("pointermove", window, 80, "touch");
      act(() => vi.advanceTimersByTime(TIER_HOLD_MS));
      expect(bandOf("S").closest(".tier")).not.toHaveClass("tier--lifted");
      pointer("pointerup", window, 80, "touch");

      pointer("pointerdown", bandOf("S"), 50, "touch");
      act(() => vi.advanceTimersByTime(TIER_HOLD_MS));
      expect(bandOf("S").closest(".tier")).toHaveClass("tier--lifted");
      pointer("pointermove", window, 160, "touch");
      pointer("pointerup", window, 160, "touch");
      expect(rankedTiers(repository.get("films")!).map((t) => t.label)).toEqual([
        "A",
        "S",
        "B",
        "C",
        "D",
      ]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps the section chosen in the Publish window, and the display mode from the header, and shows the ranked list", async () => {
    const repository = boardsRepository(memoryStore());
    repository.save(filmBoard());
    open(repository, "/b/films", { account: member });
    await userEvent.click(headerPublish()!);
    const box = within(publishWindow());
    const section = box.getByRole("radiogroup", { name: "Section" });
    await userEvent.click(within(section).getByRole("radio", { name: "Film & TV" }));
    expect(within(section).getByRole("radio", { name: "Film & TV" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    expect(repository.get("films")?.category).toBe("film_tv");
    expect(document.querySelector(".list-head__meta")).toHaveTextContent(/^Film & TV$/);
    // Closed without publishing, the choice stays.
    await userEvent.click(box.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog", { name: "Publish “Films”" })).toBeNull();
    expect(repository.get("films")).toMatchObject({ category: "film_tv", publishedId: null });

    await chooseView("Ranked list");
    expect(repository.get("films")?.displayMode).toBe("FLAT_RANKED");
    const column = screen.getByRole("list", { name: "Ranked list" });
    expect(
      within(column)
        .getAllByRole("listitem")
        .map((row) => row.textContent),
    ).toEqual(["1Ex MachinaS"]);
    expect(screen.queryByRole("list", { name: "S" })).toBeNull();
    // Cards can still come in.
    expect(screen.getByRole("textbox", { name: "Add a card" })).toBeInTheDocument();

    await chooseView("Rows");
    expect(repository.get("films")?.displayMode).toBe("WRAP");
    expect(screen.getByRole("list", { name: "S" }).closest(".board")).not.toHaveClass(
      "board--strip",
    );
  });

  it("offers the display's choices in ⋮ as well, for a phone's head with no room for the button (artboard 18)", async () => {
    const repository = boardsRepository(memoryStore());
    repository.save(filmBoard());
    open(repository, "/b/films");
    await userEvent.click(screen.getByLabelText("More about this list"));
    const more = within(moreMenu());
    const modes = more.getAllByRole("menuitemradio");
    expect(modes).toHaveLength(3);
    for (const mode of modes) expect(mode.closest("li")).toHaveClass("view-menu__phone");
    await userEvent.click(more.getByRole("menuitemradio", { name: /^Ranked list/ }));
    expect(repository.get("films")?.displayMode).toBe("FLAT_RANKED");
  });

  it("switches the display from the header's view button: Single strip, Ranked list, and back to Rows", async () => {
    const repository = boardsRepository(memoryStore());
    repository.save(filmBoard());
    open(repository, "/b/films");
    // The button says the mode it is in.
    expect(screen.getByLabelText("Display: Rows")).toHaveTextContent("Rows");
    const checked = () =>
      viewMenu()
        .getAllByRole("menuitemradio")
        .filter((item) => item.getAttribute("aria-checked") === "true")
        .map((item) => item.querySelector(".view-menu__title")?.textContent);
    await userEvent.click(screen.getByLabelText("Display: Rows"));
    expect(viewMenu().getAllByRole("menuitemradio")).toHaveLength(3);
    expect(checked()).toEqual(["Rows"]);
    // Each says what it does.
    expect(viewMenu().getByRole("menuitemradio", { name: /^Single strip/ })).toHaveTextContent(
      "One line per tier, scrolls sideways",
    );

    // The single strip: the rows, each one line of cards that scrolls sideways.
    await userEvent.click(viewMenu().getByRole("menuitemradio", { name: /^Single strip/ }));
    expect(repository.get("films")?.displayMode).toBe("HORIZONTAL_SCROLL");
    expect(screen.getByRole("list", { name: "S" }).closest(".board")).toHaveClass("board--strip");
    expect(screen.getByLabelText("Display: Single strip")).toBeInTheDocument();
    expect(checked()).toEqual(["Single strip"]);

    await chooseView("Ranked list");
    expect(repository.get("films")?.displayMode).toBe("FLAT_RANKED");
    expect(screen.getByRole("list", { name: "Ranked list" })).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "S" })).toBeNull();
    expect(screen.getByLabelText("Display: Ranked list")).toBeInTheDocument();
    expect(checked()).toEqual(["Ranked list"]);

    await chooseView("Rows");
    expect(repository.get("films")?.displayMode).toBe("WRAP");
    expect(screen.getByRole("list", { name: "S" }).closest(".board")).not.toHaveClass(
      "board--strip",
    );
    expect(screen.getByLabelText("Display: Rows")).toBeInTheDocument();
  });

  describe("the ranked list", () => {
    const ranked = () => {
      const repository = boardsRepository(memoryStore());
      repository.save(setDisplayMode(filmBoard(), "FLAT_RANKED", 100));
      open(repository, "/b/films");
      return repository;
    };
    const titlesIn = (repository: BoardsRepository, where: number | "pool") => {
      const board = repository.get("films")!;
      const uid = where === "pool" ? poolTier(board)!.uid : rankedTiers(board)[where]!.uid;
      return itemsIn(board, uid).map((item) => item.title);
    };

    it("opens the sheet on a right or double click, closes it on its cross, and has no Cancel (QA 37)", async () => {
      ranked();
      const row = screen.getByRole("button", { name: "1. Ex Machina in S" });
      fireEvent.contextMenu(row);
      let sheet = within(screen.getByRole("dialog", { name: "Ex Machina" }));
      expect(sheet.queryByRole("button", { name: "Cancel" })).toBeNull();
      expect(sheet.getByText("Move to a tier")).toBeInTheDocument();
      expect(sheet.getByRole("button", { name: /^S/ })).toHaveTextContent("Currently here");
      await userEvent.click(sheet.getByRole("button", { name: "Close" }));
      expect(screen.queryByRole("dialog")).toBeNull();

      // The double click's second press lands on the open sheet and is let go.
      await userEvent.dblClick(row);
      sheet = within(screen.getByRole("dialog", { name: "Ex Machina" }));
      fireEvent.click(sheet.getByRole("button", { name: "B" }), { detail: 2 });
      expect(screen.getByRole("dialog", { name: "Ex Machina" })).toBeInTheDocument();
      await userEvent.keyboard("{Escape}");
      expect(screen.queryByRole("dialog")).toBeNull();
    });

    it("opens the move sheet from a row, as the phone does, and moves the card", async () => {
      const repository = ranked();
      const row = screen.getByRole("button", { name: "1. Ex Machina in S" });
      expect(row).toHaveAttribute("aria-haspopup", "dialog");
      await userEvent.click(row);
      const sheet = within(screen.getByRole("dialog", { name: "Ex Machina" }));
      expect(sheet.getByRole("button", { name: /^S/ })).toBeDisabled();
      await userEvent.click(sheet.getByRole("button", { name: "B" }));
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(titlesIn(repository, 2)).toEqual(["Ex Machina"]);
      // The keyboard stays on the card, now in B.
      expect(screen.getByRole("button", { name: "1. Ex Machina in B" })).toHaveFocus();

      // Enter on a row opens it too; back to the pool, which opens on it.
      await userEvent.keyboard("{Enter}");
      const again = within(screen.getByRole("dialog", { name: "Ex Machina" }));
      await userEvent.click(again.getByRole("button", { name: "Back to Cards left" }));
      expect(titlesIn(repository, "pool")).toEqual(["The Witch", "Climax", "Ex Machina"]);
      expect(screen.getByText("Nothing placed yet")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "3 cards left" })).toHaveAttribute(
        "aria-expanded",
        "true",
      );
      expect(screen.getByRole("button", { name: "Ex Machina" })).toHaveFocus();
    });

    it("folds the pool to its count, and opens it to move or remove its cards", async () => {
      const repository = ranked();
      const head = screen.getByRole("button", { name: "2 cards left" });
      expect(head).toHaveAttribute("aria-expanded", "false");
      expect(screen.queryByRole("button", { name: "The Witch" })).toBeNull();
      await userEvent.click(head);
      expect(head).toHaveAttribute("aria-expanded", "true");
      const pool = within(screen.getByRole("region", { name: "2 cards left" }));
      expect(pool.getAllByRole("listitem").map((item) => item.textContent)).toEqual([
        "The Witch",
        "Climax",
      ]);

      await userEvent.click(pool.getByRole("button", { name: "The Witch" }));
      let sheet = within(screen.getByRole("dialog", { name: "The Witch" }));
      // Already in the pool: no way back to it.
      expect(sheet.queryByRole("button", { name: "Back to Cards left" })).toBeNull();
      await userEvent.click(sheet.getByRole("button", { name: "A" }));
      expect(titlesIn(repository, 1)).toEqual(["The Witch"]);
      expect(screen.getByRole("button", { name: "2. The Witch in A" })).toHaveFocus();

      await userEvent.click(screen.getByRole("button", { name: "Climax" }));
      sheet = within(screen.getByRole("dialog", { name: "Climax" }));
      await userEvent.click(sheet.getByRole("button", { name: "Remove from list" }));
      expect(liveItems(repository.get("films")!).map((item) => item.title)).not.toContain("Climax");
      expect(screen.getByRole("status")).toHaveTextContent("Removed Climax");
      // The last card gone from the pool, so is the pool.
      expect(screen.queryByRole("region", { name: /^Pool/ })).toBeNull();
    });

    it("renames a card from its sheet, as the phone does (W22)", async () => {
      const repository = ranked();
      await userEvent.click(screen.getByRole("button", { name: "1. Ex Machina in S" }));
      const sheet = within(screen.getByRole("dialog", { name: "Ex Machina" }));
      await userEvent.click(sheet.getByRole("button", { name: "Rename" }));
      const field = screen.getByRole("textbox", { name: "Card name" });
      await userEvent.clear(field);
      await userEvent.type(field, "Ex Machina (2014){Enter}");
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(titlesIn(repository, 0)).toEqual(["Ex Machina (2014)"]);
      expect(screen.getByRole("button", { name: "1. Ex Machina (2014) in S" })).toBeInTheDocument();
    });

    it("shows a card just added, in the pool it opens", async () => {
      ranked();
      await userEvent.type(screen.getByRole("textbox", { name: "Add a card" }), "Brand new{Enter}");
      expect(screen.getByRole("button", { name: "3 cards left" })).toHaveAttribute(
        "aria-expanded",
        "true",
      );
      expect(screen.getByRole("button", { name: "Brand new" })).toBeVisible();
    });
  });
});

describe("BoardPage: sections of one's own", () => {
  const stats = (id: string, more: Partial<SectionStats> = {}): SectionStats => ({
    id,
    listCount: 0,
    followerCount: 0,
    newThisWeek: 0,
    collage: [],
    following: false,
    ...more,
  });
  const waiting = (id: string, name: string) =>
    stats(id, { name, status: "pending", proposerUid: "me", fileUnder: "food" });
  const storeOf = (sections: SectionStats[]) =>
    createSectionsStore({
      load: async () => ({ sections }),
      follow: vi.fn(),
      unfollow: vi.fn(),
      now: () => 0,
    });
  /**
   * The Publish window's way to a section of one's own: Propose a topic, its
   * name, ticked as a separate section, and Continue.
   */
  const continueAsSection = async (name: string) => {
    await userEvent.click(headerPublish()!);
    const box = within(publishWindow());
    await userEvent.click(box.getByRole("button", { name: "Propose a topic" }));
    await userEvent.type(box.getByRole("textbox", { name: "Name a new topic" }), name);
    await userEvent.click(
      box.getByRole("checkbox", { name: "Propose as a separate section, not a topic" }),
    );
    expect(box.getByRole("textbox", { name: "New section" })).toHaveValue(name);
    await userEvent.click(box.getByRole("button", { name: "Continue" }));
  };

  it("says where a board in one's own waiting section goes, and names a section it does not know as Other", async () => {
    const repository = boardsRepository(memoryStore());
    repository.save({ ...filmBoard(), category: "night-markets" });
    const store = storeOf([
      stats("food"),
      waiting("night-markets", "Night markets"),
      stats("other"),
    ]);
    open(repository, "/b/films", { account: member, store });
    expect(
      await screen.findByText("Moves to Night markets once it’s approved"),
    ).toBeInTheDocument();

    repository.save({ ...filmBoard(), category: "k-dramas" });
    expect(await screen.findByText("Other")).toBeInTheDocument();
  });

  it("opens Propose a section in the Publish window's place, with the name typed, filing under the board's section, and gives the window back", async () => {
    const repository = boardsRepository(memoryStore());
    repository.save({ ...filmBoard(), category: "food" });
    const store = storeOf([stats("food"), stats("games"), stats("other")]);
    const publishing: PublishingDeps = { ...noPublishing, publish: vi.fn() };
    open(repository, "/b/films", { account: member, store, publishing });
    await continueAsSection("Night markets");

    expect(screen.queryByRole("dialog", { name: "Publish “Films”" })).toBeNull();
    const form = within(screen.getByRole("dialog", { name: "Propose a section" }));
    expect(form.getByRole("textbox", { name: "Name" })).toHaveValue("Night markets");
    expect(form.getByRole("combobox", { name: "File my lists under" })).toHaveValue("food");
    // Nothing went out: the list waits for its section.
    expect(publishing.publish).not.toHaveBeenCalled();
    // The name came with it, so Cancel asks first.
    await userEvent.click(form.getByRole("button", { name: "Cancel" }));
    await userEvent.click(screen.getByRole("button", { name: "Discard" }));

    expect(screen.queryByRole("dialog", { name: "Propose a section" })).toBeNull();
    const box = within(publishWindow());
    expect(
      within(box.getByRole("radiogroup", { name: "Section" })).getByRole("radio", { name: "Food" }),
    ).toHaveAttribute("aria-checked", "true");
    expect(repository.get("films")).toMatchObject({ category: "food", publishedId: null });
  });

  it("shows the three already waiting instead of the form, and gives the window back after", async () => {
    const repository = boardsRepository(memoryStore());
    repository.save({ ...filmBoard(), category: "food" });
    const store = storeOf([
      stats("food"),
      waiting("a-1", "Stalls"),
      waiting("b-2", "Kiosks"),
      waiting("c-3", "Food trucks"),
      stats("other"),
    ]);
    open(repository, "/b/films", { account: member, store });
    await userEvent.click(headerPublish()!);
    // One's own waiting ones are among the sections, marked.
    expect(
      await within(publishWindow()).findByRole("radio", { name: /Food trucks/ }),
    ).toBeInTheDocument();
    await userEvent.click(within(publishWindow()).getByRole("button", { name: "Cancel" }));
    await continueAsSection("Night markets");
    expect(screen.queryByRole("dialog", { name: "Propose a section" })).toBeNull();
    const tooMany = within(screen.getByRole("dialog", { name: "3 proposals are waiting" }));
    expect(tooMany.getAllByRole("link").map((link) => link.textContent)).toEqual([
      "Stalls",
      "Kiosks",
      "Food trucks",
    ]);
    await userEvent.click(tooMany.getByRole("button", { name: "OK" }));
    expect(publishWindow()).toBeInTheDocument();
  });

  it("signs a guest in at Continue, and opens the form once they are, publishing nothing before the section", async () => {
    const repository = boardsRepository(memoryStore());
    repository.save({ ...filmBoard(), category: "food" });
    const store = storeOf([stats("food"), stats("other")]);
    const publishing: PublishingDeps = {
      ...noPublishing,
      publish: vi.fn(() => Promise.resolve({ id: "L1", topicId: null })),
    };
    const signIn = vi.fn<Session["signIn"]>();
    function Signing({ page }: { page: ReactElement }) {
      const [account, setAccount] = useState<Session["account"]>({ kind: "guest", uid: "g1" });
      signIn.mockImplementation(async () => {
        setAccount(member);
        return { kind: "signedIn", switched: false };
      });
      return (
        <SessionContext.Provider
          value={{ account, signIn, signOut: () => Promise.resolve(), refresh: () => undefined }}
        >
          {page}
        </SessionContext.Provider>
      );
    }
    open(repository, "/b/films", {
      store,
      publishing,
      session: (page) => <Signing page={page} />,
    });
    await continueAsSection("Night markets");
    await waitFor(() => expect(signIn).toHaveBeenCalledOnce());
    // Signed in, the section is proposed first: the list does not go out without it.
    const form = within(await screen.findByRole("dialog", { name: "Propose a section" }));
    expect(form.getByRole("textbox", { name: "Name" })).toHaveValue("Night markets");
    expect(publishing.publish).not.toHaveBeenCalled();
    expect(repository.get("films")?.publishedId).toBeNull();
  });
});

describe("BoardPage: a new board", () => {
  it("files a new board under the section it was asked for", async () => {
    const repository = boardsRepository(memoryStore());
    open(repository, "/b/fresh?new=100&category=games&title=Co-op");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Co-op");
    await rename("Co-op nights");
    expect(repository.get("fresh")).toMatchObject({ title: "Co-op nights", category: "games" });

    // Any section's id, also one the site has no words for: a section's page leads here too.
    open(repository, "/b/stalls?new=100&category=street-food");
    await rename("Stalls");
    expect(repository.get("stalls")?.category).toBe("street-food");

    open(repository, "/b/odd?new=100&category=Not%20a%20section!");
    await rename("Odd");
    expect(repository.get("odd")?.category).toBeNull();
  });

  it("says the empty pool is empty, with the catalogue's box open and the cursor in it", async () => {
    withMouse();
    const repository = boardsRepository(memoryStore());
    open(repository, "/b/fresh?new=100");
    // On a computer the box takes the cursor at once; the name waits for a click (Danylo, 25.11).
    expect(screen.queryByRole("textbox", { name: "Title" })).toBeNull();
    expect(screen.getByRole("heading", { name: "Cards left · 0" })).toBeInTheDocument();
    expect(
      screen.getByText(
        "Add cards by name or from the catalogue, or paste a picture link into the field.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/All \d+ placed/)).toBeNull();
    // jsdom's window is wide: there the box stands in the pool, with nothing behind a chip.
    expect(screen.queryByRole("button", { name: "Add" })).toBeNull();
    const field = screen.getByRole("textbox", { name: "Add a card" });
    await vi.waitFor(() => expect(field).toHaveFocus());
    await userEvent.type(field, "Heat{Enter}");
    expect(screen.getByRole("heading", { name: "1 card left" })).toBeInTheDocument();
    expect(
      screen.queryByText(
        "Add cards by name or from the catalogue, or paste a picture link into the field.",
      ),
    ).toBeNull();
    expect(screen.getByRole("textbox", { name: "Add a card" })).toBeInTheDocument();
  });

  it("puts the cursor in the box of a kept board with no cards, the name not asked", async () => {
    withMouse();
    const repository = boardsRepository(memoryStore());
    repository.save(newBoard("bare", "Bare", 100, uids()));
    open(repository, "/b/bare");
    await vi.waitFor(() =>
      expect(screen.getByRole("textbox", { name: "Add a card" })).toHaveFocus(),
    );
  });

  it("leaves the cursor alone without a mouse, and on a list whose cards are all placed (27.12.2026)", async () => {
    const repository = boardsRepository(memoryStore());
    repository.save(newBoard("bare", "Bare", 100, uids()));
    open(repository, "/b/bare");
    await new Promise((done) => setTimeout(done, 50));
    expect(screen.getByRole("textbox", { name: "Add a card" })).not.toHaveFocus();
    cleanup();

    withMouse();
    const films = filmBoard();
    repository.save({
      ...arrangeItems(films, [liveItems(films).map((item) => item.uid), [], [], [], []], 100),
      uid: "done",
    });
    open(repository, "/b/done");
    await new Promise((done) => setTimeout(done, 50));
    expect(screen.getByRole("textbox", { name: "Add a card" })).not.toHaveFocus();
    // It has its cards: the words on how to add them are not said again.
    expect(screen.queryByText(/^Add cards by name or from the catalogue/)).toBeNull();
  });

  it("on a phone, asks for the first cards above the tiers and adds them in a sheet of the window's height", async () => {
    const width = window.innerWidth;
    onTestFinished(() => {
      window.innerWidth = width;
    });
    window.innerWidth = 390;
    const repository = boardsRepository(memoryStore());
    open(repository, "/b/fresh?new=100");
    // The name is not asked first: a keyboard would cover Add your first cards (26.11).
    expect(screen.queryByRole("textbox", { name: "Title" })).toBeNull();
    expect(document.activeElement?.tagName).not.toBe("INPUT");
    // No card yet: no tray, no count, no Play (mobile BRIEF 25.11, 1).
    expect(screen.getByRole("heading", { name: "Add your first cards" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Cards left · 0" })).toBeNull();
    expect(screen.queryByText(/0 of 0 placed/)).toBeNull();
    expect(document.querySelector(".board-page--no-cards")).not.toBeNull();
    // The sheet waits closed, and asks nothing of the keyboard.
    expect(screen.queryByRole("textbox", { name: "Add a card" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Search or type a name" }));
    const sheet = screen.getByRole("dialog", { name: "Add cards" });
    expect(screen.getByRole("textbox", { name: "Add a card" })).toHaveFocus();
    expect(within(sheet).getByRole("button", { name: "Done" })).toBeInTheDocument();
    await userEvent.type(screen.getByRole("textbox", { name: "Add a card" }), "Heat{Enter}");
    await userEvent.click(within(sheet).getByRole("button", { name: "Done · 1 added" }));
    expect(screen.queryByRole("dialog", { name: "Add cards" })).toBeNull();
    // Closed, it is no modal: the board's keys, which wait while one is up, work again.
    expect(document.querySelector("[aria-modal='true']")).toBeNull();
    expect(screen.getByRole("heading", { name: "Cards left · 1" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Add your first cards" })).toBeNull();
    // The names drawn without pictures are the phone's size, on the board's name tile.
    const heat = screen.getByText("Heat", { selector: ".tile__name" });
    expect(heat).toHaveStyle({ fontSize: "10px" });
    expect(heat.closest(".tile")).toHaveClass("tile--name");
  });
});

describe("BoardPage: share and publish", () => {
  it("has Share beside Publish once a card is placed, and its picture leads to the site", async () => {
    const repository = boardsRepository(memoryStore());
    const films = filmBoard();
    repository.save(films);
    repository.save({ ...arrangeItems(films, [[], [], [], [], []], 100), uid: "bare" });
    open(repository, "/b/bare");
    expect(shareButton()).toBeNull();
    cleanup();

    open(repository, "/b/films");
    expect(headerPublish()).not.toBeNull();
    expect(shareButton()).toHaveClass("btn--outlined");
    await openShare();
    expect(drawnFrom()).toMatchObject({
      list: { title: "Films" },
      rows: [[0], [], [], [], []],
      address: window.location.origin,
      mine: false,
      unpublished: true,
    });
    // ⋮ has no picture of its own any more.
    await userEvent.keyboard("{Escape}");
    await userEvent.click(screen.getByLabelText("More about this list"));
    expect(within(moreMenu()).queryByRole("button", { name: /image|Share/ })).toBeNull();
  });

  it("publishes for the link from the Share window through the ordinary window, and has the link there after", async () => {
    const repository = boardsRepository(memoryStore());
    repository.save({ ...filmBoard(), category: "film_tv" });
    const publishing: PublishingDeps = {
      ...noPublishing,
      publish: vi.fn(() => Promise.resolve({ id: "L1" })),
    };
    open(repository, "/b/films", { publishing, account: member });
    const share = await openShare();
    await userEvent.click(share.getByRole("button", { name: "Publish and get a link" }));
    // Nothing is out yet: the section and the name are agreed to there.
    expect(publishing.publish).not.toHaveBeenCalled();
    await userEvent.click(within(publishWindow()).getByRole("button", { name: "Publish" }));
    const box = await screen.findByRole("dialog", { name: "Share your ranking" });
    expect(screen.getAllByRole("dialog")).toEqual([box]);
    expect(within(box).getByRole("textbox")).toHaveValue(`${window.location.origin}/l/L1`);
    expect(within(box).queryByRole("button", { name: "Publish and get a link" })).toBeNull();
    expect(drawnFrom()).toMatchObject({
      address: `${window.location.origin}/l/L1`,
      list: { authorName: "Danylo" },
      unpublished: false,
    });
  });

  it("forgets the link was asked for when the list is published from its own button after all", async () => {
    const repository = boardsRepository(memoryStore());
    repository.save({ ...filmBoard(), category: "film_tv" });
    const publishing: PublishingDeps = {
      ...noPublishing,
      publish: vi.fn(() => Promise.resolve({ id: "L1" })),
    };
    open(repository, "/b/films", { publishing, account: member });
    const share = await openShare();
    await userEvent.click(share.getByRole("button", { name: "Publish and get a link" }));
    await userEvent.keyboard("{Escape}");
    await userEvent.click(headerPublish()!);
    await userEvent.click(within(publishWindow()).getByRole("button", { name: "Publish" }));
    await waitFor(() => expect(said()).toHaveTextContent(/^Your list is live/));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("publishes from the header and says so, then shares the published address; the Cover window has nothing of it", async () => {
    const repository = boardsRepository(memoryStore());
    repository.save({ ...filmBoard(), category: "film_tv" });
    const publishing: PublishingDeps = {
      ...noPublishing,
      publish: vi.fn(() => Promise.resolve({ id: "L1" })),
    };
    open(repository, "/b/films", { publishing, account: member });
    // The Cover window is the cover's alone (artboard 41): publishing has its own window.
    const cover = await openCover();
    expect(cover.queryByText("Publication")).toBeNull();
    expect(cover.queryByRole("button", { name: "Publish" })).toBeNull();
    await userEvent.click(cover.getByRole("button", { name: "Done" }));
    await userEvent.click(headerPublish()!);
    await userEvent.click(within(publishWindow()).getByRole("button", { name: "Publish" }));
    await waitFor(() => expect(said()).toHaveTextContent(/^Your list is live/));
    expect(within(said()!).getByRole("button", { name: "View" })).toBeInTheDocument();
    // Out, the window closed by itself.
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(publishing.publish).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Films", category: "film_tv" }),
      expect.objectContaining({ uid: "me" }),
    );
    // No name-hiding is asked for any more (Danylo, 16.11.2026).
    expect(vi.mocked(publishing.publish).mock.calls[0]?.[0]).not.toHaveProperty("anonymous");
    expect(repository.get("films")).toMatchObject({ publishedId: "L1", authorName: "Danylo" });

    // Publishing settings opens the window on the list as it is now.
    await openSettings();
    const out = within(publishWindow("Films"));
    expect(out.getByRole("link", { name: "Open in Community" })).toHaveAttribute("href", "/l/L1");
    await userEvent.click(out.getByRole("button", { name: "Done" }));

    const share = await openShare();
    expect(drawnFrom().address).toBe(`${window.location.origin}/l/L1`);
    expect(share.getByText("Opens the list for others to rank")).toBeVisible();
  });

  it("says a publish held for a moderator waits, keeps it after a reload, and shares the site's address, not the dead link", async () => {
    const store = memoryStore();
    const repository = boardsRepository(store);
    repository.save({ ...filmBoard(), category: "film_tv" });
    const publishing: PublishingDeps = {
      ...noPublishing,
      publish: vi.fn(() => Promise.resolve({ id: "L1", topicId: null, underReview: true })),
    };
    open(repository, "/b/films", { publishing, account: member });
    await userEvent.click(headerPublish()!);
    await userEvent.click(within(publishWindow()).getByRole("button", { name: "Publish" }));
    expect(
      await screen.findByText("Saved. It waits for a moderator before others can see it."),
    ).toBeVisible();
    // Nobody can open it yet: nothing to view.
    expect(within(said()!).queryByRole("button", { name: "View" })).toBeNull();
    // Read back as the browser keeps it: the hold is still known.
    expect(boardsRepository(store).get("films")).toMatchObject({
      publishedId: "L1",
      heldForReview: true,
    });
    // The window says it waits, with no link to a list nobody can open.
    await userEvent.click(headerPublish()!);
    const out = within(publishWindow("Films"));
    expect(out.getByText("It waits for a moderator before others can see it.")).toBeVisible();
    expect(out.queryByRole("link", { name: "Open in Community" })).toBeNull();
    await userEvent.click(out.getByRole("button", { name: "Done" }));

    const share = await openShare();
    expect(drawnFrom().address).toBe(window.location.origin);
    expect(share.queryByRole("button", { name: /link/i })).toBeNull();
  });
});

describe("BoardPage: Publish beside Play", () => {
  it("is Publish, tonal, while cards wait in the pool", () => {
    const repository = boardsRepository(memoryStore());
    repository.save({ ...filmBoard(), category: "film_tv" });
    open(repository, "/b/films", { account: member });
    expect(headerPublish()).toHaveAccessibleName("Publish");
    expect(headerPublish()).toHaveClass("btn--tonal");
    expect(headerPublish()).not.toHaveClass("btn--filled");
  });

  it("is the board's main step, filled, once the pool is empty", () => {
    const repository = boardsRepository(memoryStore());
    const board = filmBoard();
    repository.save({
      ...arrangeItems(board, [liveItems(board).map((item) => item.uid), [], [], [], []], 100),
      category: "film_tv",
    });
    open(repository, "/b/films", { account: member });
    expect(headerPublish()).toHaveAccessibleName("Publish");
    expect(headerPublish()).toHaveClass("btn--filled", "publish-button--main");
    expect(headerPublish()).not.toHaveClass("btn--tonal");
  });

  it("signs a guest in at Publish, and the publish goes on once they are", async () => {
    const repository = boardsRepository(memoryStore());
    repository.save({ ...filmBoard(), category: "film_tv" });
    const publishing: PublishingDeps = {
      ...noPublishing,
      publish: vi.fn(() => Promise.resolve({ id: "L1", topicId: null })),
    };
    const signIn = vi.fn<Session["signIn"]>();
    function Signing({ page }: { page: ReactElement }) {
      const [account, setAccount] = useState<Session["account"]>({ kind: "guest", uid: "g1" });
      signIn.mockImplementation(async () => {
        setAccount(member);
        return { kind: "signedIn", switched: false };
      });
      return (
        <SessionContext.Provider
          value={{ account, signIn, signOut: () => Promise.resolve(), refresh: () => undefined }}
        >
          {page}
        </SessionContext.Provider>
      );
    }
    open(repository, "/b/films", { publishing, session: (page) => <Signing page={page} /> });
    // A guest's header press opens the window; nobody is asked to sign in yet.
    await userEvent.click(headerPublish()!);
    const publish = within(publishWindow()).getByRole("button", { name: "Sign in and publish" });
    expect(signIn).not.toHaveBeenCalled();
    await userEvent.click(publish);
    await waitFor(() => expect(signIn).toHaveBeenCalledOnce());
    // Signed in, nothing more to press: the window opens on Publish again and it goes out.
    await waitFor(() => expect(publishing.publish).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(said()).toHaveTextContent(/^Your list is live/));
    expect(repository.get("films")).toMatchObject({ publishedId: "L1" });
    expect(window.sessionStorage.getItem("tyl:publishAfterSignIn")).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("forgets a guest's Publish when the sign-in is given up", async () => {
    const repository = boardsRepository(memoryStore());
    repository.save({ ...filmBoard(), category: "film_tv" });
    const signIn = vi.fn<Session["signIn"]>(async () => ({ kind: "cancelled" }));
    open(repository, "/b/films", { account: { kind: "guest", uid: "g1" }, signIn });
    await userEvent.click(headerPublish()!);
    await userEvent.click(
      within(publishWindow()).getByRole("button", { name: "Sign in and publish" }),
    );
    await waitFor(() => expect(signIn).toHaveBeenCalledOnce());
    await waitFor(() => expect(window.sessionStorage.getItem("tyl:publishAfterSignIn")).toBeNull());
    // The window stays, for another try.
    expect(publishWindow()).toBeInTheDocument();
  });

  it("publishes from the board's window, says so, and View opens what others see", async () => {
    const repository = boardsRepository(memoryStore());
    repository.save({ ...filmBoard(), category: "film_tv" });
    let answer: (published: { id: string; topicId: null }) => void = () => undefined;
    const publishing: PublishingDeps = {
      ...noPublishing,
      publish: vi.fn(
        () => new Promise<{ id: string; topicId: null }>((resolve) => (answer = resolve)),
      ),
    };
    const router = open(repository, "/b/films", { publishing, account: member });
    await userEvent.click(headerPublish()!);
    const box = within(publishWindow());
    expect(box.getByText("3 cards · by Danylo")).toBeInTheDocument();
    expect(
      within(box.getByRole("radiogroup", { name: "Section" })).getByRole("radio", {
        name: "Film & TV",
      }),
    ).toHaveAttribute("aria-checked", "true");
    await userEvent.click(box.getByRole("button", { name: "Publish" }));
    // On its way in the background: the window closes at once and the header
    // says so, not to be pressed again (publish-update-speed BRIEF, 7).
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(headerPublish()).toHaveTextContent("Publishing…");
    expect(headerPublish()).toHaveAttribute("aria-disabled", "true");
    await act(async () => answer({ id: "L1", topicId: null }));
    expect(publishing.publish).toHaveBeenCalledTimes(1);
    expect(repository.get("films")).toMatchObject({ publishedId: "L1" });
    expect(said()).toHaveTextContent(/^Your list is live/);
    expect(screen.queryByRole("dialog")).toBeNull();
    // Out and up to date: Share, filled, where Published stood.
    expect(headerPublish()).toBeNull();
    expect(shareButton()).toHaveClass("btn--filled");
    await userEvent.click(within(said()!).getByRole("button", { name: "View" }));
    expect(router.state.location.pathname).toBe("/l/L1");
  });

  // New lists wait for staff before the feed (Danylo, 26.11.2026): the author
  // is told so as the list goes out, and the window says it while it waits.
  it("tells the author a new list reaches the feed after a check, its link working at once", async () => {
    const repository = boardsRepository(memoryStore());
    repository.save({ ...filmBoard(), category: "film_tv" });
    const publishing: PublishingDeps = {
      ...noPublishing,
      publish: vi.fn(() => Promise.resolve({ id: "L1", topicId: null, awaitingApproval: true })),
    };
    open(repository, "/b/films", { publishing, account: member });
    await userEvent.click(headerPublish()!);
    await userEvent.click(within(publishWindow()).getByRole("button", { name: "Publish" }));
    await waitFor(() =>
      expect(said()).toHaveTextContent(
        /^Your list is live\. It will appear in the feed after a check\. Anyone with the link can see it now\./,
      ),
    );
    expect(repository.get("films")).toMatchObject({ publishedId: "L1", awaitingApproval: true });
    expect(within(said()!).getByRole("button", { name: "View" })).toBeInTheDocument();
    await openSettings();
    expect(
      within(publishWindow("Films")).getByText(
        "It will appear in the feed after a check. Anyone with the link can see it now.",
      ),
    ).toBeInTheDocument();
  });

  it("says an Update of a list still waiting for approval will reach the feed after a check", async () => {
    const repository = boardsRepository(memoryStore());
    repository.save({
      ...filmBoard(),
      category: "film_tv",
      publishedId: "L1",
      publishedEditedAt: 50,
      authorName: "Danylo",
      awaitingApproval: true,
    });
    const publishing: PublishingDeps = {
      ...noPublishing,
      republish: vi.fn(() => Promise.resolve({ id: "L1", awaitingApproval: true })),
    };
    open(repository, "/b/films", { publishing, account: member });
    await userEvent.click(headerPublish()!);
    await waitFor(() =>
      expect(said()).toHaveTextContent(/^Updated. It will appear in the feed after a check./),
    );
    expect(repository.get("films")).toMatchObject({ awaitingApproval: true });
  });

  // An Update held for staff (Danylo, 29.11.2026): its author is told as it
  // goes, under the list's name and in the window, until staff decide.
  it("tells the author an Update waits for a moderator while others see the list as it was", async () => {
    const repository = boardsRepository(memoryStore());
    repository.save({
      ...filmBoard(),
      category: "film_tv",
      publishedId: "L1",
      publishedEditedAt: 50,
      authorName: "Danylo",
    });
    const publishing: PublishingDeps = {
      ...noPublishing,
      republish: vi.fn(() => Promise.resolve({ id: "L1", updateUnderReview: true })),
    };
    open(repository, "/b/films", { publishing, account: member });
    await userEvent.click(headerPublish()!);
    const words =
      "Your update is waiting for a moderator. Until then, others see the list as it was.";
    // The button says it went, as any Update; the line under the name says it waits (Designer, 14.12).
    await waitFor(() => expect(headerPublish()).toHaveTextContent("Updated"));
    expect(said()).toBeNull();
    expect(repository.get("films")).toMatchObject({ updateUnderReview: true });
    const head = document.querySelector<HTMLElement>(".list-head")!;
    expect(within(head).getByText(words)).toBeInTheDocument();
    await openSettings();
    expect(within(publishWindow("Films")).getByText(words)).toBeInTheDocument();
  });

  it("tells the author why a moderator refused the last Update, until the next one", async () => {
    const repository = boardsRepository(memoryStore());
    repository.save({
      ...filmBoard(),
      category: "film_tv",
      publishedId: "L1",
      publishedEditedAt: 50,
      authorName: "Danylo",
      updateRefused: { reason: "Nudity on card 3", at: 60 },
    });
    const publishing: PublishingDeps = {
      ...noPublishing,
      republish: vi.fn(() => Promise.resolve({ id: "L1" })),
    };
    open(repository, "/b/films", { publishing, account: member });
    const words = "A moderator didn’t approve your update: Nudity on card 3";
    const head = document.querySelector<HTMLElement>(".list-head")!;
    expect(await within(head).findByText(words)).toBeInTheDocument();
    await userEvent.click(headerPublish()!);
    await waitFor(() => expect(repository.get("films")?.updateRefused).toBeUndefined());
    expect(within(head).queryByText(words)).toBeNull();
  });

  it("says in the window that a section is wanted, with the cursor in its search, when the board cannot go out yet", async () => {
    const repository = boardsRepository(memoryStore());
    repository.save(filmBoard());
    const publishing: PublishingDeps = { ...noPublishing, publish: vi.fn() };
    open(repository, "/b/films", { publishing, account: member });
    await userEvent.click(headerPublish()!);
    const box = within(publishWindow());
    // Never greyed out: a press says what is missing.
    const publish = box.getByRole("button", { name: "Publish" });
    expect(publish).toBeEnabled();
    await userEvent.click(publish);
    const why = box.getByRole("alert");
    expect(why).toHaveTextContent("Pick a section first.");
    const find = box.getByRole("searchbox", { name: "Find a section" });
    expect(find).toHaveFocus();
    expect(find.getAttribute("aria-describedby")).toBe(why.id);
    expect(publishing.publish).not.toHaveBeenCalled();

    // A section chosen, the note goes.
    await userEvent.click(box.getByRole("radio", { name: "Film & TV" }));
    expect(box.queryByText("Pick a section first.")).toBeNull();
  });

  // Publish goes on in the background (publish-update-speed BRIEF, 7): the
  // window closes at once, the header says Publishing…, and a refusal opens
  // the window again on what was said.
  it("closes the window at once on Publish, and opens it again on a refusal, with what it said", async () => {
    const repository = boardsRepository(memoryStore());
    repository.save({ ...filmBoard(), category: "film_tv" });
    let refuse: (reason: unknown) => void = () => undefined;
    const publishing: PublishingDeps = {
      ...noPublishing,
      publish: vi.fn(
        () =>
          new Promise<never>((_, no) => {
            refuse = no;
          }),
      ),
    };
    open(repository, "/b/films", { publishing, account: member });
    await userEvent.click(headerPublish()!);
    await userEvent.click(within(publishWindow()).getByRole("button", { name: "Publish" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(headerPublish()).toHaveTextContent("Publishing…");
    expect(headerPublish()).toHaveAttribute("aria-disabled", "true");
    await act(async () => refuse(new ApiFailure({ kind: "unknown", status: 400 })));
    expect(await within(publishWindow()).findByRole("alert")).toBeInTheDocument();
    expect(repository.get("films")?.publishedId).toBeNull();
    expect(within(publishWindow()).getByRole("button", { name: "Publish" })).toBeEnabled();
    expect(headerPublish()).toBeEnabled();
    expect(headerPublish()).toHaveAccessibleName("Publish");
  });

  it("offers nothing on a board with no cards", () => {
    const repository = boardsRepository(memoryStore());
    repository.save({ ...newBoard("empty", "Empty", 100, uids()), category: "film_tv" });
    open(repository, "/b/empty", { account: member });
    expect(screen.getByRole("button", { name: /^Play/ })).toBeInTheDocument();
    expect(headerPublish()).toBeNull();
  });

  it("counts the cards the published list shows otherwise, under the title", async () => {
    const repository = boardsRepository(memoryStore());
    const board = { ...filmBoard(), category: "film_tv", publishedId: "L1", publishedEditedAt: 50 };
    repository.save(board);
    // The list shows none of the board's cards and one it no longer has.
    const loadOriginal = vi.fn(() =>
      Promise.resolve({
        items: [{ title: "Gone", imageUrl: null, tierIndex: 0 }],
      } as unknown as PublishedList),
    );
    open(repository, "/b/films", {
      publishing: { ...noPublishing, loadOriginal },
      account: member,
    });
    const cards = liveItems(board).length;
    expect(await screen.findByText(`${cards + 1} changes not published`)).toBeInTheDocument();
    expect(loadOriginal).toHaveBeenCalledWith("L1");
  });

  // QA, 23.11: a board from the account is saved seconds after its list went
  // out, so the time guessed from the list read as behind with nothing to send.
  // Coordinator, 23.11: a time guessed before the guess was marked reads the same.
  it("puts Update away for a board whose list shows it as it is, its time guessed or not", async () => {
    for (const guessed of [true, false]) {
      const repository = boardsRepository(memoryStore());
      const board = {
        ...filmBoard(),
        category: "film_tv",
        publishedId: "L1",
        authorName: "Danylo",
        editedAt: 6500,
        publishedEditedAt: 1000,
        ...(guessed ? { publishedEditedAtGuessed: true as const } : {}),
      };
      repository.save(board);
      const request = publishRequestOf(board)!;
      const asItIs = {
        title: request.title,
        category: request.category,
        tiers: request.tiers,
        items: request.items.map(({ title, imageUrl, tierIndex }) => ({
          title,
          imageUrl,
          tierIndex,
        })),
      } as unknown as PublishedList;
      const loadOriginal = vi.fn(() => Promise.resolve(asItIs));
      open(repository, "/b/films", {
        publishing: { ...noPublishing, loadOriginal },
        account: member,
      });
      expect(headerPublish()).toHaveAccessibleName("Update");
      await waitFor(() => expect(headerPublish()).toBeNull());
      expect(screen.queryByText(/not published/)).toBeNull();
      expect(repository.get("films")).toMatchObject({ editedAt: 6500, publishedEditedAt: 6500 });
      expect(repository.get("films")?.publishedEditedAtGuessed).toBeUndefined();
      cleanup();
    }
  });

  it("keeps Update when the list is behind for real, its time guessed or not", async () => {
    for (const guessed of [true, false]) {
      const repository = boardsRepository(memoryStore());
      const board = {
        ...filmBoard(),
        category: "film_tv",
        publishedId: "L1",
        editedAt: 6500,
        publishedEditedAt: 1000,
        ...(guessed ? { publishedEditedAtGuessed: true as const } : {}),
      };
      repository.save(board);
      const request = publishRequestOf(board)!;
      const list = {
        title: "Older name",
        category: request.category,
        tiers: request.tiers,
        items: request.items.map(({ title, imageUrl, tierIndex }) => ({
          title,
          imageUrl,
          tierIndex,
        })),
      } as unknown as PublishedList;
      const loadOriginal = vi.fn(() => Promise.resolve(list));
      open(repository, "/b/films", {
        publishing: { ...noPublishing, loadOriginal },
        account: member,
      });
      await waitFor(() => expect(loadOriginal).toHaveBeenCalled());
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(headerPublish()).toHaveAccessibleName("Update");
      expect(repository.get("films")?.publishedEditedAt).toBe(1000);
      cleanup();
    }
  });

  it("says Update when the published list is behind the board, and sends it from the header at once", async () => {
    const repository = boardsRepository(memoryStore());
    repository.save({
      ...filmBoard(),
      category: "film_tv",
      publishedId: "L1",
      publishedEditedAt: 50,
      authorName: "Danylo",
    });
    const publishing: PublishingDeps = {
      ...noPublishing,
      republish: vi.fn(() => Promise.resolve({ id: "L1", topicId: null })),
    };
    open(repository, "/b/films", { publishing, account: member });
    expect(headerPublish()).toHaveAccessibleName("Update");
    // Said in words under the title too, not by the dot alone (23.11).
    expect(screen.getByText("Changes not published yet")).toBeInTheDocument();
    await userEvent.click(headerPublish()!);
    // No window in between.
    expect(screen.queryByRole("dialog")).toBeNull();
    await waitFor(() => expect(publishing.republish).toHaveBeenCalledTimes(1));
    expect(publishing.republish).toHaveBeenCalledWith(
      "L1",
      expect.objectContaining({ title: "Films" }),
      expect.objectContaining({ uid: "me" }),
    );
    // Updated, then Up to date, on the button alone (Designer, 14.12), then Share's place.
    // "Updated" stays 2 s; a loaded full run can pass it before looking, so either word
    // counts here (the e2e sees "Updated" on its own).
    await waitFor(() => expect(headerPublish()).toHaveTextContent(/Updated|Up to date/));
    expect(said()).toBeNull();
    expect(shareButton()).toHaveClass("btn--filled");
    await waitFor(() => expect(headerPublish()).toHaveTextContent("Up to date"), {
      timeout: 3000,
    });
    await waitFor(() => expect(headerPublish()).toBeNull(), { timeout: 3000 });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  // Refused for good: Update again with its dot, and one line with Try again;
  // no window (publish-update-speed BRIEF, 4).
  it("says a refused Update in one line with Try again, and Update is there again", async () => {
    const repository = boardsRepository(memoryStore());
    repository.save({
      ...filmBoard(),
      category: "film_tv",
      publishedId: "L1",
      publishedEditedAt: 50,
      authorName: "Danylo",
    });
    const republish = vi
      .fn<PublishingDeps["republish"]>()
      .mockRejectedValueOnce(new ApiFailure({ kind: "unknown", status: 400 }))
      .mockResolvedValueOnce({ id: "L1" });
    open(repository, "/b/films", {
      publishing: { ...noPublishing, republish },
      account: member,
    });
    await userEvent.click(headerPublish()!);
    expect(
      await screen.findByText("Couldn’t update. Your changes are safe here."),
    ).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(headerPublish()).toHaveAccessibleName("Update");
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(headerPublish()).toHaveTextContent("Updated"));
    expect(republish).toHaveBeenCalledTimes(2);
  });

  // An older server's refusal (before 14.12.2026): the Publish window says what
  // it said, and the board goes over that version only from that window's
  // Update (QA З1, audit WB08). Closed, the window chose nothing: the button's
  // dot says so, and the next press asks again (Danylo 14.12, finding 5).
  it("says an older server's list updated somewhere else as the Publish window does, and goes over it only from the window", async () => {
    const repository = boardsRepository(memoryStore());
    repository.save({
      ...filmBoard(),
      category: "film_tv",
      publishedId: "L1",
      publishedEditedAt: 50,
      authorName: "Danylo",
      publishedRevision: 1,
    });
    const republish = vi
      .fn<PublishingDeps["republish"]>()
      .mockRejectedValueOnce(new ApiFailure({ kind: "sourceChanged", revision: 2 }))
      .mockRejectedValueOnce(new ApiFailure({ kind: "sourceChanged", revision: 2 }))
      .mockResolvedValueOnce({ id: "L1", revision: 3 });
    open(repository, "/b/films", {
      publishing: { ...noPublishing, republish },
      account: member,
    });
    const elsewhere =
      "This list may have been updated somewhere else since this browser last sent it.";
    await userEvent.click(headerPublish()!);
    const window = await screen.findByRole("dialog");
    expect(within(window).getByRole("alert")).toHaveTextContent(elsewhere);
    expect(screen.queryByText("Couldn’t update. Your changes are safe here.")).toBeNull();
    expect(republish).toHaveBeenCalledTimes(1);

    await userEvent.click(within(window).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(headerPublish()).toHaveAttribute("title", "This list was changed somewhere else");
    expect(headerPublish()!.querySelector(".publish-button__dot--elsewhere")).not.toBeNull();
    await userEvent.click(headerPublish()!);
    const again = await screen.findByRole("dialog");
    expect(within(again).getByRole("alert")).toHaveTextContent(elsewhere);
    expect(republish).toHaveBeenCalledTimes(2);
    expect(republish.mock.calls[1]?.[1]).toMatchObject({ baseRevision: 1 });

    await userEvent.click(within(again).getByRole("button", { name: "Update" }));
    await waitFor(() => expect(republish).toHaveBeenCalledTimes(3));
    expect(republish.mock.calls[2]?.[1]).toMatchObject({ baseRevision: 2 });
    await waitFor(() => expect(headerPublish()).toHaveTextContent("Updated"));
    expect(headerPublish()).not.toHaveAttribute("title");
  });

  // Danylo 14.12: nothing to send is said on the button, and nothing is written.
  it("says Up to date when the server finds the list the same, and keeps its version with the board", async () => {
    const repository = boardsRepository(memoryStore());
    repository.save({
      ...filmBoard(),
      category: "film_tv",
      publishedId: "L1",
      publishedEditedAt: 50,
      authorName: "Danylo",
    });
    const republish = vi.fn<PublishingDeps["republish"]>(async () => ({
      id: "L1",
      revision: 4,
      outcome: "unchanged" as const,
    }));
    open(repository, "/b/films", {
      publishing: { ...noPublishing, republish },
      account: member,
    });
    await userEvent.click(headerPublish()!);
    await waitFor(() => expect(headerPublish()).toHaveTextContent("Up to date"));
    expect(republish.mock.calls[0]?.[1]).toMatchObject({ baseRevision: null });
    expect(said()).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
    const kept = repository.get("films")!;
    expect(kept.publishedEditedAt).toBe(kept.editedAt);
    expect(kept.publishedRevision).toBe(4);
  });

  describe("the comparison (CONTRACT, An Update's outcome)", () => {
    const outBoard = (more: Partial<Board> = {}): Board => ({
      ...filmBoard(),
      category: "film_tv",
      publishedId: "L1",
      publishedEditedAt: 50,
      authorName: "Danylo",
      publishedRevision: 3,
      ...more,
    });
    /** The list as another device left it: renamed, Climax gone, Ex Machina down to A, Solaris new. */
    const theirs = (board: Board, revision: number, more: Partial<PublishedList> = {}) => {
      const request = publishRequestOf(board)!;
      return {
        id: "L1",
        title: "Films, theirs",
        category: request.category,
        coverImageUrl: null,
        tiers: request.tiers,
        items: [
          ...request.items
            .filter((item) => item.title !== "Climax")
            .map((item) => ({
              title: item.title,
              imageUrl: item.imageUrl,
              tierIndex: item.title === "Ex Machina" ? 1 : item.tierIndex,
            })),
          { title: "Solaris", imageUrl: null, tierIndex: 2 },
        ],
        revision,
        ...more,
      } as unknown as PublishedList;
    };
    const refused = (outcome: "conflict" | "baseUnknown", list: PublishedList) =>
      new ApiFailure({ kind: "sourceChanged", revision: list.revision, outcome, published: list });
    const compare = () => screen.queryByRole("dialog");

    it("shows Published beside Yours, and Keep editing closes it with nothing sent, the dot saying why", async () => {
      const board = outBoard();
      const repository = boardsRepository(memoryStore());
      repository.save(board);
      const republish = vi.fn<PublishingDeps["republish"]>(() =>
        Promise.reject(refused("conflict", theirs(board, 5))),
      );
      open(repository, "/b/films", { publishing: { ...noPublishing, republish }, account: member });
      await userEvent.click(headerPublish()!);
      const window = await screen.findByRole("dialog", {
        name: "This list was changed somewhere else",
      });
      expect(window).toHaveAccessibleDescription(
        "Compare the published list with yours. Your changes are safe.",
      );
      // Counted from Yours: Climax added back, Solaris removed, Ex Machina moved.
      expect(within(window).getByText("1 added")).toBeInTheDocument();
      expect(within(window).getByText("1 removed")).toBeInTheDocument();
      expect(within(window).getByText("1 moved")).toBeInTheDocument();
      expect(within(window).getByText("Title changed")).toBeInTheDocument();
      expect(within(window).getByRole("region", { name: "Published" })).toBeInTheDocument();
      const yours = within(window).getByRole("region", { name: "Yours" });
      expect(within(yours).getByText("Climax").closest("li")).toHaveTextContent("added");
      expect(within(yours).getByText("Ex Machina").closest("li")).toHaveTextContent("moved from A");
      expect(
        within(within(window).getByRole("region", { name: "Published" }))
          .getByText("Solaris")
          .closest("li"),
      ).toHaveTextContent("removed");
      expect(
        within(window).getByText("Everyone will see your list instead. This can’t be undone."),
      ).toBeInTheDocument();
      // Nothing of the board changed.
      expect(repository.get("films")!.items).toEqual(board.items);
      expect(repository.get("films")!.publishedRevision).toBe(3);

      await userEvent.click(within(window).getByRole("button", { name: "Keep editing" }));
      expect(compare()).toBeNull();
      expect(republish).toHaveBeenCalledTimes(1);
      expect(headerPublish()).toHaveAttribute("title", "This list was changed somewhere else");
      expect(headerPublish()!.querySelector(".publish-button__dot--elsewhere")).not.toBeNull();

      // Opened again, the board does not pop it up; the dot stays.
      cleanup();
      open(repository, "/b/films", { publishing: { ...noPublishing, republish }, account: member });
      expect(compare()).toBeNull();
      expect(headerPublish()).toHaveAttribute("title", "This list was changed somewhere else");

      // The next Update asks again, on the version the board stands on: the window again.
      await userEvent.click(headerPublish()!);
      expect(await screen.findByRole("dialog")).toBeInTheDocument();
      expect(republish).toHaveBeenCalledTimes(2);
      expect(republish.mock.calls[1]?.[1]).toMatchObject({ baseRevision: 3 });
    });

    // Designer's BRIEF 2 after QA 14.12 (H7): rows of "no differences" pushed the difference down.
    it("shows only the tiers that differ, never an empty one, every tier with cards in the whole list, and each tier level in both columns", async () => {
      const base = filmBoard();
      const [ex, witch] = liveItems(base).map((item) => item.uid);
      const board = outBoard({
        items: arrangeItems(base, [[ex!], [witch!], [], [], []], 100).items,
      });
      // The list without Climax: the cards left differ, S and A do not, B to D are empty.
      const request = publishRequestOf(board)!;
      const list = {
        id: "L1",
        title: request.title,
        category: request.category,
        coverImageUrl: null,
        tiers: request.tiers,
        items: request.items
          .filter((item) => item.title !== "Climax")
          .map((item) => ({
            title: item.title,
            imageUrl: item.imageUrl,
            tierIndex: item.tierIndex,
          })),
        revision: 5,
      } as unknown as PublishedList;
      const repository = boardsRepository(memoryStore());
      repository.save(board);
      const republish = vi.fn<PublishingDeps["republish"]>(() =>
        Promise.reject(refused("conflict", list)),
      );
      open(repository, "/b/films", { publishing: { ...noPublishing, republish }, account: member });
      await userEvent.click(headerPublish()!);
      const window = await screen.findByRole("dialog");
      const tiersIn = (name: string) =>
        [
          ...within(window)
            .getByRole("region", { name })
            .querySelectorAll(".compare__row .compare__tier"),
        ].map((label) => label.textContent);
      expect(within(window).queryByText(/no differences/)).toBeNull();
      expect(tiersIn("Yours")).toEqual(["Cards left"]);
      // Side by side a tier stands in both columns (Designer's BRIEF 2, 14.12 after QA Web #383):
      // nothing left over in the published list, so its name and an empty row there.
      expect(tiersIn("Published")).toEqual(["Cards left"]);
      const emptyIn = (name: string) =>
        within(window).getByRole("region", { name }).querySelectorAll(".compare__row--empty");
      expect(emptyIn("Published")).toHaveLength(1);
      expect(emptyIn("Published")[0]).toHaveTextContent("0 cards");
      expect(emptyIn("Yours")).toHaveLength(0);
      // Filter chips, as on Android (Designer, 14.12): Differences on by default, filled
      // with a check; Whole list outlined; pressing it moves the fill and the check.
      const differences = within(window).getByRole("button", { name: "Differences" });
      const wholeList = within(window).getByRole("button", { name: "Whole list" });
      expect(differences.parentElement).toHaveAttribute("role", "group");
      expect(differences).toHaveAttribute("aria-pressed", "true");
      expect(differences).toHaveClass("chip", "chip--selected");
      expect(differences.querySelector(".chip__icon")).toHaveTextContent("check");
      expect(wholeList).toHaveAttribute("aria-pressed", "false");
      expect(wholeList).not.toHaveClass("chip--selected");
      expect(wholeList.querySelector(".chip__icon")).toBeNull();
      await userEvent.click(wholeList);
      expect(wholeList).toHaveAttribute("aria-pressed", "true");
      expect(wholeList).toHaveClass("chip--selected");
      expect(wholeList.querySelector(".chip__icon")).toHaveTextContent("check");
      expect(differences).toHaveAttribute("aria-pressed", "false");
      expect(differences.querySelector(".chip__icon")).toBeNull();
      expect(tiersIn("Yours")).toEqual(["S", "A", "Cards left"]);
      expect(tiersIn("Published")).toEqual(["S", "A", "Cards left"]);
      expect(emptyIn("Published")).toHaveLength(1);
      // Each column takes the same rows: its title, its name, and one row per tier.
      const spans = ["Published", "Yours"].map(
        (name) => (within(window).getByRole("region", { name }) as HTMLElement).style.gridRow,
      );
      expect(spans).toEqual(["span 5", "span 5"]);
    });

    // QA 14.12, H6: after a reload the dot was an ordinary one, its words gone.
    it("keeps the dot and its words across a reload, lets nothing through for it, and drops it at the next answer", async () => {
      const board = outBoard();
      const repository = boardsRepository(memoryStore());
      repository.save(board);
      const republish = vi
        .fn<PublishingDeps["republish"]>()
        .mockRejectedValueOnce(refused("baseUnknown", theirs(board, 5)))
        .mockResolvedValueOnce({ id: "L1", revision: 5, outcome: "unchanged" });
      open(repository, "/b/films", { publishing: { ...noPublishing, republish }, account: member });
      await userEvent.click(headerPublish()!);
      const window = await screen.findByRole("dialog", { name: "Compare before you update" });
      await userEvent.click(within(window).getByRole("button", { name: "Keep editing" }));

      // A reload: this tab's runs are gone, the browser's storage is not.
      cleanup();
      resetRunsForTests();
      open(repository, "/b/films", { publishing: { ...noPublishing, republish }, account: member });
      expect(compare()).toBeNull();
      expect(headerPublish()).toHaveAttribute("title", "Compare before you update");
      expect(headerPublish()!.querySelector(".publish-button__dot--elsewhere")).not.toBeNull();

      // The board's version moved on elsewhere: what was said is about an older one.
      cleanup();
      resetRunsForTests();
      repository.save({ ...repository.get("films")!, publishedRevision: 4 });
      open(repository, "/b/films", { publishing: { ...noPublishing, republish }, account: member });
      expect(headerPublish()).not.toHaveAttribute("title");
      expect(headerPublish()!.querySelector(".publish-button__dot--elsewhere")).toBeNull();
      repository.save({ ...repository.get("films")!, publishedRevision: 3 });
      await waitFor(() =>
        expect(headerPublish()).toHaveAttribute("title", "Compare before you update"),
      );

      // The next Update asks the server on the version the board stands on, not over anything.
      await userEvent.click(headerPublish()!);
      await waitFor(() => expect(republish).toHaveBeenCalledTimes(2));
      expect(republish.mock.calls[1]?.[1]).toMatchObject({ baseRevision: 3 });
      await waitFor(() => expect(repository.get("films")!.publishedRevision).toBe(5));
      expect(globalThis.localStorage.getItem("tyl:changedElsewhere")).toBeNull();
    });

    it("replaces the published version with the same body over the version shown, a key of its own, and closes on Updated", async () => {
      const board = outBoard();
      const repository = boardsRepository(memoryStore());
      repository.save(board);
      const republish = vi
        .fn<PublishingDeps["republish"]>()
        .mockRejectedValueOnce(refused("conflict", theirs(board, 5)))
        .mockResolvedValueOnce({ id: "L1", revision: 6, outcome: "updated" });
      open(repository, "/b/films", { publishing: { ...noPublishing, republish }, account: member });
      await userEvent.click(headerPublish()!);
      const window = await screen.findByRole("dialog");
      await userEvent.click(
        within(window).getByRole("button", { name: "Replace published version" }),
      );
      await waitFor(() => expect(republish).toHaveBeenCalledTimes(2));
      const [first, second] = republish.mock.calls.map((call) => call[1]);
      const { baseRevision: _a, updateKey: firstKey, ...firstBody } = first!;
      const { baseRevision, updateKey: secondKey, ...secondBody } = second!;
      expect(baseRevision).toBe(5);
      expect(secondBody).toEqual(firstBody);
      expect(secondKey).toMatch(/^[A-Za-z0-9_-]{8,100}$/);
      expect(secondKey).not.toBe(firstKey);
      await waitFor(() => expect(compare()).toBeNull());
      await waitFor(() => expect(headerPublish()).toHaveTextContent("Updated"));
      expect(headerPublish()).not.toHaveAttribute("title");
      expect(said()).toBeNull();
      expect(repository.get("films")!.publishedRevision).toBe(6);
    });

    it("stays open with the newer list when Replace meets it changed again", async () => {
      const board = outBoard();
      const repository = boardsRepository(memoryStore());
      repository.save(board);
      const newer = theirs(board, 7, { title: "Films, theirs again" });
      const republish = vi
        .fn<PublishingDeps["republish"]>()
        .mockRejectedValueOnce(refused("conflict", theirs(board, 5)))
        .mockRejectedValueOnce(refused("conflict", newer))
        .mockResolvedValueOnce({ id: "L1", revision: 8, outcome: "updated" });
      open(repository, "/b/films", { publishing: { ...noPublishing, republish }, account: member });
      await userEvent.click(headerPublish()!);
      const window = await screen.findByRole("dialog");
      expect(
        within(window).queryByText("It changed again just now. Have another look."),
      ).toBeNull();
      await userEvent.click(
        within(window).getByRole("button", { name: "Replace published version" }),
      );
      expect(
        await within(screen.getByRole("dialog")).findByText(
          "It changed again just now. Have another look.",
        ),
      ).toBeInTheDocument();
      expect(
        within(screen.getByRole("dialog")).getByText("Films, theirs again"),
      ).toBeInTheDocument();
      // Nothing was written; the next Replace goes over the newer one.
      await userEvent.click(
        within(screen.getByRole("dialog")).getByRole("button", {
          name: "Replace published version",
        }),
      );
      await waitFor(() => expect(republish).toHaveBeenCalledTimes(3));
      expect(republish.mock.calls[2]?.[1]).toMatchObject({ baseRevision: 7 });
      await waitFor(() => expect(compare()).toBeNull());
    });

    it("asks to compare first when the board cannot say its version, and names a version under review so", async () => {
      const board = outBoard({ publishedRevision: undefined });
      const repository = boardsRepository(memoryStore());
      repository.save(board);
      const republish = vi.fn<PublishingDeps["republish"]>(() =>
        Promise.reject(refused("baseUnknown", theirs(board, 5, { updateUnderReview: true }))),
      );
      open(repository, "/b/films", { publishing: { ...noPublishing, republish }, account: member });
      await userEvent.click(headerPublish()!);
      const window = await screen.findByRole("dialog", { name: "Compare before you update" });
      expect(window).toHaveAccessibleDescription(
        "We can’t tell if the published list has changed. Compare it with yours first.",
      );
      expect(republish.mock.calls[0]?.[1]).toMatchObject({ baseRevision: null });
      expect(within(window).getByRole("region", { name: "Under review" })).toBeInTheDocument();
      await userEvent.click(within(window).getByRole("button", { name: "Keep editing" }));
      expect(headerPublish()).toHaveAttribute("title", "Compare before you update");
    });
  });

  describe("the quiet probe (CONTRACT, An Update's outcome)", () => {
    const unknownBoard = (): Board => ({
      ...filmBoard(),
      category: "film_tv",
      publishedId: "L1",
      publishedEditedAt: 50,
      authorName: "Danylo",
    });

    it("asks once on open what a board with no version says, and keeps the version of a list that says the same", async () => {
      const repository = boardsRepository(memoryStore());
      repository.save(unknownBoard());
      const probe = vi.fn<PublishingDeps["republish"]>(async () => ({
        id: "L1",
        revision: 7,
        topicId: null,
        outcome: "unchanged" as const,
      }));
      open(repository, "/b/films", { publishing: { ...noPublishing, probe }, account: member });
      await waitFor(() => expect(repository.get("films")!.publishedRevision).toBe(7));
      expect(probe).toHaveBeenCalledTimes(1);
      expect(probe.mock.calls[0]?.[0]).toBe("L1");
      expect(probe.mock.calls[0]?.[1]).toMatchObject({ baseRevision: null, boardUid: "films" });
      expect(probe.mock.calls[0]?.[1].updateKey).toMatch(/^[A-Za-z0-9_-]{8,100}$/);
      // Sent as it is: Published, not Update; nothing said.
      await waitFor(() => expect(headerPublish()).toBeNull());
      expect(said()).toBeNull();
      expect(screen.queryByRole("dialog")).toBeNull();
    });

    it("keeps a list that says something else, or no answer, to itself, and asks once per visit", async () => {
      const board = unknownBoard();
      const repository = boardsRepository(memoryStore());
      repository.save(board);
      const probe = vi
        .fn<PublishingDeps["republish"]>()
        .mockRejectedValueOnce(
          new ApiFailure({
            kind: "sourceChanged",
            revision: 5,
            outcome: "baseUnknown",
            published: {},
          }),
        )
        .mockRejectedValue(new ApiFailure({ kind: "offline" }));
      open(repository, "/b/films", { publishing: { ...noPublishing, probe }, account: member });
      await waitFor(() => expect(probe).toHaveBeenCalledTimes(1));
      await act(() => Promise.resolve());
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(said()).toBeNull();
      expect(headerPublish()).toHaveAccessibleName("Update");
      expect(headerPublish()).not.toHaveAttribute("title");
      expect(repository.get("films")!.publishedRevision).toBeUndefined();
      cleanup();
      open(repository, "/b/films", { publishing: { ...noPublishing, probe }, account: member });
      await act(() => Promise.resolve());
      expect(probe).toHaveBeenCalledTimes(1);
    });

    // Review 14.12, 2: only "unchanged" says the board is what the list says.
    it("keeps nothing from an answer that is not unchanged", async () => {
      const repository = boardsRepository(memoryStore());
      repository.save(unknownBoard());
      const probe = vi.fn<PublishingDeps["republish"]>(async () => ({
        id: "L1",
        revision: 7,
        outcome: "updated" as const,
      }));
      open(repository, "/b/films", { publishing: { ...noPublishing, probe }, account: member });
      await waitFor(() => expect(probe).toHaveBeenCalledTimes(1));
      await act(() => Promise.resolve());
      expect(repository.get("films")!.publishedRevision).toBeUndefined();
      expect(headerPublish()).toHaveAccessibleName("Update");
      expect(said()).toBeNull();
    });

    it("stops asking on this visit once a server answers with no outcome, and keeps nothing", async () => {
      const repository = boardsRepository(memoryStore());
      repository.save(unknownBoard());
      repository.save({ ...unknownBoard(), uid: "other", title: "Other", publishedId: "L2" });
      // An older Proxy: it takes no base and says nothing of one.
      const probe = vi.fn<PublishingDeps["republish"]>(async () => ({ id: "L1", revision: 7 }));
      open(repository, "/b/films", { publishing: { ...noPublishing, probe }, account: member });
      await waitFor(() => expect(probe).toHaveBeenCalledTimes(1));
      await act(() => Promise.resolve());
      expect(repository.get("films")!.publishedRevision).toBeUndefined();
      expect(headerPublish()).toHaveAccessibleName("Update");
      cleanup();
      open(repository, "/b/other", { publishing: { ...noPublishing, probe }, account: member });
      await act(() => Promise.resolve());
      expect(probe).toHaveBeenCalledTimes(1);
    });

    // Review 14.12, 3: an Update pressed while it asked has the newer word.
    it("keeps nothing when an Update went out while it asked", async () => {
      const repository = boardsRepository(memoryStore());
      repository.save(unknownBoard());
      let answer: (value: Awaited<ReturnType<PublishingDeps["republish"]>>) => void = () => {};
      const probe = vi.fn<PublishingDeps["republish"]>(
        () =>
          new Promise((resolve) => {
            answer = resolve;
          }),
      );
      const republish = vi.fn<PublishingDeps["republish"]>(async () => {
        throw new ApiFailure({ kind: "unknown", status: 500 });
      });
      open(repository, "/b/films", {
        publishing: { ...noPublishing, probe, republish },
        account: member,
      });
      await waitFor(() => expect(probe).toHaveBeenCalledTimes(1));
      await userEvent.click(headerPublish()!);
      await waitFor(() => expect(republish).toHaveBeenCalledTimes(1));
      expect(republish.mock.calls[0]?.[1]).toHaveProperty("baseRevision", null);
      await act(async () => answer({ id: "L1", revision: 7, outcome: "unchanged" }));
      expect(repository.get("films")!.publishedRevision).toBeUndefined();
    });

    it("never asks for a board that knows its version, or is not out", async () => {
      const probe = vi.fn<PublishingDeps["republish"]>();
      const repository = boardsRepository(memoryStore());
      repository.save({ ...unknownBoard(), publishedRevision: 2 });
      open(repository, "/b/films", { publishing: { ...noPublishing, probe }, account: member });
      await act(() => Promise.resolve());
      cleanup();
      const own = boardsRepository(memoryStore());
      own.save({ ...filmBoard(), category: "film_tv" });
      open(own, "/b/films", { publishing: { ...noPublishing, probe }, account: member });
      await act(() => Promise.resolve());
      expect(probe).not.toHaveBeenCalled();
    });
  });

  // Without a connection it tries three times, then waits for one, saying so
  // on the button; the board stays open to edit meanwhile (BRIEF, 1 and 4).
  it("keeps the board open while an Update waits for a connection, and sends it once one is back", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const repository = boardsRepository(memoryStore());
    repository.save({
      ...filmBoard(),
      category: "film_tv",
      publishedId: "L1",
      publishedEditedAt: 50,
      authorName: "Danylo",
    });
    let online = false;
    const republish = vi.fn<PublishingDeps["republish"]>(() =>
      online ? Promise.resolve({ id: "L1" }) : Promise.reject(new ApiFailure({ kind: "offline" })),
    );
    open(repository, "/b/films", {
      publishing: { ...noPublishing, republish },
      account: member,
    });
    fireEvent.click(headerPublish()!);
    expect(headerPublish()).toHaveTextContent("Updating…");
    await act(() => vi.advanceTimersByTimeAsync(2_000 + 5_000 + 10_000 + 100));
    expect(republish).toHaveBeenCalledTimes(4);
    expect(headerPublish()).toHaveTextContent("Waiting for connection");
    // The board is the person's to change meanwhile.
    expect(screen.getByRole("button", { name: "Edit list name" })).toBeEnabled();
    online = true;
    await act(async () => {
      window.dispatchEvent(new Event("online"));
      await vi.advanceTimersByTimeAsync(10);
    });
    // Updated, or Up to date already on a slow machine whose fake clock runs on.
    await waitFor(() => expect(headerPublish()).toHaveTextContent(/Updated|Up to date/));
    expect(republish).toHaveBeenCalledTimes(5);
  });

  it("is Published once out and up to date, and opens the window with Open in Community", async () => {
    const repository = boardsRepository(memoryStore());
    repository.save({
      ...filmBoard(),
      category: "film_tv",
      publishedId: "L1",
      publishedEditedAt: filmBoard().editedAt,
      authorName: "Danylo",
    });
    const router = open(repository, "/b/films", { account: member });
    expect(headerPublish()).toBeNull();
    // Its status under the title, quietly: Public.
    expect(screen.getByText("Public")).toBeInTheDocument();
    await openSettings();
    const out = within(publishWindow("Films"));
    expect(out.getByText("Published")).toBeInTheDocument();
    expect(out.getByText("Up to date")).toBeInTheDocument();
    expect(out.getByText("Film & TV")).toBeInTheDocument();
    // Nothing to send: Done, not Update.
    expect(out.queryByRole("button", { name: "Update" })).toBeNull();
    expect(out.getByRole("button", { name: "Done" })).toBeInTheDocument();
    // A plain button, what it does said under it (Danylo's walk, 25.11).
    const down = out.getByRole("button", { name: "Take it down" });
    expect(down).toHaveClass("btn--outlined");
    expect(down).toHaveAccessibleDescription(
      "It leaves Community and its link stops working. You keep it in Your lists.",
    );
    // The Share menu's name for the same way there (Danylo's walk, 25.11).
    expect(out.queryByRole("link", { name: "See it in Community" })).toBeNull();
    const seeIt = out.getByRole("link", { name: "Open in Community" });
    expect(seeIt).toHaveAttribute("href", "/l/L1");
    await userEvent.click(seeIt);
    expect(router.state.location.pathname).toBe("/l/L1");
  });
});

describe("BoardPage: one's own list from its ⋮ menu", () => {
  it("leaves Publish, Update and Take it down to the Publish window and the trash to the boards page, and takes a list down there", async () => {
    const repository = boardsRepository(memoryStore());
    repository.save({ ...filmBoard(), category: "film_tv" });
    const publishing: PublishingDeps = {
      ...noPublishing,
      publish: vi.fn(() => Promise.resolve({ id: "L1", topicId: null })),
      unpublish: vi.fn(() => Promise.resolve()),
    };
    open(repository, "/b/films", { publishing, account: member });
    await userEvent.click(screen.getByLabelText("More about this list"));
    const menu = within(moreMenu());
    // Danylo, 16.11.2026: the header has Publish; Trash read as a riddle here.
    expect(menu.getAllByRole("button").map((item) => item.textContent)).toEqual([
      "Put all cards back in Cards left",
      "Cover",
      "Delete list",
    ]);
    expect(menu.queryByRole("button", { name: "Publish" })).toBeNull();
    expect(menu.queryByRole("button", { name: "Update" })).toBeNull();
    expect(menu.queryByRole("button", { name: "Take it down" })).toBeNull();
    expect(menu.queryByRole("button", { name: "List settings" })).toBeNull();
    expect(menu.queryByRole("link", { name: "Trash" })).toBeNull();
    await userEvent.keyboard("{Escape}");
    await userEvent.click(headerPublish()!);
    await userEvent.click(within(publishWindow()).getByRole("button", { name: "Publish" }));
    await waitFor(() => expect(said()).toHaveTextContent(/^Your list is live/));
    expect(repository.get("films")).toMatchObject({ publishedId: "L1" });

    await userEvent.click(screen.getByLabelText("More about this list"));
    expect(within(moreMenu()).queryByRole("button", { name: "Take it down" })).toBeNull();
    await userEvent.keyboard("{Escape}");

    // Taken down from the window's out view, asked first, with the cursor on the way back.
    await openSettings();
    const out = within(publishWindow("Films"));
    await userEvent.click(out.getByRole("button", { name: "Take it down" }));
    const ask = out.getByRole("group", { name: /Take .* down\?/ });
    expect(within(ask).getByRole("button", { name: "Cancel" })).toHaveFocus();
    await userEvent.click(within(ask).getByRole("button", { name: "Take it down" }));
    await waitFor(() => expect(repository.get("films")?.publishedId).toBeNull());
    expect(publishing.unpublish).toHaveBeenCalledWith("L1", expect.objectContaining({ uid: "me" }));
    await waitFor(() => expect(said()).toHaveTextContent("Unpublished. The link no longer works."));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(headerPublish()).toHaveAccessibleName("Publish");
  });

  // Take it down while an Update is on its way (publish-update-speed BRIEF, 6):
  // the Update's answer is not kept, and the takedown reaches the server after
  // the request already sent, never before it.
  it("takes a list down during an Update, after the request already sent, and says nothing of the Update", async () => {
    const repository = boardsRepository(memoryStore());
    repository.save({
      ...filmBoard(),
      category: "film_tv",
      publishedId: "L1",
      publishedEditedAt: 50,
      authorName: "Danylo",
    });
    let answer: (out: { id: string }) => void = () => undefined;
    const republish = vi.fn<PublishingDeps["republish"]>(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    const unpublish = vi.fn(() => Promise.resolve());
    open(repository, "/b/films", {
      publishing: { ...noPublishing, republish, unpublish },
      account: member,
    });
    await userEvent.click(headerPublish()!);
    expect(headerPublish()).toHaveTextContent("Updating…");
    await userEvent.click(screen.getByLabelText("More about this list"));
    await userEvent.click(within(moreMenu()).getByRole("button", { name: "Publishing settings" }));
    const out = within(publishWindow("Films"));
    await userEvent.click(out.getByRole("button", { name: "Take it down" }));
    await userEvent.click(
      within(out.getByRole("group", { name: /Take .* down\?/ })).getByRole("button", {
        name: "Take it down",
      }),
    );
    await act(async () => undefined);
    expect(unpublish).not.toHaveBeenCalled();
    await act(async () => answer({ id: "L1" }));
    await waitFor(() =>
      expect(unpublish).toHaveBeenCalledWith("L1", expect.objectContaining({ uid: "me" })),
    );
    await waitFor(() => expect(repository.get("films")?.publishedId).toBeNull());
    expect(republish).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("Updated in Community")).toBeNull();
    expect(headerPublish()).toHaveAccessibleName("Publish");
  });

  it("offers no Publish on a list saved from somebody else's, nor on a house list's menu", async () => {
    const repository = boardsRepository(memoryStore());
    repository.save({ ...filmBoard(), takenFrom: "theirs" });
    open(repository, "/b/films", { account: member });
    await userEvent.click(screen.getByLabelText("More about this list"));
    expect(menuItem("Cover")).toBeInTheDocument();
    expect(within(moreMenu()).queryByRole("button", { name: /Publish/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Publish" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Publish (a separate|as my)/ })).toBeNull();
    await userEvent.keyboard("{Escape}");
    // Its header offers that list's Rankings instead, in the window.
    expect(headerPublish()).toHaveAccessibleName("Show in Rankings");
    await userEvent.click(headerPublish()!);
    const box = within(screen.getByRole("dialog", { name: "Show in Rankings" }));
    expect(box.getByRole("button", { name: "Show in Rankings" })).toBeInTheDocument();
    expect(box.queryByRole("button", { name: "Publish" })).toBeNull();
  });
});

describe("BoardPage: Play", () => {
  // The screens come as a chunk of their own; fetched here, Play opens in the frame it is pressed.
  beforeAll(() => loadPlayScreens());

  it("plays the board's cards in duels onto the board, one step of its Undo that turns over", async () => {
    localStorage.clear();
    const repository = boardsRepository(memoryStore());
    repository.save(filmBoard());
    open(repository, "/b/films");
    await userEvent.click(screen.getByRole("button", { name: /^Play/ }));
    await userEvent.click(screen.getByRole("radio", { name: /King of the hill/ }));
    await userEvent.click(screen.getByRole("button", { name: /^Start/ }));

    // Two duels for three cards; the left card wins each, once the pair has landed.
    for (const duel of ["Duel 1 of 2", "Last duel"]) {
      await screen.findByText(duel, { selector: "[aria-live] *, [aria-live]" });
      const [left] = await screen.findAllByRole("button", { name: /^Pick / });
      await userEvent.click(left!);
    }
    // The game ends on the board itself, said in a window over it (artboard 35): nothing to apply.
    const ready = await screen.findByRole(
      "dialog",
      { name: "Your ranking is ready" },
      { timeout: 3000 },
    );
    expect(within(ready).getByText("3 cards placed from 2 duels")).toBeInTheDocument();
    // One's own list has no rankings to show it in.
    expect(within(ready).queryByRole("button", { name: /Rankings/ })).toBeNull();
    await userEvent.click(within(ready).getByRole("button", { name: "See my list" }));
    expect(screen.queryByRole("heading", { name: "Your result" })).toBeNull();
    const played = repository.get("films")!;
    expect(poolTier(played) === null ? 0 : itemsIn(played, poolTier(played)!.uid).length).toBe(0);
    expect(await screen.findByText("3 of 3 placed")).toBeInTheDocument();

    // The board's Undo puts the board from before the game back…
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    const back = repository.get("films")!;
    const [first] = rankedTiers(back);
    expect(itemsIn(back, first!.uid).map((item) => item.title)).toEqual(["Ex Machina"]);
    expect(itemsIn(back, poolTier(back)!.uid)).toHaveLength(2);
    expect(await screen.findByText("1 of 3 placed")).toBeInTheDocument();
    // …and again, the game's arrangement.
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(await screen.findByText("3 of 3 placed")).toBeInTheDocument();
    const again = repository.get("films")!;
    expect(itemsIn(again, poolTier(again)!.uid)).toHaveLength(0);
  });

  it("puts a stopped game's tiers on the board, takes them back, and goes on with the game", async () => {
    localStorage.clear();
    const repository = boardsRepository(memoryStore());
    repository.save(filmBoard());
    open(repository, "/b/films");
    const rows = () => {
      const board = repository.get("films")!;
      return rankedTiers(board).map((tier) => itemsIn(board, tier.uid).map((item) => item.title));
    };
    const before = rows();
    await userEvent.click(screen.getByRole("button", { name: /^Play/ }));
    await userEvent.click(screen.getByRole("radio", { name: /King of the hill/ }));
    await userEvent.click(screen.getByRole("button", { name: /^Start/ }));
    await userEvent.click((await screen.findAllByRole("button", { name: /^Pick / }))[0]!);
    await screen.findByText("Last duel", { selector: "[aria-live] *, [aria-live]" });
    await userEvent.click(screen.getByRole("button", { name: "Quit" }));
    await userEvent.click(screen.getByRole("button", { name: "Put on my list" }));
    const ready = screen.getByRole("dialog", { name: "Your ranking is ready" });
    expect(within(ready).getByText("2 cards placed from 1 of 2 duels")).toBeInTheDocument();
    await userEvent.click(within(ready).getByRole("button", { name: "See my list" }));
    expect(rows()).not.toEqual(before);
    expect(repository.get("films")!.play?.history).toHaveLength(1);

    await userEvent.click(await screen.findByRole("button", { name: "Undo" }));
    expect(rows()).toEqual(before);
    // The game is none the worse for it.
    await userEvent.click(screen.getByRole("button", { name: /^Play/ }));
    await userEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(await screen.findByRole("heading", { name: "Last duel" })).toBeInTheDocument();
  });

  // QA's С1 (23.12): Undo brought the tiers back as they were, and the pool
  // with the cards that had stayed in it first, those returned after them.
  describe("Undo of a game and the order of Cards left", () => {
    /** Two placed, the rest waiting in an order of the person's own. */
    const waitingOf = (count: number) =>
      Array.from({ length: count }, (_, i) => `Film ${String((i * 7) % count).padStart(2, "0")}`);
    const waitingBoard = (waiting: readonly string[]) => {
      const next = uids();
      const board = addToPool(
        newBoard("order", "Order", 100, next),
        ["Moon", ...[...waiting].sort(), "Nope"].map((title) => ({ title, imageUrl: null })),
        100,
        next,
      );
      const uid = (title: string) => board.items.find((item) => item.title === title)!.uid;
      return arrangeItems(board, [[uid("Moon")], [uid("Nope")]], 100, waiting.map(uid));
    };
    const setUp = (waiting: readonly string[]) => {
      localStorage.clear();
      const repository = boardsRepository(memoryStore());
      repository.save(waitingBoard(waiting));
      open(repository, "/b/order");
      return () => {
        const board = repository.get("order")!;
        return [...rankedTiers(board), poolTier(board)!].map((tier) =>
          itemsIn(board, tier.uid).map((item) => item.title),
        );
      };
    };
    const onScreen = () =>
      [...document.querySelectorAll<HTMLElement>(".pool__items [data-item]")].map(
        (card) => card.textContent,
      );
    const undo = async () => userEvent.click(screen.getByRole("button", { name: "Undo" }));

    it.each([
      ["Quick sort", 60],
      ["Smart", 8],
      ["Losers stay", 8],
      ["Bracket", 8],
    ])(
      "stays as it was after %s is put on the list part way, and the game's result still turns over",
      async (game, count) => {
        const waiting = waitingOf(count);
        const rows = setUp(waiting);
        const before = rows();
        expect(before.at(-1)).toEqual(waiting);
        const seen = onScreen();
        await userEvent.click(screen.getByRole("button", { name: /^Play/ }));
        await userEvent.click(screen.getByRole("radio", { name: new RegExp(game) }));
        await userEvent.click(screen.getByRole("button", { name: /^Start/ }));
        for (const pick of ["{ArrowLeft}", "{ArrowRight}", "{ArrowLeft}"]) {
          const title = () =>
            document.querySelector(".duel__title, .duel--sort [aria-live]")?.textContent;
          const was = title();
          await userEvent.keyboard(game === "Quick sort" ? "2" : pick);
          await waitFor(() => expect(title()).not.toBe(was));
        }
        await userEvent.click(screen.getByRole("button", { name: "Quit" }));
        await userEvent.click(screen.getByRole("button", { name: "Put on my list" }));
        await userEvent.click(screen.getByRole("button", { name: "See my list" }));
        const after = rows();
        expect(after).not.toEqual(before);

        await undo();
        expect(rows()).toEqual(before);
        expect(onScreen()).toEqual(seen);
        await undo();
        expect(rows()).toEqual(after);
        // A move made since goes first, and the pool is the game's again, then the one before it.
        await userEvent.click(
          document.querySelector<HTMLElement>(".pool__items button[data-item]")!,
        );
        await userEvent.keyboard("5");
        expect(rows()).not.toEqual(after);
        await undo();
        expect(rows()).toEqual(after);
        await undo();
        expect(rows()).toEqual(before);
      },
    );
  });

  describe("Place into S–D on a board of one tier", () => {
    const oneTier = () => {
      const next = uids();
      let board = addToPool(
        newBoard("one", "One tier", 100, next),
        ["A1", "B2", "C3", "D4", "E5", "F6"].map((title) => ({ title, imageUrl: null })),
        100,
        next,
      );
      for (const row of rankedTiers(board).slice(1)) board = removeTier(board, row.uid, 100);
      const own = rankedTiers(board)[0]!;
      board = editTier(board, own.uid, { ...own, label: "Films" }, 100);
      return arrangeItems(board, [board.items.map((item) => item.uid)], 100);
    };
    const shape = (repository: BoardsRepository) => {
      const board = repository.get("one")!;
      return rankedTiers(board).map(
        (row) =>
          `${row.label}: ${itemsIn(board, row.uid)
            .map((item) => item.title)
            .join(" ")}`,
      );
    };
    const EMPTY = ["S: ", "A: ", "B: ", "C: ", "D: "];
    const setUp = () => {
      localStorage.clear();
      const repository = boardsRepository(memoryStore());
      repository.save(oneTier());
      return { repository, before: shape(repository) };
    };
    const start = async () => {
      await userEvent.click(screen.getByRole("button", { name: /^Play/ }));
      await userEvent.click(screen.getByRole("button", { name: "Place into S–D" }));
      await userEvent.click(screen.getByRole("radio", { name: /Bracket/ }));
      await userEvent.click(screen.getByRole("button", { name: /^Start/ }));
      await screen.findByRole("heading", { name: "Duel 1 of 5" });
    };
    const pickOne = async (then: string) => {
      await userEvent.click((await screen.findAllByRole("button", { name: /^Pick / }))[0]!);
      await screen.findByText(then, { selector: "[aria-live] *, [aria-live]" });
    };

    it("brings the tiers with the start, and one Undo of the result takes back both", async () => {
      const { repository, before } = setUp();
      open(repository, "/b/one");
      await userEvent.click(screen.getByRole("button", { name: /^Play/ }));
      await userEvent.click(screen.getByRole("button", { name: "Place into S–D" }));
      // Asked for, not started: the board is as it was.
      expect(shape(repository)).toEqual(before);
      await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

      await start();
      expect(shape(repository)).toEqual([...EMPTY, ...before]);
      for (const then of ["Duel 2 of 5", "Duel 3 of 5", "Duel 4 of 5", "Final"]) {
        await pickOne(then);
      }
      await userEvent.click((await screen.findAllByRole("button", { name: /^Pick / }))[0]!);
      const ready = await screen.findByRole(
        "dialog",
        { name: "Your ranking is ready" },
        { timeout: 3000 },
      );
      await userEvent.click(within(ready).getByRole("button", { name: "See my list" }));
      const after = shape(repository);
      expect(after).toHaveLength(6);
      // All of them out of the board's own tier, which stays.
      expect(after[5]).toBe("Films: ");

      await userEvent.click(await screen.findByRole("button", { name: "Undo" }));
      expect(shape(repository)).toEqual(before);
    });

    it("takes the tiers back from a game closed with nothing answered", async () => {
      const { repository, before } = setUp();
      open(repository, "/b/one");
      await start();
      await userEvent.click(screen.getByRole("button", { name: "Quit" }));
      await waitFor(() => expect(shape(repository)).toEqual(before));
    });

    it("knows them after a reload: Undo of the result put on the list, then the game let go", async () => {
      const { repository, before } = setUp();
      open(repository, "/b/one");
      await start();
      await pickOne("Duel 2 of 5");
      await userEvent.click(screen.getByRole("button", { name: "Quit" }));
      await userEvent.click(screen.getByRole("button", { name: "Continue later" }));
      expect(shape(repository)).toEqual([...EMPTY, ...before]);
      // The game says where its cards go, the letters without the board's own tier, and no more.
      const letters = rankedTiers(repository.get("one")!)
        .slice(0, 5)
        .map((row) => row.uid);
      const kept = repository.get("one")!.play!;
      expect(kept.into).toEqual(letters);
      expect(Object.keys(kept).sort()).toEqual(
        ["count", "history", "ids", "into", "kind", "refine", "round", "seed", "startedAt"].sort(),
      );
      cleanup();

      open(repository, "/b/one");
      expect(shape(repository)).toEqual([...EMPTY, ...before]);
      await userEvent.click(screen.getByRole("button", { name: /^Play/ }));
      await userEvent.click(screen.getByRole("button", { name: "Put on my list now" }));
      await userEvent.click(screen.getByRole("button", { name: "See my list" }));
      const put = shape(repository);
      expect(put[5]!.split(" ")).toHaveLength(5);
      await userEvent.click(await screen.findByRole("button", { name: "Undo" }));
      expect(shape(repository)).toEqual(before);

      // The game goes on, its tiers with it…
      await userEvent.click(screen.getByRole("button", { name: /^Play/ }));
      await userEvent.click(screen.getByRole("button", { name: "Continue" }));
      await screen.findByRole("heading", { name: "Duel 2 of 5" });
      expect(shape(repository)).toEqual([...EMPTY, ...before]);
      // The very same tiers: the game knows them by their ids.
      expect(rankedTiers(repository.get("one")!).slice(0, 5)).toMatchObject(
        letters.map((letter) => ({ uid: letter })),
      );
      await userEvent.click(screen.getByRole("button", { name: "Quit" }));
      await userEvent.click(screen.getByRole("button", { name: "Continue later" }));
      // …and go when it is let go.
      await userEvent.click(await screen.findByRole("button", { name: "Discard" }));
      await waitFor(() => expect(shape(repository)).toEqual(before));
    });
  });

  it("takes “Game saved · Discard” down as the game goes on or its tiers go on the board", async () => {
    localStorage.clear();
    const repository = boardsRepository(memoryStore());
    repository.save(filmBoard());
    open(repository, "/b/films");
    const press = (name: string | RegExp) => userEvent.click(screen.getByRole("button", { name }));
    const later = async () => {
      await press("Quit");
      await press("Continue later");
      expect(screen.getByText("Game saved · 1 of 2")).toBeInTheDocument();
    };
    await press(/^Play/);
    await userEvent.click(screen.getByRole("radio", { name: /King of the hill/ }));
    await press(/^Start/);
    await userEvent.click((await screen.findAllByRole("button", { name: /^Pick / }))[0]!);
    await screen.findByRole("heading", { name: "Last duel" });
    await later();

    await press(/^Play/);
    await press("Continue");
    expect(screen.queryByText("Game saved · 1 of 2")).toBeNull();
    await later();

    await press(/^Play/);
    await press("Put on my list now");
    expect(await screen.findByRole("dialog", { name: "Your ranking is ready" })).toBeVisible();
    expect(screen.queryByText("Game saved · 1 of 2")).toBeNull();
    expect(repository.get("films")!.play?.history).toHaveLength(1);
  });

  it("keeps Play off a board of fewer than three cards", () => {
    const repository = boardsRepository(memoryStore());
    const next = uids();
    repository.save(
      addToPool(
        newBoard("two", "Two", 100, next),
        [
          { title: "A", imageUrl: null },
          { title: "B", imageUrl: null },
        ],
        100,
        next,
      ),
    );
    open(repository, "/b/two");
    // Unavailable but still focusable, so its reason can be read.
    expect(screen.getByRole("button", { name: /^Play/ })).toHaveAttribute("aria-disabled", "true");
  });
});

describe("BoardPage: a house list", () => {
  // Other pages asked about this account already, and the stub never answered them.
  // The one here is staff, as the backend said already, unless a test says otherwise.
  beforeEach(() => {
    resetModeratorForTests();
    noteReports("me", []);
  });
  afterEach(resetModeratorForTests);
  // The owner and the moderators read the reports; anyone else is refused them.
  const staff: LoadReports = () => Promise.resolve({ reports: [] });
  const notStaff: LoadReports = () => Promise.reject(new ApiFailure({ kind: "notYours" }));
  const sending = (): HouseSending => ({
    publish: vi.fn(() => Promise.resolve({ id: "H1", topicId: null, revision: 1 })),
    // The list read back after the send, by the server's clock.
    replace: vi.fn((id: string) =>
      Promise.resolve({ id, topicId: null, updatedAt: 7_000, revision: 2 }),
    ),
    load: vi.fn(() => Promise.reject(new ApiFailure({ kind: "offline" }))),
  });

  it("says a new board is the house's, leads back to House lists, and files it from the Cover window, with no Publication there", async () => {
    const repository = boardsRepository(memoryStore());
    const houseRepository = boardsRepository(memoryStore());
    const houseStore = memoryStore();
    const router = open(repository, "/b/fresh?new=100&house=new", {
      house: sending(),
      houseStore,
      houseRepository,
      account: member,
      loadReports: staff,
    });
    const bar = await screen.findByRole("region", { name: "House list" });
    expect(bar).toHaveTextContent("Goes out as the site: no name, no picture, no account.");
    expect(bar).toHaveTextContent(
      "Pick a section. Add at least one card before you publish this list.",
    );
    expect(within(bar).getByRole("button", { name: "Publish to House lists" })).toBeDisabled();
    // Remembered as the house's once it is kept, not before.
    expect(houseLinkOf("fresh", houseStore)).toBeNull();
    await rename("Ramen");
    // Kept for the house on this device, never among one's own boards that the account syncs.
    expect(houseRepository.get("fresh")?.title).toBe("Ramen");
    expect(repository.all()).toEqual([]);
    expect(houseLinkOf("fresh", houseStore)).toEqual({ listId: null });

    const settings = await openCover();
    expect(settings.queryByRole("switch")).toBeNull();
    // It goes out from the House bar: no Publication line, no Publish window.
    expect(settings.queryByText("Publication")).toBeNull();
    expect(settings.queryByRole("button", { name: "Publish" })).toBeNull();
    expect(settings.queryByRole("button", { name: "Open" })).toBeNull();
    expect(headerPublish()).toBeNull();
    // Its section and topic are chosen here instead.
    const section = within(settings.getByRole("radiogroup", { name: "Section" }));
    await userEvent.click(section.getByRole("radio", { name: "Film & TV" }));
    expect(section.getByRole("radio", { name: "Film & TV" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    expect(houseRepository.get("fresh")?.category).toBe("film_tv");
    expect(
      settings.getByRole("heading", { name: "Topic in Film & TV · optional" }),
    ).toBeInTheDocument();
    await userEvent.click(settings.getByRole("button", { name: "Done" }));
    expect(screen.queryByRole("dialog", { name: "Cover" })).toBeNull();
    expect(bar).toHaveTextContent("Add at least one card before you publish this list.");

    await userEvent.click(screen.getAllByRole("link", { name: "House lists" })[0]!);
    expect(router.state.location.pathname).toBe("/admin/house");
  });

  it("makes an ordinary list of one's own for anyone else who follows a link for a new house list", async () => {
    resetModeratorForTests();
    const repository = boardsRepository(memoryStore());
    const houseRepository = boardsRepository(memoryStore());
    open(repository, "/b/fresh?new=100&house=new", {
      house: sending(),
      houseRepository,
      account: member,
      loadReports: notStaff,
    });
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByRole("region", { name: "House list" })).toBeNull();
    await rename("Ramen");
    expect(repository.get("fresh")?.title).toBe("Ramen");
    expect(houseRepository.all()).toEqual([]);
  });

  it("publishes as the house and only so, then updates the same list", async () => {
    const repository = boardsRepository(memoryStore());
    const houseRepository = boardsRepository(memoryStore());
    const board = { ...filmBoard(), category: "film_tv" };
    houseRepository.save(board);
    const houseStore = memoryStore();
    linkToHouse("films", null, houseStore);
    const house = sending();
    const publishing: PublishingDeps = { ...noPublishing, publish: vi.fn() };
    // Opened without the address saying so: this device remembers it is the house's.
    const router = open(repository, "/b/films", {
      house,
      houseStore,
      houseRepository,
      publishing,
      account: member,
    });
    await userEvent.click(screen.getByRole("button", { name: "Publish to House lists" }));
    expect(await screen.findByText("Published")).toBeInTheDocument();
    expect(house.publish).toHaveBeenCalledWith(publishRequestOf(board));
    expect(publishing.publish).not.toHaveBeenCalled();
    expect(houseRepository.get("films")?.publishedId).toBeNull();
    expect(houseLinkOf("films", houseStore)).toEqual({ listId: "H1" });
    expect(router.state.location.search).toBe("?house=H1");
    expect(await screen.findByRole("link", { name: "Open" })).toHaveAttribute("href", "/l/H1");
    expect(screen.getByRole("region", { name: "House list" })).toHaveTextContent(
      "Your changes reach the list only when you update it.",
    );

    // The revision the list went out at is the board's from now on.
    expect(houseRevisionOf("films", houseStore)).toBe(1);

    await userEvent.click(await screen.findByRole("button", { name: "Update house list" }));
    expect(await screen.findByText("House list updated")).toBeInTheDocument();
    expect(house.replace).toHaveBeenCalledWith("H1", {
      ...publishRequestOf(board),
      baseRevision: 1,
    });
    expect(houseRevisionOf("films", houseStore)).toBe(2);
    // What went out is no edit the list lacks: a later Edit need not ask about it.
    expect(hasUnsentEdits(houseRepository.get("films")!, houseStore)).toBe(false);
    // The list as read back after it is the one the board matches, by the server's time.
    expect(listChangedSince(houseRepository.get("films")!, 7_000, houseStore)).toBe(false);
    expect(listChangedSince(houseRepository.get("films")!, 7_001, houseStore)).toBe(true);
    await userEvent.click(screen.getByRole("button", { name: "House lists" }));
    expect(router.state.location.pathname).toBe("/admin/house");
  });

  it("takes the list from the address when this device does not know it yet", async () => {
    const houseRepository = boardsRepository(memoryStore());
    houseRepository.save({ ...filmBoard(), category: "film_tv" });
    const houseStore = memoryStore();
    const house = sending();
    open(boardsRepository(memoryStore()), "/b/films?house=H2", {
      account: member,
      house,
      houseStore,
      houseRepository,
    });
    expect(houseLinkOf("films", houseStore)).toEqual({ listId: "H2" });
    await userEvent.click(screen.getByRole("button", { name: "Update house list" }));
    expect(house.replace).toHaveBeenCalledWith("H2", expect.objectContaining({ title: "Films" }));
    // Its revision is not known here: nothing is checked against one.
    expect(vi.mocked(house.replace).mock.calls[0]![1]).not.toHaveProperty("baseRevision");
  });

  // Content, 13.11.2026: a fix made on the server to the house list Fruit left
  // its updatedAt alone, Edit opened the board this browser kept from before,
  // and Update from it would have put the old list back over the fix.
  it("is refused once the list moved on, and becomes the list as it stands when asked", async () => {
    const houseRepository = boardsRepository(memoryStore());
    houseRepository.save({ ...filmBoard(), category: "film_tv" });
    const houseStore = memoryStore();
    linkToHouse("films", "H1", houseStore);
    markHouseRevision("films", 3, houseStore);
    const asItStands: PublishedList = {
      id: "H1",
      title: "Fruit",
      anonymous: true,
      authorUid: "",
      authorName: "",
      authorPhotoUrl: null,
      category: "food",
      itemCount: 1,
      coverImageUrl: null,
      previewImages: [],
      tierColors: [],
      updatedAt: 9_000,
      takeCount: 0,
      tiers: [{ label: "S", caption: null, colorLight: "#b03a32", colorDark: "#f1948c" }],
      items: [{ title: "Mango", imageUrl: null, tierIndex: 0 }],
      revision: 5,
    };
    const house: HouseSending = {
      publish: vi.fn(),
      replace: vi.fn(() => Promise.reject(new ApiFailure({ kind: "sourceChanged", revision: 5 }))),
      load: vi.fn(() => Promise.resolve(asItStands)),
    };
    const router = open(boardsRepository(memoryStore()), "/b/films?house=H1", {
      account: member,
      house,
      houseStore,
      houseRepository,
    });
    await userEvent.click(screen.getByRole("button", { name: "Update house list" }));
    expect(house.replace).toHaveBeenCalledWith("H1", expect.objectContaining({ baseRevision: 3 }));
    expect(await screen.findByRole("alert")).toHaveTextContent("List changed on the server.");
    // Never sent again over it, by itself or by the editor, until the list is loaded.
    expect(screen.getByRole("button", { name: "Update house list" })).toBeDisabled();
    expect(house.replace).toHaveBeenCalledTimes(1);
    expect(houseRepository.get("films")?.title).toBe("Films");

    await userEvent.click(screen.getByRole("button", { name: "Load the current version" }));
    expect(house.load).toHaveBeenCalledWith("H1");
    await waitFor(() => expect(houseRepository.get("films")?.title).toBe("Fruit"));
    expect(houseRepository.get("films")?.items.map((item) => item.title)).toEqual(["Mango"]);
    expect(houseRevisionOf("films", houseStore)).toBe(5);
    expect(hasUnsentEdits(houseRepository.get("films")!, houseStore)).toBe(false);
    expect(houseLinkOf("films", houseStore)).toEqual({ listId: "H1" });
    expect(`${router.state.location.pathname}${router.state.location.search}`).toBe(
      "/b/films?house=H1",
    );
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("button", { name: "Update house list" })).toBeEnabled();
  });

  it("puts the house list's address under its picture", async () => {
    const houseRepository = boardsRepository(memoryStore());
    houseRepository.save({ ...filmBoard(), category: "film_tv" });
    const houseStore = memoryStore();
    linkToHouse("films", "H2", houseStore);
    open(boardsRepository(memoryStore()), "/b/films", {
      account: member,
      house: sending(),
      houseStore,
      houseRepository,
    });
    await openShare();
    // The house's, nobody's own: the picture does not say "My ranking".
    expect(drawnFrom()).toMatchObject({
      address: `${window.location.origin}/l/H2`,
      mine: false,
      unpublished: false,
    });
  });
  it("says why it did not go out, and goes out as a new list when the old one is gone", async () => {
    const houseRepository = boardsRepository(memoryStore());
    houseRepository.save({ ...filmBoard(), category: "film_tv" });
    const houseStore = memoryStore();
    linkToHouse("films", "H1", houseStore);
    const house: HouseSending = {
      publish: vi.fn(() => Promise.reject(new ApiFailure({ kind: "notYours" }))),
      replace: vi.fn(() => Promise.reject(new ApiFailure({ kind: "notFound" }))),
      load: vi.fn(() => Promise.reject(new ApiFailure({ kind: "notFound" }))),
    };
    // Asked again after the refusal, the backend still says this is staff.
    const loadReports = vi.fn(staff);
    const router = open(boardsRepository(memoryStore()), "/b/films?house=H1", {
      account: member,
      house,
      houseStore,
      houseRepository,
      loadReports,
    });
    await userEvent.click(screen.getByRole("button", { name: "Update house list" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "This list isn’t published anymore.",
    );
    expect(houseLinkOf("films", houseStore)).toEqual({ listId: null });
    expect(router.state.location.search).toBe("?house=new");
    await userEvent.click(await screen.findByRole("button", { name: "Publish to House lists" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Only the owner and moderators can publish as the house.",
    );
    // An editor who still is staff keeps the board and goes on with it.
    await waitFor(() => expect(loadReports).toHaveBeenCalledOnce());
    expect(screen.getByRole("region", { name: "House list" })).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Add a card" })).toBeInTheDocument();
  });

  it("lets a board of one's own stay one's own, whatever an older house link says", async () => {
    const repository = boardsRepository(memoryStore());
    repository.save({ ...filmBoard(), category: "film_tv" });
    const houseStore = memoryStore();
    // Before house boards were kept apart, they were ordinary boards linked here.
    linkToHouse("films", "H1", houseStore);
    open(repository, "/b/films?house=H1", { house: sending(), houseStore, account: member });
    expect(screen.queryByRole("region", { name: "House list" })).toBeNull();
  });

  it("drops a house board from this device on Delete, and leaves the list to the House pane", async () => {
    const repository = boardsRepository(memoryStore());
    const houseRepository = boardsRepository(memoryStore());
    houseRepository.save({ ...filmBoard(), category: "film_tv" });
    const houseStore = memoryStore();
    linkToHouse("films", "H1", houseStore);
    const unpublish = vi.fn<(id: string) => Promise<void>>();
    const router = open(repository, "/b/films", {
      account: member,
      house: sending(),
      houseStore,
      houseRepository,
      publishing: { ...noPublishing, unpublish },
    });
    await userEvent.click(screen.getByLabelText("More about this list"));
    await userEvent.click(screen.getByRole("button", { name: "Delete list" }));
    expect(houseRepository.all()).toEqual([]);
    expect(houseLinkOf("films", houseStore)).toBeNull();
    expect(unpublish).not.toHaveBeenCalled();
    expect(router.state.location.pathname).toBe("/admin/house");
  });

  // Audit WB18: a house board kept in this browser opened for whoever came
  // next, on the strength of being kept here; only the server's publish still
  // asked for the role.
  describe("only for the staff here now", () => {
    const kept = () => {
      const houseRepository = boardsRepository(memoryStore());
      const board = { ...filmBoard(), category: "film_tv" };
      houseRepository.save(board);
      const houseStore = memoryStore();
      linkToHouse("films", "H1", houseStore);
      return { houseRepository, houseStore, board };
    };
    const closed = async (houseRepository: BoardsRepository, board: Board) => {
      expect(
        await screen.findByRole("heading", { name: "This is a personal list" }),
      ).toBeInTheDocument();
      expect(screen.queryByRole("region", { name: "House list" })).toBeNull();
      expect(screen.queryByRole("textbox", { name: "Add a card" })).toBeNull();
      expect(screen.queryByText("Ex Machina")).toBeNull();
      // Nothing written over it, and still here for whoever is staff on this device again.
      expect(houseRepository.get("films")).toEqual(board);
    };

    it("is a list not found for a guest in the same browser, even at its house address", async () => {
      resetModeratorForTests();
      const { houseRepository, houseStore, board } = kept();
      const house = sending();
      open(boardsRepository(memoryStore()), "/b/films?house=H1", {
        house,
        houseStore,
        houseRepository,
        account: { kind: "guest", uid: "g1" },
      });
      await closed(houseRepository, board);
      expect(houseLinkOf("films", houseStore)).toEqual({ listId: "H1" });
      expect(house.replace).not.toHaveBeenCalled();
    });

    it("waits for the backend, then is a list not found for an account that is not staff", async () => {
      resetModeratorForTests();
      const { houseRepository, houseStore, board } = kept();
      let refuse: (reason: unknown) => void = () => undefined;
      open(boardsRepository(memoryStore()), "/b/films", {
        house: sending(),
        houseStore,
        houseRepository,
        account: { kind: "signedIn", uid: "other", displayName: "Other", photoUrl: null },
        loadReports: () => new Promise((_, reject) => (refuse = reject)),
      });
      // Not shown while the backend has not said who this is.
      expect(await screen.findByText("Opening the list…")).toBeInTheDocument();
      expect(screen.queryByText("Ex Machina")).toBeNull();
      act(() => refuse(new ApiFailure({ kind: "notYours" })));
      await closed(houseRepository, board);
    });

    it("closes once the backend refuses the role it had, and keeps the board on this device", async () => {
      const { houseRepository, houseStore, board } = kept();
      const house: HouseSending = {
        ...sending(),
        replace: vi.fn(() => Promise.reject(new ApiFailure({ kind: "notYours" }))),
      };
      const loadReports = vi.fn(notStaff);
      open(boardsRepository(memoryStore()), "/b/films", {
        house,
        houseStore,
        houseRepository,
        account: member,
        loadReports,
      });
      expect(screen.getByRole("region", { name: "House list" })).toBeInTheDocument();
      // The role was taken away meanwhile: the server refuses the update.
      await userEvent.click(screen.getByRole("button", { name: "Update house list" }));
      await closed(houseRepository, board);
      expect(loadReports).toHaveBeenCalledOnce();
      expect(houseLinkOf("films", houseStore)).toEqual({ listId: "H1" });
    });

    it("closes an open board at a sign-out or another account, and opens it again for its staff", async () => {
      const { houseRepository, houseStore, board } = kept();
      const other: Session["account"] = {
        kind: "signedIn",
        uid: "other",
        displayName: "Other",
        photoUrl: null,
      };
      let switchTo: (account: Session["account"]) => void = () => undefined;
      function Switching({ page }: { page: ReactElement }) {
        const [account, setAccount] = useState<Session["account"]>(member);
        useEffect(() => {
          switchTo = setAccount;
        }, []);
        return (
          <SessionContext.Provider
            value={{
              account,
              signIn: () => Promise.resolve({ kind: "cancelled" }),
              signOut: () => Promise.resolve(),
              refresh: () => undefined,
            }}
          >
            {page}
          </SessionContext.Provider>
        );
      }
      let asking: Session["account"] = member;
      const loadReports: LoadReports = () => (asking === member ? staff() : notStaff());
      open(boardsRepository(memoryStore()), "/b/films", {
        house: sending(),
        houseStore,
        houseRepository,
        loadReports,
        session: (page) => <Switching page={page} />,
      });
      expect(screen.getByRole("region", { name: "House list" })).toBeInTheDocument();

      act(() => switchTo({ kind: "guest", uid: "g1" }));
      await closed(houseRepository, board);

      asking = other;
      act(() => switchTo(other));
      await closed(houseRepository, board);

      // The staff who kept it signs in again on this device: it is theirs to go on with.
      asking = member;
      act(() => switchTo(member));
      expect(await screen.findByRole("region", { name: "House list" })).toBeInTheDocument();
      expect(screen.getAllByText("Ex Machina").length).toBeGreaterThan(0);
    });
  });
});

describe("BoardPage: pictures from the web search", () => {
  it("shows a picked web picture on its card at once, and its own copy takes the preview's place", async () => {
    const repository = boardsRepository(memoryStore());
    repository.save(filmBoard());
    let kept: (picture: { pictureId: string; previewUrl: string }) => void = () => undefined;
    const keepWeb = vi.fn<Keep>(() => new Promise((resolve) => (kept = resolve)));
    const find = vi.fn<FindPictures>(async () => ({
      items: [
        {
          id: "web:borscht",
          title: "Borscht",
          subtitle: null,
          imageUrl: "https://site.test/borscht.jpg",
          thumbUrl: "https://thumb.test/borscht.jpg",
          source: "web",
          kind: "web",
          credit: null,
          attribution: { source: "web", link: "https://site.test/borscht" },
        },
      ],
      hasMore: false,
      notices: [],
      rest: false,
    }));
    open(repository, "/b/films", { account: member, keepWeb, find });
    await userEvent.type(screen.getByRole("textbox", { name: "Add a card" }), "Borscht");
    await userEvent.click(await screen.findByRole("button", { name: /^Borscht/ }));
    const card = () => liveItems(repository.get("films")!).find((item) => item.title === "Borscht");
    expect(card()).toMatchObject({ imageUrl: "https://thumb.test/borscht.jpg", pictureId: null });
    expect(keepWeb).toHaveBeenCalledWith("https://site.test/borscht.jpg");
    await act(async () => kept({ pictureId: "kept-1", previewUrl: "https://dl.test/kept-1" }));
    expect(card()).toMatchObject({
      imageUrl: "https://dl.test/kept-1",
      pictureId: "kept-1",
      attribution: { source: "web", link: "https://site.test/borscht" },
    });
  });
});

describe("BoardPage: pictures from links", () => {
  const linked = (imageUrl: string) => ({
    imageUrl,
    pictureId: "p1",
    attribution: { source: "web" },
    credit: null,
    quota: null,
  });
  const dropLink = (target: Element, url: string) =>
    fireEvent.drop(target, {
      dataTransfer: {
        types: ["text/uri-list"],
        files: [],
        getData: (type: string) => (type === "text/uri-list" ? url : ""),
      },
    });
  const itemOf = (repository: BoardsRepository, title: string) =>
    liveItems(repository.get("films")!).find((item) => item.title === title)!;

  it("puts a picture dropped on a card in its place, and Undo gives the old one back", async () => {
    const repository = boardsRepository(memoryStore());
    repository.save(filmBoard());
    const linkWeb = vi.fn<LinkKeep>(async (ask) => linked(ask.url));
    open(repository, "/b/films", { account: member, linkWeb });
    dropLink(screen.getByRole("button", { name: "The Witch" }), "https://img.test/witch.jpg");
    const notice = await screen.findByText("Picture changed on “The Witch”");
    expect(linkWeb).toHaveBeenCalledWith({ url: "https://img.test/witch.jpg" });
    expect(itemOf(repository, "The Witch")).toMatchObject({
      imageUrl: "https://img.test/witch.jpg",
      pictureId: "p1",
      attribution: { source: "web" },
    });
    // The card keeps its place.
    expect(
      itemsIn(repository.get("films")!, poolTier(repository.get("films")!)!.uid).map(
        (item) => item.title,
      ),
    ).toEqual(["The Witch", "Climax"]);
    await userEvent.click(
      within(notice.closest<HTMLElement>("[role='status']")!).getByRole("button", {
        name: "Undo",
      }),
    );
    expect(itemOf(repository, "The Witch")).toMatchObject({ imageUrl: null, pictureId: null });
    expect(itemOf(repository, "The Witch")).not.toHaveProperty("attribution");
  });

  it("keeps the place chosen on a linked picture when the same picture's answer lands again late", async () => {
    const repository = boardsRepository(memoryStore());
    repository.save(filmBoard());
    // Two answers for one picture: the second, a slow one, after the editor placed it.
    let late: (answer: ReturnType<typeof linked>) => void = () => undefined;
    const linkWeb = vi
      .fn<LinkKeep>()
      .mockImplementationOnce(async (ask) => linked(ask.url))
      .mockImplementationOnce(() => new Promise((resolve) => (late = resolve)));
    open(repository, "/b/films", { account: member, linkWeb });
    const witch = screen.getByRole("button", { name: "The Witch" });
    dropLink(witch, "https://img.test/witch.jpg");
    await screen.findByText("Picture changed on “The Witch”");
    dropLink(screen.getByRole("button", { name: "The Witch" }), "https://img.test/witch.jpg");
    await waitFor(() => expect(linkWeb).toHaveBeenCalledTimes(2));
    // Adjust picture, as its Done keeps it.
    const placed = { x: 0.3, y: 0.2, zoom: 1.5 };
    const uid = itemOf(repository, "The Witch").uid;
    act(() => {
      repository.save(setPictureFocus(repository.get("films")!, uid, placed, 9));
    });
    await act(async () => late(linked("https://img.test/witch.jpg")));
    expect(itemOf(repository, "The Witch")).toMatchObject({
      imageUrl: "https://img.test/witch.jpg",
      pictureFocus: placed,
    });
  });

  it("says why a link dropped on a card brought no picture, and changes nothing", async () => {
    const repository = boardsRepository(memoryStore());
    repository.save(filmBoard());
    const linkWeb = vi.fn<LinkKeep>(async () => {
      throw new ApiFailure({ kind: "pictureRefused", because: null, code: "NOT_A_PICTURE" });
    });
    open(repository, "/b/films", { account: member, linkWeb });
    dropLink(screen.getByRole("button", { name: "The Witch" }), "https://site.test/page");
    expect(
      await screen.findByText(
        "That link is a page, not a picture. Open the picture itself and copy its address.",
      ),
    ).toBeInTheDocument();
    expect(itemOf(repository, "The Witch").imageUrl).toBeNull();
  });

  it("asks a guest to sign in before a dropped link is kept", async () => {
    const repository = boardsRepository(memoryStore());
    repository.save(filmBoard());
    const linkWeb = vi.fn<LinkKeep>();
    const signIn = vi.fn<Session["signIn"]>(async () => ({ kind: "cancelled" }));
    open(repository, "/b/films", { account: { kind: "guest", uid: null }, linkWeb, signIn });
    dropLink(screen.getByRole("button", { name: "The Witch" }), "https://img.test/witch.jpg");
    expect(await screen.findByText("Sign in to add the picture")).toBeInTheDocument();
    expect(signIn).toHaveBeenCalled();
    expect(linkWeb).not.toHaveBeenCalled();
  });

  it("puts a card from the draft first in the pool, says so, and Undo takes it away", async () => {
    const repository = boardsRepository(memoryStore());
    repository.save(filmBoard());
    const linkWeb = vi.fn<LinkKeep>(async (ask) => linked(ask.url));
    open(repository, "/b/films", { account: member, linkWeb });
    dropLink(document.querySelector(".pool")!, "https://img.test/dune.jpg");
    const draft = await screen.findByRole("group", { name: "Picture from a link" });
    await vi.waitFor(() =>
      expect(within(draft).getByRole("button", { name: "Add card" })).toBeInTheDocument(),
    );
    await userEvent.type(within(draft).getByRole("textbox", { name: "Name" }), "Dune");
    await vi.waitFor(() =>
      expect(within(draft).getByRole("button", { name: "Add card" })).toBeEnabled(),
    );
    await userEvent.click(within(draft).getByRole("button", { name: "Add card" }));
    const kept = repository.get("films")!;
    expect(itemsIn(kept, poolTier(kept)!.uid).map((item) => item.title)).toEqual([
      "Dune",
      "The Witch",
      "Climax",
    ]);
    const notice = screen.getByText("Added “Dune”").closest<HTMLElement>("[role='status']")!;
    await userEvent.click(within(notice).getByRole("button", { name: "Undo" }));
    expect(liveItems(repository.get("films")!).map((item) => item.title)).not.toContain("Dune");
  });
});

describe("BoardPage: the editor's credits on a house list", () => {
  // A board for the house opens only for staff: the one here is, as the backend said already.
  beforeEach(() => {
    resetModeratorForTests();
    noteReports("me", []);
  });
  afterEach(resetModeratorForTests);
  const POSTER = "https://image.tmdb.org/t/p/w500/witch.jpg";
  const pictured = () => {
    const next = uids();
    const b = addToPool(
      { ...newBoard("films", "Films", 100, next), category: "film_tv" },
      [
        {
          title: "The Witch",
          imageUrl: POSTER,
          attribution: { source: "tmdb", id: "tmdb:movie:2" },
        },
      ],
      100,
      next,
    );
    return b;
  };
  const sending = (): HouseSending => ({
    publish: vi.fn(() => Promise.resolve({ id: "H1", topicId: null })),
    replace: vi.fn((id: string) => Promise.resolve({ id, topicId: null })),
    load: vi.fn(() => Promise.reject(new ApiFailure({ kind: "offline" }))),
  });
  const aboutOf = async (name: string) => {
    await userEvent.pointer({ keys: "[MouseRight]", target: screen.getByRole("button", { name }) });
    const menu = screen.getByRole("menu", { name });
    await userEvent.click(within(menu).getByRole("menuitem", { name: "About the picture" }));
    return screen.getByRole("dialog", { name });
  };

  it("credits a card's picture in About the picture, and sends it with the update", async () => {
    const houseRepository = boardsRepository(memoryStore());
    houseRepository.save(pictured());
    const houseStore = memoryStore();
    linkToHouse("films", "H1", houseStore);
    const house = sending();
    open(boardsRepository(memoryStore()), "/b/films", {
      house,
      houseStore,
      houseRepository,
      account: member,
    });

    const about = await aboutOf("The Witch");
    await userEvent.click(within(about).getByRole("button", { name: "Add credit" }));
    expect(within(about).getByRole("button", { name: "Save credit" })).toBeDisabled();
    await userEvent.type(within(about).getByRole("textbox", { name: "Author" }), "Jane");
    await userEvent.selectOptions(within(about).getByRole("combobox", { name: "Licence" }), [
      "CC BY 4.0",
    ]);
    await userEvent.type(
      within(about).getByRole("textbox", { name: "Source link" }),
      "https://site.test/witch",
    );
    await userEvent.click(within(about).getByRole("button", { name: "Save credit" }));
    expect(about).toHaveTextContent("Jane");
    expect(within(about).getByRole("button", { name: "Edit credit" })).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");

    const credit = {
      source: "tmdb",
      id: "tmdb:movie:2",
      manual: true,
      author: "Jane",
      license: "CC BY 4.0",
      licenseUrl: "https://creativecommons.org/licenses/by/4.0/",
      link: "https://site.test/witch",
    };
    expect(liveItems(houseRepository.get("films")!)[0]?.attribution).toEqual(credit);
    await userEvent.click(screen.getByRole("button", { name: "Update house list" }));
    await screen.findByText("House list updated");
    expect(vi.mocked(house.replace).mock.calls[0]?.[1].items[0]?.attribution).toEqual(credit);
  });

  it("shows the author and licence the server read from the credit's page once the update is back", async () => {
    const houseRepository = boardsRepository(memoryStore());
    houseRepository.save(pictured());
    const houseStore = memoryStore();
    linkToHouse("films", "H1", houseStore);
    const page = "https://commons.wikimedia.org/wiki/File:Witch.jpg";
    const filled = {
      source: "tmdb",
      id: "tmdb:movie:2",
      manual: true,
      author: "Jane Roe",
      license: "CC BY-SA 4.0",
      licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/",
      link: page,
    };
    const house = sending();
    vi.mocked(house.replace).mockImplementation((id: string) =>
      Promise.resolve({
        id,
        topicId: null,
        revision: 3,
        list: {
          id,
          revision: 3,
          items: [{ title: "The Witch", imageUrl: POSTER, tierIndex: null, attribution: filled }],
        } as unknown as PublishedList,
      }),
    );
    open(boardsRepository(memoryStore()), "/b/films", {
      house,
      houseStore,
      houseRepository,
      account: member,
    });

    const about = await aboutOf("The Witch");
    await userEvent.click(within(about).getByRole("button", { name: "Add credit" }));
    await userEvent.type(within(about).getByRole("textbox", { name: "Source link" }), page);
    await userEvent.click(within(about).getByRole("button", { name: "Save credit" }));
    await userEvent.keyboard("{Escape}");
    expect(liveItems(houseRepository.get("films")!)[0]?.attribution?.author).toBeUndefined();

    await userEvent.click(screen.getByRole("button", { name: "Update house list" }));
    await screen.findByText("House list updated");
    expect(liveItems(houseRepository.get("films")!)[0]?.attribution).toEqual(filled);
    expect(hasUnsentEdits(houseRepository.get("films")!, houseStore)).toBe(false);
    expect(await aboutOf("The Witch")).toHaveTextContent("Jane Roe");
  });

  // Marketing, 20.11.2026: the draft kept the editor's own photos after
  // Update; the backend swept them, and its cards and duel went empty.
  it("points the editor's own photos at the list's copies once the update is back", async () => {
    const own = `https://firebasestorage.googleapis.com/v0/b/bucket/o/${encodeURIComponent("users/ed/pictures/p1")}?alt=media`;
    const copy = `https://firebasestorage.googleapis.com/v0/b/bucket/o/${encodeURIComponent("published/H1/p1")}?alt=media`;
    const next = uids();
    const houseRepository = boardsRepository(memoryStore());
    houseRepository.save(
      addToPool(
        { ...newBoard("films", "Films", 100, next), category: "film_tv" },
        [{ title: "The Witch", imageUrl: own, pictureId: "p1" }],
        100,
        next,
      ),
    );
    const houseStore = memoryStore();
    linkToHouse("films", "H1", houseStore);
    const house = sending();
    vi.mocked(house.replace).mockImplementation((id: string) =>
      Promise.resolve({
        id,
        topicId: null,
        revision: 3,
        list: {
          id,
          revision: 3,
          coverImageUrl: null,
          items: [{ title: "The Witch", imageUrl: copy, tierIndex: null }],
        } as unknown as PublishedList,
      }),
    );
    open(boardsRepository(memoryStore()), "/b/films", {
      house,
      houseStore,
      houseRepository,
      account: member,
    });

    await userEvent.click(await screen.findByRole("button", { name: "Update house list" }));
    await screen.findByText("House list updated");
    expect(vi.mocked(house.replace).mock.calls[0]?.[1].items[0]?.pictureId).toBe("p1");
    expect(liveItems(houseRepository.get("films")!)[0]).toMatchObject({
      pictureId: null,
      imageUrl: copy,
    });
    expect(hasUnsentEdits(houseRepository.get("films")!, houseStore)).toBe(false);
  });

  it("credits the cover of one picture in the Cover window", async () => {
    const houseRepository = boardsRepository(memoryStore());
    houseRepository.save({ ...pictured(), coverImageUrls: [POSTER], coverImageUrl: POSTER });
    const houseStore = memoryStore();
    linkToHouse("films", "H1", houseStore);
    const house = sending();
    open(boardsRepository(memoryStore()), "/b/films", {
      house,
      houseStore,
      houseRepository,
      account: member,
    });

    await screen.findByRole("region", { name: "House list" });
    const settings = await openCover();
    const panel = settings.getByRole("region", { name: "About the cover picture" });
    await userEvent.click(within(panel).getByRole("button", { name: "Add credit" }));
    await userEvent.type(
      within(panel).getByRole("textbox", { name: "Source link" }),
      "https://www.flickr.com/photos/someone/123/",
    );
    expect(panel).toHaveTextContent("Author and licence will be read from this page");
    await userEvent.click(within(panel).getByRole("button", { name: "Save credit" }));
    expect(within(panel).getByRole("link", { name: "flickr.com" })).toBeInTheDocument();
    await userEvent.click(settings.getByRole("button", { name: "Done" }));

    await userEvent.click(screen.getByRole("button", { name: "Update house list" }));
    await screen.findByText("House list updated");
    expect(vi.mocked(house.replace).mock.calls[0]?.[1].coverAttribution).toEqual({
      manual: true,
      link: "https://www.flickr.com/photos/someone/123/",
    });
  });

  it("credits a card's picture from the ranked list too, and takes the credit off", async () => {
    const houseRepository = boardsRepository(memoryStore());
    houseRepository.save(setDisplayMode(pictured(), "FLAT_RANKED", 100));
    const houseStore = memoryStore();
    linkToHouse("films", "H1", houseStore);
    open(boardsRepository(memoryStore()), "/b/films", {
      account: member,
      house: sending(),
      houseStore,
      houseRepository,
    });
    await userEvent.click(await screen.findByRole("button", { name: /cards? left/ }));
    await userEvent.click(screen.getByRole("button", { name: /The Witch/ }));
    const sheet = screen.getByRole("dialog", { name: "The Witch" });
    await userEvent.click(within(sheet).getByRole("button", { name: "About the picture" }));
    const about = screen.getByRole("dialog", { name: "The Witch" });
    await userEvent.click(within(about).getByRole("button", { name: "Add credit" }));
    await userEvent.selectOptions(within(about).getByRole("combobox", { name: "Licence" }), [
      "Public domain",
    ]);
    await userEvent.type(
      within(about).getByRole("textbox", { name: "Source link" }),
      "https://site.test/witch",
    );
    await userEvent.click(within(about).getByRole("button", { name: "Save credit" }));
    expect(liveItems(houseRepository.get("films")!)[0]?.attribution).toMatchObject({
      manual: true,
      license: "Public domain",
    });
    await userEvent.click(within(about).getByRole("button", { name: "Edit credit" }));
    await userEvent.click(within(about).getByRole("button", { name: "Remove credit" }));
    expect(liveItems(houseRepository.get("films")!)[0]?.attribution).toEqual({
      source: "tmdb",
      id: "tmdb:movie:2",
      link: "https://site.test/witch",
      manual: false,
    });
  });

  it("offers no editing on a board of one's own, for a card or the cover", async () => {
    const repository = boardsRepository(memoryStore());
    const b = pictured();
    repository.save({
      ...b,
      items: b.items.map((item) => ({
        ...item,
        attribution: { source: "tmdb", link: "https://www.themoviedb.org/movie/2" },
      })),
    });
    open(repository, "/b/films");
    const about = await aboutOf("The Witch");
    expect(within(about).queryByRole("button", { name: "Add credit" })).toBeNull();
    expect(within(about).queryByRole("button", { name: "Edit credit" })).toBeNull();
    await userEvent.keyboard("{Escape}");

    // Nor for its cover.
    repository.save({
      ...repository.get("films")!,
      coverImageUrls: [POSTER],
      coverImageUrl: POSTER,
    });
    const settings = await openCover();
    expect(settings.getByText("One picture, the whole cover")).toBeInTheDocument();
    expect(settings.queryByRole("region", { name: "About the cover picture" })).toBeNull();
  });
});

describe("a picture search from the list", () => {
  it("says the list's section always, and its topic once the backend knows it", async () => {
    const repository = boardsRepository(memoryStore());
    repository.save({
      ...filmBoard(),
      category: "film_tv",
      topic: { id: "space-films", name: "Space films" },
    });
    const find = vi.fn<FindPictures>(async () => ({
      items: [],
      hasMore: false,
      notices: [],
      rest: false,
    }));
    open(repository, "/b/films", { find });
    fireEvent.change(await screen.findByRole("textbox", { name: "Add a card" }), {
      target: { value: "dune" },
    });
    await waitFor(() => expect(find).toHaveBeenCalled());
    expect(find.mock.calls[0]?.[0]).toMatchObject({
      q: "dune",
      section: "film_tv",
      topic: "space-films",
    });
  });

  it("sends no topic the backend has not seen yet", async () => {
    const repository = boardsRepository(memoryStore());
    repository.save({
      ...filmBoard(),
      category: "film_tv",
      topic: { id: null, name: "Space films" },
    });
    const find = vi.fn<FindPictures>(async () => ({
      items: [],
      hasMore: false,
      notices: [],
      rest: false,
    }));
    open(repository, "/b/films", { find });
    fireEvent.change(await screen.findByRole("textbox", { name: "Add a card" }), {
      target: { value: "dune" },
    });
    await waitFor(() => expect(find).toHaveBeenCalled());
    expect(find.mock.calls[0]?.[0]).toMatchObject({ section: "film_tv" });
    expect(find.mock.calls[0]?.[0]).not.toHaveProperty("topic");
  });
});

describe("BoardPage: usage statistics", () => {
  beforeAll(() => loadPlayScreens());
  afterEach(() => vi.restoreAllMocks());

  /** Five cards, four of them in S and the last one, Heat, still in the pool. */
  const fiveBoard = (placed = 4) => {
    const next = uids();
    const b = addToPool(
      newBoard("films", "Films", 100, next),
      ["Ex Machina", "The Witch", "Climax", "Alien", "Heat"].map((title) => ({
        title,
        imageUrl: null,
      })),
      100,
      next,
    );
    return arrangeItems(
      b,
      [
        liveItems(b)
          .map((item) => item.uid)
          .slice(0, placed),
      ],
      100,
    );
  };
  const spies = () => ({ step: vi.spyOn(usage, "step"), count: vi.spyOn(usage, "count") });

  it("counts a new board once, at the touch that keeps it, as a tier list", async () => {
    const { step, count } = spies();
    const repository = boardsRepository(memoryStore());
    open(repository, "/b/fresh?new=777");
    expect(step).not.toHaveBeenCalled();
    await rename("Ramen");
    expect(repository.get("fresh")).not.toBeNull();
    expect(step.mock.calls).toEqual([["first_board"]]);
    expect(count.mock.calls).toEqual([["board.tier"]]);
    // Kept already: a card added after is a card, not another board.
    await userEvent.type(screen.getByRole("textbox", { name: "Add a card" }), "Heat{Enter}");
    expect(step.mock.calls).toEqual([["first_board"], ["first_card"]]);
    expect(count.mock.calls).toEqual([["board.tier"]]);
  });

  it("counts no board made when a kept one is changed", async () => {
    const { step, count } = spies();
    const repository = boardsRepository(memoryStore());
    repository.save(filmBoard());
    open(repository, "/b/films");
    await userEvent.click(screen.getByRole("button", { name: "The Witch" }));
    await userEvent.keyboard("2");
    expect(step).not.toHaveBeenCalledWith("first_board");
    expect(count).not.toHaveBeenCalled();
    // Two of three placed: not finished.
    expect(step).not.toHaveBeenCalledWith("full_list");
  });

  it("finishes the list when the last of five cards leaves the pool", async () => {
    const { step } = spies();
    const repository = boardsRepository(memoryStore());
    repository.save(fiveBoard());
    open(repository, "/b/films");
    expect(step).not.toHaveBeenCalledWith("full_list");
    await userEvent.click(screen.getByRole("button", { name: "Heat" }));
    await userEvent.keyboard("2");
    const kept = repository.get("films")!;
    expect(itemsIn(kept, poolTier(kept)!.uid)).toHaveLength(0);
    expect(step).toHaveBeenCalledWith("full_list");
  });

  it("finishes the list from the ranked list's move sheet too", async () => {
    const { step } = spies();
    const repository = boardsRepository(memoryStore());
    repository.save(setDisplayMode(fiveBoard(), "FLAT_RANKED", 100));
    open(repository, "/b/films");
    await userEvent.click(screen.getByRole("button", { name: "1 card left" }));
    const pool = within(screen.getByRole("region", { name: "1 card left" }));
    await userEvent.click(pool.getByRole("button", { name: "Heat" }));
    const sheet = within(screen.getByRole("dialog", { name: "Heat" }));
    await userEvent.click(sheet.getByRole("button", { name: "B" }));
    expect(step).toHaveBeenCalledWith("full_list");
  });

  it("finishes the list when a game puts the last cards on the board", async () => {
    const { step, count } = spies();
    const repository = boardsRepository(memoryStore());
    repository.save(fiveBoard(0));
    open(repository, "/b/films");
    await userEvent.click(screen.getByRole("button", { name: /^Play/ }));
    await userEvent.click(screen.getByRole("radio", { name: /King of the hill/ }));
    await userEvent.click(screen.getByRole("button", { name: /^Start/ }));
    expect(count).toHaveBeenCalledWith("game.king.start");
    for (let duel = 1; duel <= 4; duel++) {
      await screen.findByText(duel === 4 ? "Last duel" : `Duel ${duel} of 4`, {
        selector: "[aria-live] *, [aria-live]",
      });
      const [left] = await screen.findAllByRole("button", { name: /^Pick / });
      await userEvent.click(left!);
    }
    await screen.findByRole("dialog", { name: "Your ranking is ready" }, { timeout: 3000 });
    expect(count).toHaveBeenCalledWith("game.king.done");
    expect(step).toHaveBeenCalledWith("first_game");
    expect(step).toHaveBeenCalledWith("full_list");
  });

  it("says the list published once it is out, and not for an update", async () => {
    const { step } = spies();
    const repository = boardsRepository(memoryStore());
    repository.save({ ...filmBoard(), category: "film_tv" });
    const publishing: PublishingDeps = {
      ...noPublishing,
      publish: vi.fn(() => Promise.resolve({ id: "L1" })),
      republish: vi.fn(() => Promise.resolve({ id: "L1", topicId: null })),
    };
    open(repository, "/b/films", { publishing, account: member });
    await userEvent.click(headerPublish()!);
    await userEvent.click(within(publishWindow()).getByRole("button", { name: "Publish" }));
    await waitFor(() => expect(said()).toHaveTextContent(/^Your list is live/));
    expect(step.mock.calls).toEqual([["published"]]);

    // Changed and sent again: an update, no list of its own.
    await userEvent.click(screen.getByRole("button", { name: "The Witch" }));
    await userEvent.keyboard("2");
    await waitFor(() => expect(headerPublish()).toHaveAccessibleName("Update"));
    await userEvent.click(headerPublish()!);
    await waitFor(() => expect(publishing.republish).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(headerPublish()).toHaveTextContent("Updated"));
    expect(step.mock.calls).toEqual([["published"]]);
  });

  it("says nothing published when the publish is refused", async () => {
    const { step } = spies();
    const repository = boardsRepository(memoryStore());
    repository.save({ ...filmBoard(), category: "film_tv" });
    open(repository, "/b/films", { account: member });
    await userEvent.click(headerPublish()!);
    await userEvent.click(within(publishWindow()).getByRole("button", { name: "Publish" }));
    await waitFor(() =>
      expect(within(publishWindow()).getByRole("button", { name: "Publish" })).toBeEnabled(),
    );
    expect(step).not.toHaveBeenCalledWith("published");
  });

  it("counts a picture put on a card from a link, and one's own photo dropped on it", async () => {
    const { count } = spies();
    const repository = boardsRepository(memoryStore());
    repository.save(filmBoard());
    const linkWeb = vi.fn<LinkKeep>(async (ask) => ({
      imageUrl: ask.url,
      pictureId: "p1",
      attribution: { source: "web" },
      credit: null,
      quota: null,
    }));
    const upload = vi.fn<Upload>(async (file) => ({
      pictureId: file.name,
      previewUrl: `https://dl.test/${file.name}`,
    }));
    open(repository, "/b/films", { account: member, linkWeb, upload });
    fireEvent.drop(screen.getByRole("button", { name: "The Witch" }), {
      dataTransfer: {
        types: ["text/uri-list"],
        files: [],
        getData: (type: string) => (type === "text/uri-list" ? "https://img.test/witch.jpg" : ""),
      },
    });
    await screen.findByText("Picture changed on “The Witch”");
    expect(count.mock.calls).toEqual([["picture.link"]]);
    fireEvent.drop(screen.getByRole("button", { name: "Climax" }), {
      dataTransfer: {
        types: ["Files"],
        files: [new File(["c"], "climax.png", { type: "image/png" })],
        getData: () => "",
      },
    });
    await screen.findByText("Picture changed on “Climax”");
    expect(count.mock.calls).toEqual([["picture.link"], ["picture.own"]]);
  });
});

import { actionAuth, actionUser, deferred } from "../test/actionAccount";

vi.mock("../lib/firebase", async (original) => ({
  ...(await original<typeof import("../lib/firebase")>()),
  getFirebaseAuth: () => actionAuth,
}));
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider, type InitialEntry } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RankingsPage, ReaderRanking } from "../api/community";
import { ApiFailure } from "../api/errors";
import type { PublishedList } from "../api/types";
import { routes } from "../app/routes";
import { SessionContext, type Session } from "../app/session";
import { useHiddenStoreForTests } from "../features/community/useHidden";
import { itemsIn, rankedTiers } from "../features/boards/model";
import { boards } from "../features/boards/owners";
import { boardFromList } from "../features/boards/publish";
import { keepUnsaved, seenOf } from "../features/boards/unsavedVersion";
import { localStorageStore, memoryStore } from "../lib/storage";
import { setStrings, strings } from "../strings";
import ru from "../strings/locales/ru";
import uk from "../strings/locales/uk";
import { apiPicture } from "../test/addresses";

const mocks = vi.hoisted(() => ({
  loadList: vi.fn<(id: string) => Promise<PublishedList>>(),
  loadListRankings: vi.fn<(id: string, after: string | null) => Promise<RankingsPage>>(),
  withdrawListRanking: vi.fn<(id: string) => Promise<void>>(),
  keepListRanking:
    vi.fn<
      (
        list: Pick<PublishedList, "id" | "items" | "tiers">,
        rows: readonly (readonly number[])[],
      ) => Promise<ReaderRanking & { created?: boolean }>
    >(),
  loadListAsWritten: vi.fn<(id: string) => Promise<PublishedList>>(),
  likeListRanking:
    vi.fn<(listId: string, uid: string, like: boolean) => Promise<{ likedByMe: boolean }>>(),
  reportSubject: vi.fn<(target: unknown, request: unknown) => Promise<void>>(),
  signIn: vi.fn(async () => ({ kind: "cancelled" as const })),
}));
vi.mock("../lib/api", async () => ({
  ...(await import("../test/apiMock")).apiStubs(),
  loadList: mocks.loadList,
  loadListRankings: mocks.loadListRankings,
  withdrawListRanking: mocks.withdrawListRanking,
  keepListRanking: mocks.keepListRanking,
  loadListAsWritten: mocks.loadListAsWritten,
  likeListRanking: mocks.likeListRanking,
  reportSubject: mocks.reportSubject,
  followState: vi.fn(async () => ({ following: false, followers: 0 })),
}));

const list: PublishedList = {
  id: "abc",
  title: "Every A24 film, ranked",
  authorUid: "u1",
  authorName: "danylo",
  authorPhotoUrl: null,
  category: "film_tv",
  itemCount: 2,
  coverImageUrl: null,
  previewImages: [],
  tierColors: [],
  updatedAt: 0,
  takeCount: 40,
  rankingCount: 12,
  tiers: [{ label: "S", caption: null, colorLight: "#b03a32", colorDark: "#f1948c" }],
  items: [
    { title: "Ex Machina", imageUrl: null, tierIndex: 0 },
    { title: "The Witch", imageUrl: null, tierIndex: null },
  ],
};

const reader = (uid: string, name: string, extra: Partial<ReaderRanking> = {}): ReaderRanking => ({
  uid,
  authorName: name,
  authorPhotoUrl: null,
  // The Witch where the author left a gap, under a word of the reader's own.
  // Kept before the order inside a tier was: no rows, the arrangement is read.
  arrangement: [null, 0],
  rows: [],
  tierLabels: ["Best"],
  updatedAtMs: Date.now(),
  mine: false,
  ...extra,
});

const me = reader("u9", "Reader", { mine: true, arrangement: [0, 0], tierLabels: [] });
const olena = reader("u5", "olena");

const member: Session["account"] = {
  kind: "signedIn",
  uid: "u9",
  displayName: "Reader",
  photoUrl: null,
};

const openAs = (account: Session["account"] = member, entries: InitialEntry[] = ["/l/abc"]) => {
  actionAuth.currentUser = actionUser(account?.uid ?? "guest");
  const router = createMemoryRouter(routes, {
    initialEntries: entries,
    initialIndex: entries.length - 1,
  });
  render(
    <SessionContext.Provider
      value={{
        account,
        signIn: mocks.signIn,
        signOut: async () => undefined,
        refresh: () => undefined,
      }}
    >
      <RouterProvider router={router} />
    </SessionContext.Provider>,
  );
  return router;
};

/** Who ranked the list is a line of the ⋮ menu, the one place the number is said. */
const openSheet = async () => {
  await userEvent.click(await screen.findByLabelText("More about this list"));
  await userEvent.click(screen.getByRole("button", { name: "Rankings · 12" }));
  return screen.getByRole("dialog", { name: "Rankings" });
};

/** Each row's words, in order: the name, its pill, its button. */
const rowsOf = (sheet: HTMLElement) =>
  within(sheet)
    .getAllByRole("listitem")
    .map((row) =>
      [...row.querySelectorAll(".rankings__name-text, .rankings__pill, .rankings__withdraw")]
        .map((part) => part.textContent)
        .join(" "),
    );

/** The strip over the board naming whose arrangement stands in for one's own, and its way back. */
const strip = (name: string) => within(screen.getByRole("region", { name: `${name}’s ranking` }));
const noStrip = () => screen.queryByRole("region", { name: /’s ranking$/ }) === null;

/** The menu's line, pressed: "Start from scratch" makes a version of one's own. */
const fromMenu = async (line: string) => {
  const more = await screen.findByLabelText("More about this list");
  await userEvent.click(more);
  // The menu's own: on the author's board the bar has a Start from scratch too.
  await userEvent.click(within(more.closest("details")!).getByRole("button", { name: line }));
};

/** The version tabs' one named so (Coordinator 22.12, Codex 4: as the app). */
const versionTab = (name: string) =>
  within(screen.getByRole("tablist", { name: "Whose arrangement to show" })).getByRole("tab", {
    name,
  });

beforeEach(() => {
  mocks.loadList.mockReset();
  mocks.loadList.mockResolvedValue(list);
  mocks.loadListRankings.mockReset();
  mocks.loadListRankings.mockResolvedValue({ rankings: [me, olena], nextCursor: null });
  mocks.withdrawListRanking.mockReset();
  mocks.withdrawListRanking.mockResolvedValue(undefined);
  mocks.keepListRanking.mockReset();
  mocks.keepListRanking.mockResolvedValue({ ...me, rows: [[0, 1]], created: true });
  mocks.loadListAsWritten.mockReset();
  mocks.loadListAsWritten.mockResolvedValue(list);
  mocks.likeListRanking.mockReset();
  mocks.likeListRanking.mockImplementation(async (_l, _u, like) => ({ likedByMe: like }));
  mocks.reportSubject.mockReset();
  mocks.signIn.mockClear();
  useHiddenStoreForTests(memoryStore());
});

describe("ListPage rankings", () => {
  // A house list placed by nobody is nobody's ranking (the Designer's rule, 20.11.2026).
  describe("a house list nobody placed", () => {
    const house: PublishedList = {
      ...list,
      authorUid: "tyl-editorial",
      authorName: "",
      rankingCount: 0,
      items: list.items.map((item) => ({ ...item, tierIndex: null })),
    };
    const openHouse = async (count: number) => {
      mocks.loadList.mockResolvedValue({ ...house, rankingCount: count });
      openAs();
      await userEvent.click(await screen.findByLabelText("More about this list"));
      await userEvent.click(screen.getByRole("button", { name: `Rankings · ${count}` }));
      return screen.getByRole("dialog", { name: "Rankings" });
    };

    it("has no author's row, and says so when nobody has shown one either", async () => {
      mocks.loadListRankings.mockResolvedValue({ rankings: [], nextCursor: null });
      const sheet = await openHouse(0);
      expect(
        await within(sheet).findByText(
          "No rankings yet. Save yours and it’ll be the first one here.",
        ),
      ).toBeInTheDocument();
      expect(within(sheet).queryByRole("button", { name: /^Author/ })).toBeNull();
      expect(within(sheet).queryByRole("separator")).toBeNull();
      // Nothing to count in the head either.
      expect(screen.queryByText(/see how others placed them/)).toBeNull();
    });

    it("lists the readers' rankings alone, and the head counts only them", async () => {
      const sheet = await openHouse(1);
      expect(await within(sheet).findByRole("button", { name: /^olena/ })).toBeInTheDocument();
      expect(rowsOf(sheet)).toEqual(["Reader You Withdraw", "olena"]);
      expect(within(sheet).queryByRole("separator")).toBeNull();
      expect(within(sheet).queryByText(/No rankings yet/)).toBeNull();
      expect(
        screen.getByRole("button", { name: /1 ranking — see how others placed them/ }),
      ).toBeInTheDocument();
    });
  });

  it("lists the author with a pill, then everyone in the server's order, one's own with You and Withdraw, under a title without a number", async () => {
    openAs();
    const sheet = await openSheet();
    // The title cannot disagree with the menu's line: it has no number of its own.
    expect(within(sheet).getByRole("heading", { level: 2 })).toHaveTextContent(/^Rankings$/);
    expect(await within(sheet).findByRole("button", { name: /^olena/ })).toBeInTheDocument();
    expect(mocks.loadListRankings).toHaveBeenCalledWith("abc", null);
    expect(rowsOf(sheet)).toEqual(["danylo Author", "Reader You Withdraw", "olena"]);
    // The author's is the one on the board.
    expect(within(sheet).getByRole("button", { name: /^danylo/ })).toHaveAttribute(
      "aria-current",
      "true",
    );
    expect(within(sheet).getByRole("button", { name: "Withdraw" })).toHaveClass(
      "rankings__withdraw",
    );
  });

  it("shows a reader's placing in the left half, by name, and the cross goes back to the author's", async () => {
    openAs();
    const sheet = await openSheet();
    await userEvent.click(await within(sheet).findByRole("button", { name: /^olena/ }));
    expect(screen.queryByRole("dialog")).toBeNull();
    // The sheet came from the menu, which closed behind it: its button has the focus back.
    expect(screen.getByLabelText("More about this list")).toHaveFocus();

    // No version of one's own yet: her placing is the board to start one from, named over it.
    expect(strip("olena").getByText("olena’s ranking")).toBeInTheDocument();
    const board = screen.getByRole("region", { name: "olena" });
    // Their tier word, their placing: The Witch where the author had nothing.
    expect(within(board).getByRole("list", { name: "Best" })).toHaveTextContent("The Witch");
    // Ex Machina, which they left unranked, is in their pool, off the tiers.
    expect(board.querySelector(".board")).not.toHaveTextContent("Ex Machina");
    expect(board.querySelector(".pool")).toHaveTextContent("Ex Machina");

    // The sheet remembers whose is on the board and does not ask again.
    const again = await openSheet();
    expect(within(again).getByRole("button", { name: /^olena/ })).toHaveAttribute(
      "aria-current",
      "true",
    );
    expect(mocks.loadListRankings).toHaveBeenCalledTimes(1);
    await userEvent.click(within(again).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).toBeNull();

    await userEvent.click(strip("olena").getByRole("button", { name: "Back to danylo’s ranking" }));
    expect(noStrip()).toBe(true);
    expect(screen.getByRole("region", { name: "Their ranking" })).toHaveTextContent("Ex Machina");
  });

  it("shows a reader's cards in the order they left them inside a tier", async () => {
    mocks.loadListRankings.mockResolvedValue({
      rankings: [reader("u5", "olena", { arrangement: [0, 0], rows: [[1, 0]] })],
      nextCursor: null,
    });
    openAs();
    await userEvent.click(await within(await openSheet()).findByRole("button", { name: /^olena/ }));
    const best = within(screen.getByRole("region", { name: "olena" })).getByRole("list", {
      name: "Best",
    });
    expect(
      within(best)
        .getAllByRole("button")
        .map((card) => card.getAttribute("aria-label") ?? card.textContent),
    ).toEqual(["The Witch", "Ex Machina"]);
  });

  it("starts Mine from a reader's placing when a card is moved on it", async () => {
    localStorage.clear();
    mocks.loadList.mockResolvedValue({
      ...list,
      tiers: [
        ...list.tiers,
        { label: "A", caption: null, colorLight: "#c06a25", colorDark: "#e9a867" },
      ],
    });
    mocks.loadListRankings.mockResolvedValue({
      rankings: [reader("u5", "olena", { tierLabels: ["Best", "Fine"] })],
      nextCursor: null,
    });
    openAs();
    await userEvent.click(await within(await openSheet()).findByRole("button", { name: /^olena/ }));
    const board = screen.getByRole("region", { name: "olena" });
    await userEvent.click(within(board).getByRole("button", { name: "The Witch" }));
    // Her words for the tiers on her board.
    await userEvent.click(screen.getByRole("button", { name: "Place The Witch in Fine" }));
    // Her placing, The Witch moved, in Mine: Ex Machina, which she left out, waits in the pool.
    // Mine is what was on screen, her tier words included, as in the app.
    const yours = screen.getByRole("region", { name: "Your ranking" });
    expect(within(yours).getByRole("list", { name: "Fine" })).toHaveTextContent("The Witch");
    expect(within(yours).getByRole("list", { name: "Best" })).not.toHaveTextContent("Ex Machina");
    expect(within(yours).queryByRole("list", { name: "A" })).toBeNull();
    expect(versionTab("Yours · Unsaved")).toHaveAttribute("aria-selected", "true");

    // Saved, the board keeps her words with the arrangement.
    await userEvent.click(screen.getAllByRole("button", { name: "Save my version" })[0]!);
    const [saved] = boards.all();
    expect(rankedTiers(saved!).map((tier) => tier.label)).toEqual(["Best", "Fine"]);
    const fine = rankedTiers(saved!)[1]!;
    expect(itemsIn(saved!, fine.uid).map((item) => item.title)).toEqual(["The Witch"]);
    localStorage.clear();
  });

  it("keeps a reader's tier words in Mine on the next visit", async () => {
    localStorage.clear();
    mocks.loadList.mockResolvedValue({
      ...list,
      tiers: [
        ...list.tiers,
        { label: "A", caption: null, colorLight: "#c06a25", colorDark: "#e9a867" },
      ],
    });
    mocks.loadListRankings.mockResolvedValue({
      rankings: [reader("u5", "olena", { tierLabels: ["", "Fine"] })],
      nextCursor: null,
    });
    openAs();
    await userEvent.click(await within(await openSheet()).findByRole("button", { name: /^olena/ }));
    const board = screen.getByRole("region", { name: "olena" });
    await userEvent.click(within(board).getByRole("button", { name: "The Witch" }));
    await userEvent.click(screen.getByRole("button", { name: "Place The Witch in Fine" }));
    await userEvent.click(screen.getAllByRole("button", { name: "Save my version" })[0]!);
    cleanup();

    // Begun here, the page opens on Mine.
    openAs();
    const yours = await screen.findByRole("region", { name: "Your ranking" });
    // A tier she left without a word keeps the list's.
    expect(within(yours).getByRole("list", { name: "S" })).toBeInTheDocument();
    expect(within(yours).getByRole("list", { name: "Fine" })).toHaveTextContent("The Witch");
    localStorage.clear();
  });

  it("shows a reader's placing beside one's own version read-only, the author's from the sheet's first row, and goes back", async () => {
    openAs();
    await fromMenu("Start from scratch");
    await userEvent.click(await within(await openSheet()).findByRole("button", { name: /^olena/ }));
    // One's own version stays as it is: her placing is only looked at, on the first tab, named.
    expect(versionTab("olena’s ranking")).toHaveAttribute("aria-selected", "true");
    expect(noStrip()).toBe(true);
    expect(screen.queryByRole("region", { name: "Your ranking" })).toBeNull();
    expect(screen.getByRole("region", { name: "olena" })).toHaveTextContent("The Witch");
    await userEvent.click(within(await openSheet()).getByRole("button", { name: /^danylo/ }));
    expect(screen.getByRole("region", { name: "Their ranking" })).toBeInTheDocument();
    expect(versionTab("Author’s ranking")).toHaveAttribute("aria-selected", "true");
    await userEvent.click(versionTab("Yours · Unsaved"));
    expect(noStrip()).toBe(true);
    expect(screen.getByRole("region", { name: "Your ranking" })).toHaveTextContent("2 cards left");
  });

  it("checks the arrangement on the board: one's own while it is shown (artboard 36)", async () => {
    openAs();
    await fromMenu("Start from scratch");
    const sheet = await openSheet();
    expect(await within(sheet).findByRole("button", { name: /^Reader/ })).toHaveAttribute(
      "aria-current",
      "true",
    );
    expect(within(sheet).getByRole("button", { name: /^danylo/ })).not.toHaveAttribute(
      "aria-current",
    );
    // The author's row stands apart from the readers' the menu counts.
    expect(within(sheet).getByRole("separator")).toBeInTheDocument();
  });

  it("asks before withdrawing one's own, in the sheet, and takes it down", async () => {
    openAs();
    const sheet = await openSheet();
    await userEvent.click(await within(sheet).findByRole("button", { name: "Withdraw" }));
    const ask = within(sheet).getByRole("group", { name: "Withdraw your ranking?" });
    expect(ask).toHaveTextContent("It leaves this list’s rankings.");
    expect(within(ask).getByRole("button", { name: "Cancel" })).toHaveFocus();
    await userEvent.click(within(ask).getByRole("button", { name: "Cancel" }));
    expect(within(sheet).queryByRole("group", { name: "Withdraw your ranking?" })).toBeNull();
    expect(mocks.withdrawListRanking).not.toHaveBeenCalled();

    await userEvent.click(within(sheet).getByRole("button", { name: "Withdraw" }));
    await userEvent.click(
      within(within(sheet).getByRole("group")).getByRole("button", { name: "Withdraw" }),
    );
    expect(mocks.withdrawListRanking).toHaveBeenCalledWith("abc");
    expect(rowsOf(sheet)).toEqual(["danylo Author", "olena"]);
    expect(within(sheet).queryByRole("alert")).toBeNull();
  });

  it("puts one's own back and says so when the withdrawal does not go through", async () => {
    mocks.withdrawListRanking.mockRejectedValueOnce(new ApiFailure({ kind: "unavailable" }));
    openAs();
    const sheet = await openSheet();
    await userEvent.click(await within(sheet).findByRole("button", { name: "Withdraw" }));
    await userEvent.click(
      within(within(sheet).getByRole("group")).getByRole("button", { name: "Withdraw" }),
    );
    expect(await within(sheet).findByRole("alert")).toHaveTextContent(
      "Couldn’t withdraw your ranking. Try again.",
    );
    expect(rowsOf(sheet)[1]).toBe("Reader You Withdraw");
  });

  it("shows the author's again when the placing on the board is the one withdrawn", async () => {
    openAs();
    await userEvent.click(
      await within(await openSheet()).findByRole("button", { name: /^Reader\s*You/ }),
    );
    expect(screen.getByRole("region", { name: "Reader" })).toBeInTheDocument();
    const sheet = await openSheet();
    await userEvent.click(within(sheet).getByRole("button", { name: "Withdraw" }));
    await userEvent.click(
      within(within(sheet).getByRole("group")).getByRole("button", { name: "Withdraw" }),
    );
    await userEvent.click(within(sheet).getByRole("button", { name: "Close" }));
    expect(screen.getByRole("region", { name: "Their ranking" })).toBeInTheDocument();
  });

  it("reads everyone else a page at a time, and leaves out what is nobody's", async () => {
    mocks.loadListRankings
      .mockResolvedValueOnce({
        rankings: [
          olena,
          // An /r/ ranking from the same shelf: no reader, no name.
          {
            updatedAtMs: 5,
            arrangement: [],
            tierLabels: [],
            mine: false,
          } as unknown as ReaderRanking,
        ],
        nextCursor: "abc_u5",
      })
      .mockRejectedValueOnce(new ApiFailure({ kind: "offline" }))
      .mockResolvedValueOnce({ rankings: [olena, reader("u6", "maks")], nextCursor: null });
    openAs();
    const sheet = await openSheet();
    await userEvent.click(await within(sheet).findByRole("button", { name: "Show more" }));
    expect(await within(sheet).findByRole("alert")).toHaveTextContent("Could not load more.");
    // Never disabled while it loads, so the keyboard is still on it after a failure.
    expect(within(sheet).getByRole("button", { name: "Show more" })).toHaveFocus();
    await userEvent.click(within(sheet).getByRole("button", { name: "Show more" }));
    expect(await within(sheet).findByRole("button", { name: /^maks/ })).toBeInTheDocument();
    // The page's first new reader takes the focus; the button is gone with the last page.
    expect(within(sheet).getByRole("button", { name: /^maks/ })).toHaveFocus();
    expect(mocks.loadListRankings).toHaveBeenLastCalledWith("abc", "abc_u5");
    // olena came twice and is listed once; the shelf's stray is not listed at all.
    expect(rowsOf(sheet)).toHaveLength(3);
    expect(within(sheet).queryByRole("button", { name: "Show more" })).toBeNull();
  });

  it("says when the rankings could not be read, and tries again", async () => {
    mocks.loadListRankings
      .mockRejectedValueOnce(new ApiFailure({ kind: "unavailable" }))
      .mockResolvedValueOnce({ rankings: [olena], nextCursor: null });
    openAs();
    const sheet = await openSheet();
    expect(await within(sheet).findByRole("alert")).toHaveTextContent(
      "Couldn’t load the rankings.",
    );
    // The author's row is there whatever the backend says.
    expect(rowsOf(sheet)).toHaveLength(1);
    await userEvent.click(within(sheet).getByRole("button", { name: "Try again" }));
    expect(await within(sheet).findByRole("button", { name: /^olena/ })).toBeInTheDocument();
  });

  it("shows a reader's placing on a list its author never arranged, and goes back to Mine", async () => {
    mocks.loadList.mockResolvedValue({
      ...list,
      items: list.items.map((item) => ({ ...item, tierIndex: null })),
    });
    openAs();
    await screen.findByRole("region", { name: "Your ranking" });
    expect(noStrip()).toBe(true);
    await userEvent.click(await within(await openSheet()).findByRole("button", { name: /^olena/ }));
    expect(screen.getByRole("region", { name: "olena" })).toBeInTheDocument();
    // No author's arrangement to set one's own against: a strip, no tabs.
    expect(screen.queryByRole("tablist")).toBeNull();
    // Nothing of one's own placed and no copy: nothing to save yet, as in the app (nothingToSaveYet).
    expect(screen.queryByRole("button", { name: /^(Save|Open|Update)/ })).toBeNull();

    // No author's arrangement to go back to: back to one's own board.
    await userEvent.click(strip("olena").getByRole("button", { name: "Back to yours" }));
    expect(noStrip()).toBe(true);
    expect(screen.getByRole("region", { name: "Your ranking" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^(Save|Open|Update)/ })).toBeNull();
    expect(boards.all()).toHaveLength(0);
  });

  // As the app names it (20.11.2026): the house's, with the app's mark, never its editor.
  it("names TierYourLife, with the app's mark, in the first row of a house list", async () => {
    // As the backend sends a house list: no author, and saying it is the house's.
    mocks.loadList.mockResolvedValue({ ...list, authorUid: "", authorName: "", anonymous: true });
    openAs();
    const sheet = await openSheet();
    await within(sheet).findByRole("button", { name: /^olena/ });
    expect(rowsOf(sheet)[0]).toBe("TierYourLife Author");
    expect(sheet).not.toHaveTextContent("Danylo");
    expect(sheet.querySelector(".rankings__face--mark")).toHaveAttribute("src", "/mark.png");
  });

  it("lets the author look at a reader's placing of their list, and go back to their own", async () => {
    openAs({ kind: "signedIn", uid: "u1", displayName: "danylo", photoUrl: null });
    expect(await screen.findByRole("region", { name: "Your list" })).toBeInTheDocument();
    expect(noStrip()).toBe(true);
    await userEvent.click(await within(await openSheet()).findByRole("button", { name: /^olena/ }));
    expect(screen.getByRole("region", { name: "olena" })).toHaveTextContent("The Witch");
    await userEvent.click(strip("olena").getByRole("button", { name: "Back to yours" }));
    expect(screen.getByRole("region", { name: "Your list" })).toBeInTheDocument();
    expect(noStrip()).toBe(true);
  });
  it("says Someone for a reader with no name, and draws a letter or a figure where a photo cannot be", async () => {
    mocks.loadListRankings.mockResolvedValue({
      rankings: [
        reader("u1x", "", { authorPhotoUrl: "" }),
        reader("u2x", "   "),
        // The backend's stand-in for no name, marked so (audit BU12).
        reader("u3x", "Anonymous", { authorNameMissing: true }),
        reader("u4x", "😀 emoji"),
        reader("u5x", "lost face", { authorPhotoUrl: "https://lh3.example/expired" }),
      ],
      nextCursor: null,
    });
    openAs();
    const sheet = await openSheet();
    await within(sheet).findByRole("button", { name: /^lost face/ });
    expect(rowsOf(sheet).slice(1)).toEqual([
      "Someone",
      "Someone",
      "Someone",
      "😀 emoji",
      "lost face",
    ]);
    // An empty address is no picture at all.
    expect(sheet.querySelector('img[src=""]')).toBeNull();
    const emoji = within(sheet).getByRole("button", { name: /^😀 emoji/ });
    expect(emoji.querySelector(".rankings__face--initial")).toHaveTextContent(/^😀$/);
    const lost = within(sheet).getByRole("button", { name: /^lost face/ });
    fireEvent.error(lost.querySelector("img")!);
    expect(lost.querySelector("img")).toBeNull();
    expect(lost.querySelector(".rankings__face--initial")).toHaveTextContent("L");

    await userEvent.click(within(sheet).getAllByRole("button", { name: /^Someone/ })[2]!);
    expect(strip("Someone").getByText("Someone’s ranking")).toBeInTheDocument();
  });

  it("says a failed withdrawal next to the row that came back", async () => {
    mocks.withdrawListRanking.mockRejectedValueOnce(new ApiFailure({ kind: "unavailable" }));
    openAs();
    const sheet = await openSheet();
    await userEvent.click(await within(sheet).findByRole("button", { name: "Withdraw" }));
    await userEvent.click(
      within(within(sheet).getByRole("group")).getByRole("button", { name: "Withdraw" }),
    );
    const said = await within(sheet).findByRole("alert");
    const rows = within(sheet).getAllByRole("listitem");
    // Right under one's own, before everyone else.
    expect(rows[1]).toHaveTextContent(/You.*Withdraw/);
    expect(rows[2]).toContainElement(said);
  });

  it("closes the sheet on Back and stays on the list, as the app's back does", async () => {
    const router = openAs(member, ["/", "/l/abc"]);
    await openSheet();
    await act(() => router.navigate(-1));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(router.state.location.pathname).toBe("/l/abc");
    // With the sheet closed, Back leaves the list as before.
    await act(() => router.navigate(-1));
    expect(router.state.location.pathname).toBe("/");
  });

  it("keeps the reader chosen through Back, Forward and a reload", async () => {
    const router = openAs(member, ["/", "/l/abc"]);
    await userEvent.click(await within(await openSheet()).findByRole("button", { name: /^olena/ }));
    expect(router.state.location.pathname).toBe("/l/abc");
    expect(router.state.historyAction).toBe("REPLACE");

    await act(() => router.navigate(-1));
    expect(router.state.location.pathname).toBe("/");
    await act(() => router.navigate(1));
    expect(await screen.findByRole("region", { name: "olena’s ranking" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "olena" })).toHaveTextContent("The Witch");

    // A reload starts afresh from the entry's state.
    const kept = router.state.location.state;
    cleanup();
    const reloaded = openAs(member, [{ pathname: "/l/abc", state: kept }]);
    expect(await screen.findByRole("region", { name: "olena’s ranking" })).toBeInTheDocument();
    // Not one page of rankings had to be read again for it.
    expect(mocks.loadListRankings).toHaveBeenCalledTimes(1);

    // Back to the author's, and the entry forgets the reader.
    await userEvent.click(strip("olena").getByRole("button", { name: "Back to danylo’s ranking" }));
    cleanup();
    openAs(member, [{ pathname: "/l/abc", state: reloaded.state.location.state }]);
    expect(await screen.findByRole("region", { name: "Their ranking" })).toBeInTheDocument();
    expect(noStrip()).toBe(true);
  });

  it("does not bring back a reader chosen on the list before it was republished", async () => {
    const router = openAs(member, ["/l/abc"]);
    await userEvent.click(await within(await openSheet()).findByRole("button", { name: /^olena/ }));
    const kept = router.state.location.state;
    cleanup();
    mocks.loadList.mockResolvedValue({ ...list, updatedAt: 5 });
    openAs(member, [{ pathname: "/l/abc", state: kept }]);
    expect(await screen.findByRole("region", { name: "Their ranking" })).toBeInTheDocument();
    expect(noStrip()).toBe(true);
  });

  it("opens again at the reader chosen further down", async () => {
    const scrolled: Element[] = [];
    const scrollIntoView = vi.fn(function (this: Element) {
      scrolled.push(this);
    });
    Element.prototype.scrollIntoView = scrollIntoView;
    try {
      openAs();
      await userEvent.click(
        await within(await openSheet()).findByRole("button", { name: /^olena/ }),
      );
      scrolled.length = 0;
      const again = await openSheet();
      expect(scrolled).toEqual([within(again).getByRole("button", { name: /^olena/ })]);
    } finally {
      delete (Element.prototype as Partial<Element>).scrollIntoView;
    }
  });
});

describe("ListPage: showing one's ranking to others", () => {
  const twoTiers: PublishedList = {
    ...list,
    tiers: [
      ...list.tiers,
      { label: "A", caption: null, colorLight: "#c06a25", colorDark: "#e9a867" },
    ],
  };
  beforeEach(() => {
    mocks.loadList.mockResolvedValue(twoTiers);
    mocks.loadListAsWritten.mockResolvedValue(twoTiers);
    // Mine is not among the rankings yet: the menu offers to show it.
    mocks.loadListRankings.mockResolvedValue({ rankings: [olena], nextCursor: null });
  });
  /** Ex Machina moved to A on the author's board: Mine starts from it, as on the phone. */
  const arrangeMine = async () => {
    const board = await screen.findByRole("region", { name: "Their ranking" });
    await userEvent.click(within(board).getByRole("button", { name: "Ex Machina" }));
    await userEvent.click(screen.getByRole("button", { name: "Place Ex Machina in A" }));
    await screen.findByRole("region", { name: "Your ranking" });
  };
  /** The Witch, which the author left out, placed too: every card has its place. */
  const placeAll = async () => {
    await arrangeMine();
    const mine = screen.getByRole("region", { name: "Your ranking" });
    await userEvent.click(within(mine).getByRole("button", { name: "The Witch" }));
    await userEvent.click(screen.getByRole("button", { name: "Place The Witch in S" }));
  };
  const menu = async () => {
    await userEvent.click(await screen.findByLabelText("More about this list"));
  };
  /** A line of the open ⋮ menu: the offer under the board may have a button of the same name. */
  const inMenu = () => within(screen.getByLabelText("More about this list").closest("details")!);

  it("cancels the reader's click if another account signs in during the original GET", async () => {
    localStorage.clear();
    openAs();
    await placeAll();
    const gate = deferred<PublishedList>();
    mocks.loadListAsWritten.mockReturnValueOnce(gate.promise);
    await menu();
    await userEvent.click(inMenu().getByRole("button", { name: "Show in Rankings" }));
    expect(mocks.loadListAsWritten).toHaveBeenCalledWith("abc");
    actionAuth.currentUser = actionUser("new-reader");
    await act(async () => gate.resolve(twoTiers));
    expect(mocks.keepListRanking).not.toHaveBeenCalled();
    expect(screen.queryByText("Your ranking is in the list’s rankings")).toBeNull();
    cleanup();
    // As owners.arrived notes it: the first reader's unsaved version is not this one's.
    localStorage.setItem("tyl:owner", "new-reader");
    openAs({ kind: "signedIn", uid: "new-reader", displayName: null, photoUrl: null });
    expect(await screen.findByRole("region", { name: "Their ranking" })).toBeVisible();
    expect(mocks.keepListRanking).not.toHaveBeenCalled();
    await placeAll();
    await menu();
    await userEvent.click(inMenu().getByRole("button", { name: "Show in Rankings" }));
    expect(mocks.keepListRanking).toHaveBeenCalledExactlyOnceWith(
      expect.anything(),
      [[1], [0]],
      expect.objectContaining({ uid: "new-reader" }),
    );
  });

  it("publishes the tier labels and rows that were confirmed before the source GET", async () => {
    localStorage.clear();
    openAs();
    await arrangeMine();
    const gate = deferred<PublishedList>();
    mocks.loadListAsWritten.mockReturnValueOnce(gate.promise);
    await menu();
    await userEvent.click(inMenu().getByRole("button", { name: "Show in Rankings" }));
    const key = "tyl:draft:abc";
    const draft = JSON.parse(localStorage.getItem(key)!);
    localStorage.setItem(
      key,
      JSON.stringify({ ...draft, rows: [[0], []], labels: ["changed", null] }),
    );
    await act(async () => gate.resolve(twoTiers));
    expect(mocks.keepListRanking).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ tiers: twoTiers.tiers }),
      [[], [0]],
      expect.objectContaining({ uid: "u9" }),
    );
  });

  it("a late PUT receipt does not settle the offer or mark a board public for the next account", async () => {
    localStorage.clear();
    openAs();
    await placeAll();
    const receipt = deferred<ReaderRanking>();
    mocks.keepListRanking.mockReturnValueOnce(receipt.promise);
    await menu();
    await userEvent.click(inMenu().getByRole("button", { name: "Show in Rankings" }));
    expect(mocks.keepListRanking).toHaveBeenCalledTimes(1);
    actionAuth.currentUser = actionUser("new-reader");
    await act(async () => receipt.resolve(me));
    expect(localStorage.getItem('tyl:ranking-offer:["new-reader","abc"]')).toBeNull();
    expect(localStorage.getItem('tyl:ranking-offer:["u9","abc"]')).toBeNull();
    expect(Object.values(localStorage).join("")).not.toContain('"rankingChoice":"ranking"');
    expect(screen.queryByText("Your ranking is in the list’s rankings")).toBeNull();
  });

  it("shows the ranking exactly once after explicit sharing and leaves the private shelf alone", async () => {
    localStorage.clear();
    openAs();
    await placeAll();
    expect(
      screen.queryByRole("complementary", { name: "Show others how you ranked it?" }),
    ).toBeNull();
    expect(mocks.keepListRanking).not.toHaveBeenCalled();
    await menu();
    await userEvent.click(inMenu().getByRole("button", { name: "Show in Rankings" }));
    expect(await screen.findByText("Your ranking is in the list’s rankings")).toBeInTheDocument();
    expect(mocks.keepListRanking).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ id: "abc" }),
      [[1], [0]],
      expect.objectContaining({ uid: "u9" }),
    );
    cleanup();
    openAs();
    // Shown to others is not saved: it waits here, unsaved, and in no list of one's own.
    await screen.findByRole("region", { name: "Your ranking" });
    expect(screen.getByRole("tab", { name: "Yours · Unsaved" })).toBeInTheDocument();
    expect(boards.all()).toHaveLength(0);
    expect(
      screen.queryByRole("complementary", { name: "Show others how you ranked it?" }),
    ).toBeNull();
    localStorage.clear();
  });

  it("sends Mine with the cards of one's own the saved board has, where they stand on it", async () => {
    localStorage.clear();
    openAs();
    await placeAll();
    await userEvent.click(screen.getAllByRole("button", { name: "Save my version" })[0]!);
    const [saved] = boards.all();
    const best = rankedTiers(saved!)[0]!;
    const like = saved!.items[0]!;
    // A card of one's own, added on the board after it was saved.
    boards.save({
      ...saved!,
      items: [
        ...saved!.items,
        {
          ...like,
          uid: "own-1",
          sourceIndex: undefined,
          tierUid: best.uid,
          position: 99,
          title: "Lady Bird",
          imageUrl: "https://pictures.test/lady-bird.webp",
          pictureId: null,
          credit: null,
          attribution: undefined,
        },
      ],
    });
    await menu();
    await userEvent.click(inMenu().getByRole("button", { name: "Show in Rankings" }));
    expect(await screen.findByText("Your ranking is in the list’s rankings")).toBeInTheDocument();
    // Mine's places for the list's cards, and Lady Bird as N + 0 in S, as on the board.
    expect(mocks.keepListRanking).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ id: "abc" }),
      [[1, 2], [0]],
      expect.objectContaining({ uid: "u9" }),
      { addedCards: [{ title: "Lady Bird", imageUrl: "https://pictures.test/lady-bird.webp" }] },
    );
    // Only the page's own look at the rankings: no paging for Mine.
    expect(mocks.loadListRankings).toHaveBeenCalledTimes(1);
    localStorage.clear();
  });

  it("keeps the cards of one's own the ranking went out with when there is no board", async () => {
    localStorage.clear();
    const kept = {
      title: "Lady Bird",
      imageUrl: "https://firebasestorage.test/published/ranking-abc_u9/lb.webp",
      tierIndex: null,
      credit: "Someone",
    };
    mocks.loadListRankings.mockResolvedValue({
      rankings: [olena, { ...me, addedCards: [kept], allRows: [[0, 2], []] }],
      nextCursor: null,
    });
    openAs();
    await placeAll();
    await menu();
    await userEvent.click(inMenu().getByRole("button", { name: "Update in Rankings" }));
    expect(await screen.findByText("Your ranking is in the list’s rankings")).toBeInTheDocument();
    // Read back from the rankings and sent again as they are: the backend keeps its copies.
    expect(mocks.loadListRankings).toHaveBeenCalledWith("abc", null);
    expect(mocks.keepListRanking).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ id: "abc" }),
      [[1, 2], [0]],
      expect.objectContaining({ uid: "u9" }),
      {
        addedCards: [
          {
            title: "Lady Bird",
            imageUrl: "https://firebasestorage.test/published/ranking-abc_u9/lb.webp",
            credit: "Someone",
          },
        ],
      },
    );
    localStorage.clear();
  });

  it("offers to put right a ranking that went out with the list's cards as one's own", async () => {
    localStorage.clear();
    const pictured = {
      ...twoTiers,
      items: twoTiers.items.map((item, at) => ({
        ...item,
        imageUrl: apiPicture("abc", `w-${at}`),
      })),
    };
    mocks.loadList.mockResolvedValue(pictured);
    mocks.loadListAsWritten.mockResolvedValue(pictured);
    const added = (title: string, name: string) => ({
      title,
      imageUrl: apiPicture("ranking-abc_u9", name),
      tierIndex: null,
      credit: null,
    });
    const own = added("Lady Bird", "w-9");
    const misfiled = {
      ...me,
      rows: [[], []],
      addedCards: [added("Из машины", "abc-w-0"), own],
      allRows: [[2], [3]],
    };
    mocks.loadListRankings.mockResolvedValue({ rankings: [olena, misfiled], nextCursor: null });
    openAs();
    await arrangeMine();
    const said = await screen.findByText(/saved with a mistake/);
    const again = within(said.closest<HTMLElement>(".snackbar")!);
    await userEvent.click(again.getByRole("button", { name: "Update in Rankings" }));
    await waitFor(() => expect(mocks.keepListRanking).toHaveBeenCalledTimes(1));
    const [, rows, , sent] = mocks.keepListRanking.mock.calls[0] as unknown[];
    // The list's card is at its own place once, and the person's own stays.
    expect(rows).toEqual([[], [0, 2]]);
    expect(sent).toEqual({ addedCards: [{ title: "Lady Bird", imageUrl: own.imageUrl }] });
    expect(await screen.findByText("Your ranking is in the list’s rankings")).toBeInTheDocument();
    expect(screen.queryByText(/saved with a mistake/)).toBeNull();
    localStorage.clear();
  });

  it("says nothing of a ranking whose added cards are one's own", async () => {
    localStorage.clear();
    const kept = { title: "Lady Bird", imageUrl: apiPicture("ranking-abc_u9", "w-9") };
    mocks.loadListRankings.mockResolvedValue({
      rankings: [{ ...me, addedCards: [{ ...kept, tierIndex: null, credit: null }] }],
      nextCursor: null,
    });
    openAs();
    await arrangeMine();
    await waitFor(() => expect(mocks.loadListRankings).toHaveBeenCalled());
    await menu();
    await inMenu().findByRole("button", { name: "Update in Rankings" });
    expect(screen.queryByText(/saved with a mistake/)).toBeNull();
    localStorage.clear();
  });

  it("sends a card removed here unplaced, and no card of one's own that was removed", async () => {
    localStorage.clear();
    const kept = { title: "Lady Bird", imageUrl: null, tierIndex: null };
    mocks.loadListRankings.mockResolvedValue({
      rankings: [olena, { ...me, addedCards: [kept], allRows: [[0, 2], []] }],
      nextCursor: null,
    });
    let id = 0;
    const board = boardFromList(twoTiers, [[1], [0]], 10, () => `n${++id}`);
    keepUnsaved(
      localStorageStore,
      list.id,
      null,
      { board, seen: seenOf(twoTiers), copy: null, ownOff: true },
      Date.now(),
    );
    openAs();
    const placed = await screen.findByRole("list", { name: "A" });
    fireEvent.contextMenu(within(placed).getByRole("button", { name: list.items[0]!.title }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Remove from list" }));
    await menu();
    await userEvent.click(await inMenu().findByRole("button", { name: "Update in Rankings" }));
    expect(await screen.findByText("Your ranking is in the list’s rankings")).toBeInTheDocument();
    expect(mocks.keepListRanking).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ id: "abc" }),
      [[1], []],
      expect.objectContaining({ uid: "u9" }),
    );
    localStorage.clear();
  });

  it("keeps public sharing in the menu after placing every card", async () => {
    localStorage.clear();
    openAs();
    await arrangeMine();
    expect(
      screen.queryByRole("complementary", { name: "Show others how you ranked it?" }),
    ).toBeNull();
    const mine = screen.getByRole("region", { name: "Your ranking" });
    await userEvent.click(within(mine).getByRole("button", { name: "The Witch" }));
    await userEvent.click(screen.getByRole("button", { name: "Place The Witch in S" }));
    expect(
      screen.queryByRole("complementary", { name: "Show others how you ranked it?" }),
    ).toBeNull();
    await menu();
    expect(inMenu().getByRole("button", { name: "Show in Rankings" })).toBeVisible();
    localStorage.clear();
  });

  it("offers a guest Sign in to show it in Rankings", async () => {
    localStorage.clear();
    openAs({ kind: "guest", uid: "g1" });
    await placeAll();
    expect(
      screen.queryByRole("complementary", { name: "Show others how you ranked it?" }),
    ).toBeNull();
    await menu();
    await userEvent.click(inMenu().getByRole("button", { name: "Sign in to show it in Rankings" }));
    expect(mocks.signIn).toHaveBeenCalled();
    expect(mocks.keepListRanking).not.toHaveBeenCalled();
    localStorage.clear();
  });

  it("is not offered before Mine is arranged", async () => {
    localStorage.clear();
    openAs();
    await menu();
    expect(inMenu().queryByRole("button", { name: "Show in Rankings" })).toBeNull();
    expect(inMenu().queryByRole("button", { name: "Sign in to show it in Rankings" })).toBeNull();
  });

  it("puts Mine among the list's rankings from the menu, as the app's Show my ranking does", async () => {
    localStorage.clear();
    openAs();
    await arrangeMine();
    await menu();
    // From now on the backend has one's own among them.
    mocks.loadListRankings.mockResolvedValue({ rankings: [me, olena], nextCursor: null });
    await userEvent.click(inMenu().getByRole("button", { name: "Show in Rankings" }));
    expect(await screen.findByText("Your ranking is in the list’s rankings")).toBeInTheDocument();
    // The list is read again first: rows name cards by their place in it.
    expect(mocks.loadListAsWritten).toHaveBeenCalledWith("abc");
    expect(mocks.keepListRanking).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ id: "abc", tiers: twoTiers.tiers }),
      [[], [0]],
      expect.objectContaining({ uid: "u9" }),
    );
    // One more reader counted, and the sheet leads with one's own.
    await userEvent.click(await screen.findByLabelText("More about this list"));
    await userEvent.click(screen.getByRole("button", { name: "Rankings · 13" }));
    const sheet = screen.getByRole("dialog", { name: "Rankings" });
    expect(await within(sheet).findByRole("button", { name: "Withdraw" })).toBeInTheDocument();
    localStorage.clear();
  });

  // QA W51: Show, Withdraw, Show again said 13, 13, 14 while the server had 13, 12, 13.
  it("counts one's own once through Show, Withdraw and Show again", async () => {
    localStorage.clear();
    openAs();
    await arrangeMine();
    const show = async () => {
      await menu();
      mocks.loadListRankings.mockResolvedValue({ rankings: [me, olena], nextCursor: null });
      await userEvent.click(inMenu().getByRole("button", { name: "Show in Rankings" }));
      expect(await screen.findByText("Your ranking is in the list’s rankings")).toBeInTheDocument();
    };
    await show();
    await menu();
    await userEvent.click(screen.getByRole("button", { name: "Rankings · 13" }));
    const sheet = screen.getByRole("dialog", { name: "Rankings" });
    await userEvent.click(await within(sheet).findByRole("button", { name: "Withdraw" }));
    await userEvent.click(
      within(within(sheet).getByRole("group")).getByRole("button", { name: "Withdraw" }),
    );
    await userEvent.click(within(sheet).getByRole("button", { name: "Close" }));
    await menu();
    expect(screen.getByRole("button", { name: "Rankings · 12" })).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    await show();
    await menu();
    expect(screen.getByRole("button", { name: "Rankings · 13" })).toBeInTheDocument();
    localStorage.clear();
  });

  it("updates Mine in the rankings once it is there, and takes it out as Withdraw does", async () => {
    localStorage.clear();
    openAs();
    await arrangeMine();
    await menu();
    mocks.loadListRankings.mockResolvedValue({ rankings: [me, olena], nextCursor: null });
    await userEvent.click(inMenu().getByRole("button", { name: "Show in Rankings" }));
    expect(await screen.findByText("Your ranking is in the list’s rankings")).toBeInTheDocument();
    // Shown: the same line sends Mine as it is now, and Remove stands beside it.
    await menu();
    expect(inMenu().queryByRole("button", { name: "Show in Rankings" })).toBeNull();
    await userEvent.click(inMenu().getByRole("button", { name: "Update in Rankings" }));
    await waitFor(() => expect(mocks.keepListRanking).toHaveBeenCalledTimes(2));
    await menu();
    await userEvent.click(inMenu().getByRole("button", { name: "Remove from Rankings" }));
    const ask = screen.getByRole("dialog", { name: "Withdraw your ranking?" });
    await userEvent.click(within(ask).getByRole("button", { name: "Withdraw" }));
    expect(mocks.withdrawListRanking).toHaveBeenCalledExactlyOnceWith("abc");
    expect(
      await screen.findByText("Your ranking is out of the list’s rankings"),
    ).toBeInTheDocument();
    await menu();
    expect(inMenu().getByRole("button", { name: "Show in Rankings" })).toBeInTheDocument();
    expect(inMenu().queryByRole("button", { name: "Remove from Rankings" })).toBeNull();
    localStorage.clear();
  });

  it("finds Mine already among the rankings as the page opens", async () => {
    localStorage.clear();
    mocks.loadListRankings.mockResolvedValue({ rankings: [me, olena], nextCursor: null });
    openAs();
    await arrangeMine();
    await menu();
    expect(await inMenu().findByRole("button", { name: "Update in Rankings" })).toBeInTheDocument();
    // A withdrawal the backend refuses puts it back, and says so.
    mocks.withdrawListRanking.mockRejectedValueOnce(new Error("offline"));
    await userEvent.click(inMenu().getByRole("button", { name: "Remove from Rankings" }));
    const ask = screen.getByRole("dialog", { name: "Withdraw your ranking?" });
    await userEvent.click(within(ask).getByRole("button", { name: "Withdraw" }));
    expect(
      await screen.findByText("Couldn’t withdraw your ranking. Try again."),
    ).toBeInTheDocument();
    await menu();
    expect(inMenu().getByRole("button", { name: "Update in Rankings" })).toBeInTheDocument();
    localStorage.clear();
  });

  it("asks a guest to sign in instead", async () => {
    localStorage.clear();
    openAs({ kind: "guest", uid: "g1" });
    await arrangeMine();
    await menu();
    await userEvent.click(inMenu().getByRole("button", { name: "Sign in to show it in Rankings" }));
    expect(mocks.signIn).toHaveBeenCalledOnce();
    expect(mocks.keepListRanking).not.toHaveBeenCalled();
    localStorage.clear();
  });

  it("sends nothing when the author changed the list since, and says why", async () => {
    localStorage.clear();
    mocks.loadListAsWritten.mockResolvedValue({ ...twoTiers, updatedAt: 5 });
    openAs();
    await arrangeMine();
    await menu();
    await userEvent.click(inMenu().getByRole("button", { name: "Show in Rankings" }));
    expect(
      await screen.findByText(
        "The author changed this list while you were ranking it. Load it again to rank it as it is now.",
      ),
    ).toBeInTheDocument();
    expect(mocks.keepListRanking).not.toHaveBeenCalled();
    localStorage.clear();
  });

  it("says why a banned reader cannot show it", async () => {
    localStorage.clear();
    mocks.keepListRanking.mockRejectedValue(new ApiFailure({ kind: "banned", until: null }));
    openAs();
    await arrangeMine();
    await menu();
    await userEvent.click(inMenu().getByRole("button", { name: "Show in Rankings" }));
    expect(
      await screen.findByText(
        "A moderator took down one of your lists, so you cannot show rankings for now.",
      ),
    ).toBeInTheDocument();
    localStorage.clear();
  });

  it("likes somebody's ranking with the thumb, never one's own or the author's, and says no count", async () => {
    mocks.loadListRankings.mockResolvedValue({
      rankings: [
        { ...reader("u1", "danylo"), isAuthor: true },
        olena,
        me,
        reader("u6", "maks", { likedByMe: true }),
      ],
      nextCursor: null,
    });
    openAs();
    const sheet = await openSheet();
    const like = await within(sheet).findByRole("button", { name: "Like olena’s ranking" });
    // The author's own is the list's: one row, not two.
    expect(rowsOf(sheet)).toEqual(["danylo Author", "olena", "Reader You Withdraw", "maks"]);
    expect(within(sheet).getAllByRole("button", { name: /^Like / })).toHaveLength(2);
    expect(like).toHaveAttribute("aria-pressed", "false");
    expect(within(sheet).getByRole("button", { name: "Like maks’s ranking" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await userEvent.click(like);
    expect(like).toHaveAttribute("aria-pressed", "true");
    expect(mocks.likeListRanking).toHaveBeenCalledWith("abc", "u5", true);
    await userEvent.click(like);
    expect(like).toHaveAttribute("aria-pressed", "false");
    expect(mocks.likeListRanking).toHaveBeenLastCalledWith("abc", "u5", false);
    expect(sheet).not.toHaveTextContent(/\d+ likes?/i);
  });

  // Audit WB11: somebody's ranking is reported to staff by its list and its reader.
  it("reports somebody's ranking from its row, never one's own or the author's, the receipt after the server", async () => {
    mocks.loadListRankings.mockResolvedValue({
      rankings: [{ ...reader("u1", "danylo"), isAuthor: true }, olena, me],
      nextCursor: null,
    });
    let accept: () => void = () => undefined;
    mocks.reportSubject.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          accept = resolve;
        }),
    );
    openAs();
    const sheet = await openSheet();
    const flag = await within(sheet).findByRole("button", { name: "Report olena’s ranking" });
    expect(within(sheet).getAllByRole("button", { name: /^Report / })).toHaveLength(1);
    await userEvent.click(flag);
    const form = screen.getByRole("dialog", { name: "Report this ranking" });
    await userEvent.click(within(form).getByRole("radio", { name: "Spam or advertising" }));
    await userEvent.type(within(form).getByLabelText("Anything to add (optional)"), "ads");
    await userEvent.click(within(form).getByRole("button", { name: "Report" }));
    expect(mocks.reportSubject).toHaveBeenCalledExactlyOnceWith(
      { kind: "ranking", listId: "abc", uid: "u5" },
      { reason: "spam", note: "ads" },
    );
    expect(screen.queryByRole("dialog", { name: "Reported" })).toBeNull();
    await act(async () => accept());
    const receipt = await screen.findByRole("dialog", { name: "Reported" });
    await userEvent.click(within(receipt).getByRole("button", { name: "Done" }));
    // The page and the sheet stay: only a list's own report leaves its page.
    expect(screen.getByRole("dialog", { name: "Rankings" })).toBeInTheDocument();
  });

  it("says a ranking withdrawn since cannot be reported, with no receipt", async () => {
    mocks.reportSubject.mockRejectedValue(new ApiFailure({ kind: "notFound" }));
    openAs();
    const sheet = await openSheet();
    await userEvent.click(
      await within(sheet).findByRole("button", { name: "Report olena’s ranking" }),
    );
    const form = screen.getByRole("dialog", { name: "Report this ranking" });
    await userEvent.click(within(form).getByRole("radio", { name: "Something else" }));
    await userEvent.click(within(form).getByRole("button", { name: "Report" }));
    expect(await screen.findByText("There’s nothing here to report any more.")).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "Reported" })).toBeNull();
  });

  it("takes a like back and says why when the hour's likes are used up", async () => {
    mocks.likeListRanking.mockRejectedValueOnce(
      new ApiFailure({ kind: "likeLimit", retryAt: new Date(2030, 0, 1, 14, 0).getTime() }),
    );
    openAs();
    const sheet = await openSheet();
    const like = await within(sheet).findByRole("button", { name: "Like olena’s ranking" });
    await userEvent.click(like);
    expect(await within(sheet).findByRole("alert")).toHaveTextContent(
      /^Too many likes for now\. Like again at .+\.$/,
    );
    expect(like).toHaveAttribute("aria-pressed", "false");
  });

  it("says a banned reader's like in publishing's words", async () => {
    mocks.likeListRanking.mockRejectedValueOnce(new ApiFailure({ kind: "banned", until: null }));
    openAs();
    const sheet = await openSheet();
    await userEvent.click(
      await within(sheet).findByRole("button", { name: "Like olena’s ranking" }),
    );
    expect(await within(sheet).findByRole("alert")).toHaveTextContent(/moderator|banned/i);
  });

  it("asks a guest to sign in where they pressed the thumb", async () => {
    mocks.loadListRankings.mockResolvedValue({ rankings: [olena], nextCursor: null });
    openAs({ kind: "guest", uid: "g1" } as Session["account"]);
    const sheet = await openSheet();
    await userEvent.click(
      await within(sheet).findByRole("button", { name: "Like olena’s ranking" }),
    );
    expect(mocks.likeListRanking).not.toHaveBeenCalled();
    const ask = within(sheet).getByRole("group", { name: "Sign in to like rankings" });
    await userEvent.click(within(ask).getByRole("button", { name: "Sign in" }));
    expect(mocks.signIn).toHaveBeenCalled();
  });

  it("draws the cards a reader added of their own in their places", async () => {
    mocks.loadListRankings.mockResolvedValue({
      rankings: [
        reader("u5", "olena", {
          rows: [[1]],
          addedCards: [
            { title: "Heat", imageUrl: null },
            { title: "Tenet", imageUrl: null },
          ],
          allRows: [[2, 1]],
        }),
      ],
      nextCursor: null,
    });
    openAs();
    await userEvent.click(await within(await openSheet()).findByRole("button", { name: /^olena/ }));
    const board = screen.getByRole("region", { name: "olena" });
    expect(within(board).getByRole("list", { name: "Best" })).toHaveTextContent(/Heat.*The Witch/);
    // What they left out, their own card too, waits unranked under the board.
    expect(document.body).toHaveTextContent("Tenet");
  });

  // Audit BU12: the backend's English "Anonymous" for a name never given comes
  // marked authorNameMissing and is said in the reader's language; a person
  // who chose the name Anonymous keeps it, and so does everybody else.
  describe("unnamedRankingLocalizesWithoutRenamingRealAuthor", () => {
    afterEach(() => setStrings("en", null));

    for (const [locale, translation, someone] of [
      ["ru", ru, "Кто-то"],
      ["uk", uk, "Хтось"],
    ] as const) {
      it(`says ${someone} for a missing name in ${locale}, and keeps real names, Anonymous too`, async () => {
        setStrings(locale, translation);
        mocks.loadList.mockResolvedValue({
          ...list,
          authorName: "Anonymous",
          authorNameMissing: true,
        });
        mocks.loadListRankings.mockResolvedValue({
          rankings: [
            reader("u3x", "Anonymous", { authorNameMissing: true }),
            reader("u6x", "Anonymous"),
            olena,
          ],
          nextCursor: null,
        });
        openAs();
        await userEvent.click(await screen.findByLabelText(strings.list.more));
        await userEvent.click(
          screen.getByRole("button", { name: `${strings.rankings.title} · 12` }),
        );
        const sheet = screen.getByRole("dialog", { name: strings.rankings.title });
        await within(sheet).findByRole("button", { name: /^olena/ });
        expect(rowsOf(sheet)).toEqual([
          `${someone} ${strings.rankings.author}`,
          someone,
          "Anonymous",
          "olena",
        ]);
        // The page's own lines say no English stand-in either.
        expect(document.querySelector(".byline")).not.toHaveTextContent("Anonymous");
        expect(document.querySelector(".byline")).toHaveTextContent(strings.rankings.author);
      });
    }

    it("keeps an author really called Anonymous on the list's page and in the sheet", async () => {
      setStrings("ru", ru);
      mocks.loadList.mockResolvedValue({ ...list, authorName: "Anonymous" });
      mocks.loadListRankings.mockResolvedValue({ rankings: [olena], nextCursor: null });
      openAs();
      await userEvent.click(await screen.findByLabelText(strings.list.more));
      await userEvent.click(screen.getByRole("button", { name: `${strings.rankings.title} · 12` }));
      const sheet = screen.getByRole("dialog", { name: strings.rankings.title });
      await within(sheet).findByRole("button", { name: /^olena/ });
      expect(rowsOf(sheet)[0]).toBe(`Anonymous ${strings.rankings.author}`);
      expect(document.querySelector(".byline")).toHaveTextContent("Anonymous");
    });
  });

  it("names the author of an anonymous list Anonymous", async () => {
    mocks.loadList.mockResolvedValue({ ...list, authorName: "", authorUid: "" });
    openAs();
    const sheet = await openSheet();
    await within(sheet).findByRole("button", { name: /^olena/ });
    expect(rowsOf(sheet)[0]).toBe("Anonymous Author");
  });

  // Any list its author placed nothing on, as in the app: no row with an empty board.
  it("has no author's row on a list its author placed nothing on", async () => {
    mocks.loadList.mockResolvedValue({
      ...list,
      items: list.items.map((item) => ({ ...item, tierIndex: null })),
    });
    openAs();
    const sheet = await openSheet();
    await within(sheet).findByRole("button", { name: /^olena/ });
    expect(rowsOf(sheet).some((row) => row.includes("Author"))).toBe(false);
    expect(rowsOf(sheet)).toContain("olena");
  });
});

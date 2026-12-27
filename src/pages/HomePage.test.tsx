import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiFailure } from "../api/errors";
import { CATEGORIES, type FeedPage, type FeedQuery, type ListSummary } from "../api/types";
import { routes } from "../app/routes";
import { SessionContext } from "../app/session";
import { forgetFurtherPagesForTests } from "../features/feed/useFeed";
import {
  askHomeFirst,
  HOME_FIRST_FOR_MS,
  HOME_FIRST_WAIT_MS,
  resetHomeFirstForTests,
} from "../lib/homeFirst";

const mocks = vi.hoisted(() => ({
  loadFeed: vi.fn<(query: FeedQuery) => Promise<FeedPage>>(),
  loadFresh: vi.fn<() => Promise<ListSummary[]>>(),
}));
vi.mock("../lib/api", async () => ({
  ...(await import("../test/apiMock")).apiStubs(),
  // The sections answer at once: until they do, a page draws their places only.
  loadSections: vi.fn(async () => ({
    sections: (await import("../api/types")).CATEGORIES.map((id) => ({
      id,
      listCount: 0,
      followerCount: 0,
      newThisWeek: 0,
      collage: [],
      following: false,
    })),
  })),
  followAuthor: vi.fn(),
  unfollowAuthor: vi.fn(),
  report: vi.fn(),
  loadMyLists: vi.fn(),
  rearrangeRanking: vi.fn(),
  loadFeed: mocks.loadFeed,
  loadFresh: mocks.loadFresh,
  loadList: vi.fn(),
  loadRanking: vi.fn(),
  noteTake: vi.fn(),
  // A section's page waits for its topics before it shows its lists.
  loadTopics: vi.fn(async () => ({ topics: [] })),
}));

const summary = (id: string, title: string): ListSummary => ({
  id,
  title,
  authorUid: "u1",
  authorName: "danylo",
  authorPhotoUrl: null,
  category: "film_tv",
  itemCount: 34,
  coverImageUrl: null,
  previewImages: [],
  tierColors: [],
  updatedAt: 0,
  takeCount: 2140,
});

const open = (path = "/") =>
  render(<RouterProvider router={createMemoryRouter(routes, { initialEntries: [path] })} />);

beforeEach(() => {
  // Show more's pages are kept for this visit: each test starts a visit of its own.
  forgetFurtherPagesForTests();
  resetHomeFirstForTests();
  mocks.loadFeed.mockReset();
  mocks.loadFresh.mockReset();
  // People's newest lists, unless a test says: on their way for good.
  mocks.loadFresh.mockImplementation(() => new Promise(() => undefined));
});

describe("HomePage", () => {
  it("leads to the sections and shows what is popular this week", async () => {
    mocks.loadFeed.mockResolvedValue({
      lists: [summary("a1", "Every A24 film, ranked"), summary("b2", "Ghibli, ranked")],
      nextCursor: "c1",
    });
    open();

    const tiles = await within(screen.getByRole("navigation", { name: "Sections" })).findAllByRole(
      "link",
    );
    // The nine, in the app's order, until the backend says otherwise.
    expect(tiles.map((tile) => tile.getAttribute("href"))).toEqual(
      CATEGORIES.map((id) => `/s/${id}`),
    );
    expect(screen.getByRole("link", { name: "Film & TV" })).toBeInTheDocument();

    expect(screen.getByRole("heading", { name: "Popular" })).toBeInTheDocument();
    expect(mocks.loadFeed).toHaveBeenCalledWith({ sort: "popular" });
    expect(await screen.findByRole("link", { name: /Every A24 film, ranked/ })).toBeInTheDocument();
    expect(screen.getAllByText("34 cards")).toHaveLength(2);
    expect(screen.queryByText(/2,140/)).toBeNull();
    // More of what is popular is a press away, as the app's Explore reads on.
    await userEvent.click(screen.getByRole("button", { name: "Show more" }));
    expect(mocks.loadFeed).toHaveBeenLastCalledWith({ sort: "popular", after: "c1" });
  });

  it("draws Explore and Following from the start on a device last seen signed in", () => {
    window.localStorage.setItem("tyl:signedIn", "1");
    mocks.loadFeed.mockResolvedValue({ lists: [], nextCursor: null });
    // Firebase has not said who is here yet.
    render(
      <SessionContext.Provider
        value={{
          account: null,
          signIn: async () => ({ kind: "cancelled" }),
          signOut: async () => undefined,
          refresh: () => undefined,
        }}
      >
        <RouterProvider router={createMemoryRouter(routes, { initialEntries: ["/following"] })} />
      </SessionContext.Provider>,
    );
    expect(screen.getByRole("link", { name: "Following" })).toHaveAttribute("aria-current", "page");
    // Whose Following it is, Firebase has not said yet: a ring, not Explore.
    expect(screen.getByRole("progressbar", { name: "Following" })).toBeInTheDocument();
  });

  // Danylo's walk, 25.11: "No account needed" under Popular is a guest's line.
  it("tells a guest no account is needed, and not somebody signed in", async () => {
    mocks.loadFeed.mockResolvedValue({ lists: [], nextCursor: null });
    const guest = open();
    expect(
      await screen.findByText("Open one and start dragging. No account needed."),
    ).toBeInTheDocument();
    guest.unmount();
    render(
      <SessionContext.Provider
        value={{
          account: { kind: "signedIn", uid: "u1", displayName: "Danylo", photoUrl: null },
          signIn: async () => ({ kind: "cancelled" }),
          signOut: async () => undefined,
          refresh: () => undefined,
        }}
      >
        <RouterProvider router={createMemoryRouter(routes, { initialEntries: ["/"] })} />
      </SessionContext.Provider>,
    );
    expect(await screen.findByText("Open one and start dragging.")).toBeInTheDocument();
    expect(screen.queryByText(/No account needed/)).toBeNull();
  });

  it("opens a section from its tile", async () => {
    mocks.loadFeed.mockResolvedValue({ lists: [], nextCursor: null });
    open();
    await userEvent.click(await screen.findByRole("link", { name: "Games" }));
    expect(await screen.findByRole("heading", { level: 1 })).toHaveTextContent("Games");
    expect(mocks.loadFeed).toHaveBeenLastCalledWith({ category: "games", sort: "popular" });
    expect(await screen.findByText("Nothing published yet")).toBeInTheDocument();
  });

  it("searches from the magnifier as from Enter, to the same results (audit WU03)", async () => {
    mocks.loadFeed.mockResolvedValue({ lists: [], nextCursor: null });
    const resultsOf = async (send: (box: HTMLElement) => Promise<void>) => {
      const router = createMemoryRouter(routes, { initialEntries: ["/"] });
      const { unmount } = render(<RouterProvider router={router} />);
      const box = screen.getByRole("searchbox");
      await userEvent.type(box, " studio ghibli ");
      await send(box);
      await waitFor(() => expect(router.state.location.pathname).toBe("/search"));
      const at = router.state.location.pathname + router.state.location.search;
      unmount();
      return at;
    };
    const pressed = await resultsOf(async () => {
      // The magnifier is a button with a name, not a picture beside the field.
      await userEvent.click(screen.getByRole("button", { name: "Search lists" }));
    });
    const entered = await resultsOf((box) => userEvent.type(box, "{Enter}"));
    expect(pressed).toBe("/search?q=studio%20ghibli");
    expect(entered).toBe(pressed);
  });

  it("leads a section's old address to its new one", async () => {
    mocks.loadFeed.mockResolvedValue({ lists: [], nextCursor: null });
    open("/c/books");
    expect(await screen.findByRole("heading", { level: 1 })).toHaveTextContent("Books");
  });

  it("keeps the front page useful when the feed fails", async () => {
    mocks.loadFeed.mockRejectedValue(new ApiFailure({ kind: "unavailable" }));
    open();
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load the lists.");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Rank anything");
    expect(await screen.findByRole("link", { name: "Anime" })).toBeInTheDocument();
  });

  // Marketing, 23.11: no row of its own; up to four first in Popular, with
  // "New", and never again further down, on any page.
  it("puts people's newest lists first in Popular with New, each once on every page", async () => {
    const fresh = ["f1", "f2", "a1", "f4", "f5"].map((id) => ({
      ...summary(id, `Fresh ${id}`),
      authorName: "olena",
    }));
    mocks.loadFresh.mockResolvedValue(fresh);
    mocks.loadFeed.mockImplementation(async (query) =>
      query.after === undefined
        ? { lists: [summary("a1", "Every A24 film"), summary("b2", "Ghibli")], nextCursor: "b2" }
        : { lists: [summary("f4", "Fresh again"), summary("c3", "Pixar")], nextCursor: null },
    );
    open();
    const popular = await screen.findByRole("list", { name: "Popular" });
    await within(popular).findByText("Fresh f1");
    // This visit's page from the tests before goes once the fresh one is in.
    const showMore = await screen.findByRole("button", { name: "Show more" });
    const titles = () =>
      within(popular)
        .getAllByRole("article")
        .map((card) => card.querySelector(".list-card__title")?.textContent);
    expect(titles()).toEqual(["Fresh f1", "Fresh f2", "Fresh a1", "Fresh f4", "Ghibli"]);
    expect(within(popular).getAllByText("New")).toHaveLength(4);
    expect(screen.queryByRole("heading", { name: "New from the community" })).toBeNull();

    await userEvent.click(showMore);
    await within(popular).findByText("Pixar");
    // The next page from Popular's own cursor, the one already on top left out.
    expect(mocks.loadFeed).toHaveBeenLastCalledWith(expect.objectContaining({ after: "b2" }));
    expect(titles()).toEqual(["Fresh f1", "Fresh f2", "Fresh a1", "Fresh f4", "Ghibli", "Pixar"]);
  });

  it("shows Popular as it is when the newest lists cannot be had", async () => {
    mocks.loadFresh.mockRejectedValue(new ApiFailure({ kind: "unavailable" }));
    mocks.loadFeed.mockResolvedValue({
      lists: [summary("s1", "Spirited Away"), summary("s2", "Perfect Blue")],
      nextCursor: null,
    });
    open();
    const popular = await screen.findByRole("list", { name: "Popular" });
    await within(popular).findByText("Perfect Blue");
    expect(within(popular).getAllByRole("article")).toHaveLength(2);
    expect(within(popular).queryByText("New")).toBeNull();
  });
});

// Danylo's yes, 27.11: a browser new to the site draws Community's first
// screen from the answer that came with the page, before App Check is done.
describe("Community's first screen", () => {
  const tile = (id: string, name: string, rank: number) => ({
    id,
    name,
    status: "approved",
    rank,
    pictureUrl: null,
    lists30d: 0,
    following: false,
  });
  const answer = {
    sections: [tile("games", "Games", 1), tile("film_tv", "Film & TV", 2)],
    fresh: [summary("n1", "Somebody's new one")],
    popular: { lists: [summary("a1", "Every A24 film, ranked")], nextCursor: null },
  };
  const came = (body: unknown, now?: () => number) =>
    askHomeFirst(async () => ({ ok: true, json: async () => body }) as Response, now);

  it("draws the newest lists and Popular at once, and the live feed takes the same cards over", async () => {
    let live!: (page: FeedPage) => void;
    mocks.loadFeed.mockImplementation(() => new Promise((resolve) => (live = resolve)));
    await came(answer);
    open();
    const card = await screen.findByRole("link", { name: /Every A24 film, ranked/ });
    expect(screen.getByRole("link", { name: /Somebody's new one/ })).toBeInTheDocument();

    act(() => live({ lists: [summary("a1", "Every A24 film, ranked")], nextCursor: null }));
    // The same card, not drawn again: nothing on the screen jumps or blinks.
    expect(await screen.findByRole("link", { name: /Every A24 film, ranked/ })).toBe(card);
  });

  it("keeps the first screen up when the live feed cannot be had", async () => {
    mocks.loadFeed.mockRejectedValue(new ApiFailure({ kind: "unavailable" }));
    await came(answer);
    open();
    expect(await screen.findByRole("link", { name: /Every A24 film, ranked/ })).toBeInTheDocument();
    expect(screen.queryByText("Could not load the lists.")).toBeNull();
    // Not a last visit: the server's own first screen (QA, 29.11).
    await waitFor(() => expect(mocks.loadFeed).toHaveBeenCalled());
    expect(screen.queryByText(/from your last visit/)).toBeNull();
  });

  // Danylo in incognito, 29.11: App Check refused before /api/home came, and
  // "Couldn't check this browser" stayed where its Popular belonged. Since
  // 28.12 it isn't said at all while the first screen is on its way.
  describe("on its way when App Check has refused", () => {
    const TROUBLE = /Couldn’t check this browser/;
    /** The front page with both reads refused; [arrive] is the first screen's answer, null a failure. */
    const refused = async () => {
      const { loadSections } = await import("../lib/api");
      const { sectionsStore } = await import("../features/sections/useSections");
      const asked = vi.mocked(loadSections).mock.calls.length;
      vi.mocked(loadSections).mockRejectedValueOnce(new ApiFailure({ kind: "appUnverified" }));
      sectionsStore.invalidate();
      mocks.loadFeed.mockRejectedValue(new ApiFailure({ kind: "appUnverified" }));
      let arrive!: (body: unknown) => void;
      const later = askHomeFirst(
        () =>
          new Promise<Response>(
            (resolve) =>
              (arrive = (body) =>
                resolve({ ok: body !== null, json: async () => body } as Response)),
          ),
      );
      open();
      await waitFor(() => expect(mocks.loadFeed).toHaveBeenCalled());
      await waitFor(() => expect(vi.mocked(loadSections).mock.calls.length).toBe(asked + 1));
      await act(async () => undefined);
      return async (body: unknown) => {
        await act(async () => {
          arrive(body);
          await later;
        });
      };
    };

    it("waits for it with grey places, then draws it", async () => {
      const arrive = await refused();
      expect(screen.queryByText(TROUBLE)).toBeNull();
      expect(document.querySelector(".home .feed--loading")).not.toBeNull();
      await arrive(answer);
      expect(
        await screen.findByRole("link", { name: /Every A24 film, ranked/ }),
      ).toBeInTheDocument();
      expect(screen.queryByText(TROUBLE)).toBeNull();
      expect(screen.queryByText(/from your last visit/)).toBeNull();
    });

    it("says the trouble once it has failed too", async () => {
      const arrive = await refused();
      expect(screen.queryByText(TROUBLE)).toBeNull();
      await arrive(null);
      expect(await screen.findByText(TROUBLE)).toBeInTheDocument();
    });

    it("says the trouble after eight seconds, and still draws it when it comes", async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ["setTimeout", "clearTimeout"] });
      try {
        const arrive = await refused();
        await act(() => vi.advanceTimersByTimeAsync(HOME_FIRST_WAIT_MS - 1000));
        expect(screen.queryByText(TROUBLE)).toBeNull();
        await act(() => vi.advanceTimersByTimeAsync(1000));
        expect(screen.getByText(TROUBLE)).toBeInTheDocument();
        await arrive(answer);
        expect(
          await screen.findByRole("link", { name: /Every A24 film, ranked/ }),
        ).toBeInTheDocument();
        expect(screen.queryByText(TROUBLE)).toBeNull();
      } finally {
        vi.useRealTimers();
      }
    });
  });

  // QA, 29.11: the nine without pictures took the place of the first screen's sections.
  it("keeps the first screen's sections when the live ones cannot be had", async () => {
    const { loadSections } = await import("../lib/api");
    const { sectionsStore } = await import("../features/sections/useSections");
    vi.mocked(loadSections).mockRejectedValueOnce(new ApiFailure({ kind: "unavailable" }));
    sectionsStore.invalidate();
    mocks.loadFeed.mockRejectedValue(new ApiFailure({ kind: "unavailable" }));
    await came(answer);
    open();
    expect(await screen.findByRole("link", { name: "Games" })).toBeInTheDocument();
    await waitFor(() => expect(loadSections).toHaveBeenCalled());
    await act(async () => undefined);
    expect(screen.getByRole("link", { name: "Games" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Anime" })).toBeNull();
  });

  it("draws nothing of an answer that does not read right, or that is two minutes old", async () => {
    mocks.loadFeed.mockImplementation(() => new Promise(() => undefined));
    await came({ popular: { lists: [{ id: "x" }] }, fresh: "no", sections: [{ name: "?" }] });
    open();
    // The nine stand in, and Popular waits.
    expect(await screen.findByRole("link", { name: "Anime" })).toBeInTheDocument();
    expect(screen.queryAllByRole("article")).toHaveLength(0);

    resetHomeFirstForTests();
    let now = 0;
    await came(answer, () => now);
    now = HOME_FIRST_FOR_MS;
    open();
    expect(await screen.findAllByRole("link", { name: "Anime" })).not.toHaveLength(0);
    expect(screen.queryByRole("link", { name: /Every A24 film, ranked/ })).toBeNull();
  });

  it("never moves a card one already sees when the live feed comes in another order", async () => {
    let live!: (page: FeedPage) => void;
    mocks.loadFeed.mockImplementation(() => new Promise((resolve) => (live = resolve)));
    await came({
      ...answer,
      fresh: [],
      popular: {
        lists: [summary("a1", "First"), summary("a2", "Second"), summary("a3", "Third")],
        nextCursor: null,
      },
    });
    open();
    const titles = () =>
      within(screen.getByRole("region", { name: "Popular" }))
        .getAllByRole("article")
        .map((card) =>
          ["First", "Second", "Third", "Newly popular"].find((title) =>
            card.textContent?.includes(title),
          ),
        );
    await screen.findByRole("link", { name: /First/ });
    expect(titles()).toEqual(["First", "Second", "Third"]);
    act(() =>
      live({
        lists: [summary("n9", "Newly popular"), summary("a3", "Third"), summary("a1", "First")],
        nextCursor: null,
      }),
    );
    // Second was taken down meanwhile: the list not shown yet takes its place.
    expect(await screen.findByRole("link", { name: /Newly popular/ })).toBeInTheDocument();
    expect(titles()).toEqual(["First", "Newly popular", "Third"]);
  });
});

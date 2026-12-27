import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SectionStats, Topic } from "../api/sections";
import type { FeedPage, FeedQuery, ListSummary } from "../api/types";
import { routes } from "../app/routes";
import { HIDDEN_KEY } from "../features/community/hidden";
import { useHiddenStoreForTests } from "../features/community/useHidden";
import { createSectionsStore } from "../features/sections/useSections";
import { localStorageStore, memoryStore } from "../lib/storage";
import { MAX_SEARCH_QUERY, SEARCH_DEBOUNCE_MS, SearchPage, TOGETHER_MS } from "./SearchPage";

const mocks = vi.hoisted(() => ({
  loadFeed: vi.fn<(query: FeedQuery) => Promise<FeedPage>>(),
  findTopics: vi.fn<(q: string, section?: string) => Promise<{ topics: Topic[] }>>(),
  noteSearchMiss: vi.fn<(q: string) => Promise<void>>(),
  loadTopic: vi.fn<(id: string) => Promise<Topic>>(),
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
  loadFeed: mocks.loadFeed,
  findTopics: mocks.findTopics,
  noteSearchMiss: mocks.noteSearchMiss,
  loadTopic: mocks.loadTopic,
  loadList: vi.fn(),
  loadRanking: vi.fn(),
  noteTake: vi.fn(),
  claimKept: vi.fn(),
  keepRanking: vi.fn(),
  loadMyRankings: vi.fn(),
  loadMyLists: vi.fn(),
  rearrangeRanking: vi.fn(),
}));

const summary = (id: string, title: string): ListSummary => ({
  id,
  title,
  authorUid: "u1",
  authorName: "danylo",
  authorPhotoUrl: null,
  category: "anime",
  itemCount: 12,
  coverImageUrl: null,
  previewImages: [],
  tierColors: [],
  updatedAt: 0,
  takeCount: 3,
});

const stats = (id: string, more: Partial<SectionStats> = {}): SectionStats => ({
  id,
  listCount: 0,
  followerCount: 0,
  newThisWeek: 0,
  collage: [],
  following: false,
  ...more,
});

const topic = (id: string, name: string, more: Partial<Topic> = {}): Topic => ({
  id,
  name,
  section: "games",
  status: "approved",
  listCount: 0,
  followerCount: 0,
  following: false,
  mergedInto: null,
  ...more,
});

const open = (path: string) => {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<RouterProvider router={router} />);
  return router;
};

beforeEach(() => {
  mocks.loadFeed.mockReset();
  mocks.loadFeed.mockResolvedValue({ lists: [summary("d1", "Something")], nextCursor: null });
  mocks.findTopics.mockReset();
  mocks.findTopics.mockResolvedValue({ topics: [] });
  mocks.noteSearchMiss.mockReset();
  mocks.noteSearchMiss.mockResolvedValue(undefined);
  mocks.loadTopic.mockReset();
  mocks.loadTopic.mockImplementation(async (id) => topic(id, "Naruto", { section: "anime" }));
});

describe("SearchPage", () => {
  // Proxy #173: a `q` over 500 characters is 400 QUERY_TOO_LONG; a pasted wall of text still searches.
  it("sends at most its own length of words, however long the address", async () => {
    open(`/search?q=${"a".repeat(600)}`);
    await waitFor(() => expect(mocks.loadFeed).toHaveBeenCalled());
    const asked = mocks.loadFeed.mock.calls.map(([query]) => (query as FeedQuery).q ?? "");
    expect(asked.every((q) => q.length === MAX_SEARCH_QUERY)).toBe(true);
    const topics = mocks.findTopics.mock.calls.map(([q]) => q as string);
    expect(topics.every((q) => q.length <= MAX_SEARCH_QUERY)).toBe(true);
  });

  it("searches the feed for the words in the address, most ranked first", async () => {
    mocks.loadFeed.mockResolvedValue({
      lists: [summary("a1", "Ghibli, ranked"), summary("b2", "Anime openings")],
      nextCursor: "c1",
    });
    open("/search?q=anime");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("“anime”");
    expect(mocks.loadFeed).toHaveBeenCalledWith({ q: "anime", sort: "popular" });
    expect(await screen.findByRole("link", { name: /Ghibli, ranked/ })).toBeInTheDocument();
    expect(screen.getByText("2 lists, and more")).toBeInTheDocument();
    expect(within(screen.getByRole("main")).getByRole("searchbox")).toHaveValue("anime");
    // The backend orders a search by title, so there is no order to choose.
    expect(screen.queryByRole("group", { name: "Order" })).toBeNull();
  });

  it("finds topics by name next to the lists, approved ones only, each over its own section", async () => {
    mocks.findTopics.mockResolvedValue({
      topics: [
        topic("t1", "Zelda"),
        topic("t2", "Zeldas, pending", { status: "pending" }),
        topic("t3", "Zelda films", { section: "movies" }),
        topic("t4", "Zelda anything", { section: null }),
      ],
    });
    open("/search?q=zel");
    const tiles = within(await screen.findByRole("navigation", { name: "Topics" }));
    expect(mocks.findTopics).toHaveBeenCalledWith("zel", undefined);
    expect(tiles.getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual([
      "/s/games/t/t1",
      "/s/movies/t/t3",
      "/s/other/t/t4",
    ]);
    expect(screen.getByRole("heading", { level: 2, name: "Topics" })).toBeInTheDocument();
    expect(await screen.findByRole("link", { name: /Something/ })).toBeInTheDocument();
  });

  it("draws the lists together with the topics, however much later the topics come within a second", async () => {
    let answer: (value: { topics: Topic[] }) => void = () => undefined;
    mocks.findTopics.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    open("/search?q=zel");
    await waitFor(() => expect(mocks.findTopics).toHaveBeenCalled());
    await act(() => new Promise((resolve) => setTimeout(resolve, 100)));
    expect(screen.queryByRole("link", { name: /Something/ })).toBeNull();
    expect(document.querySelector(".feed--loading")).not.toBeNull();
    await act(async () => answer({ topics: [topic("t1", "Zelda")] }));
    const nav = screen.getByRole("navigation", { name: "Topics" });
    const lists = screen.getByRole("link", { name: /Something/ });
    expect(nav.compareDocumentPosition(lists) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("asks for topics in the section chosen; lists on screen after a second stay put, the topics under them", async () => {
    let answer: (value: { topics: Topic[] }) => void = () => undefined;
    mocks.findTopics.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    open("/search?q=zel&category=games");
    await waitFor(() => expect(mocks.findTopics).toHaveBeenCalledWith("zel", "games"));
    expect(
      await screen.findByRole("link", { name: /Something/ }, { timeout: 3 * TOGETHER_MS }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "Topics" })).toBeNull();
    answer({ topics: [topic("t1", "Zelda")] });
    const nav = await screen.findByRole("navigation", { name: "Topics" });
    const lists = screen.getByRole("link", { name: /Something/ });
    expect(nav.compareDocumentPosition(lists) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
  });

  it("says nothing was found only once the topics have answered none", async () => {
    let answer: (value: { topics: Topic[] }) => void = () => undefined;
    mocks.findTopics.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    mocks.loadFeed.mockResolvedValue({ lists: [], nextCursor: null });
    open("/search?q=qwzx");
    await waitFor(() => expect(mocks.loadFeed).toHaveBeenCalled());
    await act(() => Promise.resolve());
    // No lists, and the topics not in yet: no answer to give, neither "nothing" nor "0 lists".
    expect(screen.queryByText(/No lists match/)).toBeNull();
    expect(screen.queryByText("0 lists")).toBeNull();
    expect(screen.queryByText("Nothing published yet")).toBeNull();
    expect(mocks.noteSearchMiss).not.toHaveBeenCalled();
    answer({ topics: [] });
    expect(await screen.findByText(/No lists match/)).toBeInTheDocument();
    await waitFor(() => expect(mocks.noteSearchMiss).toHaveBeenCalledWith("qwzx"));
  });

  it("does not take topics that could not be read for none, and tells staff of no empty search (audit WU14)", async () => {
    mocks.loadFeed.mockResolvedValue({ lists: [], nextCursor: null });
    mocks.findTopics.mockRejectedValueOnce(new Error("down"));
    open("/search?q=qwzx");
    // Whatever the page settles on, it is no empty search to tell staff of.
    await screen.findAllByText(/Could not load the topics\.|No lists match/);
    await act(() => Promise.resolve());
    expect(mocks.noteSearchMiss).not.toHaveBeenCalled();
    const trouble = screen.getByRole("alert");
    expect(trouble).toHaveTextContent("Could not load the topics.");
    // The lists did answer none, which is said as it is, beside the topics' trouble.
    expect(screen.getByText(/No lists match/)).toBeInTheDocument();
    expect(screen.queryByText("Nothing published yet")).toBeNull();
    // The lists did answer: none of them, as the count says.
    expect(screen.getByText("0 lists")).toBeInTheDocument();

    // Another try asks for the topics alone; once they answer none, it is nothing, said once.
    const searches = () => mocks.loadFeed.mock.calls.filter(([query]) => query.q === "qwzx").length;
    const before = searches();
    await userEvent.click(within(trouble).getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/No lists match/)).toBeInTheDocument();
    expect(mocks.findTopics).toHaveBeenCalledTimes(2);
    expect(searches()).toBe(before);
    await waitFor(() => expect(mocks.noteSearchMiss).toHaveBeenCalledWith("qwzx"));
    expect(mocks.noteSearchMiss).toHaveBeenCalledTimes(1);
  });

  it("counts topics alone as an answer, and shows them when the lists could not be read", async () => {
    mocks.findTopics.mockResolvedValue({ topics: [topic("t1", "Zelda")] });
    mocks.loadFeed.mockResolvedValue({ lists: [], nextCursor: null });
    open("/search?q=zel");
    expect(await screen.findByRole("link", { name: "Zelda" })).toBeInTheDocument();
    expect(screen.queryByText(/No lists match/)).toBeNull();
    expect(screen.queryByText("Nothing published yet")).toBeNull();

    mocks.loadFeed.mockRejectedValue(new Error("down"));
    open("/search?q=zelda");
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: "Zelda" })).not.toHaveLength(0);
  });

  it("finds sections by their name in any language, above the topics and the lists", async () => {
    mocks.findTopics.mockResolvedValue({ topics: [topic("t1", "Anime openings")] });
    open("/search?q=аниме");
    const tiles = within(await screen.findByRole("navigation", { name: "Sections" }));
    expect(tiles.getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual([
      "/s/anime",
    ]);
    expect(
      screen.getAllByRole("heading", { level: 2 }).map((heading) => heading.textContent),
    ).toEqual(["Sections", "Topics", "Lists"]);
    expect(await screen.findByRole("link", { name: /Something/ })).toBeInTheDocument();
    expect(mocks.noteSearchMiss).not.toHaveBeenCalled();
  });

  it("says no count of lists when sections alone are the answer", async () => {
    mocks.loadFeed.mockResolvedValue({ lists: [], nextCursor: null });
    open("/search?q=аниме");
    await screen.findByRole("navigation", { name: "Sections" });
    expect(screen.queryByText("0 lists")).toBeNull();
  });

  it("adds no step to Back for Enter on the words the address already has", async () => {
    const router = createMemoryRouter(routes, { initialEntries: ["/s/anime", "/search?q=star"] });
    render(<RouterProvider router={router} />);
    const box = within(screen.getAllByRole("search").at(-1)!).getByRole("searchbox");
    await userEvent.type(box, "{Enter}");
    expect(router.state.historyAction).toBe("REPLACE");
    await userEvent.type(box, "s{Enter}");
    expect(router.state.location.search).toBe("?q=stars");
    expect(router.state.historyAction).toBe("PUSH");
  });

  it("looks for no sections inside one: the words are for its lists", async () => {
    mocks.loadFeed.mockResolvedValue({ lists: [], nextCursor: null });
    open("/search?q=anime&category=anime");
    expect(await screen.findByText(/No lists match/)).toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "Sections" })).toBeNull();
  });

  it("tells staff once what a search found nothing for, and not what it found", async () => {
    mocks.loadFeed.mockResolvedValue({ lists: [], nextCursor: null });
    open("/search?q=qwzx");
    expect(await screen.findByText(/No lists match/)).toBeInTheDocument();
    await waitFor(() => expect(mocks.noteSearchMiss).toHaveBeenCalledWith("qwzx"));
    expect(mocks.noteSearchMiss).toHaveBeenCalledTimes(1);

    mocks.noteSearchMiss.mockClear();
    mocks.noteSearchMiss.mockRejectedValue(new Error("down"));
    mocks.findTopics.mockResolvedValue({ topics: [topic("t1", "Zelda")] });
    open("/search?q=zel");
    expect(await screen.findByRole("link", { name: "Zelda" })).toBeInTheDocument();
    expect(mocks.noteSearchMiss).not.toHaveBeenCalled();
  });

  it("searches the lists alone when the topics could not be read, and says so", async () => {
    mocks.findTopics.mockRejectedValue(new Error("down"));
    open("/search?q=zel");
    expect(await screen.findByRole("link", { name: /Something/ })).toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "Topics" })).toBeNull();
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load the topics.");
    expect(mocks.noteSearchMiss).not.toHaveBeenCalled();
  });

  it("changes the order and the category through the chips while browsing", async () => {
    const router = open("/search");
    await userEvent.click(screen.getByRole("button", { name: "Newest" }));
    expect(router.state.location.search).toBe("?sort=recent");
    expect(mocks.loadFeed).toHaveBeenLastCalledWith({ sort: "recent" });

    await userEvent.click(await screen.findByRole("button", { name: "Games" }));
    expect(router.state.location.search).toBe("?sort=recent&category=games");
    expect(mocks.loadFeed).toHaveBeenLastCalledWith({ sort: "recent", category: "games" });

    await userEvent.click(screen.getByRole("button", { name: "All" }));
    expect(router.state.location.search).toBe("?sort=recent");
  });

  it("takes its section chips from the sections, approved ones in their order and Other last", async () => {
    const sections: SectionStats[] = [
      stats("games", { following: true }),
      stats("street-food", { name: "Street food", rank: 1 }),
      stats("night-markets", { name: "Night markets", status: "pending", proposerUid: "g1" }),
      stats("other"),
      stats("anime"),
    ];
    const store = createSectionsStore({
      load: async () => ({ sections }),
      follow: vi.fn(),
      unfollow: vi.fn(),
      now: () => 0,
    });
    const router = createMemoryRouter(
      [{ path: "/search", element: <SearchPage store={store} /> }],
      {
        initialEntries: ["/search?q=zzzz&category=street-food"],
      },
    );
    mocks.loadFeed.mockResolvedValue({ lists: [], nextCursor: null });
    render(<RouterProvider router={router} />);
    const chips = within(screen.getByRole("group", { name: "Section" }));
    await waitFor(() =>
      expect(chips.getAllByRole("button").map((chip) => chip.textContent)).toEqual([
        "All",
        "Games",
        "Street food",
        "Anime",
        "Other",
      ]),
    );
    expect(chips.getByRole("button", { name: "Street food" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(mocks.loadFeed).toHaveBeenCalledWith({
      q: "zzzz",
      sort: "popular",
      category: "street-food",
    });
    // Nothing found: the way back is to the section by its name.
    expect(await screen.findByRole("link", { name: "Street food" })).toHaveAttribute(
      "href",
      "/s/street-food",
    );

    await userEvent.click(chips.getByRole("button", { name: "Games" }));
    expect(router.state.location.search).toBe("?q=zzzz&category=games");
  });

  it("keeps the words when a category is chosen", async () => {
    const router = open("/search?q=anime");
    await userEvent.click(await screen.findByRole("button", { name: "Games" }));
    expect(router.state.location.search).toBe("?q=anime&category=games");
    expect(mocks.loadFeed).toHaveBeenLastCalledWith({
      q: "anime",
      sort: "popular",
      category: "games",
    });
  });

  it("browses when there is nothing to search for, and counts what it found", async () => {
    mocks.loadFeed.mockResolvedValue({ lists: [summary("a1", "One")], nextCursor: null });
    open("/search?category=games&q=%20");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Browse lists");
    expect(mocks.loadFeed).toHaveBeenCalledWith({ sort: "popular", category: "games" });
    expect(await screen.findByText("1 list")).toBeInTheDocument();
  });

  it("says when nothing has that name, points at the category and shows what is popular there", async () => {
    mocks.loadFeed.mockImplementation(async (query) =>
      query.q === undefined
        ? {
            lists: [
              summary("p1", "Popular one"),
              summary("p2", "Two"),
              summary("p3", "Three"),
              summary("p4", "Four"),
            ],
            nextCursor: null,
          }
        : { lists: [], nextCursor: null },
    );
    open("/search?q=zzzz&category=anime");
    expect(await screen.findByText(/No lists match/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Anime" })).toHaveAttribute("href", "/s/anime");
    expect(screen.getByRole("link", { name: "Make this list" })).toHaveAttribute(
      "href",
      "/b/new?title=zzzz&category=anime",
    );
    // Told when it is made: a guest is offered the sign-in first (brief of 11.12, П4).
    expect(
      await screen.findByText("We read empty searches and make the lists people ask for."),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sign in to be notified" })).toBeInTheDocument();
    // The heading first: it is there only once the second request has been
    // answered. Asked about before that, the request is an effect that may not
    // have run yet, which is how this failed on a slow CI machine.
    expect(await screen.findByRole("heading", { name: "Popular in Anime" })).toBeInTheDocument();
    expect(mocks.loadFeed).toHaveBeenCalledWith({ category: "anime", sort: "popular" });
    expect(
      within(screen.getByRole("list", { name: "Popular in Anime" })).getAllByRole("listitem"),
    ).toHaveLength(3);
    expect(screen.queryByText("Four")).toBeNull();

    open("/search?q=zzzz");
    expect((await screen.findAllByRole("link", { name: "the front page" }))[0]).toHaveAttribute(
      "href",
      "/",
    );
    expect(await screen.findAllByRole("heading", { name: "Popular" })).not.toHaveLength(0);
  });

  it("searches one character, a whole word in Japanese", async () => {
    mocks.loadFeed.mockResolvedValue({ lists: [summary("j1", "本棚")], nextCursor: null });
    open("/search?q=%E6%9C%AC");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("“本”");
    await waitFor(() => expect(mocks.loadFeed).toHaveBeenCalledWith({ q: "本", sort: "popular" }));
    expect(mocks.findTopics).toHaveBeenCalledWith("本", undefined);
  });

  it("leaves a hidden list, and everything from a hidden author, out of the suggestions", async () => {
    const store = memoryStore();
    store.write(
      HIDDEN_KEY,
      JSON.stringify({
        lists: [{ id: "p1", title: "Popular one" }],
        authors: [{ uid: "u9", name: "olena" }],
      }),
    );
    useHiddenStoreForTests(store);
    try {
      mocks.loadFeed.mockImplementation(async (query) =>
        query.q === undefined
          ? {
              lists: [
                summary("p1", "Popular one"),
                { ...summary("p2", "By olena"), authorUid: "u9" },
                summary("p3", "Three"),
              ],
              nextCursor: null,
            }
          : { lists: [], nextCursor: null },
      );
      open("/search?q=zzzz");
      const popular = await screen.findByRole("list", { name: "Popular" });
      expect(within(popular).getAllByRole("listitem")).toHaveLength(1);
      expect(within(popular).getByText("Three")).toBeInTheDocument();
    } finally {
      useHiddenStoreForTests(localStorageStore);
    }
  });

  it("gives the focus to the heading when it arrives with the focus nowhere", async () => {
    open("/search?q=anime");
    expect(screen.getByRole("heading", { level: 1 })).toHaveFocus();
  });

  it("gives the focus to its own box wherever CSS draws it, at any width (audit WU15)", async () => {
    // jsdom lays nothing out: here the box is drawn, as below 960 px.
    const drawn = vi
      .spyOn(HTMLInputElement.prototype, "getClientRects")
      .mockReturnValue({ length: 1 } as DOMRectList);
    try {
      open("/search?q=anime");
      expect(within(screen.getByRole("main")).getByRole("searchbox")).toHaveFocus();
    } finally {
      drawn.mockRestore();
    }
  });

  it("follows what is typed after a pause", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const router = open("/search?q=anime");
    const box = within(screen.getByRole("main")).getByRole("searchbox");
    await userEvent.clear(box);
    await userEvent.type(box, "ghibli");
    expect(router.state.location.search).toBe("?q=anime");
    act(() => {
      vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS + 50);
    });
    expect(router.state.location.search).toBe("?q=ghibli");
    expect(mocks.loadFeed).toHaveBeenLastCalledWith({ q: "ghibli", sort: "popular" });
  });

  it("keeps a chip pressed during the pause", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const router = open("/search?q=anime");
    const box = within(screen.getByRole("main")).getByRole("searchbox");
    await userEvent.clear(box);
    await userEvent.type(box, "ghibli");
    await userEvent.click(await screen.findByRole("button", { name: "Games" }));
    act(() => {
      vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS + 50);
    });
    expect(router.state.location.search).toBe("?q=ghibli&category=games");
    expect(mocks.loadFeed).toHaveBeenLastCalledWith({
      q: "ghibli",
      sort: "popular",
      category: "games",
    });
  });
});

describe("SearchPage inside a section or a topic", () => {
  const pageBox = () => within(screen.getByRole("main"));

  it("searches one topic's lists alone and names the topic in the box", async () => {
    open("/search?q=best&category=anime&topic=t1");
    expect(mocks.loadFeed).toHaveBeenCalledWith({
      q: "best",
      sort: "popular",
      category: "anime",
      topic: "t1",
    });
    expect(await pageBox().findByRole("searchbox", { name: "Search in Naruto" })).toHaveValue(
      "best",
    );
    expect(pageBox().getByText("in Naruto")).toBeInTheDocument();
    // Inside a topic the words look for its lists, not for topics or sections.
    expect(mocks.findTopics).not.toHaveBeenCalled();
    expect(mocks.loadTopic).toHaveBeenCalledWith("t1");
    // The bar's field carries the same place, once the page has told the shell.
    expect(
      await within(screen.getByRole("banner")).findByRole("searchbox", {
        name: "Search in Naruto",
      }),
    ).toBeInTheDocument();
  });

  it("widens to the whole site on the chip's cross, keeping the words, in place", async () => {
    const router = open("/search?q=best&category=anime&topic=t1");
    await userEvent.click(await pageBox().findByRole("button", { name: "Search everywhere" }));
    expect(router.state.location.search).toBe("?q=best");
    expect(router.state.historyAction).toBe("REPLACE");
    expect(mocks.loadFeed).toHaveBeenLastCalledWith({ q: "best", sort: "popular" });
    expect(pageBox().getByRole("searchbox", { name: /Search lists/ })).toHaveFocus();
    expect(pageBox().queryByText("in Naruto")).toBeNull();
  });

  it("names the section searched in, and Backspace in the empty box widens it", async () => {
    const router = open("/search?category=anime");
    const box = await pageBox().findByRole("searchbox", { name: "Search in Anime" });
    await userEvent.type(box, "{Backspace}");
    expect(router.state.location.search).toBe("");
    expect(pageBox().queryByText("in Anime")).toBeNull();
  });

  it("widens to the whole site from the bar's chip too", async () => {
    const router = open("/search?q=best&category=anime");
    const bar = within(screen.getByRole("banner"));
    await userEvent.click(await bar.findByRole("button", { name: "Search everywhere" }));
    expect(router.state.location.search).toBe("?q=best");
    expect(bar.getByRole("searchbox", { name: "Search lists" })).toHaveFocus();
  });

  it("keeps a search typed in the box inside the topic", async () => {
    const router = open("/search?category=anime&topic=t1");
    await userEvent.type(
      await pageBox().findByRole("searchbox", { name: "Search in Naruto" }),
      "x",
    );
    await waitFor(() => expect(router.state.location.search).toBe("?q=x&category=anime&topic=t1"));
  });

  it("points at the topic when nothing in it has the words, and tells staff nothing", async () => {
    mocks.loadFeed.mockResolvedValue({ lists: [], nextCursor: null });
    open("/search?q=zzz&category=anime&topic=t1");
    expect(await screen.findByText(/No lists match/)).toBeInTheDocument();
    expect(await screen.findByRole("link", { name: "Naruto" })).toHaveAttribute(
      "href",
      "/s/anime/t/t1",
    );
    expect(mocks.noteSearchMiss).not.toHaveBeenCalled();
  });

  it("still keeps to the topic when its name cannot be read", async () => {
    mocks.loadTopic.mockRejectedValue(new Error("down"));
    open("/search?q=best&category=anime&topic=t1");
    await screen.findByRole("link", { name: /Something/ });
    expect(mocks.loadFeed).toHaveBeenCalledWith(expect.objectContaining({ topic: "t1" }));
    expect(screen.queryByRole("button", { name: "Search everywhere" })).toBeNull();
  });

  it("drops the topic when a section chip is pressed", async () => {
    const router = open("/search?q=best&category=anime&topic=t1");
    const chips = within(await screen.findByRole("group", { name: "Section" }));
    await userEvent.click(chips.getByRole("button", { name: "All" }));
    expect(router.state.location.search).toBe("?q=best");
  });
});

describe("the search box on the front page", () => {
  it("takes the words the bar's field brings, instead of writing its own back", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    open("/search?q=anime&sort=recent");
    await screen.findByRole("heading", { level: 1 });
    const bar = within(screen.getByRole("banner"));
    await userEvent.clear(bar.getByRole("searchbox"));
    await userEvent.type(bar.getByRole("searchbox"), "zzz{Enter}");
    expect(await screen.findByRole("heading", { level: 1 })).toHaveTextContent("“zzz”");
    expect(within(screen.getByRole("main")).getByRole("searchbox")).toHaveValue("zzz");
    // Longer than the page's own box waits before it writes what it holds.
    act(() => {
      vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS + 50);
    });
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("“zzz”");
  });

  it("leads to the results for what was typed", async () => {
    const router = open("/");
    const box = within(screen.getByRole("main")).getByRole("searchbox");
    expect(box).toBeEnabled();
    await userEvent.type(box, "ghibli{Enter}");
    expect(router.state.location.pathname).toBe("/search");
    expect(router.state.location.search).toBe("?q=ghibli");
    expect(await screen.findByRole("heading", { level: 1 })).toHaveTextContent("“ghibli”");
  });
});

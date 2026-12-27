import { SearchScopeContext, type SearchScope } from "../app/searchScope";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiFailure } from "../api/errors";
import type { SectionStats, Topic } from "../api/sections";
import type { ReportRequest } from "../api/community";
import type { FeedPage, FeedQuery, ListSummary } from "../api/types";
import { SessionContext, type Session } from "../app/session";
import { createSectionsStore, type SectionsDeps } from "../features/sections/useSections";
import type { SignInOutcome } from "../lib/signIn";
import { PRELOAD_ID, resetPreloadForTests } from "../lib/preload";
import { memoryStore } from "../lib/storage";
import { useHiddenStoreForTests } from "../features/community/useHidden";
import { sayOnTheSite, siteNotice } from "../ui/siteNotice";
import { setStrings } from "../strings";
import { SectionPage } from "./SectionPage";
import { SectionsPage } from "./SectionsPage";
import type { TopicDeps } from "./SectionPageState";
import { TopicPage } from "./TopicPage";

vi.mock("../lib/api", async () => (await import("../test/apiMock")).apiStubs());

const stats = (id: string, more: Partial<SectionStats> = {}): SectionStats => ({
  id,
  listCount: 812,
  followerCount: 3410,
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
  listCount: 64,
  followerCount: 210,
  following: false,
  createdBy: "u9",
  mergedInto: null,
  ...more,
});

const member: Session["account"] = {
  kind: "signedIn",
  uid: "u1",
  displayName: "D",
  photoUrl: null,
};

const load = vi.fn<(query: FeedQuery) => Promise<FeedPage>>();
const sectionsDeps = {
  load: vi.fn<SectionsDeps["load"]>(),
  follow: vi.fn<SectionsDeps["follow"]>(),
  unfollow: vi.fn<SectionsDeps["unfollow"]>(),
};
const topics = {
  load: vi.fn<TopicDeps["load"]>(),
  mine: vi.fn<TopicDeps["mine"]>(),
  one: vi.fn<TopicDeps["one"]>(),
  follow: vi.fn<TopicDeps["follow"]>(),
  unfollow: vi.fn<TopicDeps["unfollow"]>(),
};

const loadOne = vi.fn<(id: string) => Promise<SectionStats>>();
const report = vi.fn<(id: string, request: ReportRequest) => Promise<void>>();
const signIn = vi.fn<() => Promise<SignInOutcome>>();
/** Where the page tells the bar's field to search. */
const scoped = vi.fn<(scope: SearchScope | null) => void>();

function open(path: string, account: Session["account"] = member) {
  return openLater(path, account).router;
}

/** The same, for a page opened before its session is known. */
function openLater(path: string, first: Session["account"]) {
  const store = createSectionsStore({ ...sectionsDeps, now: () => 0 });
  const deps = { load, store, topics, loadOne, report };
  const router = createMemoryRouter(
    [
      { path: "/s", element: <SectionsPage store={store} /> },
      { path: "/s/:id", element: <SectionPage {...deps} /> },
      { path: "/s/:id/t/:topic", element: <TopicPage {...deps} /> },
      { path: "/", element: <h1>Home</h1> },
    ],
    { initialEntries: [path] },
  );
  const under = (account: Session["account"]) => (
    <SessionContext.Provider
      value={{
        account,
        signIn,
        signOut: async () => undefined,
        refresh: () => undefined,
      }}
    >
      <SearchScopeContext.Provider value={scoped}>
        <RouterProvider router={router} />
      </SearchScopeContext.Provider>
    </SessionContext.Provider>
  );
  const { rerender } = render(under(first));
  return { router, comes: (account: Session["account"]) => rerender(under(account)) };
}

beforeEach(() => {
  sayOnTheSite(null);
  report.mockReset();
  report.mockResolvedValue(undefined);
  load.mockReset();
  load.mockResolvedValue({ lists: [], nextCursor: null });
  sectionsDeps.load.mockReset();
  sectionsDeps.load.mockResolvedValue({
    sections: [
      stats("games"),
      stats("anime", { listCount: 3 }),
      stats("other", { listCount: 900 }),
    ],
  });
  sectionsDeps.follow.mockReset();
  sectionsDeps.follow.mockResolvedValue({ following: true });
  sectionsDeps.unfollow.mockReset();
  sectionsDeps.unfollow.mockResolvedValue({ following: false });
  topics.load.mockReset();
  topics.load.mockResolvedValue({
    topics: [topic("t1", "Indies", { followerCount: 3 }), topic("t2", "Pokémon")],
  });
  topics.mine.mockReset();
  topics.mine.mockResolvedValue({
    topics: [topic("t3", "Speedruns", { status: "pending", createdBy: "u1" })],
  });
  topics.one.mockReset();
  topics.one.mockRejectedValue(new ApiFailure({ kind: "notFound" }));
  topics.follow.mockReset();
  topics.follow.mockResolvedValue({ following: true });
  topics.unfollow.mockReset();
  topics.unfollow.mockResolvedValue({ following: false });
  loadOne.mockReset();
  loadOne.mockRejectedValue(new ApiFailure({ kind: "notFound" }));
  signIn.mockReset();
  signIn.mockResolvedValue({ kind: "cancelled" });
  useHiddenStoreForTests(memoryStore());
});

/** The section's topics as tiles, once they have answered. */
const tiles = async () => {
  const grid = within(await screen.findByRole("navigation", { name: "Topics" }));
  await grid.findByRole("link", { name: "Pokémon" });
  return grid;
};

describe("SectionPage", () => {
  it("heads the section with Follow, its topics as tiles, a line, and all its lists", async () => {
    open("/s/games");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Games");
    await waitFor(() => expect(sectionsDeps.load).toHaveBeenCalled());
    // The lists are the section's own, whatever topic they carry.
    expect(load).toHaveBeenCalledWith({ category: "games", sort: "popular" });

    const grid = await tiles();
    // Each block under its own title, with its count (section layout, 14.11).
    expect(screen.getByRole("heading", { level: 2, name: "Topics · 3" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "Lists · 812" })).toBeInTheDocument();
    expect(screen.getByRole("separator")).toBeInTheDocument();
    const all = screen.getByRole("navigation", { name: "Topics" }).querySelectorAll("a, button");
    // By followers, then this person's waiting ones.
    expect([...all].map((tile) => tile.getAttribute("href"))).toEqual([
      "/s/games/t/t2",
      "/s/games/t/t1",
      null,
    ]);
    expect(grid.getByRole("button", { name: "Speedruns · waiting" })).toHaveTextContent(
      /Waiting\s*Speedruns/,
    );
    expect(screen.getByRole("button", { name: /Suggest a topic/ })).toBeInTheDocument();
    // Followers are not counted on the page: a small count makes it look empty.
    expect(screen.getByRole("button", { name: "Follow" })).toBeInTheDocument();
    expect(screen.queryByText(/followers?|3,410/)).toBeNull();
    // The chips and their All are gone with the filtering they did.
    expect(screen.queryByRole("link", { name: "All" })).toBeNull();
  });

  it("follows at once, and unfollows with a way back", async () => {
    open("/s/games");
    await tiles();
    await userEvent.click(screen.getByRole("button", { name: "Follow" }));
    expect(sectionsDeps.follow).toHaveBeenCalledWith("games");
    expect(screen.getByRole("button", { name: /Following/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.queryByText(/followers?|3,411/)).toBeNull();

    await userEvent.click(screen.getByRole("button", { name: /Following/ }));
    expect(sectionsDeps.unfollow).toHaveBeenCalledWith("games");
    expect(screen.getByRole("status")).toHaveTextContent("Unfollowed Games");
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(sectionsDeps.follow).toHaveBeenCalledTimes(2);
  });

  it("says so when a follow does not go through", async () => {
    sectionsDeps.follow.mockRejectedValue(new ApiFailure({ kind: "offline" }));
    open("/s/games");
    await tiles();
    await userEvent.click(screen.getByRole("button", { name: "Follow" }));
    expect(await screen.findByRole("status")).toHaveTextContent("Couldn’t follow. Try again.");
  });

  it("goes on to the section it was merged into when a Follow finds it merged", async () => {
    sectionsDeps.follow.mockRejectedValue(
      new ApiFailure({ kind: "merged", into: "games", topic: null }),
    );
    const router = open("/s/anime");
    await tiles();
    await userEvent.click(screen.getByRole("button", { name: "Follow" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/s/games"));
    // The old page may still be on screen for a moment: wait for the new one's heading.
    expect(await screen.findByRole("heading", { level: 1, name: /Games/ })).toBeInTheDocument();
    expect(screen.queryByText("Couldn’t follow. Try again.")).toBeNull();
  });

  // QA W44: the press was lost on the way, and nothing said why the page changed.
  it("carries a Follow of a merged section over to the one it went into, and says so", async () => {
    let followsGames = false;
    sectionsDeps.load.mockImplementation(async () => ({
      sections: [stats("games", { following: followsGames }), stats("other")],
    }));
    sectionsDeps.follow.mockImplementation(async (id) => {
      if (id === "anime") throw new ApiFailure({ kind: "merged", into: "games", topic: null });
      followsGames = true;
      return { following: true };
    });
    const router = open("/s/anime");
    await tiles();
    await userEvent.click(screen.getByRole("button", { name: "Follow" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/s/games"));
    await waitFor(() => expect(sectionsDeps.follow).toHaveBeenLastCalledWith("games"));
    await waitFor(() =>
      expect(siteNotice()?.text).toBe("“Anime” was merged into Games. You follow Games now."),
    );
    expect(
      await screen.findByRole("button", { name: /Following/, pressed: true }),
    ).toBeInTheDocument();
  });

  // QA P16: the backend now answers an Unfollow of a merged section 410, its
  // followers moved to the section it went into: that one is left instead.
  it("carries an Unfollow of a merged section over to the one it went into, with Undo", async () => {
    sectionsDeps.load.mockResolvedValue({
      sections: [
        stats("games", { following: true }),
        stats("anime", { following: true }),
        stats("other", { listCount: 900 }),
      ],
    });
    sectionsDeps.unfollow.mockImplementation(async (id) => {
      if (id === "anime") throw new ApiFailure({ kind: "merged", into: "games", topic: null });
      return { following: false };
    });
    const router = open("/s/anime");
    await tiles();
    await userEvent.click(await screen.findByRole("button", { name: /Following/ }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/s/games"));
    await waitFor(() => expect(sectionsDeps.unfollow).toHaveBeenLastCalledWith("games"));
    await waitFor(() =>
      expect(siteNotice()?.text).toBe("“Anime” was merged into Games. You no longer follow Games."),
    );
    act(() => siteNotice()?.action?.onClick());
    await waitFor(() => expect(sectionsDeps.follow).toHaveBeenLastCalledWith("games"));
  });

  // QA W54: a section newer than the site's list, or a hidden one, was named by its id.
  it("names a section this site does not hold yet by asking for it, and never by its id", async () => {
    sectionsDeps.follow.mockImplementation(async (id) => {
      if (id === "anime") throw new ApiFailure({ kind: "merged", into: "s-new1", topic: null });
      return { following: true };
    });
    loadOne.mockResolvedValue(stats("s-new1", { name: "Japanese animation", hidden: true }));
    const router = open("/s/anime");
    await tiles();
    await userEvent.click(screen.getByRole("button", { name: "Follow" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/s/s-new1"));
    await waitFor(() =>
      expect(siteNotice()?.text).toBe(
        "“Anime” was merged into Japanese animation. You follow Japanese animation now.",
      ),
    );
  });

  it("says another section, not its id, when the one it went into cannot be read", async () => {
    sectionsDeps.follow.mockImplementation(async (id) => {
      if (id === "anime") throw new ApiFailure({ kind: "merged", into: "s-new1", topic: null });
      return { following: true };
    });
    loadOne.mockRejectedValue(new ApiFailure({ kind: "offline" }));
    open("/s/anime");
    await tiles();
    await userEvent.click(screen.getByRole("button", { name: "Follow" }));
    await waitFor(() =>
      expect(siteNotice()?.text).toBe(
        "“Anime” was merged into another section. You follow that one now.",
      ),
    );
  });

  it("says to press again there when the carried-over follow does not go through", async () => {
    sectionsDeps.follow.mockImplementation(async (id) => {
      throw id === "anime"
        ? new ApiFailure({ kind: "merged", into: "games", topic: null })
        : new ApiFailure({ kind: "offline" });
    });
    open("/s/anime");
    await tiles();
    await userEvent.click(screen.getByRole("button", { name: "Follow" }));
    await waitFor(() =>
      expect(siteNotice()?.text).toBe("“Anime” was merged into Games. Try again there."),
    );
  });

  it("offers no Follow until whom the person follows is known", async () => {
    let answer!: (value: { sections: SectionStats[] }) => void;
    sectionsDeps.load.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    open("/s/games");
    await tiles();
    expect(screen.queryByRole("button", { name: "Follow" })).toBeNull();
    await act(async () => answer({ sections: [stats("games", { following: true })] }));
    expect(screen.getByRole("button", { name: /Following/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  it("takes no second press while the first is on its way", async () => {
    let landed!: () => void;
    sectionsDeps.follow.mockReturnValue(new Promise((resolve) => (landed = () => resolve({}))));
    open("/s/games");
    await tiles();
    await userEvent.dblClick(screen.getByRole("button", { name: "Follow" }));
    expect(sectionsDeps.follow).toHaveBeenCalledTimes(1);
    expect(sectionsDeps.unfollow).not.toHaveBeenCalled();
    expect(screen.queryByText("Unfollowed Games")).toBeNull();
    await act(async () => landed());
    await userEvent.click(screen.getByRole("button", { name: /Following/ }));
    expect(sectionsDeps.unfollow).toHaveBeenCalledWith("games");
  });

  it("says an unfollow did not go through as an unfollow", async () => {
    sectionsDeps.follow.mockResolvedValue({ following: true });
    sectionsDeps.unfollow.mockRejectedValue(new ApiFailure({ kind: "offline" }));
    open("/s/games");
    await tiles();
    await userEvent.click(screen.getByRole("button", { name: "Follow" }));
    await userEvent.click(screen.getByRole("button", { name: /Following/ }));
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent("Couldn’t unfollow. Try again."),
    );
  });

  it("asks a guest to sign in before following", async () => {
    open("/s/games", { kind: "guest", uid: null });
    await tiles();
    await userEvent.click(screen.getByRole("button", { name: "Follow" }));
    expect(screen.getByRole("heading", { name: "Sign in to follow" })).toBeInTheDocument();
    // A section is no person one likes.
    expect(screen.getByRole("dialog")).toHaveTextContent(/sections and topics/);
    expect(sectionsDeps.follow).not.toHaveBeenCalled();
    // A guest has no waiting topics to be asked about.
    expect(topics.mine).not.toHaveBeenCalled();
  });

  it("opens a topic's own page from its tile", async () => {
    const router = open("/s/games");
    const grid = await tiles();
    await userEvent.click(grid.getByRole("link", { name: "Pokémon" }));
    expect(await screen.findByRole("heading", { level: 1 })).toHaveTextContent("Pokémon");
    expect(router.state.location.pathname).toBe("/s/games/t/t2");
    await waitFor(() => expect(load).toHaveBeenLastCalledWith({ topic: "t2", sort: "popular" }));
  });

  it.each([
    ["a guest", { ...member, kind: "guest" } as Session["account"], 2],
    ["a person", member, 3],
  ])("keeps the topics it has drawn when %s turns out to be there", async (_, who, after) => {
    let answer: (found: { topics: Topic[] }) => void = () => undefined;
    topics.mine.mockReturnValue(new Promise((done) => (answer = done)));
    const { comes } = openLater("/s/games", null);
    const nav = await screen.findByRole("navigation", { name: "Topics" });
    const tile = within(nav).getByRole("link", { name: /Indies/ });

    comes(who);
    // The very same tiles, not others drawn after a moment of grey ones.
    expect(tile).toBeInTheDocument();
    expect(document.querySelector(".section-placeholder__tile")).toBeNull();
    await act(async () =>
      answer({ topics: [topic("t3", "Speedruns", { status: "pending", section: "games" })] }),
    );
    expect(tile).toBeInTheDocument();
    expect(nav.children).toHaveLength(after);
  });

  it("opens what is known of a waiting topic in place, without a way to take it back", async () => {
    const router = open("/s/games");
    const grid = await tiles();
    await userEvent.click(grid.getByRole("button", { name: "Speedruns · waiting" }));
    const sheet = screen.getByRole("dialog", { name: "Speedruns" });
    // A topic's words: its lists are on this page already, under its label.
    expect(sheet).toHaveTextContent(
      "A moderator will look at it. Until then its lists stay in Games with this label.",
    );
    expect(sheet).not.toHaveTextContent("show here");
    expect(sheet).toHaveTextContent("Only you see this topic until then.");
    expect(within(sheet).queryByRole("button", { name: "Withdraw" })).toBeNull();
    expect(router.state.location.pathname).toBe("/s/games");
    await userEvent.click(within(sheet).getByRole("button", { name: "OK" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("draws a topic's own picture on its tile, and its section's art without one", async () => {
    topics.load.mockResolvedValue({
      topics: [
        topic("t1", "Indies", { pictureUrl: "https://pictures.test/indies.webp" }),
        topic("t2", "Pokémon", { pictureUrl: "http://plain.test/p.webp" }),
      ],
    });
    open("/s/games");
    const grid = await tiles();
    const indies = grid.getByRole("link", { name: "Indies" });
    const own = indies.querySelector("img")!;
    expect(own).toHaveAttribute("src", "https://pictures.test/indies.webp");
    // Under its own picture only the section's tone, never the section's art,
    // which showed first and then blinked into the topic's (Danylo, 14.11).
    expect(indies).toHaveClass("topic-tile--own");
    expect(indies).not.toHaveClass("topic-tile--pictured");
    // The first two rows are asked for at once, and the picture fades in once it is here.
    expect(own).toHaveAttribute("loading", "eager");
    // The box that cuts it by its focus, or by its shape's default, carries the class.
    const placed = own.closest(".focused-picture")!;
    expect(placed).not.toHaveClass("topic-tile__picture--in");
    fireEvent.load(own);
    expect(placed).toHaveClass("topic-tile__picture--in");
    const plain = grid.getByRole("link", { name: "Pokémon" });
    expect(plain.querySelector("img")).toBeNull();
    expect(plain).toHaveStyle({ "--tint-light": "#3D6B58" });
  });

  it("loads as grey blocks of the page's own shape under the real titles, with no spinner", async () => {
    topics.load.mockReturnValue(new Promise(() => undefined));
    load.mockReturnValue(new Promise(() => undefined));
    open("/s/games");
    // The header from the sections, at once; under it the blocks it will have.
    expect(await screen.findByRole("heading", { level: 1, name: "Games" })).toBeInTheDocument();
    expect(screen.queryByRole("progressbar")).toBeNull();
    expect(screen.getByRole("heading", { level: 2, name: "Topics" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "Lists · 812" })).toBeInTheDocument();
    expect(document.querySelectorAll(".section-placeholder__tile")).toHaveLength(4);
    const cards = screen.getByLabelText("Games", { selector: ".feed--loading" });
    expect(cards).toHaveAttribute("aria-busy", "true");
    expect(cards.querySelectorAll(".list-card--placeholder")).toHaveLength(8);
    expect(screen.queryByRole("button", { name: /Suggest a topic/ })).toBeNull();
    expect(screen.queryByRole("combobox", { name: "Order" })).toBeNull();
  });

  it("keeps the Topics row with the way to suggest one when there are none, and no tiles", async () => {
    topics.load.mockResolvedValue({ topics: [] });
    topics.mine.mockResolvedValue({ topics: [] });
    open("/s/games");
    await waitFor(() => expect(topics.mine).toHaveBeenCalled());
    expect(await screen.findByRole("button", { name: /Suggest a topic/ })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "Topics" })).toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "Topics" })).toBeNull();
    expect(screen.getByRole("heading", { level: 2, name: "Lists · 812" })).toBeInTheDocument();
    // Only the tiles' grey rows went; nothing else is left waiting.
    expect(document.querySelector(".skeleton")).toBeNull();
  });

  it("folds the topics to two rows, with Show all and Show fewer", async () => {
    const many = ["a", "b", "c", "d", "e", "f"].map((id, at) => ({
      ...topic(id, "Topic " + id),
      followerCount: 100 - at,
    }));
    topics.load.mockResolvedValue({ topics: many });
    topics.mine.mockResolvedValue({ topics: [] });
    open("/s/games");
    const grid = within(await screen.findByRole("navigation", { name: "Topics" }));
    await grid.findAllByRole("link", { hidden: true });
    // Two columns before the grid is laid out (jsdom draws none): four tiles.
    const shownNow = () =>
      grid.getAllByRole("link", { hidden: true }).filter((tile) => !tile.hidden).length;
    expect(shownNow()).toBe(4);
    const more = screen.getByRole("button", { name: "Show all 6 topics" });
    expect(more).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(more);
    expect(shownNow()).toBe(6);
    await userEvent.click(screen.getByRole("button", { name: "Show fewer" }));
    expect(shownNow()).toBe(4);
  });

  it("says where topics come from before it makes a list, and makes one only when asked", async () => {
    const router = open("/s/games");
    await tiles();
    await userEvent.click(screen.getByRole("button", { name: /Suggest a topic/ }));
    const ask = screen.getByRole("dialog", { name: "Suggest a topic" });
    // Night pass W16: the site has no List settings; a topic is named in the Publish window.
    expect(ask).toHaveTextContent(/Topic in a list’s Publish window/);
    expect(ask).not.toHaveTextContent(/List settings/);
    // A new one is named there now, not only in the app.
    expect(ask).toHaveTextContent(/A new one goes out with the list/);
    expect(ask).not.toHaveTextContent(/in the app/);
    // Nothing is made by the press alone.
    expect(router.state.location.pathname).toBe("/s/games");
    await userEvent.click(within(ask).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(router.state.location.pathname).toBe("/s/games");

    await userEvent.click(screen.getByRole("button", { name: /Suggest a topic/ }));
    expect(
      within(screen.getByRole("dialog")).getByRole("link", { name: "Make a list in Games" }),
    ).toHaveAttribute("href", "/b/new?category=games");
  });

  it("draws the lists as soon as they come, the topics still grey above them until theirs (audit BU10)", async () => {
    let answer: (value: { topics: Topic[] }) => void = () => undefined;
    topics.load.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    open("/s/games");
    expect(await screen.findByRole("heading", { level: 1, name: "Games" })).toBeInTheDocument();
    // The lists are in, the topics not yet: the lists with their order, not held back.
    expect(await screen.findByText("Nothing published yet")).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Order" })).toBeInTheDocument();
    expect(document.querySelector(".feed--loading")).toBeNull();
    expect(screen.queryByRole("navigation", { name: "Topics" })).toBeNull();
    expect(document.querySelectorAll(".section-placeholder__tile")).toHaveLength(4);
    // No topics are not said while they are still asked for.
    expect(screen.getByRole("heading", { level: 2, name: "Topics" })).toBeInTheDocument();

    answer({ topics: [topic("t2", "Pokémon")] });
    const nav = (await tiles()).getByRole("link", { name: "Pokémon" }).closest("nav")!;
    expect(document.querySelector(".skeleton")).toBeNull();
    // The order sorts only the lists, so it comes after the topics, with them.
    const order = screen.getByRole("combobox", { name: "Order" });
    expect(nav.compareDocumentPosition(order) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByText("Nothing published yet")).toBeInTheDocument();
  });

  it("says the topics could not be read beside the lists, and asks for them alone again (audit BU10)", async () => {
    topics.load.mockRejectedValueOnce(new ApiFailure({ kind: "offline" }));
    open("/s/games");
    const trouble = await screen.findByRole("alert");
    expect(trouble).toHaveTextContent("Could not load the topics.");
    // Not "no topics": no count, and the lists are there all the same.
    expect(screen.getByRole("heading", { level: 2, name: "Topics" })).toBeInTheDocument();
    expect(screen.getByText("Nothing published yet")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "Lists · 812" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Suggest a topic/ })).toBeInTheDocument();
    expect(load).toHaveBeenCalledTimes(1);

    await userEvent.click(within(trouble).getByRole("button", { name: "Try again" }));
    await tiles();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("heading", { level: 2, name: "Topics · 3" })).toBeInTheDocument();
    expect(topics.load).toHaveBeenCalledTimes(2);
    // Only the topics were asked again; the lists stayed as they were.
    expect(load).toHaveBeenCalledTimes(1);
    expect(topics.mine).toHaveBeenCalledTimes(1);
  });

  it("shows no count of lists the backend has not given, and a counted zero as zero (audit WU02)", async () => {
    sectionsDeps.load.mockRejectedValueOnce(new ApiFailure({ kind: "offline" }));
    const router = open("/s/games");
    expect(await screen.findByText("Nothing published yet")).toBeInTheDocument();
    await waitFor(() => expect(sectionsDeps.load).toHaveBeenCalledTimes(1));
    // The nine stand in with zeros that nobody counted: the title has no count at all.
    expect(screen.getByRole("heading", { level: 2, name: "Lists" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { level: 2, name: /Lists · / })).toBeNull();

    // Asked again on the next visit, the backend's count shows.
    await act(() => router.navigate("/"));
    await act(() => router.navigate("/s/games"));
    expect(
      await screen.findByRole("heading", { level: 2, name: "Lists · 812" }),
    ).toBeInTheDocument();

    // A section the backend counted as empty says so.
    cleanup();
    sectionsDeps.load.mockResolvedValue({ sections: [stats("games", { listCount: 0 })] });
    open("/s/games");
    expect(await screen.findByRole("heading", { level: 2, name: "Lists · 0" })).toBeInTheDocument();
  });

  it("orders by newest on request, in the address", async () => {
    const router = open("/s/games");
    await userEvent.selectOptions(await screen.findByRole("combobox", { name: "Order" }), "recent");
    expect(router.state.location.search).toBe("?sort=recent");
    expect(load).toHaveBeenLastCalledWith({ category: "games", sort: "recent" });
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Order" }), "popular");
    expect(router.state.location.search).toBe("");
  });

  it("says there is no such section once the backend has answered", async () => {
    open("/s/nowhere");
    expect(await screen.findByText("There is nothing at this address.")).toBeInTheDocument();
    expect(loadOne).toHaveBeenCalledExactlyOnceWith("nowhere");
  });

  it("lists a section of somebody's own by its id, as it lists one of the nine", async () => {
    sectionsDeps.load.mockResolvedValue({
      sections: [stats("street-food", { name: "Street food" }), stats("other")],
    });
    open("/s/street-food");
    expect(await screen.findByRole("heading", { level: 1 })).toHaveTextContent("Street food");
    await waitFor(() =>
      expect(load).toHaveBeenCalledWith({ category: "street-food", sort: "popular" }),
    );
    expect(loadOne).not.toHaveBeenCalled();
  });

  it("asks once for a section the sections do not hold, and lists only its lists", async () => {
    loadOne.mockResolvedValue(stats("s-k3j9x2ab", { name: "Ramen", hidden: true, listCount: 4 }));
    open("/s/s-k3j9x2ab");
    expect(await screen.findByRole("heading", { level: 1 })).toHaveTextContent("Ramen");
    await waitFor(() =>
      expect(load).toHaveBeenCalledWith({ category: "s-k3j9x2ab", sort: "popular" }),
    );
    expect(loadOne).toHaveBeenCalledExactlyOnceWith("s-k3j9x2ab");
    // Never the whole feed under the section's name.
    expect(load).not.toHaveBeenCalledWith({ sort: "popular" });
  });

  it("turns Follow on a section the sections leave out, both ways", async () => {
    loadOne.mockResolvedValue(stats("retro", { name: "Retro", hidden: true }));
    open("/s/retro");
    expect(await screen.findByRole("heading", { level: 1 })).toHaveTextContent("Retro");
    const header = screen.getByRole("banner");
    await userEvent.click(within(header).getByRole("button", { name: "Follow" }));
    expect(sectionsDeps.follow).toHaveBeenCalledExactlyOnceWith("retro");
    expect(within(header).getByRole("button", { name: /Following/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await userEvent.click(within(header).getByRole("button", { name: /Following/ }));
    expect(sectionsDeps.unfollow).toHaveBeenCalledWith("retro");
    expect(within(header).getByRole("button", { name: "Follow" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
  });

  it("goes on to the section one was merged into", async () => {
    loadOne.mockRejectedValue(new ApiFailure({ kind: "merged", into: "games", topic: null }));
    const router = open("/s/videogames");
    expect(await screen.findByRole("heading", { level: 1 })).toHaveTextContent("Games");
    expect(router.state.location.pathname).toBe("/s/games");
    await waitFor(() => expect(load).toHaveBeenCalledWith({ category: "games", sort: "popular" }));
  });

  it("goes on to the topic a proposal became, inside the section it went into", async () => {
    loadOne.mockRejectedValue(new ApiFailure({ kind: "merged", into: "games", topic: "t2" }));
    const router = open("/s/s-pokemon");
    expect(await screen.findByRole("heading", { level: 1, name: "Pokémon" })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/s/games/t/t2");
    await waitFor(() => expect(load).toHaveBeenLastCalledWith({ topic: "t2", sort: "popular" }));
  });

  it("offers another try when the section could not be asked about", async () => {
    loadOne.mockRejectedValueOnce(new ApiFailure({ kind: "offline" }));
    loadOne.mockResolvedValueOnce(stats("s-k3j9x2ab", { name: "Ramen" }));
    open("/s/s-k3j9x2ab");
    expect(await screen.findByRole("alert")).toHaveTextContent("No connection");
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("heading", { level: 1 })).toHaveTextContent("Ramen");
  });
});

/*
 * The page as the site's function sends it (functions/src/searchPages.ts):
 * a search engine's browser is refused by App Check, and so is every live
 * answer; what came with the page stays on it (audit WB30).
 */
describe("a page that came with its section", () => {
  const summary = (id: string, title: string) => ({
    ...{ id, title, authorUid: "", authorName: "", authorPhotoUrl: null, anonymous: true },
    ...{ category: "games", itemCount: 5, takeCount: 1, coverImageUrl: null, previewImages: [] },
    ...{ tierColors: [], updatedAt: 1, topicId: null, topicName: null },
  });
  const came = (topicId: string | null) => {
    const script = document.createElement("script");
    script.id = PRELOAD_ID;
    script.type = "application/json";
    script.textContent = JSON.stringify({
      kind: "section",
      section: { id: "boardgames", name: "Board games", status: "approved" },
      topics: [{ ...topic("t1", "Classics"), section: "boardgames" }],
      topic: topicId,
      lists: [summary("l1", "Chess openings")],
      nextCursor: null,
    });
    document.head.append(script);
    resetPreloadForTests();
  };
  const refuse = () => {
    const refused = new ApiFailure({ kind: "offline" });
    load.mockRejectedValue(refused);
    sectionsDeps.load.mockRejectedValue(refused);
    topics.load.mockRejectedValue(refused);
    loadOne.mockRejectedValue(refused);
    topics.one.mockRejectedValue(refused);
  };
  afterEach(() => {
    document.getElementById(PRELOAD_ID)?.remove();
    resetPreloadForTests();
  });

  it("shows the section, its topics and its lists though every live answer is refused", async () => {
    came(null);
    refuse();
    open("/s/boardgames", { kind: "guest", uid: "g" });
    expect(screen.getByRole("heading", { level: 1, name: "Board games" })).toBeInTheDocument();
    await waitFor(() => expect(load).toHaveBeenCalled());
    expect(await screen.findByText("Chess openings")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Classics/ })).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("shows a topic of it the same way, and gives way to the live lists", async () => {
    came("t1");
    sectionsDeps.load.mockResolvedValue({ sections: [stats("boardgames")] });
    topics.load.mockResolvedValue({
      topics: [{ ...topic("t1", "Classics"), section: "boardgames" }],
    });
    load.mockResolvedValue({
      lists: [summary("l2", "Go openings") as unknown as ListSummary],
      nextCursor: null,
    });
    open("/s/boardgames/t/t1", { kind: "guest", uid: "g" });
    expect(screen.getByText("Chess openings")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "Classics" })).toBeInTheDocument();
    expect(await screen.findByText("Go openings")).toBeInTheDocument();
    expect(screen.queryByText("Chess openings")).toBeNull();
  });
});

describe("search in a place", () => {
  it("has the bar's field search the section first", async () => {
    open("/s/games");
    await waitFor(() =>
      expect(scoped).toHaveBeenLastCalledWith({ category: "games", name: "Games" }),
    );
  });

  it("has the bar's field search the topic first", async () => {
    open("/s/games/t/t2");
    await waitFor(() =>
      expect(scoped).toHaveBeenLastCalledWith({ category: "games", topic: "t2", name: "Pokémon" }),
    );
  });
});

describe("TopicPage", () => {
  const summary = (id: string, title: string, authorUid: string): ListSummary => ({
    id,
    title,
    authorUid,
    authorName: "Ann",
    authorPhotoUrl: null,
    category: "games",
    itemCount: 3,
    coverImageUrl: null,
    previewImages: [],
    tierColors: [],
    updatedAt: 0,
    takeCount: 0,
  });

  it("tells the moderators a list is not of this topic, and hides nothing", async () => {
    load.mockResolvedValue({
      lists: [summary("l1", "Mario karts", "u5"), summary("l2", "Mine", "u1")],
      nextCursor: null,
    });
    open("/s/games/t/t2");
    await userEvent.click(await screen.findByLabelText("More about Mario karts"));
    const menu = within(screen.getByLabelText("More about Mario karts").closest("details")!);
    expect(menu.getAllByRole("button").map((line) => line.textContent)).toEqual([
      "Not this topic",
      "Hide this list",
      "Report this list",
    ]);
    await userEvent.click(menu.getByRole("button", { name: "Not this topic" }));
    expect(report).toHaveBeenCalledExactlyOnceWith("l1", {
      reason: "wrong_category",
      note: null,
    });
    expect(screen.getByRole("status")).toHaveTextContent(
      "Noted. A moderator will move it if it belongs elsewhere.",
    );
    expect(screen.getByRole("link", { name: /Mario karts/ })).toBeInTheDocument();

    // One's own list may be out of place too, but is neither hidden nor reported.
    await userEvent.click(screen.getByLabelText("More about Mine"));
    const own = within(screen.getByLabelText("More about Mine").closest("details")!);
    expect(own.getAllByRole("button").map((line) => line.textContent)).toEqual(["Not this topic"]);
  });

  it("credits the topic's picture in the header, for everyone, read only", async () => {
    topics.load.mockResolvedValue({
      topics: [
        topic("t2", "Pokémon", {
          pictureUrl: "https://pictures.test/p.webp",
          pictureAttribution: {
            author: "Ann",
            license: "CC BY 4.0",
            licenseUrl: "https://creativecommons.org/licenses/by/4.0/",
            link: "https://commons.wikimedia.org/wiki/File:Pikachu.jpg",
          },
        }),
      ],
    });
    open("/s/games/t/t2", { kind: "guest", uid: null });
    await userEvent.click(await screen.findByRole("button", { name: "About the picture" }));
    const about = within(screen.getByRole("dialog", { name: "Pokémon" }));
    expect(about.getByText("Ann")).toBeInTheDocument();
    expect(about.getByRole("link", { name: "CC BY 4.0" })).toHaveAttribute(
      "href",
      "https://creativecommons.org/licenses/by/4.0/",
    );
    expect(about.getByRole("link", { name: "commons.wikimedia.org" })).toHaveAttribute(
      "href",
      "https://commons.wikimedia.org/wiki/File:Pikachu.jpg",
    );
    // Nobody edits it here.
    expect(about.queryByRole("button", { name: /credit/ })).toBeNull();
  });

  it("names the catalogue a topic's picture is credited to, linked as a card's", async () => {
    const link = "https://anilist.co/anime/1/Cowboy-Bebop/";
    topics.load.mockResolvedValue({
      topics: [
        topic("t2", "Cowboy Bebop", {
          pictureUrl: "https://pictures.test/cb.webp",
          pictureAttribution: { source: "anilist", link, id: "anilist:1" },
        }),
      ],
    });
    open("/s/games/t/t2", { kind: "guest", uid: null });
    await userEvent.click(await screen.findByRole("button", { name: "About the picture" }));
    const about = within(screen.getByRole("dialog", { name: "Cowboy Bebop" }));
    expect(about.getByRole("link", { name: "anilist.co" })).toHaveAttribute("href", link);
    expect(about.queryByText("Licence")).toBeNull();
  });

  it("offers no credit for a topic without a picture, or a credit without its page", async () => {
    topics.load.mockResolvedValue({
      topics: [
        topic("t2", "Pokémon", {
          pictureAttribution: { license: "CC0 1.0", link: "https://a.test" },
        }),
      ],
    });
    open("/s/games/t/t2");
    await screen.findByRole("heading", { name: "Pokémon" });
    expect(screen.queryByRole("button", { name: "About the picture" })).toBeNull();
  });

  it("names the topic in the reader's language when the backend has a translation", async () => {
    topics.load.mockResolvedValue({
      topics: [topic("t2", "Pokémon", { names: { uk: "Покемони" } })],
    });
    setStrings("uk", null);
    try {
      open("/s/games/t/t2");
      expect(
        await screen.findByRole("heading", { level: 1, name: "Покемони" }),
      ).toBeInTheDocument();
      expect(screen.queryByText("Pokémon")).toBeNull();
    } finally {
      setStrings("en", null);
    }
  });

  it("says so when the word could not be sent", async () => {
    report.mockRejectedValue(new ApiFailure({ kind: "offline" }));
    load.mockResolvedValue({ lists: [summary("l1", "Mario karts", "u5")], nextCursor: null });
    open("/s/games/t/t2");
    await userEvent.click(await screen.findByLabelText("More about Mario karts"));
    await userEvent.click(screen.getByRole("button", { name: "Not this topic" }));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("nothing was sent"));
  });

  // QA W43: the word was said only on the topic page, which the reader had left.
  it("says on the site that the word did not go, once the reader has left the topic", async () => {
    let refuse: (reason: unknown) => void = () => undefined;
    report.mockReturnValue(
      new Promise<void>((_, reject) => {
        refuse = reject;
      }),
    );
    load.mockResolvedValue({ lists: [summary("l1", "Mario karts", "u5")], nextCursor: null });
    const router = open("/s/games/t/t2");
    await userEvent.click(await screen.findByLabelText("More about Mario karts"));
    await userEvent.click(screen.getByRole("button", { name: "Not this topic" }));
    await act(() => router.navigate("/"));
    expect(await screen.findByRole("heading", { name: "Home" })).toBeInTheDocument();
    await act(async () => refuse(new ApiFailure({ kind: "offline" })));
    expect(siteNotice()?.text).toMatch(/nothing was sent/);
  });

  it("reports a list of the topic and hides it at once", async () => {
    load.mockResolvedValue({ lists: [summary("l1", "Mario karts", "u5")], nextCursor: null });
    open("/s/games/t/t2");
    await userEvent.click(await screen.findByLabelText("More about Mario karts"));
    await userEvent.click(screen.getByRole("button", { name: "Report this list" }));
    const form = screen.getByRole("dialog", { name: "Report this list" });
    await userEvent.click(within(form).getByRole("radio", { name: "Spam or advertising" }));
    await userEvent.click(within(form).getByRole("button", { name: "Report" }));
    expect(report).toHaveBeenCalledExactlyOnceWith("l1", { reason: "spam", note: null });
    expect(screen.queryByRole("link", { name: /Mario karts/ })).toBeNull();
  });

  it("heads a topic with its section's name, its Follow and no counts, and lists only its lists", async () => {
    open("/s/games/t/t2");
    expect(await screen.findByRole("heading", { level: 1 })).toHaveTextContent("Pokémon");
    const header = screen.getByRole("banner");
    expect(header).toHaveTextContent("Games");
    expect(within(header).getByRole("link", { name: "Navigate back" })).toHaveAttribute(
      "href",
      "/s/games",
    );
    expect(load).toHaveBeenCalledWith({ topic: "t2", sort: "popular" });
    expect(screen.queryByText(/followers?|210|64 lists/)).toBeNull();
    // A topic's page has no tiles of its own, and no Follow for the section.
    expect(screen.queryByRole("navigation", { name: "Topics" })).toBeNull();
    expect(screen.getAllByRole("button", { name: "Follow" })).toHaveLength(1);
  });

  it("follows the topic at once, and unfollows it with a way back", async () => {
    open("/s/games/t/t2");
    await userEvent.click(await screen.findByRole("button", { name: "Follow" }));
    expect(topics.follow).toHaveBeenCalledWith("t2");
    expect(sectionsDeps.follow).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: /Following/ }));
    expect(topics.unfollow).toHaveBeenCalledWith("t2");
    expect(screen.getByRole("status")).toHaveTextContent("Unfollowed Pokémon");
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(topics.follow).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("button", { name: /Following/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  it("takes a follow back when the backend refuses it", async () => {
    topics.follow.mockRejectedValue(new ApiFailure({ kind: "offline" }));
    open("/s/games/t/t2");
    await userEvent.click(await screen.findByRole("button", { name: "Follow" }));
    expect(await screen.findByRole("status")).toHaveTextContent("Couldn’t follow. Try again.");
    expect(screen.getByRole("button", { name: "Follow" })).toHaveAttribute("aria-pressed", "false");
  });

  it("says when the ceiling of follows is reached, on a topic as on a section", async () => {
    topics.follow.mockRejectedValue(new ApiFailure({ kind: "tooManyFollowing" }));
    open("/s/games/t/t2");
    await userEvent.click(await screen.findByRole("button", { name: "Follow" }));
    expect(await screen.findByRole("status")).toHaveTextContent(
      "You follow as many sections and topics as you can. Unfollow some first.",
    );
  });

  it("asks a guest to sign in, and follows once they have", async () => {
    signIn.mockResolvedValue({ kind: "signedIn", switched: false });
    open("/s/games/t/t2", { kind: "guest", uid: null });
    await userEvent.click(await screen.findByRole("button", { name: "Follow" }));
    const ask = screen.getByRole("dialog", { name: "Sign in to follow" });
    expect(topics.follow).not.toHaveBeenCalled();
    await userEvent.click(within(ask).getByRole("button", { name: "Continue with Google" }));
    await waitFor(() => expect(topics.follow).toHaveBeenCalledWith("t2"));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("follows nothing when the guest does not sign in after all", async () => {
    open("/s/games/t/t2", { kind: "guest", uid: null });
    await userEvent.click(await screen.findByRole("button", { name: "Follow" }));
    await userEvent.click(screen.getByRole("button", { name: "Continue with Google" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(topics.follow).not.toHaveBeenCalled();
  });

  it("says a waiting topic waits, with no Follow, which only an approved one takes", async () => {
    open("/s/games/t/t3");
    expect(await screen.findByRole("heading", { level: 1 })).toHaveTextContent("Speedruns");
    expect(screen.getByRole("banner")).toHaveTextContent("Waiting");
    expect(screen.queryByRole("button", { name: "Follow" })).toBeNull();
    expect(load).toHaveBeenCalledWith({ topic: "t3", sort: "popular" });
  });

  it("draws the topic's own picture in its header, and its section's art without one", async () => {
    // The section's covers are its lists', not the topic's: its page never borrows them.
    sectionsDeps.load.mockResolvedValue({
      sections: [
        stats("games", { collage: ["a", "b", "c", "d"].map((n) => `https://c.test/${n}`) }),
      ],
    });
    topics.load.mockResolvedValue({
      topics: [
        topic("t1", "Indies", { pictureUrl: "https://pictures.test/indies.webp" }),
        topic("t2", "Pokémon"),
      ],
    });
    const router = open("/s/games/t/t1");
    await screen.findByRole("heading", { level: 1, name: "Indies" });
    expect(screen.getByRole("banner").querySelector("img")).toHaveAttribute(
      "src",
      "https://pictures.test/indies.webp",
    );
    await router.navigate("/s/games/t/t2");
    await screen.findByRole("heading", { level: 1, name: "Pokémon" });
    expect(screen.getByRole("banner").querySelector("img")).toBeNull();
  });

  it("says there is no such topic, with the way back to the section", async () => {
    open("/s/games/t/nope");
    expect(await screen.findByText("There’s no such topic in Games.")).toBeInTheDocument();
    expect(topics.one).toHaveBeenCalledExactlyOnceWith("nope");
    expect(screen.getByRole("link", { name: "Back to Games" })).toHaveAttribute("href", "/s/games");
  });

  it("asks by its id for a topic beyond the section's biggest", async () => {
    topics.one.mockResolvedValue(topic("t9", "Roguelikes", { following: true }));
    open("/s/games/t/t9");
    expect(await screen.findByRole("heading", { level: 1 })).toHaveTextContent("Roguelikes");
    expect(screen.getByRole("button", { name: /Following/ })).toBeInTheDocument();
  });

  it("goes on to the section a topic is filed under, and to the topic one was merged into", async () => {
    topics.one.mockImplementation(async (id) =>
      id === "t8"
        ? topic("t8", "Old name", { status: "merged", mergedInto: "t2" })
        : topic("t9", "Mecha", { section: "anime" }),
    );
    const router = open("/s/games/t/t9");
    await waitFor(() => expect(router.state.location.pathname).toBe("/s/anime/t/t9"));
    await router.navigate("/s/games/t/t8");
    expect(await screen.findByRole("heading", { level: 1, name: "Pokémon" })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/s/games/t/t2");
  });

  it("is not there for a topic declined or still waiting for somebody else", async () => {
    topics.one.mockResolvedValue(topic("t7", "Nope", { status: "rejected" }));
    open("/s/games/t/t7");
    expect(await screen.findByText("There’s no such topic in Games.")).toBeInTheDocument();
  });

  it("offers another try when the topic could not be asked about", async () => {
    topics.one.mockRejectedValueOnce(new ApiFailure({ kind: "offline" }));
    topics.one.mockResolvedValueOnce(topic("t9", "Roguelikes"));
    open("/s/games/t/t9");
    expect(await screen.findByRole("alert")).toHaveTextContent("No connection");
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("heading", { level: 1 })).toHaveTextContent("Roguelikes");
  });
});

describe("SectionsPage", () => {
  it("lists every section by how many lists each has, Other last, or by name", async () => {
    open("/s");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("All sections");
    const grid = within(screen.getByRole("navigation", { name: "All sections" }));
    await screen.findByText("3 sections");
    expect(grid.getAllByRole("link").map((tile) => tile.getAttribute("href"))).toEqual([
      "/s/games",
      "/s/anime",
      "/s/other",
    ]);
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Order" }), "name");
    expect(grid.getAllByRole("link").map((tile) => tile.getAttribute("href"))).toEqual([
      "/s/anime",
      "/s/games",
      "/s/other",
    ]);
  });
});

import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AdminList, AdminListsQuery, ProposedSection } from "../../api/admin";
import { ApiFailure } from "../../api/errors";
import type { FeedTopChoice } from "../../api/admin";
import { NO_MARKS, type MarkChange, type StaffListRow } from "../../api/communityAdmin";
import type { SectionStats, Topic } from "../../api/sections";
import { ListsPane, type ListsDeps } from "./ListsPane";

vi.mock("../../lib/api", async () => (await import("../../test/apiMock")).apiStubs());

const stats = (id: string, more: Partial<SectionStats> = {}): SectionStats => ({
  id,
  listCount: 0,
  followerCount: 0,
  newThisWeek: 0,
  collage: [],
  following: false,
  status: "approved",
  ...more,
});

const topic = (id: string, name: string, more: Partial<Topic> = {}): Topic => ({
  id,
  name,
  section: "games",
  status: "approved",
  listCount: 3,
  followerCount: 0,
  following: false,
  mergedInto: null,
  ...more,
});

const list = (id: string, title: string, more: Partial<AdminList> = {}): AdminList => ({
  id,
  title,
  authorUid: "u1",
  authorName: "mariia",
  authorPhotoUrl: null,
  category: "games",
  itemCount: 10,
  coverImageUrl: null,
  previewImages: [],
  tierColors: ["#ff7f7f", "#ffbf7f"],
  updatedAt: Date.UTC(2026, 8, 2, 12),
  takeCount: 12,
  topicId: null,
  topicName: null,
  underReview: false,
  publishedBy: { uid: "u1", name: "mariia" },
  ...more,
});

const pokemon = topic("t1", "Pokémon");

const PAGES: Record<string, { lists: AdminList[]; nextCursor: string | null }> = {
  "games/t1/": {
    lists: [
      list("a", "Alpha", {
        anonymous: true,
        authorName: "",
        topicId: "t1",
        topicName: "Pokémon",
        publishedBy: { uid: "u0", name: "danylo" },
        coverImageUrl: "https://covers.test/a.webp",
      }),
      list("b", "Bravo", { underReview: true, topicId: "t1", topicName: "Pokémon" }),
    ],
    nextCursor: "b",
  },
  "games/t1/b": {
    lists: [list("c", "Charlie", { topicId: "t1", topicName: "Pokémon" })],
    nextCursor: null,
  },
  "games/none/": { lists: [list("d", "Delta")], nextCursor: null },
  "games/other/": {
    lists: [list("g", "Golf", { topicId: "t9", topicName: "Speedruns" })],
    nextCursor: null,
  },
  "food/none/": {
    lists: [
      list("e", "Echo", {
        category: "food",
        proposedSection: "street-food",
        proposedSectionName: "Street food",
      }),
      list("f", "Foxtrot", { category: "food", publishedBy: { uid: "u5", name: "olehv" } }),
    ],
    nextCursor: null,
  },
};

const proposal: ProposedSection = {
  ...stats("street-food", { name: "Street food", status: "pending" }),
  fileUnder: "food",
  waitingLists: 2,
};

let deps: ListsDeps;

beforeEach(() => {
  window.innerWidth = 1280;
  deps = {
    sections: vi.fn(async () => ({
      sections: [
        stats("other", { listCount: 1 }),
        stats("food", { listCount: 2 }),
        stats("games", { listCount: 5 }),
        stats("mine", { name: "Mine", status: "pending" }),
      ],
      role: "owner" as const,
    })),
    topics: vi.fn(async (section: string) => ({ topics: section === "games" ? [pokemon] : [] })),
    lists: vi.fn(async (query: AdminListsQuery) => {
      const page = PAGES[`${query.section}/${query.topic ?? ""}/${query.after ?? ""}`];
      return page ?? { lists: [], nextCursor: null };
    }),
    move: vi.fn(async () => undefined),
    proposals: vi.fn(async () => ({ sections: [proposal] })),
  };
});

afterEach(() => {
  window.innerWidth = 1024;
});

const sectionHead = (name: RegExp) => screen.getByRole("button", { name });

async function openGames() {
  await userEvent.click(await screen.findByRole("button", { name: /^Games/ }));
  return within(await screen.findByRole("region", { name: "Pokémon · 3" }));
}

describe("ListsPane", () => {
  it("lists the sections in the admin order with their counts, Other last, and opens one", async () => {
    render(<ListsPane adminRole="owner" deps={deps} />, { wrapper: MemoryRouter });
    await screen.findByRole("button", { name: /^Games/ });
    const heads = screen
      .getAllByRole("button", { expanded: false })
      .map((head) => head.textContent ?? "");
    expect(heads).toEqual([
      "Games5 listsexpand_more",
      "Food2 listsexpand_more",
      "Other1 listexpand_more",
    ]);
    expect(deps.lists).not.toHaveBeenCalled();

    const group = await openGames();
    expect(sectionHead(/^Games/)).toHaveAttribute("aria-expanded", "true");
    expect(deps.lists).toHaveBeenCalledWith({
      section: "games",
      topic: "t1",
      sort: "recent",
      after: null,
    });
    expect(await screen.findByRole("region", { name: "No topic · 2" })).toBeInTheDocument();
    const alpha = (await group.findByText("Alpha")).closest("li")!;
    expect(alpha).toHaveTextContent("12 rankings · Anonymous (danylo) · Sep 2");
    expect(alpha.querySelector("img")).toHaveAttribute("src", "https://covers.test/a.webp");
    expect(within(alpha).getByRole("link", { name: "Open" })).toHaveAttribute("href", "/l/a");
    expect(within(alpha).getByRole("link", { name: "Open" })).toHaveAttribute("target", "_blank");
    const bravo = group.getByText("Bravo").closest("li")!;
    expect(within(bravo).getByText("Under review")).toBeInTheDocument();
    expect(within(alpha).queryByText("Under review")).toBeNull();

    await userEvent.click(sectionHead(/^Games/));
    expect(screen.queryByText("Alpha")).toBeNull();
  });

  it("names an anonymous list's author to the owner only", async () => {
    render(<ListsPane adminRole="moderator" deps={deps} />, { wrapper: MemoryRouter });
    const group = await openGames();
    expect((await group.findByText("Alpha")).closest("li")).toHaveTextContent(
      "12 rankings · Anonymous · Sep 2",
    );
    expect(screen.queryByText(/danylo/)).toBeNull();
    // Nor does a search by the author's name give them away.
    await userEvent.type(screen.getByRole("searchbox"), "danylo");
    expect(screen.queryByText("Alpha")).toBeNull();
  });

  it("says when a search finds nothing in an open section", async () => {
    render(<ListsPane adminRole="owner" deps={deps} />, { wrapper: MemoryRouter });
    const group = await openGames();
    await group.findByText("Alpha");
    await userEvent.type(screen.getByRole("searchbox"), "zzzz");
    expect(await screen.findByText("No lists match “zzzz”")).toBeInTheDocument();
    await userEvent.clear(screen.getByRole("searchbox"));
    await userEvent.type(screen.getByRole("searchbox"), "Alpha");
    expect(await screen.findByText("Alpha")).toBeInTheDocument();
    expect(screen.queryByText(/No lists match/)).toBeNull();
  });

  it("shows twenty more from where the page ended", async () => {
    render(<ListsPane adminRole="owner" deps={deps} />, { wrapper: MemoryRouter });
    const group = await openGames();
    await group.findByText("Bravo");
    await userEvent.click(group.getByRole("button", { name: "Show 20 more" }));
    expect(await group.findByText("Charlie")).toBeInTheDocument();
    expect(deps.lists).toHaveBeenCalledWith({
      section: "games",
      topic: "t1",
      sort: "recent",
      after: "b",
    });
    expect(group.queryByRole("button", { name: "Show 20 more" })).toBeNull();
  });

  it("starts a group again when the list its page ended at went", async () => {
    deps.lists = vi.fn(async (query: AdminListsQuery) => {
      if (query.after === "b") throw new ApiFailure({ kind: "cursorGone" });
      return PAGES[`${query.section}/${query.topic ?? ""}/`] ?? { lists: [], nextCursor: null };
    });
    render(<ListsPane adminRole="owner" deps={deps} />, { wrapper: MemoryRouter });
    const group = await openGames();
    await group.findByText("Bravo");
    await userEvent.click(group.getByRole("button", { name: "Show 20 more" }));
    await waitFor(() =>
      expect(
        vi
          .mocked(deps.lists)
          .mock.calls.filter(([query]) => query.topic === "t1" && query.after === null),
      ).toHaveLength(2),
    );
  });

  it("says a page that did not come", async () => {
    deps.lists = vi.fn(async (query: AdminListsQuery) => {
      if (query.after === "b") throw new ApiFailure({ kind: "offline" });
      return PAGES[`${query.section}/${query.topic ?? ""}/`] ?? { lists: [], nextCursor: null };
    });
    render(<ListsPane adminRole="owner" deps={deps} />, { wrapper: MemoryRouter });
    const group = await openGames();
    await group.findByText("Bravo");
    await userEvent.click(group.getByRole("button", { name: "Show 20 more" }));
    expect(await group.findByRole("alert")).toHaveTextContent("That didn’t go through.");
  });

  it("moves a list into another section in a dialog, slides it out, and undoes it", async () => {
    render(<ListsPane adminRole="owner" deps={deps} />, { wrapper: MemoryRouter });
    const group = await openGames();
    const alpha = (await group.findByText("Alpha")).closest("li")!;
    await userEvent.click(within(alpha).getByRole("button", { name: "Move" }));
    const dialog = within(screen.getByRole("dialog", { name: "Move “Alpha”" }));
    const section = dialog.getByRole("combobox", { name: "Section" });
    const where = dialog.getByRole("combobox", { name: "Topic" });
    expect(section).toHaveValue("games");
    await waitFor(() => expect(where).toHaveValue("t1"));
    // Where it is already is nowhere to move to.
    expect(dialog.getByRole("button", { name: "Move" })).toBeDisabled();
    await userEvent.selectOptions(section, "food");
    expect(where).toHaveValue("");
    await userEvent.click(dialog.getByRole("button", { name: "Move" }));
    expect(deps.move).toHaveBeenCalledWith("a", { category: "food", topicId: null });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("status")).toHaveTextContent("Moved to Food");
    expect(alpha).toHaveClass("admin-list--leaving");
    await waitFor(() => expect(group.queryByText("Alpha")).toBeNull());
    expect(sectionHead(/^Games/)).toHaveTextContent("4 lists");
    expect(screen.getByRole("region", { name: "Pokémon · 2" })).toBeInTheDocument();
    expect(sectionHead(/^Food/)).toHaveTextContent("3 lists");

    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(deps.move).toHaveBeenLastCalledWith("a", { topicId: "t1" });
    expect(await screen.findByText("Alpha")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Moved back to Games · Pokémon");
    expect(sectionHead(/^Games/)).toHaveTextContent("5 lists");
  });

  it("says a list by staff is the owner's to move, and keeps the dialog open", async () => {
    vi.mocked(deps.move).mockRejectedValueOnce(new ApiFailure({ kind: "targetIsModerator" }));
    render(<ListsPane adminRole="moderator" deps={deps} />, { wrapper: MemoryRouter });
    await openGames();
    const alpha = (await screen.findByText("Alpha")).closest("li")!;
    await userEvent.click(within(alpha).getByRole("button", { name: "Move" }));
    const dialog = within(screen.getByRole("dialog", { name: "Move “Alpha”" }));
    await userEvent.selectOptions(dialog.getByRole("combobox", { name: "Section" }), "food");
    await userEvent.click(dialog.getByRole("button", { name: "Move" }));
    expect(await dialog.findByRole("alert")).toHaveTextContent(
      "This list is by staff: only the owner can act on it.",
    );
  });

  it("moves a list into a topic of its section", async () => {
    render(<ListsPane adminRole="owner" deps={deps} />, { wrapper: MemoryRouter });
    await openGames();
    const delta = (await screen.findByText("Delta")).closest("li")!;
    await userEvent.click(within(delta).getByRole("button", { name: "Move" }));
    const dialog = within(screen.getByRole("dialog", { name: "Move “Delta”" }));
    await userEvent.selectOptions(
      await dialog.findByRole("combobox", { name: "Topic" }),
      await dialog.findByRole("option", { name: "Pokémon" }),
    );
    await userEvent.click(dialog.getByRole("button", { name: "Move" }));
    expect(deps.move).toHaveBeenCalledWith("d", { topicId: "t1" });
    expect(screen.getByRole("status")).toHaveTextContent("Moved to Games · Pokémon");
    expect(screen.getByRole("region", { name: "Pokémon · 4" })).toBeInTheDocument();
  });

  it("asks again before moving a list that waits for a proposed section", async () => {
    render(<ListsPane adminRole="owner" deps={deps} />, { wrapper: MemoryRouter });
    await userEvent.click(await screen.findByRole("button", { name: /^Food/ }));
    const echo = (await screen.findByText("Echo")).closest("li")!;
    expect(within(echo).getByText("Waits for Street food")).toBeInTheDocument();
    await userEvent.click(within(echo).getByRole("button", { name: "Move" }));
    const dialog = within(screen.getByRole("dialog"));
    expect(dialog.getByRole("note")).toHaveTextContent(
      "This list waits for the proposed section Street food. Moving it takes it out of that proposal.",
    );
    await userEvent.selectOptions(dialog.getByRole("combobox", { name: "Section" }), "games");
    await userEvent.click(dialog.getByRole("button", { name: "Move anyway" }));
    expect(deps.move).toHaveBeenCalledWith("e", { category: "games", topicId: null });
  });

  it("warns that a list without a topic may wait, where the backend does not say", async () => {
    render(<ListsPane adminRole="owner" deps={deps} />, { wrapper: MemoryRouter });
    await userEvent.click(await screen.findByRole("button", { name: /^Food/ }));
    const foxtrot = (await screen.findByText("Foxtrot")).closest("li")!;
    await userEvent.click(within(foxtrot).getByRole("button", { name: "Move" }));
    expect(screen.getByRole("note")).toHaveTextContent(
      "Lists here may wait for a proposed section (Street food).",
    );
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(deps.move).not.toHaveBeenCalled();
  });

  it("says a move that did not go through in its dialog", async () => {
    deps.move = vi.fn(async () => {
      throw new ApiFailure({ kind: "offline" });
    });
    render(<ListsPane adminRole="owner" deps={deps} />, { wrapper: MemoryRouter });
    await openGames();
    const delta = (await screen.findByText("Delta")).closest("li")!;
    await userEvent.click(within(delta).getByRole("button", { name: "Move" }));
    const dialog = within(screen.getByRole("dialog"));
    await userEvent.selectOptions(dialog.getByRole("combobox", { name: "Section" }), "food");
    await userEvent.click(dialog.getByRole("button", { name: "Move" }));
    expect(await dialog.findByRole("alert")).toHaveTextContent("That didn’t go through.");
    expect(screen.getByText("Delta")).toBeInTheDocument();
  });

  it("narrows what the open sections read by title or author", async () => {
    render(<ListsPane adminRole="owner" deps={deps} />, { wrapper: MemoryRouter });
    await openGames();
    await screen.findByText("Delta");
    await userEvent.type(
      screen.getByRole("searchbox", { name: "Search lists by title or author" }),
      "danylo",
    );
    expect(screen.getByText("Alpha")).toBeInTheDocument();
    expect(screen.queryByText("Bravo")).toBeNull();
    expect(screen.queryByRole("region", { name: "No topic · 2" })).toBeNull();
    await userEvent.clear(screen.getByRole("searchbox"));
    await userEvent.type(screen.getByRole("searchbox"), "delta");
    expect(screen.getByText("Delta")).toBeInTheDocument();
    expect(screen.queryByText("Alpha")).toBeNull();
  });

  it("folds a row's actions into a menu below 840", async () => {
    window.innerWidth = 600;
    render(<ListsPane adminRole="owner" deps={deps} />, { wrapper: MemoryRouter });
    await openGames();
    const alpha = (await screen.findByText("Alpha")).closest("li")!;
    expect(alpha.querySelector(".admin-list__actions")).toBeNull();
    await userEvent.click(within(alpha).getByLabelText("More for Alpha"));
    expect(within(alpha).getByRole("link", { name: "Open" })).toHaveAttribute("target", "_blank");
    await userEvent.click(within(alpha).getByRole("button", { name: "Move" }));
    expect(screen.getByRole("dialog", { name: "Move “Alpha”" })).toHaveClass("move-dialog--sheet");
  });

  it("lets the owner send a list's author a notification, the anonymous one's too, never a moderator", async () => {
    render(<ListsPane adminRole="owner" deps={deps} />, { wrapper: MemoryRouter });
    await openGames();
    const alpha = (await screen.findByText("Alpha")).closest("li")!;
    await userEvent.click(within(alpha).getByLabelText("More for Alpha"));
    expect(within(alpha).getByRole("link", { name: "Send a notification" })).toHaveAttribute(
      "href",
      "/admin/notifications?uid=u0",
    );
    const bravo = screen.getByText("Bravo").closest("li")!;
    await userEvent.click(within(bravo).getByLabelText("More for Bravo"));
    expect(within(bravo).getByRole("link", { name: "Send a notification" })).toHaveAttribute(
      "href",
      "/admin/notifications?uid=u1",
    );
  });

  it("keeps Send a notification from a moderator, on a phone too", async () => {
    window.innerWidth = 600;
    render(<ListsPane adminRole="moderator" deps={deps} />, { wrapper: MemoryRouter });
    await openGames();
    const bravo = (await screen.findByText("Bravo")).closest("li")!;
    await userEvent.click(within(bravo).getByLabelText("More for Bravo"));
    expect(within(bravo).getByRole("button", { name: "Move" })).toBeInTheDocument();
    expect(within(bravo).queryByRole("link", { name: "Send a notification" })).toBeNull();
  });

  describe("The list menu (Designer's BRIEF v2, section 5)", () => {
    const NOW = Date.UTC(2026, 11, 17, 12);
    const row = (id: string, marks: Partial<StaffListRow> = {}): StaffListRow => ({
      id,
      title: "Alpha",
      withdrawn: false,
      list: null,
      house: false,
      offNew: false,
      offHome: false,
      staffPick: false,
      houseShelf: null,
      popularScore: null,
      popularPlace: null,
      publishedAt: null,
      ...marks,
    });
    const actions = (lists: { id: string; untilMs: number | null }[] = []) => ({
      saveMarks: vi.fn(async (id: string, change: MarkChange) => row(id, change)),
      loadFeedTop: vi.fn(async () => ({
        max: 3,
        lists: lists.map((one) => ({ ...one, active: true, shown: true, list: null })),
        updatedAtMs: null,
      })),
      saveFeedTop: vi.fn(async (_lists: readonly FeedTopChoice[]) => ({
        max: 3,
        lists: [],
        updatedAtMs: NOW,
      })),
      now: () => NOW,
    });
    const menuOf = async (title: string) => {
      const item = (await screen.findByText(title)).closest("li")!;
      await userEvent.click(within(item).getByLabelText(`More for ${title}`));
      return item;
    };

    it("takes a list out of New at once, says so with Undo, and shows the opposite after", async () => {
      const deps2 = actions();
      render(<ListsPane adminRole="owner" deps={{ ...deps, actions: deps2 }} />, {
        wrapper: MemoryRouter,
      });
      await openGames();
      const alpha = await menuOf("Alpha");
      await userEvent.click(within(alpha).getByRole("button", { name: "Remove from New" }));
      await waitFor(() => expect(deps2.saveMarks).toHaveBeenCalledWith("a", { offNew: true }));
      expect(await screen.findByText("“Alpha” is out of New")).toBeInTheDocument();
      expect(within(alpha).getByRole("button", { name: "Put back in New" })).toBeInTheDocument();
      await userEvent.click(screen.getByRole("button", { name: "Undo" }));
      await waitFor(() => expect(deps2.saveMarks).toHaveBeenLastCalledWith("a", { offNew: false }));
      expect(await screen.findByText("Undone")).toBeInTheDocument();
    });

    it("pins a list to the top for 7 days, to the owner, and says until when", async () => {
      const deps2 = actions([{ id: "x", untilMs: null }]);
      render(<ListsPane adminRole="owner" deps={{ ...deps, actions: deps2 }} />, {
        wrapper: MemoryRouter,
      });
      await openGames();
      const alpha = await menuOf("Alpha");
      await userEvent.click(within(alpha).getByRole("button", { name: "Pin to top" }));
      expect(await screen.findByText("“Alpha” is Featured until Dec 24")).toBeInTheDocument();
      expect(deps2.saveFeedTop).toHaveBeenCalledWith([
        { id: "x", untilMs: null },
        { id: "a", untilMs: NOW + 7 * 24 * 60 * 60 * 1000 },
      ]);
    });

    it("says why a list kept off the home page can’t be pinned", async () => {
      const deps2 = actions();
      deps2.saveFeedTop.mockRejectedValueOnce(new ApiFailure({ kind: "offHome" }));
      render(<ListsPane adminRole="owner" deps={{ ...deps, actions: deps2 }} />, {
        wrapper: MemoryRouter,
      });
      await openGames();
      const alpha = await menuOf("Alpha");
      await userEvent.click(within(alpha).getByRole("button", { name: "Pin to top" }));
      expect(
        await screen.findByText(/kept off the home page, so it can’t be Featured/),
      ).toBeInTheDocument();
    });

    it("offers no Pin to top to a moderator, and no Staff pick for a House list", async () => {
      deps.lists = vi.fn(async (query: AdminListsQuery) =>
        query.topic === "t1" && !query.after
          ? {
              lists: [
                list("a", "Alpha", { topicId: "t1", topicName: "Pokémon" }),
                list("h", "Home", {
                  topicId: "t1",
                  topicName: "Pokémon",
                  marks: { ...NO_MARKS, house: true },
                }),
              ],
              nextCursor: null,
            }
          : { lists: [], nextCursor: null },
      );
      const deps2 = actions();
      render(<ListsPane adminRole="moderator" deps={{ ...deps, actions: deps2 }} />, {
        wrapper: MemoryRouter,
      });
      await openGames();
      const alpha = await menuOf("Alpha");
      expect(
        within(alpha).getByRole("button", { name: "Make it a Staff pick" }),
      ).toBeInTheDocument();
      expect(within(alpha).queryByRole("button", { name: "Pin to top" })).toBeNull();
      const home = await menuOf("Home");
      expect(
        within(home).getByRole("button", { name: "Keep off the home page" }),
      ).toBeInTheDocument();
      expect(within(home).queryByRole("button", { name: /Staff pick/ })).toBeNull();
      expect(deps2.loadFeedTop).not.toHaveBeenCalled();
    });
  });

  it("offers another try when the sections did not come", async () => {
    deps.sections = vi
      .fn<ListsDeps["sections"]>()
      .mockRejectedValueOnce(new ApiFailure({ kind: "offline" }))
      .mockResolvedValueOnce({ sections: [stats("games", { listCount: 5 })] });
    render(<ListsPane adminRole="owner" deps={deps} />, { wrapper: MemoryRouter });
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn’t load this.");
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("button", { name: /^Games/ })).toBeInTheDocument();
  });

  it("shows the lists whose topic is no approved one of the section, and moves one out", async () => {
    render(<ListsPane adminRole="moderator" deps={deps} />, { wrapper: MemoryRouter });
    await openGames();
    const other = within(await screen.findByRole("region", { name: "Lists in other topics" }));
    const golf = (await other.findByText("Golf")).closest("li")!;
    expect(deps.lists).toHaveBeenCalledWith(
      expect.objectContaining({ section: "games", topic: "other" }),
    );
    await userEvent.click(within(golf).getByRole("button", { name: "Move" }));
    const dialog = within(screen.getByRole("dialog", { name: "Move “Golf”" }));
    await userEvent.selectOptions(
      await dialog.findByRole("combobox", { name: "Topic" }),
      await dialog.findByRole("option", { name: "Pokémon" }),
    );
    await userEvent.click(dialog.getByRole("button", { name: "Move" }));
    expect(deps.move).toHaveBeenCalledWith("g", { topicId: "t1" });
    await waitFor(() => expect(other.queryByText("Golf")).toBeNull());
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(deps.move).toHaveBeenLastCalledWith("g", { topicId: "t9" });
    expect(await other.findByText("Golf")).toBeInTheDocument();
  });

  it("shows no such group when there are none, or the backend cannot say", async () => {
    const lists = deps.lists;
    deps.lists = vi.fn(async (query: AdminListsQuery) => {
      if (query.topic === "other")
        throw new ApiFailure({ kind: "invalid", detail: null, code: "INVALID" });
      return lists(query);
    });
    render(<ListsPane adminRole="owner" deps={deps} />, { wrapper: MemoryRouter });
    await openGames();
    await screen.findByText("Delta");
    await userEvent.click(screen.getByRole("button", { name: /^Food/ }));
    await screen.findByText("Echo");
    expect(screen.queryByRole("region", { name: "Lists in other topics" })).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("names nobody for an anonymous list when the backend keeps its author from a moderator", async () => {
    deps.lists = vi.fn(async (query: AdminListsQuery) =>
      query.topic === "none" && query.section === "games"
        ? {
            lists: [list("d", "Delta", { anonymous: true, authorName: "", publishedBy: null })],
            nextCursor: null,
          }
        : { lists: [], nextCursor: null },
    );
    render(<ListsPane adminRole="moderator" deps={deps} />, { wrapper: MemoryRouter });
    await userEvent.click(await screen.findByRole("button", { name: /^Games/ }));
    const delta = (await screen.findByText("Delta")).closest("li")!;
    expect(delta).toHaveTextContent("Anonymous");
    await userEvent.type(screen.getByRole("searchbox"), "del");
    expect(screen.getByText("Delta")).toBeInTheDocument();
  });

  it("says a section's topics that did not come, and an empty group", async () => {
    deps.topics = vi
      .fn<ListsDeps["topics"]>()
      .mockRejectedValueOnce(new ApiFailure({ kind: "offline" }))
      .mockResolvedValue({ topics: [] });
    render(<ListsPane adminRole="owner" deps={deps} />, { wrapper: MemoryRouter });
    await userEvent.click(await screen.findByRole("button", { name: /^Other/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn’t load this.");
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("No lists here.")).toBeInTheDocument();
  });
});

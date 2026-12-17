import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FeedTop, FeedTopChoice } from "../../api/admin";
import type {
  ListStats,
  ListStatsQuery,
  MarkChange,
  OneListStats,
  PictureLook,
  StaffListRow,
  StatsRow,
  StatsWindow,
} from "../../api/communityAdmin";
import { NO_MARKS } from "../../api/communityAdmin";
import { ApiFailure } from "../../api/errors";
import type { SectionStats, Topic } from "../../api/sections";
import type { ListSummary } from "../../api/types";
import { CommunityPane, type CommunityDeps } from "./CommunityPane";
import { splitText, wholePercent } from "./ListStatsTab";
import type { ListActionsDeps } from "./listActions";
import type { ListStatsDeps } from "./ListStatsTab";
import type { PicturesDeps } from "./PicturesTab";
import type { TopOfFeedDeps } from "./TopOfFeedTab";

vi.mock("../../lib/api", async () => (await import("../../test/apiMock")).apiStubs());

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 17, 12);

const summary = (id: string, title: string, more: Partial<ListSummary> = {}): ListSummary => ({
  id,
  title,
  authorUid: `u-${id}`,
  authorName: `Author ${id}`,
  authorPhotoUrl: null,
  category: "food",
  itemCount: 12,
  coverImageUrl: null,
  previewImages: [],
  tierColors: ["#ff7f7f", "#ffbf7f"],
  updatedAt: NOW - 3 * DAY,
  takeCount: 0,
  topicId: null,
  topicName: null,
  ...more,
});

const staffRow = (id: string, title: string, more: Partial<StaffListRow> = {}): StaffListRow => ({
  ...NO_MARKS,
  id,
  title,
  withdrawn: false,
  list: summary(id, title),
  publishedAt: NOW - 10 * DAY,
  ...more,
});

const section = (id: string, more: Partial<SectionStats> = {}): SectionStats => ({
  id,
  listCount: 0,
  followerCount: 0,
  newThisWeek: 0,
  collage: [],
  following: false,
  status: "approved",
  ...more,
});

const pizza = summary("pizza", "Best pizza");
const ramen = summary("ramen", "Ramen spots");
const sushi = summary("sushi", "Sushi in Kyiv");
const tacos = summary("tacos", "Tacos", { updatedAt: NOW - 1 * DAY });

function topDeps(more: Partial<TopOfFeedDeps> = {}): TopOfFeedDeps {
  return {
    feedTop: vi.fn(async (): Promise<FeedTop> => ({
      max: 3,
      updatedAtMs: 1,
      lists: [{ id: "sushi", untilMs: NOW + 7 * DAY, active: true, shown: true, list: sushi }],
    })),
    saveFeedTop: vi.fn(async (lists: readonly FeedTopChoice[]): Promise<FeedTop> => ({
      max: 3,
      updatedAtMs: 2,
      lists: lists.map((one) => ({
        ...one,
        active: true,
        shown: true,
        list: [pizza, ramen, sushi, tacos].find((list) => list.id === one.id) ?? null,
      })),
    })),
    fresh: vi.fn(async () => [tacos, pizza]),
    feed: vi.fn(async () => [{ ...sushi, featured: true }, ramen, pizza, tacos]),
    keptOut: vi.fn(async () => [staffRow("old", "Old list", { offNew: true })]),
    sections: vi.fn(async () => ({ sections: [section("food", { name: "Food" })] })),
    search: vi.fn(async () => [ramen]),
    byId: vi.fn(async () => ramen),
    now: () => NOW,
    ...more,
  };
}

function actionDeps() {
  return {
    saveMarks: vi.fn(async (id: string, change: MarkChange) =>
      staffRow(id, id === "pizza" ? "Best pizza" : id, change),
    ),
    loadFeedTop: vi.fn(async (): Promise<FeedTop> => ({
      max: 3,
      updatedAtMs: 1,
      lists: [{ id: "sushi", untilMs: NOW + 7 * DAY, active: true, shown: true, list: sushi }],
    })),
    saveFeedTop: vi.fn(async (lists: readonly FeedTopChoice[]): Promise<FeedTop> => ({
      max: 3,
      updatedAtMs: 2,
      lists: lists.map((one) => ({
        ...one,
        active: true,
        shown: true,
        list: [pizza, ramen, sushi, tacos].find((list) => list.id === one.id) ?? null,
      })),
    })),
    now: () => NOW,
  } satisfies ListActionsDeps;
}

const statsRow = (id: string, title: string, more: Partial<StatsRow> = {}): StatsRow => ({
  ...staffRow(id, title),
  opened: 0,
  took: 0,
  rankings: 0,
  share: null,
  fromNew: 0,
  fromFeatured: 0,
  previous: null,
  placeChange: null,
  inNew: false,
  featured: false,
  ...more,
});

const listStats = (lists: StatsRow[]): ListStats => ({
  period: { from: "2026-11-18", to: "2026-12-17" },
  previous: { from: "2026-10-19", to: "2026-11-17" },
  summary: {
    publishedByPeople: 12,
    passedIntoNew: 9,
    authors: 7,
    openedPeople: 340,
    openedHouse: 120,
    listsTaken: 20,
    lists: 40,
    openedFromNew: 30,
    openedFromFeatured: 11,
  },
  previousSummary: {
    publishedByPeople: 10,
    passedIntoNew: 9,
    authors: 9,
    openedPeople: 300,
    openedHouse: 120,
    listsTaken: 18,
    lists: 40,
    openedFromNew: 20,
    openedFromFeatured: 11,
  },
  total: lists.length,
  lists,
  nextOffset: null,
});

const rows = [
  statsRow("pizza", "Best pizza", {
    opened: 240,
    took: 60,
    rankings: 12,
    share: 0.3,
    popularScore: 84,
    popularPlace: 2,
    placeChange: 3,
    inNew: true,
  }),
  statsRow("home", "Home cooking", {
    house: true,
    houseShelf: 2,
    opened: 15,
    took: 0,
    share: null,
    placeChange: -2,
    list: summary("home", "Home cooking", { authorName: "TierYourLife" }),
  }),
];

function statsDeps(): ListStatsDeps & {
  stats: ReturnType<typeof vi.fn<(query: ListStatsQuery) => Promise<ListStats>>>;
  one: ReturnType<typeof vi.fn<(id: string, window: StatsWindow) => Promise<OneListStats>>>;
} {
  return {
    stats: vi.fn(async () => listStats(rows)),
    one: vi.fn(async (id: string): Promise<OneListStats> => ({
      ...statsRow(id, "Best pizza", { opened: 240, took: 60, share: 0.3, popularScore: 84 }),
      popularPlace: 2,
      previous: { opened: 200, took: 50, rankings: 10, share: 0.3, place: 5 },
      period: { from: "2026-11-18", to: "2026-12-17" },
      previousPeriod: { from: "2026-10-19", to: "2026-11-17" },
      days: Array.from({ length: 90 }, (_, at) => ({
        day: new Date(NOW - (89 - at) * DAY).toISOString().slice(0, 10),
        opened: at % 7,
        took: at % 3,
        rankings: 0,
        fromNew: 0,
        fromFeatured: 0,
        inNew: at > 80,
        featured: at > 85,
        place: null,
      })),
    })),
    sections: vi.fn(async () => ({ sections: [section("food", { name: "Food" })] })),
  };
}

function picturesDeps(): PicturesDeps {
  return {
    sections: vi.fn(async () => ({
      sections: [
        section("food", { name: "Food", pictureUrl: "https://pics.test/food.webp" }),
        section("games", { name: "Games", pictureUrl: "https://pics.test/games.webp" }),
      ],
    })),
    topics: vi.fn(async (): Promise<{ topics: Topic[] }> => ({
      topics: [
        {
          id: "t1",
          name: "Pizza",
          section: "food",
          status: "approved",
          listCount: 3,
          followerCount: 0,
          following: false,
          mergedInto: null,
          pictureUrl: "https://pics.test/pizza.webp",
        },
        {
          id: "t2",
          name: "Soups",
          section: "food",
          status: "approved",
          listCount: 1,
          followerCount: 0,
          following: false,
          mergedInto: null,
        },
      ],
    })),
    check: vi.fn(
      async (urls: readonly string[]) =>
        new Map<string, PictureLook | null>(
          urls.map((url) => [
            url,
            url.includes("games")
              ? { width: 900, height: 560, luminance: 0.1, dim: true, narrow: true, ok: false }
              : { width: 1600, height: 1000, luminance: 0.5, dim: false, narrow: false, ok: true },
          ]),
        ),
    ),
    upload: vi.fn(async () => ({ pictureId: "p1" })),
    editSection: vi.fn(async () => section("food")),
    editTopic: vi.fn(async () => ({}) as Topic),
    crop: vi.fn(async () => new Blob()),
    find: vi.fn(async () => []),
  };
}

function open(role: "owner" | "moderator", deps: CommunityDeps, path = "/admin/community"): void {
  render(
    <MemoryRouter initialEntries={[path]}>
      <CommunityPane adminRole={role} deps={deps} />
    </MemoryRouter>,
  );
}

const preview = () => screen.getByTestId("feed-preview");

/** The ⋮ menu open now: every card has its own in the page, closed. */
const openMenu = () => within(document.querySelector<HTMLElement>("details[open]")!);

beforeEach(() => {
  window.innerWidth = 1440;
});

afterEach(() => {
  window.innerWidth = 1024;
});

describe("Community, Top of feed (BRIEF v2, section 2)", () => {
  it("shows Featured with its date, New with who and when, the lists kept out and Popular", async () => {
    open("owner", { top: topDeps(), actions: actionDeps() });
    const featured = await screen.findByRole("region", { name: /Featured/ });
    expect(await within(featured).findByText("Sushi in Kyiv")).toBeInTheDocument();
    expect(within(featured).getByText("until Dec 24")).toBeInTheDocument();
    expect(within(featured).getAllByText("Free place")).toHaveLength(2);
    const fresh = screen.getByRole("region", { name: /^New/ });
    expect(await within(fresh).findByText("Tacos")).toBeInTheDocument();
    expect(within(fresh).getByText(/Author tacos · 1 day ago/)).toBeInTheDocument();
    expect(within(fresh).getByText("To put a list first, use Featured")).toBeInTheDocument();
    expect(screen.getByText("Kept out of New:")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Put Old list back/ })).toBeInTheDocument();
    expect(within(preview()).getByText("Best pizza")).toBeInTheDocument();
  });

  it("takes a list out of New at once, redraws the preview, and Undo brings it back", async () => {
    const actions = actionDeps();
    const top = topDeps();
    open("owner", { top, actions });
    const fresh = await screen.findByRole("region", { name: /^New/ });
    await within(fresh).findByText("Best pizza");
    await userEvent.click(within(fresh).getByLabelText("What to do with Best pizza"));
    await userEvent.click(openMenu().getByRole("button", { name: "Remove from New" }));
    expect(actions.saveMarks).toHaveBeenCalledWith("pizza", { offNew: true });
    expect(await screen.findByText("“Best pizza” is out of New")).toBeInTheDocument();
    await waitFor(() =>
      expect(within(fresh).queryByRole("link", { name: "Best pizza" })).toBeNull(),
    );
    // Out of New, it waits among the lists kept out, with ↺.
    expect(within(fresh).getByRole("button", { name: /Put Best pizza back/ })).toBeInTheDocument();
    // It goes on in Popular, still on the home page.
    expect(within(preview()).getByText("Best pizza")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(actions.saveMarks).toHaveBeenLastCalledWith("pizza", { offNew: false });
    expect(await within(fresh).findByRole("link", { name: "Best pizza" })).toBeInTheDocument();
  });

  it("keeps a list off the home page: out of the preview, and the chip says so", async () => {
    const actions = actionDeps();
    open("owner", { top: topDeps(), actions });
    const popular = await screen.findByRole("region", { name: /Popular starts with/ });
    await within(popular).findByText("Ramen spots");
    await userEvent.click(within(popular).getByLabelText("What to do with Ramen spots"));
    await userEvent.click(openMenu().getByRole("button", { name: "Keep off the home page" }));
    expect(actions.saveMarks).toHaveBeenCalledWith("ramen", { offHome: true });
    await waitFor(() => expect(within(preview()).queryByText("Ramen spots")).toBeNull());
    expect(await screen.findByRole("button", { name: /Put ramen back/ })).toBeInTheDocument();
  });

  it("pins a list to the top for 7 days, and the preview shows it first", async () => {
    const actions = actionDeps();
    open("owner", { top: topDeps(), actions });
    const popular = await screen.findByRole("region", { name: /Popular starts with/ });
    await within(popular).findByText("Ramen spots");
    await userEvent.click(within(popular).getByLabelText("What to do with Ramen spots"));
    await userEvent.click(openMenu().getByRole("button", { name: "Pin to top" }));
    await waitFor(() =>
      expect(actions.saveFeedTop).toHaveBeenCalledWith([
        { id: "sushi", untilMs: NOW + 7 * DAY },
        { id: "ramen", untilMs: NOW + 7 * DAY },
      ]),
    );
    const featured = screen.getByRole("region", { name: /Featured/ });
    expect(await within(featured).findByText("Ramen spots")).toBeInTheDocument();
    expect(screen.getByText("“Ramen spots” is Featured until Dec 24")).toBeInTheDocument();
  });

  it("says clearly why a list kept off the home page can’t be pinned", async () => {
    const actions = actionDeps();
    actions.saveFeedTop.mockRejectedValueOnce(new ApiFailure({ kind: "offHome" }));
    open("owner", { top: topDeps(), actions });
    const popular = await screen.findByRole("region", { name: /Popular starts with/ });
    await within(popular).findByText("Ramen spots");
    await userEvent.click(within(popular).getByLabelText("What to do with Ramen spots"));
    await userEvent.click(openMenu().getByRole("button", { name: "Pin to top" }));
    expect(
      await screen.findByText(
        "This list is kept off the home page, so it can’t be Featured or a Staff pick. Show it on the home page first.",
      ),
    ).toBeInTheDocument();
  });

  it("removes one from Featured with Undo", async () => {
    const top = topDeps();
    open("owner", { top, actions: actionDeps() });
    const featured = await screen.findByRole("region", { name: /Featured/ });
    await within(featured).findByText("Sushi in Kyiv");
    await userEvent.click(within(featured).getByLabelText("What to do with Sushi in Kyiv"));
    await userEvent.click(openMenu().getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(top.saveFeedTop).toHaveBeenCalledWith([]));
    expect(await screen.findByText("“Sushi in Kyiv” is no longer Featured")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() =>
      expect(top.saveFeedTop).toHaveBeenLastCalledWith([{ id: "sushi", untilMs: NOW + 7 * DAY }]),
    );
  });

  it("lets a moderator see it all but Featured, and offers no Pin to top", async () => {
    const top = topDeps();
    open("moderator", { top, actions: actionDeps() });
    expect(await screen.findByText("Only the owner chooses Featured.")).toBeInTheDocument();
    expect(top.feedTop).not.toHaveBeenCalled();
    const fresh = screen.getByRole("region", { name: /^New/ });
    await within(fresh).findByText("Best pizza");
    await userEvent.click(within(fresh).getByLabelText("What to do with Best pizza"));
    expect(openMenu().queryByRole("button", { name: "Pin to top" })).toBeNull();
    expect(openMenu().getByRole("button", { name: "Make it a Staff pick" })).toBeInTheDocument();
  });
});

describe("Community, List stats (BRIEF v2, section 4)", () => {
  it("asks for 30 days by Opened, most first, and shows the five numbers against the days before", async () => {
    const stats = statsDeps();
    open("owner", { stats, actions: actionDeps() }, "/admin/community?tab=stats");
    expect(await screen.findByRole("table", { name: "List stats" })).toBeInTheDocument();
    expect(stats.stats).toHaveBeenCalledWith(
      expect.objectContaining({ window: { period: "30" }, sort: "opened", order: "desc" }),
    );
    expect(screen.getByText("vs the 30 days before")).toBeInTheDocument();
    expect(screen.getByText("Published by people")).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: /Opened/ })).toHaveAttribute(
      "aria-sort",
      "descending",
    );
  });

  it("shows a dash for Took / opened under 20 openings, a grey 0, and places up and down", async () => {
    open("owner", { stats: statsDeps(), actions: actionDeps() }, "/admin/community?tab=stats");
    const table = await screen.findByRole("table", { name: "List stats" });
    const [, pizzaRow, homeRow] = within(table).getAllByRole("row");
    expect(within(pizzaRow!).getByText("30%")).toBeInTheDocument();
    expect(within(pizzaRow!).getByText(/▲/)).toBeInTheDocument();
    expect(within(homeRow!).getAllByText("—").length).toBeGreaterThan(0);
    const zero = within(homeRow!).getAllByText("0")[0]!;
    expect(zero).toHaveClass("community-num--zero");
    expect(within(homeRow!).getByText(/▼/)).toBeInTheDocument();
    expect(within(homeRow!).getByText(/House · shelf 2/)).toBeInTheDocument();
  });

  it("writes every share in whole percents (Designer 17.12)", async () => {
    expect(wholePercent(0.233)).toBe("23%");
    expect(splitText(0.713)).toBe("71% · 29%");
    // The two halves add up to 100 even where both would round up.
    expect(splitText(0.705)).toBe("71% · 29%");
    open("owner", { stats: statsDeps(), actions: actionDeps() }, "/admin/community?tab=stats");
    await screen.findByRole("table", { name: "List stats" });
    // 340 people's openings of 460.
    expect(screen.getByText("74% · 26%")).toBeInTheDocument();
    expect(screen.queryByText(/\d\.\d%/)).toBeNull();
  });

  it("names Pick dates with a word beside its icon on a phone", async () => {
    window.innerWidth = 390;
    open("owner", { stats: statsDeps(), actions: actionDeps() }, "/admin/community?tab=stats");
    const chip = await screen.findByRole("button", { name: "Pick dates" });
    expect(chip).toHaveTextContent("Dates");
  });

  it("sorts by any column, the second press the other way", async () => {
    const stats = statsDeps();
    open("owner", { stats, actions: actionDeps() }, "/admin/community?tab=stats");
    await screen.findByRole("table", { name: "List stats" });
    await userEvent.click(screen.getByRole("button", { name: /Sort by Took it/ }));
    await waitFor(() =>
      expect(stats.stats).toHaveBeenLastCalledWith(
        expect.objectContaining({ sort: "took", order: "desc" }),
      ),
    );
    await userEvent.click(await screen.findByRole("button", { name: /Sort by Took it/ }));
    await waitFor(() =>
      expect(stats.stats).toHaveBeenLastCalledWith(
        expect.objectContaining({ sort: "took", order: "asc" }),
      ),
    );
  });

  it("filters by whose lists and by period", async () => {
    const stats = statsDeps();
    open("owner", { stats, actions: actionDeps() }, "/admin/community?tab=stats");
    await screen.findByRole("table", { name: "List stats" });
    await userEvent.click(screen.getByRole("button", { name: "House" }));
    await waitFor(() =>
      expect(stats.stats).toHaveBeenLastCalledWith(expect.objectContaining({ who: "house" })),
    );
    await userEvent.click(screen.getByRole("button", { name: "7 days" }));
    await waitFor(() =>
      expect(stats.stats).toHaveBeenLastCalledWith(
        expect.objectContaining({ window: { period: "7" }, who: "house" }),
      ),
    );
  });

  it("has no Staff pick in a House list's menu", async () => {
    open("owner", { stats: statsDeps(), actions: actionDeps() }, "/admin/community?tab=stats");
    const table = await screen.findByRole("table", { name: "List stats" });
    await userEvent.click(within(table).getByLabelText("What to do with Home cooking"));
    expect(openMenu().getByRole("button", { name: "Keep off the home page" })).toBeInTheDocument();
    expect(openMenu().queryByRole("button", { name: /Staff pick/ })).toBeNull();
    await userEvent.click(within(table).getByLabelText("What to do with Best pizza"));
    expect(openMenu().getByRole("button", { name: "Make it a Staff pick" })).toBeInTheDocument();
  });

  it("opens a list's page with its four numbers and its 90 days", async () => {
    const stats = statsDeps();
    open("owner", { stats, actions: actionDeps() }, "/admin/community?tab=stats");
    const table = await screen.findByRole("table", { name: "List stats" });
    await userEvent.click(within(table).getByRole("button", { name: "Best pizza" }));
    expect(
      await screen.findByRole("heading", { level: 2, name: "Best pizza" }),
    ).toBeInTheDocument();
    expect(stats.one).toHaveBeenCalledWith("pizza", { period: "30" });
    expect(screen.getByText("Opened · 30 days")).toBeInTheDocument();
    expect(screen.getByText("84 · #2")).toBeInTheDocument();
    expect(screen.getByText("30%")).toBeInTheDocument();
    expect(screen.getByText(/from #5/)).toBeInTheDocument();
    expect(screen.getByRole("img", { name: /Best pizza: .* opened/ })).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: "Open the list" })[0]).toHaveAttribute(
      "href",
      "/l/pizza",
    );
    await userEvent.click(screen.getByRole("button", { name: "List stats" }));
    expect(await screen.findByRole("table", { name: "List stats" })).toBeInTheDocument();
  });
});

describe("Community, Pictures (BRIEF v2, section 3)", () => {
  it("shows every section with how its picture looks, and the topics without one", async () => {
    const pictures = picturesDeps();
    open("owner", { pictures, actions: actionDeps() }, "/admin/community?tab=pictures");
    expect(await screen.findByRole("button", { name: "Change Food" })).toBeInTheDocument();
    expect(await screen.findByText("dim, check")).toBeInTheDocument();
    expect(screen.getAllByText("ok").length).toBeGreaterThan(0);
    expect(await screen.findByText("Soups · no picture")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Change Food" })).toBeInTheDocument();
    expect(pictures.check).toHaveBeenCalled();
  });

  it("leaves section pictures to the owner", async () => {
    open(
      "moderator",
      { pictures: picturesDeps(), actions: actionDeps() },
      "/admin/community?tab=pictures",
    );
    expect(await screen.findByText("Only the owner changes section pictures.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Change Food" })).toBeNull();
    expect(await screen.findByRole("button", { name: "Change Pizza" })).toBeInTheDocument();
  });

  it("opens the picture window with every place it shows, and saves where it is looked at", async () => {
    const pictures = picturesDeps();
    open("owner", { pictures, actions: actionDeps() }, "/admin/community?tab=pictures");
    await userEvent.click(await screen.findByRole("button", { name: "Change Food" }));
    const dialog = await screen.findByRole("dialog", { name: "Food · picture" });
    for (const place of [
      "Community tile · phone",
      "Community tile · computer",
      "Section page · wide screen",
      "Section page · phone",
    ]) {
      expect(within(dialog).getByText(place)).toBeInTheDocument();
    }
    const save = within(dialog).getByRole("button", { name: "Save" });
    expect(save).toBeDisabled();
    const point = within(dialog).getByRole("slider", { name: "What stays in view" });
    point.focus();
    await userEvent.keyboard("{ArrowRight}");
    expect(save).toBeEnabled();
    await userEvent.click(save);
    await waitFor(() =>
      expect(pictures.editSection).toHaveBeenCalledWith("food", {
        pictureFocus: { x: 0.52, y: 0.5, zoom: 1 },
      }),
    );
    expect(await screen.findByText("Picture saved")).toBeInTheDocument();
  });
});

describe("The picture window's frames (Designer 17.12)", () => {
  const loaded = async () => {
    open(
      "owner",
      { pictures: picturesDeps(), actions: actionDeps() },
      "/admin/community?tab=pictures",
    );
    await userEvent.click(await screen.findByRole("button", { name: "Change Food" }));
    const dialog = await screen.findByRole("dialog", { name: "Food · picture" });
    const picture = dialog.querySelector<HTMLImageElement>(".community-picture__image")!;
    Object.defineProperty(picture, "naturalWidth", { configurable: true, value: 1600 });
    Object.defineProperty(picture, "naturalHeight", { configurable: true, value: 1000 });
    fireEvent.load(picture);
    return dialog;
  };
  const solid = (dialog: HTMLElement) =>
    [...dialog.querySelectorAll<HTMLElement>(".community-picture__cut")].filter(
      (cut) => !cut.classList.contains("community-picture__cut--other"),
    );

  it("frames one place solid, at first the Community tile on a phone, and the others dashed", async () => {
    const dialog = await loaded();
    expect(dialog.querySelectorAll(".community-picture__cut")).toHaveLength(4);
    expect(dialog.querySelectorAll(".community-picture__cut--other")).toHaveLength(3);
    expect(solid(dialog).map((cut) => cut.dataset.place)).toEqual(["Community tile · phone"]);
    expect(within(dialog).getByRole("button", { name: /Community tile · phone/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  it("frames the place pressed on the right, with the same point", async () => {
    const dialog = await loaded();
    const point = within(dialog).getByRole("slider", { name: "What stays in view" });
    point.focus();
    await userEvent.keyboard("{ArrowRight}");
    const before = point.getAttribute("aria-valuetext");
    const wide = within(dialog).getByRole("button", { name: /Section page · wide screen/ });
    await userEvent.click(wide);
    expect(wide).toHaveAttribute("aria-pressed", "true");
    expect(within(dialog).getByRole("button", { name: /Community tile · phone/ })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    expect(solid(dialog).map((cut) => cut.dataset.place)).toEqual(["Section page · wide screen"]);
    // The wide frame is a strip: the full width, a fifth as tall.
    expect(solid(dialog)[0]!.style.width).toBe("100%");
    expect(point).toHaveAttribute("aria-valuetext", before!);
  });
});

describe("Community tabs", () => {
  it("moves between the three tabs", async () => {
    open("owner", {
      top: topDeps(),
      stats: statsDeps(),
      pictures: picturesDeps(),
      actions: actionDeps(),
    });
    expect(await screen.findByRole("tab", { name: "Top of feed" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await userEvent.click(screen.getByRole("tab", { name: "List stats" }));
    expect(await screen.findByRole("table", { name: "List stats" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("tab", { name: "Pictures" }));
    expect(await screen.findByText("Sections")).toBeInTheDocument();
  });
});

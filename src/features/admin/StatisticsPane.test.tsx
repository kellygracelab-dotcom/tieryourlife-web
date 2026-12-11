import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { describe, expect, it, vi } from "vitest";
import {
  emptyStatistics,
  loadStatistics,
  statisticsOf,
  type Statistics,
  type StatsQuery,
} from "../../api/admin";
import { ApiFailure } from "../../api/errors";
import { StatisticsPane } from "./StatisticsPane";

vi.mock("../../lib/api", async () => ({
  ...(await import("../../test/apiMock")).apiStubs(),
  loadSearchMisses: vi.fn(async () => [{ q: "soulslikes", count: 4, lastAt: 0 }]),
}));

const NOON = Date.UTC(2026, 10, 20, 12);

const tile = (value: number, previous: number) => ({
  value,
  previous,
  change: (value - previous) / previous,
});

/** The backend's answer as CONTRACT.md (Usage statistics) writes it. */
const answer = (query: StatsQuery) => ({
  period: { from: query.from, to: query.to, days: 30, todayIsPartial: true, platform: "all" },
  previous: { from: "2026-09-22", to: "2026-10-21" },
  tiles: {
    mau: tile(2340, 2090),
    dauAverage: tile(410, 380),
    newcomers: tile(1120, 930),
    d7: tile(0.18, 0.2),
    published: tile(64, 59),
    crashFreeUsers: tile(0.996, 0.995),
    crashFreeSessions: tile(0.999, 0.998),
  },
  daily: [
    {
      day: "2026-11-19",
      active: 390,
      "active.android": 300,
      "active.web": 90,
      "step.first_launch": 50,
      sessions: 800,
      "sessions.crashed": 1,
    },
    {
      day: "2026-11-20",
      active: 420,
      "active.android": 320,
      "active.web": 100,
      "step.first_launch": 57,
      sessions: 820,
      "sessions.crashed": 2,
    },
  ],
  totals: {
    "search.pictures": 42,
    "search.pictures.miss": 3,
    "server.5xx": 7,
    "f.game": 31,
    "f.share_image": 9,
  },
  funnel: [
    { step: "first_launch", n: 1120 },
    { step: "first_board", n: 640 },
    { step: "published", n: 40 },
    { step: "someday", n: 5 },
  ],
  retention: [{ week: "2026-W47", size: 310, d1: 0.34, d7: null, d30: null }],
  rolling: { asOf: "2026-11-20", dau: 420, wau: 1500, mau: 2340 },
  audience: {
    versions: [{ value: "1.4", n: 300 }],
    languages: [{ value: "ru", n: 200 }],
    regions: [{ value: "UA", n: 150 }],
    accounts: {
      asOf: "2026-11-20T03:00:00Z",
      complete: false,
      guests: { total: 900, new1: 30, active1: 80, active7: 300, active30: 600 },
      google: { total: 400, new1: 5, active1: 40, active7: 120, active30: 250 },
    },
  },
  top: {
    lists: [{ id: "L1", title: "Every game console", views: 90, takes: 12 }],
    topics: [{ id: "T1", name: "Games", opens: 40, follows: 6 }],
    sections: [{ id: "animals", opens: 22 }],
    pictureSearch: [
      { q: "dogs", section: "animals", n: 12, miss: 0 },
      { q: "consoles", section: "games", n: 30, miss: 1 },
    ],
    pictureMisses: [],
    listSearch: [],
    listMisses: [],
    crashes: [
      {
        type: "TypeError",
        place: "board.js:12",
        version: "w1",
        n: 2,
        first: "2026-11-19",
        last: "2026-11-20",
      },
    ],
    referrers: [{ domain: "reddit.com", utm: null, n: 25 }],
  },
  links: {
    crashlytics: "https://example.test/crashlytics",
    playConsole: null,
    searchConsole: null,
  },
});

const counted = (query: StatsQuery): Statistics => statisticsOf(answer(query), query);

function open(load: (query: StatsQuery) => Promise<Statistics>) {
  const router = createMemoryRouter(
    [{ path: "/admin/statistics", element: <StatisticsPane load={load} now={() => NOON} /> }],
    { initialEntries: ["/admin/statistics"] },
  );
  render(<RouterProvider router={router} />);
}

const tileNamed = (name: string) =>
  screen.getAllByRole("listitem").find((one) => one.textContent?.startsWith(name))!;

const tableNamed = (name: string) => screen.getByRole("table", { name });

describe("StatisticsPane", () => {
  it("asks for the last 30 days of both platforms, and shows the figures against the period before", async () => {
    const load = vi.fn(async (query: StatsQuery) => counted(query));
    open(load);
    expect(load).toHaveBeenCalledWith({ from: "2026-10-22", to: "2026-11-20", platform: "all" });
    await screen.findAllByText("2,340");
    expect(tileNamed("MAU")).toHaveTextContent("+12%");
    expect(tileNamed("D7")).toHaveTextContent("18%");
    expect(tileNamed("D7")).toHaveTextContent("-2 p.p.");
    expect(tileNamed("Crash-free")).not.toHaveClass("stats-tile--alarm");
    expect(
      screen.getByText("Today isn’t over yet: its numbers are still growing."),
    ).toBeInTheDocument();
    expect(screen.getByText("DAU on 2026-11-20")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Active by day: 810 in all" })).toBeInTheDocument();
  });

  it("asks again for another period and platform, and drops the comparison when asked", async () => {
    const load = vi.fn(async (query: StatsQuery) => counted(query));
    open(load);
    await screen.findAllByText("2,340");
    await userEvent.click(screen.getByRole("button", { name: "7 days" }));
    expect(load).toHaveBeenLastCalledWith({
      from: "2026-11-14",
      to: "2026-11-20",
      platform: "all",
    });
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Platform" }), "web");
    expect(load).toHaveBeenLastCalledWith({
      from: "2026-11-14",
      to: "2026-11-20",
      platform: "web",
    });
    await screen.findAllByText("2,340");
    await userEvent.click(screen.getByRole("checkbox", { name: "Compare with the period before" }));
    expect(screen.queryByText("+12%")).toBeNull();
  });

  it("asks nothing for a custom period until both dates are in", async () => {
    const load = vi.fn(async (query: StatsQuery) => counted(query));
    open(load);
    await screen.findAllByText("2,340");
    await userEvent.click(screen.getByRole("button", { name: "Custom" }));
    const calls = load.mock.calls.length;
    await userEvent.type(screen.getByLabelText("From"), "2026-11-01");
    expect(load).toHaveBeenCalledTimes(calls);
    await userEvent.type(screen.getByLabelText("To"), "2026-11-05");
    expect(load).toHaveBeenLastCalledWith({
      from: "2026-11-01",
      to: "2026-11-05",
      platform: "all",
    });
  });

  it("draws the funnel with each step's share of the one before, skipping steps it does not know", async () => {
    open(async (query) => counted(query));
    const funnel = (await screen.findByText("First open")).closest("ol")!;
    const steps = within(funnel).getAllByRole("listitem");
    expect(steps.map((step) => step.textContent)).toEqual([
      "First open1,120",
      "First list64057.1% of the step before",
      "Published406.3% of the step before",
    ]);
  });

  it("sorts a table by a column, and links a list to its page", async () => {
    open(async (query) => counted(query));
    await screen.findAllByText("2,340");
    const table = tableNamed("Picture searches");
    const firstCells = () =>
      within(table)
        .getAllByRole("row")
        .slice(1)
        .map((row) => within(row).getAllByRole("cell")[0]!.textContent);
    expect(firstCells()).toEqual(["consoles", "dogs"]);
    await userEvent.click(within(table).getByRole("button", { name: "Sort by Search" }));
    expect(firstCells()).toEqual(["consoles", "dogs"]);
    await userEvent.click(within(table).getByRole("button", { name: "Sort by Times" }));
    expect(firstCells()).toEqual(["consoles", "dogs"]);
    await userEvent.click(within(table).getByRole("button", { name: "Sort by Times" }));
    expect(firstCells()).toEqual(["dogs", "consoles"]);
    expect(screen.getByRole("link", { name: "Every game console" })).toHaveAttribute(
      "href",
      "/l/L1",
    );
  });

  it("shows the searches' totals, the features the apps use, accounts, audience and the server", async () => {
    open(async (query) => counted(query));
    await screen.findAllByText("2,340");
    const searches = screen.getByRole("region", { name: "Searches" });
    expect(within(searches).getByText("Picture searches", { selector: "dt" })).toBeInTheDocument();
    expect(within(searches).getByText("42")).toBeInTheDocument();
    expect(await within(searches).findByText("soulslikes")).toBeInTheDocument();

    const features = tableNamed("Features");
    expect(within(features).getByText("game")).toBeInTheDocument();
    expect(within(features).getByText("share_image")).toBeInTheDocument();

    const accounts = tableNamed("Accounts on 2026-11-20");
    const guests = within(accounts).getByText("Guests").closest("tr")!;
    expect(
      within(guests)
        .getAllByRole("cell")
        .map((cell) => cell.textContent),
    ).toEqual(["Guests", "900", "30", "80", "300", "600"]);
    expect(
      screen.getByText("The night’s count stopped early: these numbers are too low."),
    ).toBeInTheDocument();
    expect(within(tableNamed("Languages")).getByText("Russian")).toBeInTheDocument();
    expect(within(tableNamed("Regions")).getByText("Ukraine")).toBeInTheDocument();
    expect(
      within(tableNamed("Where people come from")).getByText("reddit.com"),
    ).toBeInTheDocument();

    const server = screen.getByRole("region", { name: "Server" });
    expect(within(server).getByText("Server errors (5xx)").nextSibling).toHaveTextContent("7");
    expect(within(server).getByText("Accounts deleted").nextSibling).toHaveTextContent("—");

    expect(screen.getByRole("link", { name: "Crashlytics" })).toHaveAttribute(
      "href",
      "https://example.test/crashlytics",
    );
    expect(within(tableNamed("Top errors")).getByText("TypeError")).toBeInTheDocument();
  });

  it("says the apps’ figures need the new app while nothing has come from them", async () => {
    open(async (query) => ({
      ...emptyStatistics(query),
      tiles: { ...emptyStatistics(query).tiles, published: tile(64, 59) },
      compared: true,
    }));
    await screen.findByText("64");
    expect(tileNamed("MAU")).toHaveTextContent("—Needs the new app");
    expect(tileNamed("Crash-free")).toHaveTextContent("—Needs the new app");
    expect(tileNamed("Published")).toHaveTextContent("+8%");
    expect(
      screen.getByText(
        "The apps don’t send their statistics yet: activity, newcomers, retention and crashes appear once they do.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Not counted yet: accounts are counted each night."),
    ).toBeInTheDocument();
    // The empty searches the backend kept before stay where they were.
    expect(await screen.findByText("soulslikes")).toBeInTheDocument();
  });

  it("turns the crash-free tile red below 99.5%", async () => {
    open(async (query) => {
      const stats = counted(query);
      return { ...stats, tiles: { ...stats.tiles, crashFreeUsers: tile(0.99, 0.995) } };
    });
    await screen.findAllByText("2,340");
    expect(tileNamed("Crash-free")).toHaveClass("stats-tile--alarm");
  });

  it("offers another try when the statistics did not come", async () => {
    const load = vi
      .fn<(query: StatsQuery) => Promise<Statistics>>()
      .mockRejectedValueOnce(new Error("offline"))
      .mockImplementation(async (query) => counted(query));
    open(load);
    await userEvent.click(await screen.findByRole("button", { name: "Try again" }));
    expect((await screen.findAllByText("2,340")).length).toBeGreaterThan(0);
  });
});

describe("StatisticsPane: notification asks", () => {
  const asked: StatsQuery = { from: "2026-11-01", to: "2026-11-05", platform: "android" };
  const asks = (raw: object) => statisticsOf(raw, asked).pushAsk;

  it("reads the answer's rows in their order, drops unknown moments and junk, and takes a missing moment from the totals", () => {
    expect(
      asks({
        pushAsk: [
          { moment: "result", shown: 10, turn_on: 4, granted: 3, not_now: 6 },
          { moment: "later", shown: 99, turn_on: 99, granted: 99, not_now: 99 },
          "junk",
          null,
          { moment: "search", shown: "x", turn_on: 2, granted: Infinity },
        ],
        totals: { "f.push.ask.published.shown": 7, "f.push.ask.published.granted": 2 },
      }),
    ).toEqual([
      { moment: "search", shown: 0, turnOn: 2, granted: 0, notNow: 0 },
      { moment: "published", shown: 7, turnOn: 0, granted: 2, notNow: 0 },
      { moment: "result", shown: 10, turnOn: 4, granted: 3, notNow: 6 },
    ]);
  });

  it("sums an answer without the block from the totals' push.ask features", () => {
    expect(
      asks({
        totals: {
          "f.push.ask.search.shown": 5,
          "f.push.ask.search.turn_on": 8,
          "f.push.ask.search.granted": 4,
          "f.push.ask.search.not_now": 1,
          "f.push.ask.result.not_now": 3,
          "f.push.ask.result.later": 9,
        },
      }),
    ).toEqual([
      { moment: "search", shown: 5, turnOn: 8, granted: 4, notNow: 1 },
      { moment: "published", shown: 0, turnOn: 0, granted: 0, notNow: 0 },
      { moment: "result", shown: 0, turnOn: 0, granted: 0, notNow: 3 },
    ]);
  });

  it("reads nothing anywhere, or a garbled block, as all three at zero", () => {
    const zeros = ["search", "published", "result"].map((moment) => ({
      moment,
      shown: 0,
      turnOn: 0,
      granted: 0,
      notNow: 0,
    }));
    expect(emptyStatistics(asked).pushAsk).toEqual(zeros);
    expect(asks({ pushAsk: "no" })).toEqual(zeros);
  });

  const rowsOf = (table: HTMLElement) =>
    within(table)
      .getAllByRole("row")
      .slice(1)
      .map((row) =>
        within(row)
          .getAllByRole("cell")
          .map((cell) => cell.textContent),
      );

  it("shows each ask shown, turned on and granted, with shares of shown, right after the funnel", async () => {
    open(async (query) =>
      statisticsOf(
        {
          ...answer(query),
          pushAsk: [
            { moment: "search", shown: 40, turn_on: 50, granted: 30, not_now: 10 },
            { moment: "published", shown: 0, turn_on: 0, granted: 0, not_now: 0 },
            { moment: "result", shown: 1200, turn_on: 300, granted: 250, not_now: 900 },
          ],
        },
        query,
      ),
    );
    const block = await screen.findByRole("region", { name: "Notification asks" });
    expect(block.previousElementSibling).toHaveAccessibleName("Newcomers’ funnel");
    // In the moments' own order, not by a column.
    expect(rowsOf(within(block).getByRole("table", { name: "Notification asks" }))).toEqual([
      ["“Notify me when it’s made” after an empty search", "40", "50125%", "3075%", "10"],
      ["“Your list is live”", "0", "0—", "0—", "0"],
      ["A game’s result", "1,200", "30025%", "25020.8%", "900"],
    ]);
    expect(
      within(block).queryByText(
        "Only the Android app asks, from its new version on: until then these stay at zero.",
      ),
    ).toBeNull();
    expect(within(block).getByRole("button", { name: "Download CSV" })).toBeInTheDocument();
  });

  it("shows the block at zero with a note while the app does not send the asks", async () => {
    open(async (query) => counted(query));
    const block = await screen.findByRole("region", { name: "Notification asks" });
    expect(
      within(block).getByText(
        "Only the Android app asks, from its new version on: until then these stay at zero.",
      ),
    ).toBeInTheDocument();
    expect(rowsOf(within(block).getByRole("table")).map((row) => row.slice(1))).toEqual([
      ["0", "0—", "0—", "0"],
      ["0", "0—", "0—", "0"],
      ["0", "0—", "0—", "0"],
    ]);
  });
});

describe("StatisticsPane: Crashlytics", () => {
  const withCrashlytics =
    (state: string, extra: object = {}) =>
    (query: StatsQuery) =>
      Promise.resolve(statisticsOf({ ...answer(query), crashlytics: { state, ...extra } }, query));
  const numbers = {
    lastDay: "2026-11-19",
    totals: {
      FATAL: { events: 12, installDays: 9 },
      ANR: { events: 4, installDays: 3 },
      NON_FATAL: { events: 30, installDays: 20 },
    },
    daily: [
      { day: "2026-11-18", crashes: 5, crashInstalls: 4, anrs: 1, anrInstalls: 1, nonFatal: 10 },
      { day: "2026-11-19", crashes: 7, crashInstalls: 5, anrs: 3, anrInstalls: 2, nonFatal: 20 },
    ],
    issues: [
      {
        id: "abc",
        title: "BoardViewModel.save",
        subtitle: "IllegalStateException",
        kind: "FATAL",
        version: "1.4.2",
        events: 12,
        installDays: 9,
        first: "2026-11-18",
        last: "2026-11-19",
      },
    ],
  };

  it("waits for the first export, and reads an answer without the block the same way", async () => {
    open(withCrashlytics("waiting_for_access"));
    expect(await screen.findByText("Crashes appear after the first export.")).toBeInTheDocument();
  });

  it("shows Google's numbers up to their day, by day and by issue", async () => {
    open(withCrashlytics("ready", numbers));
    expect(
      await screen.findByText("Google’s numbers up to 2026-11-19, read each night."),
    ).toBeInTheDocument();
    expect(screen.getByText("12 on 9 install-days")).toBeInTheDocument();
    expect(screen.getByText("4 on 3 install-days")).toBeInTheDocument();
    expect(
      screen.getByRole("img", { name: "Crashes and ANRs by day: 16 in all" }),
    ).toBeInTheDocument();
    const issues = screen.getByRole("table", { name: "Issues" });
    expect(within(issues).getByText("BoardViewModel.save")).toBeInTheDocument();
    expect(within(issues).getByText("IllegalStateException")).toBeInTheDocument();
  });

  it("keeps the numbers it had when last night's read failed, and says up to when", async () => {
    open(withCrashlytics("failed", numbers));
    expect(
      await screen.findByText("Last night’s read failed: these are the numbers up to 2026-11-19."),
    ).toBeInTheDocument();
    expect(screen.getByRole("table", { name: "Issues" })).toBeInTheDocument();
  });

  it("reads an unknown state as waiting", () => {
    const query: StatsQuery = { from: "2026-11-01", to: "2026-11-05", platform: "all" };
    expect(statisticsOf({ crashlytics: { state: "later" } }, query).crashlytics.state).toBe(
      "waiting_for_dataset",
    );
    expect(emptyStatistics(query).crashlytics).toMatchObject({
      state: "waiting_for_dataset",
      lastDay: null,
      daily: [],
      issues: [],
    });
  });
});

describe("loadStatistics", () => {
  const query: StatsQuery = { from: "2026-11-01", to: "2026-11-05", platform: "web" };

  it("asks the backend for the days, the platform and the period before", async () => {
    const request = vi.fn(async () => answer(query));
    const stats = await loadStatistics({ request } as never, query);
    expect(request).toHaveBeenCalledWith("GET", "/lists/admin/stats", {
      query: { from: "2026-11-01", to: "2026-11-05", platform: "web", compare: "1" },
    });
    expect(stats.tiles.mau.value).toBe(2340);
    expect(stats.daily[1]).toEqual({
      day: "2026-11-20",
      active: 420,
      activeAndroid: 320,
      activeWeb: 100,
      newcomers: 57,
      sessions: 820,
      crashedSessions: 2,
    });
    expect(stats.funnel.map((row) => row.step)).toEqual([
      "first_launch",
      "first_board",
      "published",
    ]);
  });

  it("reads a backend without the route as nothing counted, and lets other failures through", async () => {
    const missing = vi.fn(async () => {
      throw new ApiFailure({ kind: "notFound" });
    });
    expect(await loadStatistics({ request: missing } as never, query)).toEqual(
      emptyStatistics(query),
    );
    const refused = vi.fn(async () => {
      throw new ApiFailure({ kind: "notYours" });
    });
    await expect(loadStatistics({ request: refused } as never, query)).rejects.toThrow();
  });

  it("reads a garbled answer as nothing counted", () => {
    const stats = statisticsOf(
      { tiles: { mau: { value: "x" } }, daily: "no", audience: { accounts: 3 } },
      query,
    );
    expect(stats.tiles.mau.value).toBeNull();
    expect(stats.daily).toEqual([]);
    expect(stats.audience.accounts).toBeNull();
    expect(stats.compared).toBe(false);
  });
});

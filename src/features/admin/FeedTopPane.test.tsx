import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FeedTop, FeedTopChoice, FeedTopEntry } from "../../api/admin";
import { ApiFailure } from "../../api/errors";
import type { ListSummary } from "../../api/types";
import { FeedTopPane, type FeedTopPaneDeps } from "./FeedTopPane";
import { DAY_MS } from "./feedTop";

vi.mock("../../lib/api", async () => (await import("../../test/apiMock")).apiStubs());

const NOW = Date.UTC(2026, 11, 11, 12);

const summary = (id: string, title: string, more: Partial<ListSummary> = {}): ListSummary => ({
  id,
  title,
  authorUid: `u-${id}`,
  authorName: `author ${id}`,
  authorPhotoUrl: null,
  category: "food",
  itemCount: 10,
  coverImageUrl: null,
  previewImages: [],
  tierColors: ["#b03a32"],
  updatedAt: 0,
  takeCount: 0,
  ...more,
});

const entry = (
  id: string,
  title: string,
  untilMs: number | null,
  more: Partial<FeedTopEntry> = {},
): FeedTopEntry => ({
  id,
  untilMs,
  active: true,
  shown: true,
  list: summary(id, title),
  ...more,
});

const topOf = (lists: FeedTopEntry[]): FeedTop => ({ max: 3, lists, updatedAtMs: NOW });

let deps: FeedTopPaneDeps & {
  load: ReturnType<typeof vi.fn>;
  save: ReturnType<typeof vi.fn>;
  search: ReturnType<typeof vi.fn>;
  byId: ReturnType<typeof vi.fn>;
};
let stored: FeedTopEntry[];

/** The backend's answer to a save: the choice it was sent, each list as it was read. */
const saveAsSent = async (lists: readonly FeedTopChoice[]): Promise<FeedTop> => {
  const known = new Map(
    [...stored, entry("p4", "Pho", null), entry("sushi", "Sushi", null)].map((one) => [
      one.id,
      one,
    ]),
  );
  stored = lists.map((one) => ({ ...known.get(one.id)!, untilMs: one.untilMs }));
  return topOf(stored);
};

beforeEach(() => {
  stored = [entry("p1", "Pizza", Date.UTC(2026, 11, 18, 12)), entry("p2", "Pasta", null)];
  deps = {
    load: vi.fn(async () => topOf(stored)),
    save: vi.fn(saveAsSent),
    search: vi.fn(async () => [summary("p4", "Pho"), summary("p1", "Pizza")]),
    byId: vi.fn(async (id: string) => summary(id, "Sushi")),
    now: () => NOW,
  };
});

const renderPane = () =>
  render(
    <MemoryRouter>
      <FeedTopPane deps={deps} />
    </MemoryRouter>,
  );

const rows = () =>
  within(screen.getAllByRole("list")[0]!)
    .getAllByRole("listitem")
    .map((row) => row.querySelector(".feed-top__title")?.textContent);

describe("FeedTopPane", () => {
  it("shows the owner's top in order, each with its author, its term and its controls", async () => {
    renderPane();
    expect(await screen.findByRole("heading", { level: 2, name: "Feed top" })).toBeInTheDocument();
    expect(screen.getByText("2 of 3")).toBeInTheDocument();
    expect(rows()).toEqual(["Pizza", "Pasta"]);
    expect(screen.getByRole("link", { name: "Pizza" })).toHaveAttribute("href", "/l/p1");
    const metas = [...document.querySelectorAll(".feed-top__meta")].map((one) => one.textContent);
    expect(metas).toEqual(["author p1 · until Dec 18", "author p2 · No end"]);
    const term = screen.getByRole("combobox", { name: "How long Pizza stays on top" });
    expect(
      within(term)
        .getAllByRole("option")
        .map((one) => one.textContent),
    ).toEqual(["until Dec 18", "1 day", "1 week", "1 month", "No end"]);
    expect(screen.getByRole("combobox", { name: "How long Pasta stays on top" })).toHaveValue(
      "noEnd",
    );
    // The first cannot go up, the last cannot go down.
    expect(screen.getByRole("button", { name: "Move Pizza up" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Move Pasta down" })).toBeDisabled();
    expect(screen.queryByText("Three at most. Unpin one first.")).toBeNull();
  });

  it("moves a list up or down with the buttons, saves the whole order, and says where it went", async () => {
    renderPane();
    await userEvent.click(await screen.findByRole("button", { name: "Move Pasta up" }));
    expect(deps.save).toHaveBeenLastCalledWith([
      { id: "p2", untilMs: null },
      { id: "p1", untilMs: Date.UTC(2026, 11, 18, 12) },
    ]);
    await waitFor(() => expect(rows()).toEqual(["Pasta", "Pizza"]));
    expect(screen.getByText("Pasta: place 1 of 2")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Move Pasta down" }));
    await waitFor(() => expect(rows()).toEqual(["Pizza", "Pasta"]));
  });

  it("sets a term from now: a day, a week, a month, or no end", async () => {
    renderPane();
    const pizza = await screen.findByRole("combobox", { name: "How long Pizza stays on top" });
    await userEvent.selectOptions(pizza, "1 month");
    expect(deps.save).toHaveBeenLastCalledWith([
      { id: "p1", untilMs: NOW + 30 * DAY_MS },
      { id: "p2", untilMs: null },
    ]);
    await userEvent.selectOptions(
      screen.getByRole("combobox", { name: "How long Pasta stays on top" }),
      "1 day",
    );
    expect(deps.save).toHaveBeenLastCalledWith([
      { id: "p1", untilMs: NOW + 30 * DAY_MS },
      { id: "p2", untilMs: NOW + DAY_MS },
    ]);
    await userEvent.selectOptions(
      screen.getByRole("combobox", { name: "How long Pizza stays on top" }),
      "No end",
    );
    expect(deps.save).toHaveBeenLastCalledWith([
      { id: "p1", untilMs: null },
      { id: "p2", untilMs: NOW + DAY_MS },
    ]);
  });

  it("unpins a list", async () => {
    renderPane();
    await userEvent.click(await screen.findByRole("button", { name: "Unpin Pizza" }));
    expect(deps.save).toHaveBeenLastCalledWith([{ id: "p2", untilMs: null }]);
    await waitFor(() => expect(rows()).toEqual(["Pasta"]));
    expect(screen.getByText("1 of 3")).toBeInTheDocument();
  });

  it("finds lists by their words and pins one for a week at the end", async () => {
    renderPane();
    await userEvent.type(await screen.findByRole("searchbox", { name: "Find a list" }), "pho");
    await userEvent.click(screen.getByRole("button", { name: "Find a list" }));
    expect(deps.search).toHaveBeenCalledWith("pho");
    const found = screen.getByRole("list", { name: "Find a list" });
    // One already on the top says so, with nothing to press.
    const pizza = within(found).getByText("Pizza").closest("li")!;
    expect(within(pizza).queryByRole("button")).toBeNull();
    expect(within(pizza).getByText("Featured")).toBeInTheDocument();
    const pho = within(found).getByText("Pho").closest("li")!;
    await userEvent.click(within(pho).getByRole("button", { name: "Pin to feed top" }));
    expect(deps.save).toHaveBeenLastCalledWith([
      { id: "p1", untilMs: Date.UTC(2026, 11, 18, 12) },
      { id: "p2", untilMs: null },
      { id: "p4", untilMs: NOW + 7 * DAY_MS },
    ]);
    await waitFor(() => expect(rows()).toEqual(["Pizza", "Pasta", "Pho"]));
    // Three: the fourth is refused before it is sent.
    expect(screen.getByText("Three at most. Unpin one first.")).toBeInTheDocument();
  });

  it("finds one list by a pasted link", async () => {
    renderPane();
    await userEvent.type(
      await screen.findByRole("searchbox", { name: "Find a list" }),
      "https://tieryourlife.com/l/sushi{Enter}",
    );
    expect(deps.byId).toHaveBeenCalledWith("sushi");
    expect(deps.search).not.toHaveBeenCalled();
    expect(within(screen.getByRole("list", { name: "Find a list" })).getByText("Sushi"));
  });

  it("says when nothing is found, and when the search failed", async () => {
    deps.search.mockResolvedValueOnce([]);
    renderPane();
    const box = await screen.findByRole("searchbox", { name: "Find a list" });
    await userEvent.type(box, "nothing{Enter}");
    expect(await screen.findByText("No list in the feed matches that.")).toBeInTheDocument();
    deps.search.mockRejectedValueOnce(new ApiFailure({ kind: "offline" }));
    await userEvent.type(box, "{Enter}");
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "The search didn’t go through. Try again.",
    );
  });

  it("refuses a fourth: the limit, said before sending and when the backend says so", async () => {
    stored = [...stored, entry("p3", "Paella", null)];
    renderPane();
    expect(await screen.findByText("3 of 3")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Three at most. Unpin one first.");
    await userEvent.type(screen.getByRole("searchbox", { name: "Find a list" }), "pho{Enter}");
    const pho = within(screen.getByRole("list", { name: "Find a list" }))
      .getByText("Pho")
      .closest("li")!;
    await userEvent.click(within(pho).getByRole("button", { name: "Pin to feed top" }));
    expect(deps.save).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent("Three at most. Unpin one first.");
  });

  it("puts back what was there and says why when a save is refused", async () => {
    renderPane();
    deps.save.mockRejectedValueOnce(new ApiFailure({ kind: "feedTopFull" }));
    await userEvent.click(await screen.findByRole("button", { name: "Move Pasta up" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Three at most. Unpin one first.");
    expect(rows()).toEqual(["Pizza", "Pasta"]);

    deps.save.mockRejectedValueOnce(new ApiFailure({ kind: "notShown", id: "p4" }));
    await userEvent.type(screen.getByRole("searchbox", { name: "Find a list" }), "pho{Enter}");
    const pho = within(screen.getByRole("list", { name: "Find a list" }))
      .getByText("Pho")
      .closest("li")!;
    await userEvent.click(within(pho).getByRole("button", { name: "Pin to feed top" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Only an approved public list can be pinned.",
    );
    expect(rows()).toEqual(["Pizza", "Pasta"]);

    deps.save.mockRejectedValueOnce(new ApiFailure({ kind: "offline" }));
    await userEvent.click(screen.getByRole("button", { name: "Unpin Pasta" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "The feed top wasn’t saved. Try again.",
    );
    expect(rows()).toEqual(["Pizza", "Pasta"]);
  });

  it("says a list out of the feed, one whose time ended and one gone, and sends no ended one again", async () => {
    stored = [
      entry("held", "Held", null, { shown: false }),
      entry("old", "Old", NOW - 1, { active: false }),
      entry("gone", "", null, { list: null }),
    ];
    renderPane();
    expect(
      await screen.findByText(/Out of the feed for now: back once the list is/),
    ).toBeInTheDocument();
    expect(screen.getByText(/Its time is up: it’s off the top/)).toBeInTheDocument();
    expect(screen.getByText("This list is gone")).toBeInTheDocument();
    // Ended: no term to choose, only Unpin; it does not count.
    expect(screen.queryByRole("combobox", { name: "How long Old stays on top" })).toBeNull();
    expect(screen.getByText("2 of 3")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Unpin Held" }));
    expect(deps.save).toHaveBeenLastCalledWith([{ id: "gone", untilMs: null }]);
  });

  it("says nothing is pinned", async () => {
    stored = [];
    renderPane();
    expect(
      await screen.findByText("Nothing pinned. Community keeps its own order."),
    ).toBeInTheDocument();
    expect(screen.getByText("0 of 3")).toBeInTheDocument();
  });

  it("is the owner's alone: a refusal says so, and another failure offers a retry", async () => {
    deps.load.mockRejectedValueOnce(new ApiFailure({ kind: "notYours" }));
    const { unmount } = renderPane();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Only the owner can change the feed top.",
    );
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    unmount();

    deps.load.mockRejectedValueOnce(new ApiFailure({ kind: "offline" }));
    renderPane();
    await userEvent.click(await screen.findByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("heading", { name: "Feed top" })).toBeInTheDocument();
  });
});

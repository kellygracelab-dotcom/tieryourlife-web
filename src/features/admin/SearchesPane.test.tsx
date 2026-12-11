import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { SearchMiss } from "../../api/admin";
import { ApiFailure } from "../../api/errors";
import type { SearchNoticeDeps } from "./SearchNoticeDialog";
import { SearchesPane } from "./SearchesPane";

vi.mock("../../lib/api", async () => (await import("../../test/apiMock")).apiStubs());

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 10, 1, 12);

describe("SearchesPane", () => {
  it("lists what was searched for in vain, as the backend orders it, with how often and when", async () => {
    const misses: SearchMiss[] = [
      { q: "knitting", count: 12, lastAt: NOW - 3 * DAY },
      { q: "sumo", count: 1, lastAt: NOW },
    ];
    render(<SearchesPane load={async () => misses} now={() => NOW} />);
    const rows = within(await screen.findByRole("list")).getAllByRole("listitem");
    expect(rows.map((row) => row.textContent)).toEqual([
      "knittingsearched 12 times · 3 days ago",
      "sumosearched 1 time · today",
    ]);
    expect(screen.getByRole("heading", { name: "Searches with no results" })).toBeInTheDocument();
  });

  it("says when nobody has searched in vain yet", async () => {
    render(<SearchesPane load={async () => []} />);
    expect(await screen.findByText("No empty searches yet.")).toBeInTheDocument();
  });

  it("offers to try again when the list could not be read", async () => {
    const load = vi
      .fn<() => Promise<SearchMiss[]>>()
      .mockRejectedValueOnce(new Error("down"))
      .mockResolvedValue([{ q: "sumo", count: 2, lastAt: NOW }]);
    render(<SearchesPane load={load} now={() => NOW} />);
    await userEvent.click(await screen.findByRole("button", { name: "Try again" }));
    expect(await screen.findByText("sumo")).toBeInTheDocument();
  });

  describe("people waiting", () => {
    const misses = (): SearchMiss[] => [
      { q: "gta cars", count: 9, lastAt: NOW, waiting: 3 },
      { q: "gta 5 cars", count: 2, lastAt: NOW, waiting: 1 },
      { q: "knitting", count: 4, lastAt: NOW },
      {
        q: "sumo",
        count: 1,
        lastAt: NOW,
        notifiedAtMs: Date.UTC(2026, 9, 30, 12),
        notifiedListTitle: "Sumo wrestlers",
      },
    ];
    const notice = (overrides: Partial<SearchNoticeDeps> = {}): SearchNoticeDeps => ({
      preview: vi.fn(async (searches: readonly string[]) => ({
        people: searches.length === 2 ? 4 : 3,
        devices: 2,
      })),
      send: vi.fn(async () => ({ people: 4, devices: 2, sent: 2 })),
      lists: {
        find: vi.fn(async () => [{ id: "L1", title: "GTA cars", coverImageUrl: null }]),
        byId: vi.fn(),
      },
      ...overrides,
    });

    it("says how many wait, nobody named, and when they were told", async () => {
      render(<SearchesPane load={async () => misses()} now={() => NOW} notice={notice()} />);
      const rows = within(await screen.findByRole("list")).getAllByRole("listitem");
      expect(rows[0]).toHaveTextContent("3 waiting");
      expect(within(rows[0]!).getByRole("button", { name: "Notify them…" })).toBeInTheDocument();
      expect(within(rows[2]!).queryByRole("button", { name: "Notify them…" })).toBeNull();
      expect(rows[3]).toHaveTextContent("Notified Oct 30 · Sumo wrestlers");
    });

    it("tells those waiting, with a similar search too, in the phones' own words", async () => {
      const deps = notice();
      let round = 0;
      const load = vi.fn(async () => (round++ === 0 ? misses() : misses().slice(2)));
      render(<SearchesPane load={load} now={() => NOW} notice={deps} />);
      const first = (await screen.findByText("gta cars")).closest("li")!;
      await userEvent.click(within(first).getByRole("button", { name: "Notify them…" }));
      const dialog = screen.getByRole("dialog", { name: "Notify them" });
      expect(await within(dialog).findByText("Goes to 3 people")).toBeInTheDocument();
      expect(deps.preview).toHaveBeenLastCalledWith(["gta cars"]);
      await userEvent.click(within(dialog).getByRole("checkbox", { name: "gta 5 cars" }));
      expect(await within(dialog).findByText("Goes to 4 people")).toBeInTheDocument();
      expect(deps.preview).toHaveBeenLastCalledWith(["gta cars", "gta 5 cars"]);

      expect(within(dialog).getByRole("button", { name: "Send…" })).toBeDisabled();
      await userEvent.type(within(dialog).getByRole("searchbox", { name: "List" }), "gta");
      await userEvent.click(await within(dialog).findByRole("button", { name: "GTA cars" }));
      expect(within(dialog).getByRole("textbox", { name: "Title" })).toHaveValue(
        "We made it: GTA cars",
      );
      expect(within(dialog).getByRole("textbox", { name: "Text" })).toHaveValue(
        "The list you looked for is ready. Tap to rank it.",
      );
      expect(dialog).toHaveTextContent("Left as it is, each phone says it in its own language.");

      await userEvent.click(within(dialog).getByRole("button", { name: "Send…" }));
      const asked = screen.getByRole("dialog", { name: "Send to 4 people?" });
      await userEvent.click(within(asked).getByRole("button", { name: "Send" }));
      await waitFor(() =>
        expect(deps.send).toHaveBeenCalledWith({
          searches: ["gta cars", "gta 5 cars"],
          listId: "L1",
          title: null,
          body: null,
        }),
      );
      expect(await screen.findByText("Sent to 2 phones")).toBeInTheDocument();
      // Read again: the searches told wait no more.
      await waitFor(() => expect(screen.queryByText("gta cars")).toBeNull());
    });

    it("sends the owner's own words as they are", async () => {
      const deps = notice();
      render(<SearchesPane load={async () => misses()} now={() => NOW} notice={deps} />);
      const first = (await screen.findByText("gta cars")).closest("li")!;
      await userEvent.click(within(first).getByRole("button", { name: "Notify them…" }));
      const dialog = screen.getByRole("dialog", { name: "Notify them" });
      await userEvent.type(within(dialog).getByRole("searchbox", { name: "List" }), "gta");
      await userEvent.click(await within(dialog).findByRole("button", { name: "GTA cars" }));
      const title = within(dialog).getByRole("textbox", { name: "Title" });
      await userEvent.clear(title);
      await userEvent.type(title, "Your cars are here");
      await within(dialog).findByText("Goes to 3 people");
      await userEvent.click(within(dialog).getByRole("button", { name: "Send…" }));
      await userEvent.click(
        within(screen.getByRole("dialog", { name: "Send to 3 people?" })).getByRole("button", {
          name: "Send",
        }),
      );
      await waitFor(() =>
        expect(deps.send).toHaveBeenCalledWith({
          searches: ["gta cars"],
          listId: "L1",
          title: "Your cars are here",
          body: null,
        }),
      );
    });

    it("says plainly when sending is not switched on yet, and nothing closes", async () => {
      const deps = notice({
        send: vi.fn(async () => {
          throw new ApiFailure({ kind: "pushNotAllowed" });
        }),
      });
      render(<SearchesPane load={async () => misses()} now={() => NOW} notice={deps} />);
      const first = (await screen.findByText("gta cars")).closest("li")!;
      await userEvent.click(within(first).getByRole("button", { name: "Notify them…" }));
      const dialog = screen.getByRole("dialog", { name: "Notify them" });
      await userEvent.type(within(dialog).getByRole("searchbox", { name: "List" }), "gta");
      await userEvent.click(await within(dialog).findByRole("button", { name: "GTA cars" }));
      await within(dialog).findByText("Goes to 3 people");
      await userEvent.click(within(dialog).getByRole("button", { name: "Send…" }));
      await userEvent.click(
        within(screen.getByRole("dialog")).getByRole("button", { name: "Send" }),
      );
      expect(await screen.findByRole("alert")).toHaveTextContent(
        "Sending isn’t switched on yet. Nothing was sent.",
      );
      expect(screen.getByRole("dialog", { name: "Notify them" })).toBeInTheDocument();
    });
  });
});

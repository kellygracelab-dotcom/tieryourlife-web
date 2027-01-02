import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider, type RouteObject } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiFailure } from "../api/errors";
import type { QueuedList, QueuedSubject } from "../api/moderation";
import { SessionContext, type Session } from "../app/session";
import { resetModeratorForTests } from "../features/moderation/useModerator";
import { agoText, reasonCounts } from "../features/moderation/queue";
import { ModerationPage, type LeaveUp, type LoadQueue, type TakeDown } from "./ModerationPage";
import type { SettleSubject } from "./ModerationPageSubjects";

const mocks = vi.hoisted(() => ({ loadListAsWritten: vi.fn(), loadListNotes: vi.fn() }));
vi.mock("../lib/api", () => ({
  ...mocks,
  report: vi.fn(),
  followState: vi.fn(() => new Promise(() => undefined)),
  followAuthor: vi.fn(),
  unfollowAuthor: vi.fn(),
  suggestedAuthors: vi.fn(() => new Promise(() => undefined)),
  loadReports: vi.fn(),
  takeDownList: vi.fn(),
  leaveListUp: vi.fn(),
  reportSubject: vi.fn(),
  settleSubject: vi.fn(),
}));

const member: Session["account"] = {
  kind: "signedIn",
  uid: "mod1",
  displayName: "Danylo",
  photoUrl: null,
};

const noted = {
  tiers: [{ label: "S", caption: null, colorLight: "#b03a32", colorDark: "#f1948c" }],
  items: [{ title: "Lamb", imageUrl: null, tierIndex: 0 }],
};

const queued = (listId: string, extra: Partial<QueuedList> = {}): QueuedList => ({
  listId,
  listTitle: `List ${listId}`,
  authorName: "someone",
  authorUid: "u2",
  authorPhotoUrl: null,
  coverImageUrl: "https://img/cover.jpg",
  reasons: ["sexual", "spam", "sexual"],
  notes: ["Note one", "Note two", "Note three", "Note four"],
  reportCount: 3,
  newestAtMs: Date.now() - 2 * 24 * 60 * 60 * 1000,
  hidden: true,
  reviewed: false,
  ...extra,
});

const load = vi.fn<LoadQueue>();
const takeDown = vi.fn<TakeDown>();
const leaveUp = vi.fn<LeaveUp>();
const settle = vi.fn<SettleSubject>();

const open = (account: Session["account"] = member, adminRole?: "owner" | "moderator") => {
  const routes: RouteObject[] = [
    {
      path: "/mod",
      element: (
        <ModerationPage
          load={load}
          takeDown={takeDown}
          leaveUp={leaveUp}
          settle={settle}
          adminRole={adminRole}
        />
      ),
    },
  ];
  render(
    <SessionContext.Provider
      value={{
        account,
        signIn: async () => ({ kind: "cancelled" }),
        signOut: async () => undefined,
        refresh: () => undefined,
      }}
    >
      <RouterProvider router={createMemoryRouter(routes, { initialEntries: ["/mod"] })} />
    </SessionContext.Provider>,
  );
};

beforeEach(() => {
  load.mockReset();
  takeDown.mockReset();
  leaveUp.mockReset();
  settle.mockReset();
  resetModeratorForTests();
  localStorage.clear();
});

describe("reasonCounts and agoText", () => {
  it("counts reasons most first and says how long ago", () => {
    expect(reasonCounts(["spam", "sexual", "sexual"])).toEqual([
      { reason: "sexual", count: 2 },
      { reason: "spam", count: 1 },
    ]);
    const now = Date.UTC(2026, 8, 17, 12);
    expect(agoText(now - 1000, now)).toBe("today");
    expect(agoText(now - 30 * 60 * 60 * 1000, now)).toBe("yesterday");
    expect(agoText(now - 5 * 24 * 60 * 60 * 1000, now)).toBe("5 days ago");
  });
});

describe("ModerationPage", () => {
  it("shows the queue to the moderator: counts, reasons, notes, pills, and a way to the list", async () => {
    load.mockResolvedValue({
      reports: [queued("l1"), queued("l2", { hidden: false, reviewed: true, notes: [] })],
    });
    open();
    expect(await screen.findByText("2 lists · 6 reports")).toBeInTheDocument();
    const cards = within(screen.getByRole("list", { name: "Reports" })).getAllByRole("listitem");
    expect(cards).toHaveLength(2);
    const first = cards[0]!;
    expect(first).toHaveTextContent("List l1");
    expect(first).toHaveTextContent("3 reports");
    expect(first).toHaveTextContent("Hidden while it waits");
    expect(first).toHaveTextContent("2 · Sexual content");
    expect(first).toHaveTextContent("1 · Spam or advertising");
    expect(first).toHaveTextContent("Note three");
    expect(first).not.toHaveTextContent("Note four");
    await userEvent.click(within(first).getByRole("button", { name: "Show 1 more note" }));
    expect(first).toHaveTextContent("Note four");
    expect(first).toHaveTextContent("2 days ago");
    expect(within(first).getByRole("link", { name: "Open list" })).toHaveAttribute("href", "/l/l1");
    expect(cards[1]).toHaveTextContent("Kept once already, so reports no longer hide it");
  });

  it("puts a list with words on its cards back only once they are here to read", async () => {
    load.mockResolvedValue({ reports: [queued("l1", { noteCards: 1 })] });
    mocks.loadListAsWritten.mockResolvedValue(noted);
    mocks.loadListNotes
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce({ version: 1, notes: [{ at: 0, text: "Odd little film" }] });
    open();
    await userEvent.click(await screen.findByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Odd little film")).toBeVisible();
    expect(screen.getByRole("button", { name: "Put back" })).toBeEnabled();
  });

  it("lets the owner send a reported list's author a notification, never a moderator", async () => {
    load.mockResolvedValue({
      reports: [
        queued("l1"),
        queued("l2", { authorUid: null }),
        queued("l3", { authorUid: "tyl-editorial" }),
      ],
    });
    open(member, "owner");
    const cards = within(await screen.findByRole("list", { name: "Reports" })).getAllByRole(
      "listitem",
    );
    expect(within(cards[0]!).getByRole("link", { name: "Send a notification" })).toHaveAttribute(
      "href",
      "/admin/notifications?uid=u2",
    );
    // Nobody to send to: an author the queue does not name, and the house.
    expect(within(cards[1]!).queryByRole("link", { name: "Send a notification" })).toBeNull();
    expect(within(cards[2]!).queryByRole("link", { name: "Send a notification" })).toBeNull();
  });

  it("offers no notification to a moderator", async () => {
    load.mockResolvedValue({ reports: [queued("l1")] });
    open(member, "moderator");
    await screen.findByText("List l1");
    expect(screen.queryByRole("link", { name: "Send a notification" })).toBeNull();
  });

  it("puts a hidden list back, and the card goes with a word in the snackbar", async () => {
    load.mockResolvedValue({ reports: [queued("l1")] });
    leaveUp.mockResolvedValue(undefined);
    open();
    // Hidden while it waited: dismissing the reports is putting it back.
    await userEvent.click(await screen.findByRole("button", { name: "Put back" }));
    expect(leaveUp).toHaveBeenCalledWith("l1");
    expect(await screen.findByText("Nothing to review")).toBeInTheDocument();
    expect(
      screen.getByText("Put back in the feed. Reports no longer hide it."),
    ).toBeInTheDocument();
  });

  it("leaves a list that was never hidden up, in those words", async () => {
    load.mockResolvedValue({ reports: [queued("l1", { hidden: false })] });
    leaveUp.mockResolvedValue(undefined);
    open();
    await userEvent.click(await screen.findByRole("button", { name: "Leave it up" }));
    expect(leaveUp).toHaveBeenCalledWith("l1");
    expect(await screen.findByText("Left up. Reports no longer hide it.")).toBeInTheDocument();
  });

  it("takes a list down with a ban chosen inline, and asks once more for forever", async () => {
    load.mockResolvedValue({ reports: [queued("l1")] });
    takeDown.mockResolvedValue(undefined);
    open();
    await userEvent.click(await screen.findByRole("button", { name: "Take it down" }));
    const panel = screen.getByRole("group", { name: "Take it down. Ban the author?" });
    expect(within(panel).getByRole("button", { name: "No ban" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await userEvent.click(within(panel).getByRole("button", { name: "Forever" }));
    await userEvent.click(within(panel).getByRole("button", { name: "Take it down" }));
    const ask = screen.getByRole("dialog", { name: "Ban someone forever?" });
    expect(ask).toHaveTextContent("They will never publish again.");
    expect(within(ask).getByRole("button", { name: "Cancel" })).toHaveFocus();
    await userEvent.click(within(ask).getByRole("button", { name: "Ban forever" }));
    expect(takeDown).toHaveBeenCalledWith("l1", "forever");
    expect(await screen.findByText("Taken down. someone banned forever.")).toBeInTheDocument();
  });

  it("takes a list down with no ban straight from the panel", async () => {
    load.mockResolvedValue({ reports: [queued("l1")] });
    takeDown.mockResolvedValue(undefined);
    open();
    await userEvent.click(await screen.findByRole("button", { name: "Take it down" }));
    const panel = screen.getByRole("group", { name: "Take it down. Ban the author?" });
    await userEvent.click(within(panel).getByRole("button", { name: "A month" }));
    await userEvent.click(within(panel).getByRole("button", { name: "Take it down" }));
    expect(takeDown).toHaveBeenCalledWith("l1", "month");
    expect(await screen.findByText("Taken down. someone banned for a month.")).toBeInTheDocument();
  });

  it("calls the author of an anonymous list Anonymous, and the owner's queue says whose", async () => {
    load.mockResolvedValue({
      reports: [
        queued("l1", { authorName: "", authorUid: null }),
        queued("l2", { anonymous: true, authorName: "Mira" }),
      ],
    });
    takeDown.mockResolvedValue(undefined);
    open();
    expect(await screen.findByText("by Anonymous")).toBeInTheDocument();
    expect(screen.getByText("by Anonymous (Mira)")).toBeInTheDocument();
    const first = screen.getAllByRole("button", { name: "Take it down" })[0]!;
    await userEvent.click(first);
    const panel = screen.getByRole("group", { name: "Take it down. Ban the author?" });
    await userEvent.click(within(panel).getByRole("button", { name: "A month" }));
    await userEvent.click(within(panel).getByRole("button", { name: "Take it down" }));
    expect(takeDown).toHaveBeenCalledWith("l1", "month");
    expect(
      await screen.findByText("Taken down. Anonymous banned for a month."),
    ).toBeInTheDocument();
  });

  it("asks about banning Anonymous forever, not about nobody", async () => {
    load.mockResolvedValue({
      reports: [queued("l1", { anonymous: true, authorName: "", authorUid: null })],
    });
    open();
    await userEvent.click(await screen.findByRole("button", { name: "Take it down" }));
    const panel = screen.getByRole("group", { name: "Take it down. Ban the author?" });
    await userEvent.click(within(panel).getByRole("button", { name: "Forever" }));
    await userEvent.click(within(panel).getByRole("button", { name: "Take it down" }));
    expect(screen.getByRole("dialog", { name: "Ban Anonymous forever?" })).toBeInTheDocument();
  });

  it("takes the keyboard into the ban panel and back out of it", async () => {
    load.mockResolvedValue({ reports: [queued("l1")] });
    open();
    const takeIt = await screen.findByRole("button", { name: "Take it down" });
    takeIt.focus();
    await userEvent.keyboard("{Enter}");
    const panel = screen.getByRole("group", { name: "Take it down. Ban the author?" });
    expect(within(panel).getByRole("button", { name: "No ban" })).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("group", { name: "Take it down. Ban the author?" })).toBeNull();
    expect(screen.getByRole("button", { name: "Take it down" })).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    within(screen.getByRole("group", { name: "Take it down. Ban the author?" }))
      .getByRole("button", { name: "Cancel" })
      .focus();
    await userEvent.keyboard("{Enter}");
    expect(screen.getByRole("button", { name: "Take it down" })).toHaveFocus();
  });

  it("hands the focus of a decided card to the one that takes its place", async () => {
    load.mockResolvedValue({
      reports: [queued("l1", { hidden: false }), queued("l2", { hidden: false })],
    });
    leaveUp.mockResolvedValue(undefined);
    open();
    const [first] = await screen.findAllByRole("button", { name: "Leave it up" });
    first!.focus();
    await userEvent.keyboard("{Enter}");
    await screen.findByText("Left up. Reports no longer hide it.");
    expect(screen.getByRole("heading", { name: "List l2" })).toHaveFocus();
    screen.getByRole("button", { name: "Leave it up" }).focus();
    await userEvent.keyboard("{Enter}");
    await screen.findByText("Nothing to review");
    expect(screen.getByText("Nothing waiting")).toHaveFocus();
  });

  it("names a decision that could not be saved and keeps the card", async () => {
    load.mockResolvedValue({ reports: [queued("l1")] });
    leaveUp.mockRejectedValue(new ApiFailure({ kind: "unavailable" }));
    open();
    await userEvent.click(await screen.findByRole("button", { name: "Put back" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("nothing changed");
    expect(screen.getByText("List l1")).toBeInTheDocument();
    leaveUp.mockResolvedValue(undefined);
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(leaveUp).toHaveBeenCalledTimes(2);
    expect(
      await screen.findByText("Put back in the feed. Reports no longer hide it."),
    ).toBeInTheDocument();
  });

  it("sends the same take-down, ban and all, on Try again", async () => {
    load.mockResolvedValue({ reports: [queued("l1")] });
    takeDown.mockRejectedValueOnce(new ApiFailure({ kind: "unavailable" }));
    takeDown.mockResolvedValue(undefined);
    open();
    await userEvent.click(await screen.findByRole("button", { name: "Take it down" }));
    const panel = screen.getByRole("group", { name: "Take it down. Ban the author?" });
    await userEvent.click(within(panel).getByRole("button", { name: "A month" }));
    await userEvent.click(within(panel).getByRole("button", { name: "Take it down" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("nothing changed");
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(takeDown).toHaveBeenNthCalledWith(2, "l1", "month");
    expect(await screen.findByText("Taken down. someone banned for a month.")).toBeInTheDocument();
  });

  // Staff do not judge staff: only the owner acts on a list by the owner or a moderator.
  it("says a list by staff is the owner's to judge, and offers no Try again", async () => {
    load.mockResolvedValue({ reports: [queued("l1")] });
    leaveUp.mockRejectedValue(new ApiFailure({ kind: "targetIsModerator" }));
    open();
    await userEvent.click(await screen.findByRole("button", { name: "Put back" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "This list is by staff: only the owner can act on it.",
    );
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    expect(screen.getByText("List l1")).toBeInTheDocument();
  });

  it("blurs covers on request and reveals one on click, remembering the choice", async () => {
    load.mockResolvedValue({ reports: [queued("l1")] });
    open();
    await screen.findByText("List l1");
    expect(screen.getByRole("button", { name: "Cover" })).toBeDisabled();
    await userEvent.click(screen.getByRole("switch", { name: "Blur covers" }));
    expect(localStorage.getItem("tyl:blur")).toBe("1");
    const cover = screen.getByRole("button", { name: "Show this cover" });
    expect(cover).toHaveClass("queue__cover--blurred");
    await userEvent.click(cover);
    expect(screen.getByRole("button", { name: "Cover" })).not.toHaveClass("queue__cover--blurred");
  });

  it("is not available to anyone the backend refuses, nor to a guest", async () => {
    load.mockRejectedValue(new ApiFailure({ kind: "notYours" }));
    open();
    expect(await screen.findByText("This page isn’t available.")).toBeInTheDocument();
    open({ kind: "guest", uid: "g1" });
    expect(screen.getAllByText("This page isn’t available.")).toHaveLength(2);
  });

  it("says when there is nothing to review, and names a failure to load", async () => {
    load.mockResolvedValueOnce({ reports: [] });
    open();
    expect(await screen.findByText("Nothing to review")).toBeInTheDocument();
    expect(screen.getByText("Complaints about community lists arrive here.")).toBeInTheDocument();

    load.mockRejectedValueOnce(new ApiFailure({ kind: "offline" }));
    open({ ...member, uid: "mod2" });
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load the reports");
  });
});

const subject = (
  kind: QueuedSubject["kind"],
  uid: string,
  extra: Partial<QueuedSubject> = {},
): QueuedSubject => ({
  kind,
  target:
    kind === "ranking"
      ? { kind, listId: "abc", uid }
      : kind === "author"
        ? { kind, uid }
        : { kind, uid },
  listId: kind === "ranking" ? "abc" : null,
  uid,
  name: "olena",
  photoUrl: null,
  reasons: ["hate", "hate"],
  notes: ["Slurs"],
  reportCount: 2,
  newestAtMs: Date.now(),
  gone: false,
  ...extra,
});

// Audit WB33: reports about a ranking, a person or a face, decided each on its own.
describe("ModerationPage: rankings, people and photos", () => {
  const rowOf = (name: string) =>
    within(screen.getByRole("list", { name: "Rankings, people and photos" }))
      .getAllByRole("listitem")
      .find((row) => within(row).queryByRole("heading", { name }) !== null)!;

  it("shows each apart from the lists: what it is, whose, why, how often, and a ranking gone since", async () => {
    load.mockResolvedValue({
      reports: [queued("l1")],
      subjects: [
        subject("ranking", "u5", { gone: true }),
        subject("author", "u6", { name: "maks" }),
        subject("avatar", "u7", { name: "", photoUrl: "https://img/face.jpg" }),
      ],
    });
    open();
    expect(await screen.findByText("1 list · 9 reports")).toBeInTheDocument();
    expect(
      within(screen.getByRole("list", { name: "Reports" })).getAllByRole("listitem"),
    ).toHaveLength(1);
    const ranking = rowOf("olena’s ranking");
    expect(ranking).toHaveTextContent("Ranking");
    expect(ranking).toHaveTextContent("2 reports");
    expect(ranking).toHaveTextContent("2 · Hate or harassment");
    expect(ranking).toHaveTextContent("Slurs");
    expect(ranking).toHaveTextContent("Withdrawn since");
    expect(within(ranking).getByRole("link", { name: "Open list" })).toHaveAttribute(
      "href",
      "/l/abc",
    );
    const person = rowOf("maks");
    expect(person).toHaveTextContent("Person");
    expect(within(person).getByRole("button", { name: "Ban" })).toBeInTheDocument();
    expect(within(person).getByRole("link", { name: "Open profile" })).toHaveAttribute(
      "href",
      "/u/u6",
    );
    const photo = rowOf("Someone");
    expect(photo).toHaveTextContent("Photo");
    expect(within(photo).getByRole("button", { name: "Remove the photo" })).toBeInTheDocument();
  });

  it("shows only lists for a server that sends no subjects", async () => {
    load.mockResolvedValue({ reports: [queued("l1")] });
    open();
    expect(await screen.findByText("1 list · 3 reports")).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Rankings, people and photos" })).toBeNull();
  });

  it("dismisses a ranking with its target as given, and the row goes", async () => {
    const ranking = subject("ranking", "u5");
    load.mockResolvedValue({ reports: [], subjects: [ranking, subject("author", "u6")] });
    settle.mockResolvedValue(undefined);
    open();
    await screen.findByRole("list", { name: "Rankings, people and photos" });
    await userEvent.click(
      within(rowOf("olena’s ranking")).getByRole("button", { name: "Dismiss" }),
    );
    expect(settle).toHaveBeenCalledExactlyOnceWith(ranking.target, "dismiss", null);
    expect(await screen.findByText("Dismissed. Its reports are cleared.")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "olena’s ranking" })).toBeNull();
    expect(screen.getByRole("heading", { name: "olena" })).toBeInTheDocument();
  });

  it("removes a photo with a ban chosen inline, or with none", async () => {
    load.mockResolvedValue({
      reports: [],
      subjects: [subject("avatar", "u7"), subject("ranking", "u5")],
    });
    settle.mockResolvedValue(undefined);
    open();
    await screen.findByRole("list", { name: "Rankings, people and photos" });
    await userEvent.click(within(rowOf("olena")).getByRole("button", { name: "Remove the photo" }));
    const panel = screen.getByRole("group", { name: "Take it down. Ban the author?" });
    expect(within(panel).getByRole("button", { name: "No ban" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await userEvent.click(within(panel).getByRole("button", { name: "A month" }));
    await userEvent.click(within(panel).getByRole("button", { name: "Remove the photo" }));
    expect(settle).toHaveBeenCalledExactlyOnceWith(
      { kind: "avatar", uid: "u7" },
      "takedown",
      "month",
    );
    expect(await screen.findByText("Taken down. olena banned for a month.")).toBeInTheDocument();

    await userEvent.click(
      within(rowOf("olena’s ranking")).getByRole("button", { name: "Withdraw the ranking" }),
    );
    const again = screen.getByRole("group", { name: "Take it down. Ban the author?" });
    await userEvent.click(within(again).getByRole("button", { name: "Withdraw the ranking" }));
    expect(settle).toHaveBeenLastCalledWith(
      { kind: "ranking", listId: "abc", uid: "u5" },
      "takedown",
      null,
    );
    expect(await screen.findByText("Ranking withdrawn.")).toBeInTheDocument();
  });

  it("takes a person down only by a ban, a week unless chosen, and forever asked once more", async () => {
    load.mockResolvedValue({ reports: [], subjects: [subject("author", "u6")] });
    settle.mockResolvedValue(undefined);
    open();
    await userEvent.click(await screen.findByRole("button", { name: "Ban" }));
    const panel = screen.getByRole("group", { name: "Ban olena for how long?" });
    expect(within(panel).queryByRole("button", { name: "No ban" })).toBeNull();
    expect(within(panel).getByRole("button", { name: "A week" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await userEvent.click(within(panel).getByRole("button", { name: "Forever" }));
    await userEvent.click(within(panel).getByRole("button", { name: "Ban" }));
    const confirm = screen.getByRole("dialog", { name: "Ban olena forever?" });
    expect(settle).not.toHaveBeenCalled();
    await userEvent.click(within(confirm).getByRole("button", { name: "Ban forever" }));
    expect(settle).toHaveBeenCalledExactlyOnceWith(
      { kind: "author", uid: "u6" },
      "takedown",
      "forever",
    );
    expect(await screen.findByText("olena banned forever.")).toBeInTheDocument();
    expect(screen.getByText("Nothing to review")).toBeInTheDocument();
  });

  it("keeps a row whose decision did not go, sends the same again, and says staff are the owner's", async () => {
    load.mockResolvedValue({
      reports: [],
      subjects: [subject("author", "u6"), subject("ranking", "u5", { name: "maks" })],
    });
    settle.mockRejectedValueOnce(new ApiFailure({ kind: "unavailable" }));
    open();
    await userEvent.click(await screen.findByRole("button", { name: "Ban" }));
    const panel = screen.getByRole("group", { name: "Ban olena for how long?" });
    await userEvent.click(within(panel).getByRole("button", { name: "A month" }));
    await userEvent.click(within(panel).getByRole("button", { name: "Ban" }));
    const person = rowOf("olena");
    expect(await within(person).findByRole("alert")).toHaveTextContent("nothing changed");
    settle.mockResolvedValueOnce(undefined);
    await userEvent.click(within(person).getByRole("button", { name: "Try again" }));
    expect(settle).toHaveBeenNthCalledWith(2, { kind: "author", uid: "u6" }, "takedown", "month");
    expect(await screen.findByText("olena banned for a month.")).toBeInTheDocument();

    settle.mockRejectedValueOnce(new ApiFailure({ kind: "targetIsModerator" }));
    const ranking = rowOf("maks’s ranking");
    await userEvent.click(within(ranking).getByRole("button", { name: "Dismiss" }));
    expect(await within(ranking).findByRole("alert")).toHaveTextContent(
      "This is staff: only the owner can act on it.",
    );
    expect(within(ranking).queryByRole("button", { name: "Try again" })).toBeNull();
    expect(screen.getByRole("heading", { name: "maks’s ranking" })).toBeInTheDocument();
  });
});

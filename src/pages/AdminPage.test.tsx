import { act, render, screen, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiFailure } from "../api/errors";
import { SessionContext, type Session } from "../app/session";
import { noteAdminDecision, resetAdminCountsForTests } from "../features/admin/useAdminCounts";
import { resetModeratorForTests } from "../features/moderation/useModerator";
import { AdminPage } from "./AdminPage";

const mocks = vi.hoisted(() => ({
  loadAdminSections: vi.fn(),
  loadReports: vi.fn(),
  loadAdminCounts: vi.fn(),
  loadFeedTop: vi.fn(),
}));

vi.mock("../lib/api", async () => ({
  ...(await import("../test/apiMock")).apiStubs(),
  loadAdminSections: mocks.loadAdminSections,
  loadReports: mocks.loadReports,
  loadAdminCounts: mocks.loadAdminCounts,
  loadFeedTop: mocks.loadFeedTop,
}));

const member: Session["account"] = {
  kind: "signedIn",
  uid: "u1",
  displayName: "D",
  photoUrl: null,
};

function open(path = "/admin", account: Session["account"] = member) {
  const router = createMemoryRouter(
    [
      { path: "/admin", element: <AdminPage /> },
      { path: "/admin/:pane", element: <AdminPage /> },
    ],
    { initialEntries: [path] },
  );
  render(
    <SessionContext.Provider
      value={{
        account,
        signIn: async () => ({ kind: "cancelled" }),
        signOut: async () => undefined,
        refresh: () => undefined,
      }}
    >
      <RouterProvider router={router} />
    </SessionContext.Provider>,
  );
  return router;
}

const panes = () =>
  within(screen.getByRole("navigation", { name: "Admin" }))
    .getAllByRole("link")
    .map((link) => link.getAttribute("href"));

beforeEach(() => {
  resetModeratorForTests();
  resetAdminCountsForTests();
  mocks.loadAdminCounts.mockReset();
  mocks.loadAdminCounts.mockReturnValue(new Promise(() => undefined));
  mocks.loadAdminSections.mockReset();
  mocks.loadReports.mockReset();
  mocks.loadReports.mockResolvedValue({ reports: [] });
  mocks.loadFeedTop.mockReset();
  // A wide window: the list of panes beside the pane.
  window.innerWidth = 1280;
});

describe("AdminPage", () => {
  // Each queue says how much waits in it (Designer, 11.12.2026), from the avatar badge's own count.
  it("shows each queue pane its own count at the end of its row, and none at 0", async () => {
    mocks.loadAdminSections.mockResolvedValue({ sections: [], role: "moderator", version: 1 });
    mocks.loadAdminCounts.mockResolvedValue({
      reports: 1,
      proposals: 2,
      awaitingApproval: 3,
      updatesAwaiting: 0,
      subjectReports: 4,
    });
    open();
    const approvals = await screen.findByRole("link", { name: "Awaiting approval, 3 waiting" });
    expect(approvals.querySelector(".admin__pane-count")).toHaveTextContent(/^3$/);
    expect(approvals.querySelector(".admin__pane-count")).toHaveAttribute("aria-hidden", "true");
    // Reports about lists and about rankings, people and faces share one pane.
    expect(screen.getByRole("link", { name: "Reports, 5 waiting" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Proposals, 2 waiting" })).toBeInTheDocument();
    const updates = screen.getByRole("link", { name: "Updates to check" });
    expect(updates.querySelector(".admin__pane-count")).toBeNull();
    const sections = screen.getByRole("link", { name: "Sections" });
    expect(sections.querySelector(".admin__pane-count")).toBeNull();
    expect(mocks.loadAdminCounts).toHaveBeenCalledTimes(1);

    // A decision has the count asked again, and the pane's number follows.
    mocks.loadAdminCounts.mockResolvedValue({ reports: 1, proposals: 2, awaitingApproval: 2 });
    act(() => noteAdminDecision());
    expect(
      await screen.findByRole("link", { name: "Awaiting approval, 2 waiting" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Reports, 1 waiting" })).toBeInTheDocument();
  });

  it("shows no counts to somebody the backend does not take for staff", async () => {
    mocks.loadAdminSections.mockResolvedValue({ sections: [], role: null, version: 1 });
    mocks.loadReports.mockRejectedValue(new ApiFailure({ kind: "notYours" }));
    mocks.loadAdminCounts.mockResolvedValue({ reports: 9, proposals: 9 });
    open();
    expect(await screen.findByText("This page isn’t available.")).toBeInTheDocument();
    expect(mocks.loadAdminCounts).not.toHaveBeenCalled();
  });

  it("opens all twelve panes to the owner, with the lists awaiting approval first", async () => {
    mocks.loadAdminSections.mockResolvedValue({ sections: [], role: "owner", version: 1 });
    open();
    expect(await screen.findByRole("heading", { name: "Admin" })).toBeInTheDocument();
    expect(panes()).toEqual([
      "/admin/approvals",
      "/admin/updates",
      "/admin/reports",
      "/admin/community",
      "/admin/proposals",
      "/admin/sections",
      "/admin/topics",
      "/admin/lists",
      "/admin/house",
      "/admin/statistics",
      "/admin/moderators",
      "/admin/notifications",
    ]);
    expect(screen.getByRole("link", { name: "Awaiting approval" })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  it("has one h1, Admin, with every pane's title under it, wide or narrow", async () => {
    mocks.loadAdminSections.mockResolvedValue({ sections: [], role: "owner", version: 1 });
    open("/admin/reports");
    expect(await screen.findByRole("heading", { level: 2, name: "Reports" })).toBeInTheDocument();
    expect(screen.getAllByRole("heading", { level: 1 }).map((h) => h.textContent)).toEqual([
      "Admin",
    ]);
  });

  it("names the page with an h1 on a narrow screen too, where a pane opens alone", async () => {
    window.innerWidth = 400;
    mocks.loadAdminSections.mockResolvedValue({ sections: [], role: "owner", version: 1 });
    open("/admin/house");
    expect(
      await screen.findByRole("heading", { level: 2, name: "House lists" }),
    ).toBeInTheDocument();
    expect(screen.getAllByRole("heading", { level: 1 }).map((h) => h.textContent)).toEqual([
      "Admin",
    ]);
    expect(screen.queryByRole("navigation", { name: "Admin" })).toBeNull();
  });

  it("opens House lists to the owner", async () => {
    mocks.loadAdminSections.mockResolvedValue({ sections: [], role: "owner", version: 1 });
    open("/admin/house");
    expect(await screen.findByRole("heading", { name: "House lists" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "House lists" })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  it("opens House lists to a moderator too", async () => {
    mocks.loadAdminSections.mockResolvedValue({ sections: [], role: "moderator", version: 1 });
    open("/admin/house");
    expect(await screen.findByRole("heading", { name: "House lists" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "House lists" })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  it("does not open House lists to a signed-in person the backend gives no role", async () => {
    mocks.loadAdminSections.mockResolvedValue({ sections: [], role: null, version: 1 });
    mocks.loadReports.mockRejectedValue(new ApiFailure({ kind: "notYours" }));
    open("/admin/house");
    expect(await screen.findByText("This page isn’t available.")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "House lists" })).toBeNull();
    expect(screen.queryByRole("link", { name: "House lists" })).toBeNull();
  });

  it("leaves a moderator without the owner's panes, even at their address", async () => {
    mocks.loadAdminSections.mockResolvedValue({ sections: [], role: "moderator", version: 1 });
    open("/admin/moderators");
    await screen.findByRole("heading", { name: "Admin" });
    expect(panes()).toEqual([
      "/admin/approvals",
      "/admin/updates",
      "/admin/reports",
      "/admin/community",
      "/admin/proposals",
      "/admin/sections",
      "/admin/topics",
      "/admin/lists",
      "/admin/house",
    ]);
    expect(screen.getByRole("link", { name: "Awaiting approval" })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  it("opens Community in place of Feed top, and an old Feed top link there (BRIEF v2)", async () => {
    mocks.loadAdminSections.mockResolvedValue({ sections: [], role: "owner", version: 1 });
    mocks.loadFeedTop.mockResolvedValue({ max: 3, lists: [], updatedAtMs: null });
    const router = open("/admin/feed-top");
    expect(await screen.findByRole("heading", { level: 2, name: "Community" })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/admin/community");
    expect(screen.getByRole("link", { name: "Community" })).toHaveAttribute("aria-current", "page");
    expect(screen.queryByRole("link", { name: "Feed top" })).toBeNull();
    expect(screen.getByRole("tab", { name: "Top of feed" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(screen.getByRole("tab", { name: "Pictures" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "List stats" })).toBeInTheDocument();
  });

  it("opens Community to a moderator, without asking for Featured", async () => {
    mocks.loadAdminSections.mockResolvedValue({ sections: [], role: "moderator", version: 1 });
    open("/admin/community");
    expect(await screen.findByRole("heading", { level: 2, name: "Community" })).toBeInTheDocument();
    expect(await screen.findByText("Only the owner chooses Featured.")).toBeInTheDocument();
    expect(mocks.loadFeedTop).not.toHaveBeenCalled();
  });

  it("opens Statistics to the owner, and an old Searches link there", async () => {
    mocks.loadAdminSections.mockResolvedValue({ sections: [], role: "owner", version: 1 });
    open("/admin/searches");
    expect(
      await screen.findByRole("heading", { level: 2, name: "Statistics" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Statistics" })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  it("keeps Statistics from a moderator, even at its address", async () => {
    mocks.loadAdminSections.mockResolvedValue({ sections: [], role: "moderator", version: 1 });
    open("/admin/statistics");
    await screen.findByRole("heading", { name: "Admin" });
    expect(screen.queryByRole("heading", { name: "Statistics" })).toBeNull();
    expect(screen.getByRole("link", { name: "Awaiting approval" })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  it("opens Lists to a moderator", async () => {
    mocks.loadAdminSections.mockResolvedValue({ sections: [], role: "moderator", version: 1 });
    open("/admin/lists");
    expect(await screen.findByRole("heading", { name: "Lists" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Lists" })).toHaveAttribute("aria-current", "page");
  });

  it("is not available to anybody else: a guest, or an account the backend names nobody", async () => {
    open("/admin", { kind: "guest", uid: null });
    expect(screen.getByText("This page isn’t available.")).toBeInTheDocument();
  });

  it("says the same to a signed-in person the backend gives no role", async () => {
    mocks.loadAdminSections.mockResolvedValue({ sections: [], role: null, version: 1 });
    mocks.loadReports.mockRejectedValue(new ApiFailure({ kind: "notYours" }));
    open();
    expect(await screen.findByText("This page isn’t available.")).toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "Admin" })).toBeNull();
  });

  it("shows nothing to a moderator until the sections answer names the role", async () => {
    let answer: (value: unknown) => void = () => undefined;
    mocks.loadAdminSections.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    open("/admin/moderators");
    await vi.waitFor(() => expect(mocks.loadReports).toHaveBeenCalled());
    await act(async () => undefined);
    expect(screen.queryByRole("navigation", { name: "Admin" })).toBeNull();
    act(() => answer({ sections: [], role: "moderator", version: 1 }));
    await screen.findByRole("heading", { name: "Admin" });
    expect(panes()).not.toContain("/admin/moderators");
  });

  it("shows only a moderator's panes when the sections answer fails", async () => {
    mocks.loadAdminSections.mockRejectedValue(new ApiFailure({ kind: "unavailable" }));
    open();
    await screen.findByRole("heading", { name: "Admin" });
    expect(panes()).toEqual([
      "/admin/approvals",
      "/admin/updates",
      "/admin/reports",
      "/admin/community",
      "/admin/proposals",
      "/admin/sections",
      "/admin/topics",
      "/admin/lists",
      "/admin/house",
    ]);
  });

  it("keeps its h1 on a phone with a pane open", async () => {
    mocks.loadAdminSections.mockResolvedValue({ sections: [], role: "owner", version: 1 });
    window.innerWidth = 400;
    open("/admin/moderators");
    await screen.findByRole("heading", { name: "Moderators" });
    expect(screen.getAllByRole("heading", { level: 1 }).map((one) => one.textContent)).toEqual([
      "Admin",
    ]);
  });

  it("names Reports below the page's h1 on a computer", async () => {
    mocks.loadAdminSections.mockResolvedValue({ sections: [], role: "owner", version: 1 });
    open("/admin/reports");
    await screen.findByRole("heading", { name: "Reports" });
    expect(screen.getAllByRole("heading", { level: 1 }).map((one) => one.textContent)).toEqual([
      "Admin",
    ]);
    expect(screen.getByRole("heading", { name: "Reports" }).tagName).toBe("H2");
  });

  it("takes the one who may read the reports for the owner while the backend names no roles yet", async () => {
    mocks.loadAdminSections.mockResolvedValue({ sections: [] });
    open("/admin/moderators");
    expect(await screen.findByRole("heading", { name: "Moderators" })).toBeInTheDocument();
  });
});

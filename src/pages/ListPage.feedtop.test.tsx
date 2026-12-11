import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AdminSections, FeedTop } from "../api/admin";
import { ApiFailure } from "../api/errors";
import type { PublishedList } from "../api/types";
import { routes } from "../app/routes";
import { SessionContext, type Session } from "../app/session";
import { resetModeratorForTests } from "../features/moderation/useModerator";

const mocks = vi.hoisted(() => ({
  loadList: vi.fn<(id: string) => Promise<PublishedList>>(),
  loadReports: vi.fn<() => Promise<{ reports: never[] }>>(),
  loadAdminSections: vi.fn<() => Promise<AdminSections>>(),
  loadFeedTop: vi.fn<() => Promise<FeedTop>>(),
  saveFeedTop: vi.fn<(lists: unknown) => Promise<FeedTop>>(),
}));

vi.mock("../lib/api", async () => ({
  ...(await import("../test/apiMock")).apiStubs(),
  loadList: mocks.loadList,
  loadReports: mocks.loadReports,
  loadAdminSections: mocks.loadAdminSections,
  loadFeedTop: mocks.loadFeedTop,
  saveFeedTop: mocks.saveFeedTop,
  followState: vi.fn(async () => ({ following: false, followers: 0 })),
}));

const list: PublishedList = {
  id: "abc",
  title: "Every A24 film, ranked",
  authorUid: "u1",
  authorName: "danylo",
  authorPhotoUrl: null,
  category: "film_tv",
  itemCount: 1,
  coverImageUrl: null,
  previewImages: [],
  tierColors: [],
  updatedAt: 0,
  takeCount: 0,
  tiers: [{ label: "S", caption: "", colorLight: "#b03a32", colorDark: "#f1948c" }],
  items: [{ title: "Ex Machina", imageUrl: null, tierIndex: 0 }],
};

const person = (uid: string): Session["account"] => ({
  kind: "signedIn",
  uid,
  displayName: "Reader",
  photoUrl: null,
});

function openAs(account: Session["account"]) {
  const router = createMemoryRouter(routes, { initialEntries: ["/l/abc"] });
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

const openMenu = async () => {
  await userEvent.click(await screen.findByLabelText("More about this list"));
};

const asStaff = (role: "owner" | "moderator") => {
  mocks.loadReports.mockResolvedValue({ reports: [] });
  mocks.loadAdminSections.mockResolvedValue({ sections: [], role, version: 1 });
};

beforeEach(() => {
  resetModeratorForTests();
  localStorage.clear();
  for (const mock of Object.values(mocks)) mock.mockReset();
  mocks.loadList.mockResolvedValue(list);
  mocks.loadReports.mockRejectedValue(new ApiFailure({ kind: "notYours" }));
  mocks.loadFeedTop.mockResolvedValue({ max: 3, lists: [], updatedAtMs: null });
  mocks.saveFeedTop.mockResolvedValue({ max: 3, lists: [], updatedAtMs: 1 });
});

describe("Pin to feed top in a list's ⋮ (Designer, 11.12.2026)", () => {
  it("is the owner's, pins the list for a week and leads into the Feed top pane", async () => {
    asStaff("owner");
    const router = openAs(person("u9"));
    await openMenu();
    await userEvent.click(await screen.findByRole("button", { name: "Pin to feed top" }));
    await waitFor(() =>
      expect(mocks.saveFeedTop).toHaveBeenCalledWith([
        { id: "abc", untilMs: expect.any(Number) as number },
      ]),
    );
    expect(await screen.findByText(/^Pinned to the feed top until /)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Open feed top" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/admin/feed-top"));
  });

  it("is in the owner's own list's menu too", async () => {
    asStaff("owner");
    openAs(person("u1"));
    await openMenu();
    expect(await screen.findByRole("button", { name: "Pin to feed top" })).toBeInTheDocument();
  });

  it("says the limit when the top holds three", async () => {
    asStaff("owner");
    mocks.loadFeedTop.mockResolvedValue({
      max: 3,
      lists: ["a", "b", "c"].map((id) => ({
        id,
        untilMs: null,
        active: true,
        shown: true,
        list: null,
      })),
      updatedAtMs: 1,
    });
    openAs(person("u9"));
    await openMenu();
    await userEvent.click(await screen.findByRole("button", { name: "Pin to feed top" }));
    expect(await screen.findByText("Three at most. Unpin one first.")).toBeInTheDocument();
    expect(mocks.saveFeedTop).not.toHaveBeenCalled();
  });

  it("is not there for a moderator, nor for anybody else", async () => {
    asStaff("moderator");
    openAs(person("u9"));
    await openMenu();
    await waitFor(() => expect(mocks.loadAdminSections).toHaveBeenCalled());
    expect(screen.queryByRole("button", { name: "Pin to feed top" })).toBeNull();
  });

  it("asks nothing more of a reader who is not staff", async () => {
    openAs(person("u9"));
    await openMenu();
    await waitFor(() => expect(mocks.loadReports).toHaveBeenCalled());
    expect(screen.queryByRole("button", { name: "Pin to feed top" })).toBeNull();
    expect(mocks.loadAdminSections).not.toHaveBeenCalled();
  });

  it("is not offered for a list waiting for approval", async () => {
    asStaff("owner");
    mocks.loadList.mockResolvedValue({ ...list, awaitingApproval: true });
    openAs(person("u9"));
    await openMenu();
    await waitFor(() => expect(mocks.loadReports).toHaveBeenCalled());
    expect(screen.queryByRole("button", { name: "Pin to feed top" })).toBeNull();
  });
});

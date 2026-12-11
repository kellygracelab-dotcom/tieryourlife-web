import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiFailure } from "../../api/errors";
import { SessionContext, type Session } from "../../app/session";
import { resetModeratorForTests } from "../moderation/useModerator";
import { SendNotificationItem } from "./SendNotificationItem";

const mocks = vi.hoisted(() => ({ loadReports: vi.fn(), loadAdminSections: vi.fn() }));

vi.mock("../../lib/api", async () => ({
  ...(await import("../../test/apiMock")).apiStubs(),
  loadReports: mocks.loadReports,
  loadAdminSections: mocks.loadAdminSections,
}));

const member: Session["account"] = {
  kind: "signedIn",
  uid: "me",
  displayName: "D",
  photoUrl: null,
};

function open() {
  render(
    <SessionContext.Provider
      value={{
        account: member,
        signIn: async () => ({ kind: "cancelled" }),
        signOut: async () => undefined,
        refresh: () => undefined,
      }}
    >
      <MemoryRouter>
        <ul>
          <SendNotificationItem uid="ann" />
        </ul>
      </MemoryRouter>
    </SessionContext.Provider>,
  );
}

beforeEach(() => {
  resetModeratorForTests();
  mocks.loadReports.mockReset();
  mocks.loadAdminSections.mockReset();
});

describe("SendNotificationItem", () => {
  it("offers the owner a notification to this person, with them chosen in the pane", async () => {
    mocks.loadReports.mockResolvedValue({ reports: [] });
    mocks.loadAdminSections.mockResolvedValue({ sections: [], role: "owner" });
    open();
    expect(await screen.findByRole("link", { name: "Send a notification" })).toHaveAttribute(
      "href",
      "/admin/notifications?uid=ann",
    );
  });

  it("offers a moderator nothing", async () => {
    mocks.loadReports.mockResolvedValue({ reports: [] });
    mocks.loadAdminSections.mockResolvedValue({ sections: [], role: "moderator" });
    open();
    await waitFor(() => expect(mocks.loadAdminSections).toHaveBeenCalled());
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("asks nothing more about a reader who is not staff", async () => {
    mocks.loadReports.mockRejectedValue(new ApiFailure({ kind: "notYours" }));
    open();
    await waitFor(() => expect(mocks.loadReports).toHaveBeenCalled());
    expect(mocks.loadAdminSections).not.toHaveBeenCalled();
    expect(screen.queryByRole("link")).toBeNull();
  });
});

import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SearchMade } from "../../api/push";
import { SessionContext, type Session } from "../../app/session";
import { forgetMadeBannerForTests, MadeBanner, type MadeBannerDeps } from "./MadeBanner";

vi.mock("../../lib/api", async () => (await import("../../test/apiMock")).apiStubs());

const member: Session["account"] = {
  kind: "signedIn",
  uid: "me",
  displayName: "D",
  photoUrl: null,
};

const MADE: SearchMade = {
  id: "a".repeat(64),
  q: "gta cars",
  listId: "L1",
  listTitle: "GTA cars",
  notifiedAtMs: 1,
};

function depsWith(ready: SearchMade[]): MadeBannerDeps {
  return {
    load: vi.fn(async () => ({ waiting: [], ready })),
    seen: vi.fn(async () => undefined),
  };
}

function open(deps: MadeBannerDeps, account: Session["account"] = member) {
  return render(
    <SessionContext.Provider
      value={{
        account,
        signIn: async () => ({ kind: "cancelled" }),
        signOut: async () => undefined,
        refresh: () => undefined,
      }}
    >
      <MemoryRouter>
        <MadeBanner deps={deps} />
      </MemoryRouter>
    </SessionContext.Provider>,
  );
}

beforeEach(() => forgetMadeBannerForTests());

describe("MadeBanner", () => {
  it("says once that a search waited for was made, and the backend forgets it at once", async () => {
    const deps = depsWith([MADE, { ...MADE, id: "b".repeat(64), listTitle: "Other" }]);
    const first = open(deps);
    expect(await screen.findByText("GTA cars")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("We made GTA cars, which you looked for");
    expect(screen.getByRole("link", { name: "Open" })).toHaveAttribute("href", "/l/L1");
    expect(screen.queryByText("Other")).toBeNull();
    await waitFor(() => expect(deps.seen).toHaveBeenCalledWith(MADE.id));

    // Back on the home page this visit, it is still there until closed, and nothing is asked again.
    first.unmount();
    open(deps);
    expect(screen.getByText("GTA cars")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("status")).toBeNull();
    expect(deps.load).toHaveBeenCalledTimes(1);
    expect(deps.seen).toHaveBeenCalledTimes(1);
  });

  it("goes when Open is pressed", async () => {
    open(depsWith([MADE]));
    await userEvent.click(await screen.findByRole("link", { name: "Open" }));
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("shows nothing when nothing was made", async () => {
    const deps = depsWith([]);
    open(deps);
    await waitFor(() => expect(deps.load).toHaveBeenCalled());
    expect(screen.queryByRole("status")).toBeNull();
    expect(deps.seen).not.toHaveBeenCalled();
  });

  it("never asks for a guest", () => {
    const deps = depsWith([MADE]);
    open(deps, { kind: "guest", uid: null });
    expect(deps.load).not.toHaveBeenCalled();
  });
});

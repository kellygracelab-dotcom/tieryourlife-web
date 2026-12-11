import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ApiFailure } from "../../api/errors";
import { SessionContext, type Session } from "../../app/session";
import type { SignInOutcome } from "../../lib/signIn";
import { foldedSearch, NotifyMe, type NotifyMeDeps } from "./NotifyMe";

vi.mock("../../lib/api", async () => (await import("../../test/apiMock")).apiStubs());

const member: Session["account"] = {
  kind: "signedIn",
  uid: "me",
  displayName: "D",
  photoUrl: null,
};
const guest: Session["account"] = { kind: "guest", uid: null };

function depsWith(overrides: Partial<NotifyMeDeps> = {}): NotifyMeDeps {
  return {
    load: vi.fn(async () => ({ waiting: [], ready: [] })),
    wait: vi.fn(async () => ({ q: "gta cars", expiresAtMs: 1 })),
    cancel: vi.fn(async () => undefined),
    ...overrides,
  };
}

function open(
  deps: NotifyMeDeps,
  account: Session["account"] = member,
  signIn: () => Promise<SignInOutcome> = async () => ({ kind: "cancelled" }),
) {
  render(
    <SessionContext.Provider
      value={{ account, signIn, signOut: async () => undefined, refresh: () => undefined }}
    >
      <NotifyMe q="GTA  cars!" deps={deps} />
    </SessionContext.Provider>,
  );
}

describe("NotifyMe", () => {
  it("folds a search near enough to the backend's to know it again", () => {
    expect(foldedSearch("  GTA  Cars! ")).toBe("gta cars");
    expect(foldedSearch("Аниме: топ")).toBe("аниме топ");
  });

  it("asks to be told when it is made, then offers Cancel", async () => {
    const deps = depsWith();
    open(deps);
    expect(
      screen.getByText("We read empty searches and make the lists people ask for."),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Notify me when it’s made" }));
    expect(deps.wait).toHaveBeenCalledWith("GTA  cars!");
    expect(await screen.findByText("We’ll let you know")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(deps.cancel).toHaveBeenCalledWith("GTA  cars!");
    expect(
      await screen.findByRole("button", { name: "Notify me when it’s made" }),
    ).toBeInTheDocument();
  });

  it("knows a search it waits for already", async () => {
    const deps = depsWith({
      load: vi.fn(async () => ({
        waiting: [{ q: "gta cars", createdAtMs: 1, expiresAtMs: 2 }],
        ready: [],
      })),
    });
    open(deps);
    expect(await screen.findByText("We’ll let you know")).toBeInTheDocument();
  });

  it("offers a guest the sign-in, and asks for it once signed in", async () => {
    const deps = depsWith();
    const signIn = vi.fn(async (): Promise<SignInOutcome> => ({
      kind: "signedIn",
      switched: false,
    }));
    open(deps, guest, signIn);
    expect(screen.queryByRole("button", { name: "Notify me when it’s made" })).toBeNull();
    // Nothing of a guest's is asked for.
    expect(deps.load).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Sign in to be notified" }));
    expect(signIn).toHaveBeenCalled();
    await waitFor(() => expect(deps.wait).toHaveBeenCalledWith("GTA  cars!"));
  });

  it("asks nothing when the guest's sign-in was cancelled", async () => {
    const deps = depsWith();
    open(deps, guest);
    await userEvent.click(screen.getByRole("button", { name: "Sign in to be notified" }));
    expect(deps.wait).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Sign in to be notified" })).toBeEnabled();
  });

  it("turns to the sign-in when the backend says SIGN_IN_FIRST", async () => {
    const deps = depsWith({
      wait: vi.fn(async () => {
        throw new ApiFailure({ kind: "notSignedIn" });
      }),
    });
    open(deps);
    await userEvent.click(screen.getByRole("button", { name: "Notify me when it’s made" }));
    expect(
      await screen.findByRole("button", { name: "Sign in to be notified" }),
    ).toBeInTheDocument();
  });

  it("says when there are too many waits already, or the search cannot be kept", async () => {
    const deps = depsWith({
      wait: vi
        .fn<NotifyMeDeps["wait"]>()
        .mockRejectedValueOnce(new ApiFailure({ kind: "tooManyRequests", code: "TOO_MANY_WAITS" }))
        .mockRejectedValueOnce(
          new ApiFailure({ kind: "invalid", detail: null, code: "INVALID", field: "q" }),
        ),
    });
    open(deps);
    await userEvent.click(screen.getByRole("button", { name: "Notify me when it’s made" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "You’re already waiting for 20 searches.",
    );
    await userEvent.click(screen.getByRole("button", { name: "Notify me when it’s made" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("This search can’t be kept.");
  });

  it("shows nothing until it is known who is here", () => {
    open(depsWith(), null);
    expect(screen.queryByRole("group")).toBeNull();
  });
});

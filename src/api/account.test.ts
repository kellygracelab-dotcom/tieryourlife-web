import { describe, expect, it, vi } from "vitest";
import { carryGuest, eraseMyAccount, refreshPublishedAuthor } from "./account";
import { type AccountAction, type ApiClient, createApiClient, type FetchLike } from "./client";

function recordingClient(result: unknown) {
  const request = vi.fn(async () => result);
  const client: ApiClient = { request: request as ApiClient["request"] };
  return { client, request };
}

describe("account", () => {
  it("asks the backend to put the fresh name and face on the published lists", async () => {
    const { client, request } = recordingClient({ updated: 3 });
    await expect(refreshPublishedAuthor(client)).resolves.toEqual({ updated: 3 });
    expect(request).toHaveBeenCalledWith("PATCH", "/lists");
  });

  it("ends the account through the boards function, as the account that confirmed it", async () => {
    const { client, request } = recordingClient(undefined);
    const action: AccountAction = { uid: "A", isCurrent: () => true, idToken: async () => "t" };
    await expect(eraseMyAccount(client, action)).resolves.toBeUndefined();
    expect(request).toHaveBeenCalledWith("DELETE", "/boards/account", { action });
  });
});

// Audit WB01/W01 (03.12): Delete for good, confirmed by A, never deletes
// whoever signs in while it is on its way: not on the first send, not on the
// retry after a refused token (eraseConfirmationIsBoundToOriginalSession).
describe("an account's deletion bound to the session that confirmed it", () => {
  function transport(onSend: () => void = () => undefined) {
    const sent: (string | undefined)[] = [];
    const fetch: FetchLike = (_, init) => {
      sent.push((init.headers as Record<string, string>).Authorization);
      onSend();
      return Promise.resolve(
        new Response(JSON.stringify({ code: "UNAUTHENTICATED" }), { status: 401 }),
      );
    };
    return { sent, fetch };
  }

  it("is called off when the session changes while A's token is fetched", async () => {
    let current = "A";
    const { sent, fetch } = transport();
    const sharedToken = vi.fn(async () => `token-${current}`);
    const client = createApiClient({
      fetch,
      appCheckToken: async () => "check",
      idToken: sharedToken,
    });
    const action: AccountAction = {
      uid: "A",
      isCurrent: () => current === "A",
      idToken: async () => {
        // B signs in while A's token is on its way.
        current = "B";
        return "token-A";
      },
    };
    await expect(eraseMyAccount(client, action)).rejects.toMatchObject({
      error: { kind: "notSignedIn" },
    });
    expect(sent).toEqual([]);
    expect(sharedToken).not.toHaveBeenCalled();
  });

  it("is never sent again as B after A's token was refused", async () => {
    let current = "A";
    // The first try is turned away as the token expires; meanwhile B signs in.
    const { sent, fetch } = transport(() => {
      current = "B";
    });
    const sharedToken = vi.fn(async () => `token-${current}`);
    const client = createApiClient({
      fetch,
      appCheckToken: async () => "check",
      idToken: sharedToken,
    });
    const action: AccountAction = {
      uid: "A",
      isCurrent: () => current === "A",
      idToken: async () => "token-A",
    };
    await expect(eraseMyAccount(client, action)).rejects.toMatchObject({
      error: { kind: "notSignedIn" },
    });
    expect(sent).toEqual(["Bearer token-A"]);
    expect(sharedToken).not.toHaveBeenCalled();
  });

  it("retries as A, with A's fresh token, while A is still here", async () => {
    const { sent, fetch } = transport();
    const sharedToken = vi.fn(async () => "token-B");
    const client = createApiClient({
      fetch,
      appCheckToken: async () => "check",
      idToken: sharedToken,
    });
    const idToken = vi.fn(async (fresh: boolean) => (fresh ? "token-A2" : "token-A"));
    const action: AccountAction = { uid: "A", isCurrent: () => true, idToken };
    await expect(eraseMyAccount(client, action)).rejects.toBeDefined();
    expect(sent).toEqual(["Bearer token-A", "Bearer token-A2"]);
    expect(sharedToken).not.toHaveBeenCalled();
  });
});

describe("carryGuest", () => {
  it("posts the guest's token to the proxy's adoption endpoint, same-origin", async () => {
    const request = vi.fn(async () => ({ credits: 3, moved: true }));
    const client = { request } as unknown as ApiClient;
    await expect(carryGuest(client, "guest.jwt")).resolves.toEqual({ credits: 3, moved: true });
    expect(request).toHaveBeenCalledWith("POST", "/adoptGuestCredits", {
      body: { guestToken: "guest.jwt" },
    });
  });
});

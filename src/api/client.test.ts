import { describe, expect, it, vi } from "vitest";
import { createApiClient, type FetchLike } from "./client";
import { ApiFailure } from "./errors";

interface Call {
  url: string;
  init: RequestInit;
}

function stubFetch(responses: Array<Response | Error>) {
  const calls: Call[] = [];
  const fetch: FetchLike = (url, init) => {
    calls.push({ url, init });
    const next = responses.shift();
    if (next === undefined) throw new Error("unexpected request");
    if (next instanceof Error) return Promise.reject(next);
    return Promise.resolve(next);
  };
  return { fetch, calls };
}

const ok = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const refused = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

function clientWith(
  responses: Array<Response | Error>,
  tokens: { appCheck?: string | null; id?: string | null } = {},
) {
  const { fetch, calls } = stubFetch(responses);
  const idToken = vi.fn(async () => (tokens.id === undefined ? "id-token" : tokens.id));
  const client = createApiClient({
    fetch,
    appCheckToken: async () =>
      tokens.appCheck === undefined ? "app-check-token" : tokens.appCheck,
    idToken,
  });
  return { client, calls, idToken };
}

const headersOf = (call: Call) => call.init.headers as Record<string, string>;

describe("createApiClient", () => {
  it("adds the client's own headers to every request, and lets a request outlive the page when asked", async () => {
    const { fetch, calls } = stubFetch([new Response(null, { status: 204 }), ok({})]);
    const client = createApiClient({
      fetch,
      appCheckToken: async () => "app-check-token",
      idToken: async () => "id-token",
      clientHeaders: () => ({ "X-TYL-Client": "web/dev", "X-TYL-Locale": "ru-UA" }),
    });
    await client.request("POST", "/lists/stats", { body: {}, keepalive: true });
    await client.request("GET", "/lists");
    const headers = calls[0]!.init.headers as Record<string, string>;
    expect(headers["X-TYL-Client"]).toBe("web/dev");
    expect(headers["X-TYL-Locale"]).toBe("ru-UA");
    expect(headers.Authorization).toBe("Bearer id-token");
    expect(calls[0]!.init.keepalive).toBe(true);
    expect(calls[1]!.init.keepalive).toBeUndefined();
  });

  it("sends a request's own headers with the rest, and on that request alone", async () => {
    const { client, calls } = clientWith([ok({}), ok({})]);
    await client.request("GET", "/lists/a", { headers: { "X-TYL-Service": "starter" } });
    await client.request("GET", "/lists/a");
    const [own, plain] = calls.map((call) => call.init.headers as Record<string, string>);
    expect(own).toMatchObject({ "X-TYL-Service": "starter", Accept: "application/json" });
    expect(plain).not.toHaveProperty("X-TYL-Service");
  });

  it("reads the next publication time from the weekly conflict, including after a token refresh", async () => {
    const retryAt = Date.UTC(2026, 10, 13, 9, 10, 11);
    const body = JSON.stringify({ code: "TOO_MANY_LISTS", retryAt });
    const response = new Response(body, { status: 409, headers: { "Retry-After": "60" } });
    const { client } = clientWith([refused(401, { code: "UNAUTHENTICATED" }), response]);
    await expect(client.request("POST", "/lists")).rejects.toMatchObject({
      error: { kind: "tooManyLists", retryAt },
    });
  });

  it("uses Retry-After seconds if the response lacks an absolute retry time", async () => {
    const now = Date.UTC(2026, 10, 13, 9);
    const clock = vi.spyOn(Date, "now").mockReturnValue(now);
    try {
      const { client } = clientWith([
        new Response(JSON.stringify({ code: "TOO_MANY_LISTS" }), {
          status: 409,
          headers: { "Retry-After": "3600" },
        }),
      ]);
      await expect(client.request("POST", "/lists")).rejects.toMatchObject({
        error: { kind: "tooManyLists", retryAt: now + 3600000 },
      });
    } finally {
      clock.mockRestore();
    }
  });

  // QA S25: a new ranking goes with a one-use token, fetched afresh for every send.
  it("sends a one-use App Check token where asked, a new one on the retry, and the usual one elsewhere", async () => {
    const { fetch, calls } = stubFetch([refused(401, { code: "UNAUTHENTICATED" }), ok({}), ok({})]);
    let n = 0;
    const client = createApiClient({
      fetch,
      appCheckToken: async () => "session-token",
      limitedAppCheckToken: async () => `one-use-${++n}`,
      idToken: async () => "id-token",
    });
    await client.request("POST", "/api/rank", { body: {}, appCheck: "limited" });
    await client.request("GET", "/api/rank/abcdefgh");
    expect(calls.map((call) => headersOf(call)["X-Firebase-AppCheck"])).toEqual([
      "one-use-1",
      "one-use-2",
      "session-token",
    ]);
  });

  it("sends both tokens, a JSON body and a relative url", async () => {
    const { client, calls } = clientWith([ok({ id: "abc" }, 201)]);

    const result = await client.request("POST", "/lists", { body: { title: "Films" } });

    expect(result).toEqual({ id: "abc" });
    expect(calls[0]?.url).toBe("/lists");
    expect(calls[0]?.init.method).toBe("POST");
    expect(calls[0]?.init.body).toBe(JSON.stringify({ title: "Films" }));
    expect(headersOf(calls[0]!)).toEqual({
      Accept: "application/json",
      "Content-Type": "application/json",
      "X-Firebase-AppCheck": "app-check-token",
      Authorization: "Bearer id-token",
    });
  });

  it("builds the query string, dropping undefined and false and writing true as 1", async () => {
    const { client, calls } = clientWith([ok({ lists: [] })]);

    await client.request("GET", "/lists", {
      query: { category: "anime", q: "one two", following: true, author: undefined, x: false },
    });

    expect(calls[0]?.url).toBe("/lists?category=anime&q=one+two&following=1");
    expect(calls[0]?.init.body).toBeUndefined();
    expect(headersOf(calls[0]!)["Content-Type"]).toBeUndefined();
  });

  it("leaves a header out when its token is missing and still sends the request", async () => {
    const { client, calls } = clientWith([ok({})], { appCheck: null, id: null });

    await client.request("GET", "/lists");

    expect(headersOf(calls[0]!)).toEqual({ Accept: "application/json" });
  });

  it("stops waiting for App Check when told, and goes without it (audit A1)", async () => {
    vi.useFakeTimers();
    try {
      const { fetch, calls } = stubFetch([ok({})]);
      const client = createApiClient({
        fetch,
        appCheckToken: () => new Promise<string | null>(() => {}),
        idToken: async () => null,
      });
      const sent = client.request("GET", "/lists", { appCheckWaitMs: 5_000 });
      await vi.advanceTimersByTimeAsync(4_999);
      expect(calls).toHaveLength(0);
      await vi.advanceTimersByTimeAsync(1);
      await sent;
      expect(headersOf(calls[0]!)).toEqual({ Accept: "application/json" });
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not ask for an id token when only App Check is wanted", async () => {
    const { client, calls, idToken } = clientWith([ok({})]);

    await client.request("GET", "/3/search/multi", { auth: "appCheckOnly" });

    expect(idToken).not.toHaveBeenCalled();
    expect(headersOf(calls[0]!).Authorization).toBeUndefined();
  });

  it("reads as whoever is here, and makes no guest for a read anybody may do", async () => {
    const { client, calls, idToken } = clientWith([ok({}), ok({})], { id: null });

    await client.request("GET", "/lists", { auth: "reader" });
    expect(idToken).toHaveBeenLastCalledWith({ existingOnly: true });
    expect(headersOf(calls[0]!).Authorization).toBeUndefined();
    expect(headersOf(calls[0]!)["X-Firebase-AppCheck"]).toBe("app-check-token");

    const signedIn = clientWith([ok({})]);
    await signedIn.client.request("GET", "/lists", { auth: "reader" });
    expect(headersOf(signedIn.calls[0]!).Authorization).toBe("Bearer id-token");
  });

  it("asks a refused read again as an account, a guest's sign-in included", async () => {
    const { fetch, calls } = stubFetch([refused(401, { code: "UNAUTHENTICATED" }), ok({ a: 1 })]);
    const idToken = vi.fn(async (options?: { existingOnly?: boolean }) =>
      options?.existingOnly === true ? null : "guest-token",
    );
    const client = createApiClient({
      fetch,
      appCheckToken: async () => "app-check-token",
      idToken,
    });

    await expect(client.request("GET", "/lists/abc", { auth: "reader" })).resolves.toEqual({
      a: 1,
    });
    expect(idToken).toHaveBeenLastCalledWith({ forceRefresh: true });
    expect(headersOf(calls[0]!).Authorization).toBeUndefined();
    expect(headersOf(calls[1]!).Authorization).toBe("Bearer guest-token");
  });

  it("asks for both tokens at once, not one after the other", async () => {
    const { fetch, calls } = stubFetch([ok({})]);
    const asked: string[] = [];
    let giveAppCheck: (token: string) => void = () => undefined;
    let giveId: (token: string) => void = () => undefined;
    const client = createApiClient({
      fetch,
      appCheckToken: () => {
        asked.push("appCheck");
        return new Promise((resolve) => (giveAppCheck = resolve));
      },
      idToken: () => {
        asked.push("id");
        return new Promise((resolve) => (giveId = resolve));
      },
    });

    const request = client.request("POST", "/api/rank", { body: {} });
    await Promise.resolve();
    // App Check first, so it is set up before a guest's sign-in.
    expect(asked).toEqual(["appCheck", "id"]);
    giveId("id-token");
    giveAppCheck("app-check-token");
    await request;

    expect(headersOf(calls[0]!)["X-Firebase-AppCheck"]).toBe("app-check-token");
    expect(headersOf(calls[0]!).Authorization).toBe("Bearer id-token");
  });

  it("returns undefined for 204", async () => {
    const { client } = clientWith([new Response(null, { status: 204 })]);

    await expect(client.request("DELETE", "/lists/abc")).resolves.toBeUndefined();
  });

  it("retries once with a refreshed id token after 401 UNAUTHENTICATED", async () => {
    const { client, calls, idToken } = clientWith([
      refused(401, { error: "Invalid ID token", code: "UNAUTHENTICATED" }),
      ok({ lists: [] }),
    ]);

    await client.request("GET", "/lists");

    expect(calls).toHaveLength(2);
    expect(idToken).toHaveBeenNthCalledWith(1, { forceRefresh: false });
    expect(idToken).toHaveBeenNthCalledWith(2, { forceRefresh: true });
  });

  it("gives up after the retry also fails", async () => {
    const { client, calls } = clientWith([
      refused(401, { code: "UNAUTHENTICATED" }),
      refused(401, { code: "UNAUTHENTICATED" }),
    ]);

    await expect(client.request("GET", "/lists")).rejects.toMatchObject({
      error: { kind: "unauthenticated" },
    });
    expect(calls).toHaveLength(2);
  });

  it("never retries when the installation itself was refused", async () => {
    const { client, calls } = clientWith([refused(401, { code: "APP_UNVERIFIED" })]);

    await expect(client.request("GET", "/lists")).rejects.toMatchObject({
      error: { kind: "appUnverified" },
    });
    expect(calls).toHaveLength(1);
  });

  it("reads the site's 401 NOT_SIGNED_IN as a guest turned away, not a stale token", async () => {
    const { client, calls } = clientWith([
      refused(401, { error: "Sign in first", code: "NOT_SIGNED_IN" }),
    ]);

    await expect(client.request("GET", "/api/me/rankings")).rejects.toMatchObject({
      error: { kind: "notSignedIn" },
    });
    expect(calls).toHaveLength(1);
  });

  it("does not retry an App-Check-only request on 401", async () => {
    const { client, calls } = clientWith([refused(401, { code: "UNAUTHENTICATED" })]);

    await expect(
      client.request("GET", "/3/search/multi", { auth: "appCheckOnly" }),
    ).rejects.toBeInstanceOf(ApiFailure);
    expect(calls).toHaveLength(1);
  });

  it("maps other refusals through the error parser", async () => {
    const { client } = clientWith([refused(403, { code: "BANNED", until: null })]);

    await expect(client.request("POST", "/lists", { body: {} })).rejects.toMatchObject({
      error: { kind: "banned", until: null },
    });
  });

  it("applies a longer deadline only to the request that asks for it", async () => {
    const deadlines = vi.spyOn(AbortSignal, "timeout");
    try {
      const { client } = clientWith([ok({}), ok({})]);
      await client.request("POST", "/lists/one", { timeoutMs: 40_000 });
      await client.request("GET", "/lists");
      expect(deadlines.mock.calls).toEqual([[40_000], [20_000]]);
    } finally {
      deadlines.mockRestore();
    }
  });

  it("gives up on a request that hangs, and reads it as offline", async () => {
    const hanging: FetchLike = (_url, init) =>
      new Promise((_resolve, reject) => {
        init.signal?.addEventListener("abort", () => reject(init.signal?.reason));
      });
    const client = createApiClient({
      fetch: hanging,
      appCheckToken: async () => null,
      idToken: async () => null,
      timeoutMs: 20,
    });
    await expect(client.request("GET", "/lists")).rejects.toMatchObject({
      error: { kind: "offline" },
    });
  });

  it("gives up on a request its caller no longer wants, the time limit still holding", async () => {
    const seen: AbortSignal[] = [];
    const hanging: FetchLike = (_url, init) =>
      new Promise((_resolve, reject) => {
        seen.push(init.signal!);
        init.signal?.addEventListener("abort", () => reject(init.signal?.reason));
      });
    const client = createApiClient({
      fetch: hanging,
      appCheckToken: async () => null,
      idToken: async () => null,
      timeoutMs: 60_000,
    });
    const caller = new AbortController();
    const asked = client.request("GET", "/lists/pictures", { signal: caller.signal });
    await vi.waitFor(() => expect(seen).toHaveLength(1));
    expect(seen[0]!.aborted).toBe(false);
    caller.abort();
    await expect(asked).rejects.toMatchObject({ error: { kind: "offline" } });
    expect(seen[0]!.aborted).toBe(true);
  });

  it("reports a thrown fetch as offline", async () => {
    const { client } = clientWith([new TypeError("Failed to fetch")]);

    await expect(client.request("GET", "/lists")).rejects.toMatchObject({
      error: { kind: "offline" },
    });
  });

  it("uses the global fetch by default", async () => {
    const globalFetch = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(ok({ credits: 3 }) as unknown as Response);
    const client = createApiClient({ appCheckToken: async () => null, idToken: async () => null });

    await expect(client.request("GET", "/credits")).resolves.toEqual({ credits: 3 });

    expect(globalFetch).toHaveBeenCalledWith(
      "/credits",
      expect.objectContaining({ method: "GET" }),
    );
    globalFetch.mockRestore();
  });
});

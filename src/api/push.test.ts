import { describe, expect, it, vi } from "vitest";
import type { ApiClient } from "./client";
import { ApiFailure, parseApiError } from "./errors";
import {
  cancelSearchWait,
  findPushPeople,
  loadPushHistory,
  loadSearchWaits,
  previewPush,
  previewSearchNotice,
  seenSearchMade,
  sendPush,
  sendSearchNotice,
  waitForSearch,
} from "./push";

function recordingClient(result: unknown) {
  const request = vi.fn(async () => result);
  const client: ApiClient = { request: request as ApiClient["request"] };
  return { client, request };
}

const MESSAGE = { title: "Hello", body: "New lists", opens: "home" as const };

describe("the owner's pushes", () => {
  it("finds a person by name or by a profile's uid, with their phones", async () => {
    const { client, request } = recordingClient({
      people: [{ uid: "u2", name: "Ann", photoUrl: null, phones: 2 }],
    });
    expect(await findPushPeople(client, { q: "an" })).toEqual([
      { uid: "u2", name: "Ann", photoUrl: null, phones: 2 },
    ]);
    expect(request).toHaveBeenLastCalledWith("GET", "/lists/admin/push/people", {
      query: { q: "an" },
    });
    await findPushPeople(client, { uid: "u2" });
    expect(request).toHaveBeenLastCalledWith("GET", "/lists/admin/push/people", {
      query: { uid: "u2" },
    });
  });

  it("counts the phones of Me, one person, or everybody in one language or all", async () => {
    const { client, request } = recordingClient({ devices: 3 });
    await previewPush(client, { to: "me" });
    expect(request).toHaveBeenLastCalledWith("GET", "/lists/admin/push/preview", {
      query: { to: "me" },
    });
    await previewPush(client, { to: "person", uid: "u2" });
    expect(request).toHaveBeenLastCalledWith("GET", "/lists/admin/push/preview", {
      query: { to: "person", uid: "u2" },
    });
    await previewPush(client, { to: "everyone", lang: null });
    expect(request).toHaveBeenLastCalledWith("GET", "/lists/admin/push/preview", {
      query: { to: "everyone", lang: undefined },
    });
    await previewPush(client, { to: "everyone", lang: "uk" });
    expect(request).toHaveBeenLastCalledWith("GET", "/lists/admin/push/preview", {
      query: { to: "everyone", lang: "uk" },
    });
  });

  it("sends Me without a confirmation, anybody else with one, everybody with the count's id", async () => {
    const { client, request } = recordingClient({ id: "p1", sent: 1 });
    await sendPush(client, { to: "me" }, { ...MESSAGE, opens: "admin" });
    expect(request).toHaveBeenLastCalledWith("POST", "/lists/admin/push", {
      body: { to: "me", title: "Hello", body: "New lists", opens: "admin" },
    });
    await sendPush(
      client,
      { to: "person", uid: "u2" },
      { ...MESSAGE, opens: "list", listId: "L1" },
    );
    expect(request).toHaveBeenLastCalledWith("POST", "/lists/admin/push", {
      body: {
        to: "person",
        uid: "u2",
        title: "Hello",
        body: "New lists",
        opens: "list",
        listId: "L1",
        confirm: true,
      },
    });
    await sendPush(client, { to: "everyone", lang: "de" }, MESSAGE, "prev-1");
    expect(request).toHaveBeenLastCalledWith("POST", "/lists/admin/push", {
      body: {
        to: "everyone",
        lang: "de",
        previewId: "prev-1",
        title: "Hello",
        body: "New lists",
        opens: "home",
        confirm: true,
      },
    });
  });

  it("reads the history, and nothing for a backend that sends none", async () => {
    const send = {
      id: "p1",
      atMs: 1,
      type: "news",
      to: "everyone",
      title: "Hi",
      devices: 4,
      sent: 4,
    };
    expect(await loadPushHistory(recordingClient({ sends: [send] }).client)).toEqual([send]);
    expect(await loadPushHistory(recordingClient({}).client)).toEqual([]);
  });

  it("reads the refusals a page has words for", () => {
    expect(parseApiError(503, '{"code":"PUSH_NOT_ALLOWED"}')).toEqual({ kind: "pushNotAllowed" });
    expect(parseApiError(503, '{"code":"OTHER"}')).toEqual({ kind: "unavailable" });
    expect(parseApiError(409, '{"code":"NO_DEVICES"}')).toEqual({
      kind: "pushRefused",
      code: "NO_DEVICES",
    });
    expect(parseApiError(409, '{"code":"PREVIEW_EXPIRED"}')).toEqual({
      kind: "pushRefused",
      code: "PREVIEW_EXPIRED",
    });
    expect(parseApiError(409, '{"code":"NOBODY_WAITS"}')).toEqual({
      kind: "pushRefused",
      code: "NOBODY_WAITS",
    });
    const at = Date.UTC(2026, 11, 12, 9);
    expect(parseApiError(429, JSON.stringify({ code: "TOO_SOON", retryAtMs: at }))).toEqual({
      kind: "tooManyRequests",
      code: "TOO_SOON",
      retryAt: at,
    });
    // The website's guest: the same as any other refusal to somebody not signed in.
    expect(parseApiError(403, '{"code":"SIGN_IN_FIRST"}')).toEqual({ kind: "notSignedIn" });
  });
});

describe("searches people wait for", () => {
  it("asks for a search in the page's language, cancels it, and takes no wait as cancelled", async () => {
    const { client, request } = recordingClient({ q: "gta cars", expiresAtMs: 5 });
    expect(await waitForSearch(client, "GTA cars", "uk")).toEqual({
      q: "gta cars",
      expiresAtMs: 5,
    });
    expect(request).toHaveBeenLastCalledWith("POST", "/lists/search/notify", {
      body: { q: "GTA cars", lang: "uk" },
    });
    await cancelSearchWait(client, "GTA cars");
    expect(request).toHaveBeenLastCalledWith("DELETE", "/lists/search/notify", {
      body: { q: "GTA cars" },
    });
    const gone: ApiClient = {
      request: vi.fn(async () => {
        throw new ApiFailure({ kind: "notFound" });
      }) as ApiClient["request"],
    };
    await expect(cancelSearchWait(gone, "x")).resolves.toBeUndefined();
    const down: ApiClient = {
      request: vi.fn(async () => {
        throw new ApiFailure({ kind: "offline" });
      }) as ApiClient["request"],
    };
    await expect(cancelSearchWait(down, "x")).rejects.toBeInstanceOf(ApiFailure);
  });

  it("reads one's own waits and those made, and says one was seen", async () => {
    const made = {
      id: "a".repeat(64),
      q: "gta cars",
      listId: "L1",
      listTitle: "GTA cars",
      notifiedAtMs: 1,
    };
    const { client, request } = recordingClient({ ready: [made] });
    expect(await loadSearchWaits(client)).toEqual({ waiting: [], ready: [made] });
    expect(request).toHaveBeenLastCalledWith("GET", "/lists/search/notify");
    await seenSearchMade(client, made.id);
    expect(request).toHaveBeenLastCalledWith("POST", `/lists/search/notify/${made.id}/seen`);
  });

  it("counts the people waiting for several searches, each its own q", async () => {
    const { client, request } = recordingClient({ people: 3, devices: 2 });
    expect(await previewSearchNotice(client, ["gta cars", "gta 5 cars"])).toEqual({
      people: 3,
      devices: 2,
    });
    expect(request).toHaveBeenLastCalledWith(
      "GET",
      "/lists/admin/search-waits/preview?q=gta+cars&q=gta+5+cars",
    );
  });

  it("tells them with the phones' own words, or the owner's", async () => {
    const { client, request } = recordingClient({ id: "n1", people: 3, devices: 2, sent: 2 });
    await sendSearchNotice(client, {
      searches: ["gta cars"],
      listId: "L1",
      title: null,
      body: null,
    });
    expect(request).toHaveBeenLastCalledWith("POST", "/lists/admin/search-waits", {
      body: { q: ["gta cars"], listId: "L1", confirm: true },
    });
    await sendSearchNotice(client, {
      searches: ["gta cars", "gta 5 cars"],
      listId: "L1",
      title: "Here it is",
      body: "Rank the cars",
    });
    expect(request).toHaveBeenLastCalledWith("POST", "/lists/admin/search-waits", {
      body: {
        q: ["gta cars", "gta 5 cars"],
        listId: "L1",
        title: "Here it is",
        body: "Rank the cars",
        confirm: true,
      },
    });
  });
});

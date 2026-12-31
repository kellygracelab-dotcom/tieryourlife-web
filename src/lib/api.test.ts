import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  const request = vi.fn(async () => ({ id: "abc" }));
  return {
    request,
    createApiClient: vi.fn(() => ({ request })),
    tokenProviders: { appCheckToken: vi.fn(), idToken: vi.fn() },
  };
});

vi.mock("../api/client", () => ({ createApiClient: mocks.createApiClient }));
vi.mock("./firebase", () => ({ tokenProviders: mocks.tokenProviders }));
vi.mock("./preload", () => ({
  preloadedList: (id: string) =>
    id === "embedded"
      ? { id: "embedded", title: "From HTML", authorUid: "writer" }
      : id === "nameless"
        ? { id: "nameless", title: "From HTML", anonymous: true }
        : id === "house"
          ? {
              id: "house",
              title: "Best sci-fi films",
              tiers: [{ label: "S", caption: "Masterpiece" }],
              items: [{ title: "Arrival", imageUrl: null }],
              translations: {
                ru: {
                  "Best sci-fi films": "Лучшая фантастика",
                  Masterpiece: "Шедевр",
                  Arrival: "Прибытие",
                },
              },
            }
          : id === "persian"
            ? {
                id: "persian",
                title: "فیلم‌ها",
                tiers: [{ label: "خوب", caption: null }],
                items: [],
                translations: { en: { فیلم‌ها: "Films", خوب: "Good" } },
                language: "fa",
              }
            : null,
  preloadedRanking: (code: string) => (code === "embedded" ? { code: "embedded" } : null),
  preloadedNoRanking: (code: string) =>
    code === "off"
      ? { off: true, listId: "l1" }
      : code === "never"
        ? { off: false, listId: null }
        : null,
}));

import {
  api,
  carryGuest,
  claimKept,
  eraseMyAccount,
  followAuthor,
  followState,
  keepListRanking,
  leaveListUp,
  loadFeed,
  loadList,
  loadListRankings,
  listAtHand,
  preloadNeedsAccount,
  loadMyLists,
  loadMyRankings,
  loadRanking,
  loadReports,
  reportSubject,
  settleSubject,
  noteTake,
  findPictures,
  keepPicture,
  publish,
  rearrangeRanking,
  refreshPublishedAuthor,
  removeRanking,
  report,
  republish,
  suggestedAuthors,
  takeDownList,
  unfollowAuthor,
  unpublish,
  withdrawListRanking,
  warmShareImage,
} from "./api";
import { working } from "./work";
import { setStrings } from "../strings";
import { readerSpeaks } from "./translated";
import { ApiFailure } from "../api/errors";
import { onListChanged } from "./listChanges";

describe("api", () => {
  it("is one client built on the Firebase token providers, whose writes count as work", async () => {
    mocks.request.mockClear();
    let answer = (_said: { id: string }) => {};
    const answered = () =>
      mocks.request.mockReturnValueOnce(new Promise((said) => (answer = said)));
    answered();
    const read = api.request("GET", "/lists/abc");
    expect(working()).toBe(false);
    answer({ id: "read" });
    await expect(read).resolves.toEqual({ id: "read" });
    answered();
    const write = api.request("PUT", "/lists/abc", { body: {} });
    expect(mocks.request).toHaveBeenLastCalledWith("PUT", "/lists/abc", { body: {} });
    expect(working()).toBe(true);
    answer({ id: "kept" });
    await expect(write).resolves.toEqual({ id: "kept" });
    expect(working()).toBe(false);
  });

  it("loads a list through that client", async () => {
    await expect(loadList("abc")).resolves.toMatchObject({ id: "abc" });
    expect(mocks.request).toHaveBeenCalledWith("GET", "/lists/abc", {
      auth: "reader",
      appCheckWaitMs: 5_000,
    });
  });

  it("takes what the page already carries without asking the network", async () => {
    mocks.request.mockClear();
    await expect(loadList("embedded")).resolves.toMatchObject({
      id: "embedded",
      title: "From HTML",
    });
    await expect(loadRanking("embedded")).resolves.toMatchObject({ code: "embedded" });
    expect(mocks.request).not.toHaveBeenCalled();
  });

  it("says a link is off or never was as the page says it, to a guest and an account", async () => {
    mocks.request.mockClear();
    for (const asAccount of [false, true]) {
      await expect(loadRanking("off", asAccount)).rejects.toMatchObject({
        error: { kind: "linkOff", listId: "l1" },
      });
      await expect(loadRanking("never", asAccount)).rejects.toMatchObject({
        error: { kind: "notFound" },
      });
    }
    expect(mocks.request).not.toHaveBeenCalled();
  });

  it("says a house list carried in the page in the reader's language, as one asked for", async () => {
    mocks.request.mockClear();
    setStrings("ru", null);
    const house = await loadList("house");
    setStrings("en", null);
    expect(house.title).toBe("Лучшая фантастика");
    expect(house.tiers.map((tier) => tier.caption)).toEqual(["Шедевр"]);
    expect(house.items.map((item) => item.title)).toEqual(["Прибытие"]);
    expect(mocks.request).not.toHaveBeenCalled();
  });

  it("says a list as its author wrote it to a reader of their language, carried or asked for", async () => {
    const persian = {
      id: "asked",
      title: "فیلم‌ها",
      tiers: [],
      items: [],
      names: { en: "Films" },
      language: "fa",
    };
    readerSpeaks("fa");
    mocks.request.mockResolvedValueOnce(persian);
    expect((await loadList("asked")).title).toBe("فیلم‌ها");
    const carried = await loadList("persian");
    expect(carried.title).toBe("فیلم‌ها");
    expect(carried.tiers[0]?.label).toBe("خوب");
    readerSpeaks(null);
    mocks.request.mockResolvedValueOnce(persian);
    expect((await loadList("asked")).title).toBe("Films");
  });

  it("asks the network for a list without its author's name only when an account may own it", async () => {
    mocks.request.mockClear();
    expect(preloadNeedsAccount("nameless", "reader")).toBe(true);
    expect(preloadNeedsAccount("embedded", "reader")).toBe(false);
    expect(preloadNeedsAccount("missing", "reader")).toBe(false);
    await expect(loadList("nameless")).resolves.toMatchObject({ title: "From HTML" });
    expect(mocks.request).not.toHaveBeenCalled();
    await loadList("nameless", true);
    expect(mocks.request).toHaveBeenCalledWith("GET", "/lists/nameless", {
      auth: "reader",
      appCheckWaitMs: 5_000,
    });
  });

  it("asks the network for its author's own list: an Update of it may wait for a moderator", async () => {
    mocks.request.mockClear();
    expect(preloadNeedsAccount("embedded", "writer")).toBe(true);
    expect(preloadNeedsAccount("embedded", "")).toBe(false);
    // The page copy, the approved version, stays drawn while the author's is asked.
    expect(listAtHand("embedded", true)).toMatchObject({ title: "From HTML" });
    expect(listAtHand("nameless", true)).toBeUndefined();
    await loadList("embedded", true);
    expect(mocks.request).toHaveBeenCalledWith("GET", "/lists/embedded", {
      auth: "reader",
      appCheckWaitMs: 5_000,
    });
  });

  it("loads a page of the feed for a query", async () => {
    await loadFeed({ category: "anime", sort: "popular" });
    expect(mocks.request).toHaveBeenCalledWith("GET", "/lists", {
      query: { category: "anime", sort: "popular" },
      auth: "reader",
      appCheckWaitMs: 5_000,
    });
  });

  it("asks the network for an embedded ranking when an account wants to know if it is theirs", async () => {
    mocks.request.mockClear();
    await loadRanking("embedded", true);
    expect(mocks.request).toHaveBeenCalledWith("GET", "/api/rank/embedded", {});
  });

  it("puts a new arrangement under the same code", async () => {
    await rearrangeRanking("abcdefgh", [[0], [1]]);
    expect(mocks.request).toHaveBeenCalledWith("PUT", "/api/rank/abcdefgh", {
      body: { rows: [[0], [1]] },
    });
  });

  it("loads a ranking", async () => {
    await loadRanking("abcdefgh");
    expect(mocks.request).toHaveBeenCalledWith("GET", "/api/rank/abcdefgh", {
      auth: "appCheckOnly",
    });
  });

  it("puts a reader's finished placing among the list's rankings as rows, one per tier", async () => {
    const tier = { caption: null, colorLight: "#b03a32", colorDark: "#f1948c" };
    const list = {
      id: "abc",
      updatedAt: 321,
      tiers: [
        { label: "S", ...tier },
        { label: "A", ...tier },
      ],
      items: [
        { title: "Ex Machina", imageUrl: null, tierIndex: null },
        { title: "The Witch", imageUrl: null, tierIndex: null },
      ],
    };
    const action = { uid: "fixture", isCurrent: () => true, idToken: async () => "fixture" };
    await keepListRanking(list, [[1, 0, 5]], action);
    expect(mocks.request).toHaveBeenCalledWith("PUT", "/lists/abc/rankings/mine", {
      action,
      body: { version: 321, tierLabels: ["S", "A"], rows: [[1, 0], []] },
    });
  });

  it("carries a guest over to the account that was signed into instead", async () => {
    await carryGuest("guest.jwt");
    expect(mocks.request).toHaveBeenCalledWith("POST", "/adoptGuestCredits", {
      body: { guestToken: "guest.jwt" },
    });
  });

  it("claims a kept ranking and lists the account's rankings", async () => {
    await claimKept("abcdefgh", "secret");
    expect(mocks.request).toHaveBeenCalledWith("PATCH", "/api/rank/abcdefgh", {
      body: { claimToken: "secret" },
    });
    await loadMyRankings();
    expect(mocks.request).toHaveBeenCalledWith("GET", "/api/me/rankings");
    await loadMyLists();
    expect(mocks.request).toHaveBeenCalledWith("GET", "/lists/mine");
  });

  it("searches pictures in the page's language, keeps one, and publishes through the same client", async () => {
    mocks.request.mockResolvedValueOnce({ items: [] } as unknown as { id: string });
    await expect(
      findPictures({ q: "ghibli", scope: "anime", page: 1, web: false }),
    ).resolves.toEqual({ items: [], hasMore: false, notices: [], rest: false });
    expect(mocks.request).toHaveBeenCalledWith("GET", "/lists/pictures", {
      query: { q: "ghibli", scope: "anime", lang: "en", page: 1 },
    });
    mocks.request.mockResolvedValueOnce({ pictureId: "p1" } as unknown as { id: string });
    await expect(keepPicture("https://pictures.test/a.jpg")).resolves.toBe("p1");
    expect(mocks.request).toHaveBeenLastCalledWith("POST", "/lists/pictures/keep", {
      body: { url: "https://pictures.test/a.jpg" },
    });
    const request = {
      title: "T",
      category: "anime" as const,
      coverImageUrl: null,
      coverPictureId: null,
      tiers: [],
      items: [],
    };
    await publish(request);
    expect(mocks.request).toHaveBeenCalledWith("POST", "/lists", { body: request });
  });

  it("notes a take and swallows a refusal", async () => {
    await expect(noteTake("abc")).resolves.toBeUndefined();
    expect(mocks.request).toHaveBeenCalledWith("POST", "/lists/abc/taken");
    mocks.request.mockRejectedValueOnce(new Error("down"));
    await expect(noteTake("abc")).resolves.toBeUndefined();
  });

  it("says a list changed once it is taken down or sent again, or found gone already", async () => {
    const heard = vi.fn();
    const stop = onListChanged(heard);
    await unpublish("a");
    await republish("b", { title: "T" } as never);
    await takeDownList("c", null);
    mocks.request.mockRejectedValueOnce(new ApiFailure({ kind: "notFound" }));
    await expect(unpublish("d")).rejects.toThrow();
    mocks.request.mockRejectedValueOnce(new ApiFailure({ kind: "offline" }));
    await expect(unpublish("e")).rejects.toThrow();
    stop();
    expect(heard.mock.calls.map(([id]) => id)).toEqual(["a", "b", "c", "d"]);
  });

  // Each of these only binds the client; the request itself is tested in api/.
  it.each([
    ["removeRanking", () => removeRanking("abcdefgh"), "DELETE", "/api/rank/abcdefgh"],
    ["republish", () => republish("abc", { title: "T" } as never), "POST", "/lists/abc"],
    ["unpublish", () => unpublish("abc"), "DELETE", "/lists/abc"],
    ["refreshPublishedAuthor", () => refreshPublishedAuthor(), "PATCH", "/lists"],
    ["report", () => report("abc", { reason: "spam", note: null }), "POST", "/lists/abc/report"],
    ["loadReports", () => loadReports(), "GET", "/lists/reports"],
    [
      "reportSubject",
      () => reportSubject({ kind: "author", uid: "u1" }, { reason: "spam", note: null }),
      "POST",
      "/lists/report",
    ],
    [
      "settleSubject",
      () => settleSubject({ kind: "avatar", uid: "u1" }, "dismiss"),
      "POST",
      "/lists/report/settle",
    ],
    ["followState", () => followState("u1"), "GET", "/lists/follow/u1"],
    ["followAuthor", () => followAuthor("u1"), "POST", "/lists/follow/u1"],
    ["unfollowAuthor", () => unfollowAuthor("u1"), "DELETE", "/lists/follow/u1"],
    ["suggestedAuthors", () => suggestedAuthors(), "GET", "/lists/follow"],
    ["loadListRankings", () => loadListRankings("abc"), "GET", "/lists/abc/rankings"],
    ["withdrawListRanking", () => withdrawListRanking("abc"), "DELETE", "/lists/abc/rankings/mine"],
    ["takeDownList", () => takeDownList("abc", "week"), "POST", "/lists/abc/takedown"],
    ["leaveListUp", () => leaveListUp("abc"), "POST", "/lists/abc/dismiss"],
    [
      "eraseMyAccount",
      () => eraseMyAccount({ uid: "u1", isCurrent: () => true, idToken: async () => "t" }),
      "DELETE",
      "/boards/account",
    ],
  ] as const)("%s goes through the one client", async (_, call, method, path) => {
    mocks.request.mockClear();
    await call();
    const [sent, to] = (mocks.request.mock.calls[0] ?? []) as unknown[];
    expect(sent).toBe(method);
    expect(to).toBe(path);
  });
});

// QA 19.11: a new list's picture for links took 4.5 s at the first ask.
describe("a published list's picture for links", () => {
  it("is asked for once, quietly, so a chat finds it drawn already", async () => {
    const ask = vi.fn(async () => new Response(""));
    warmShareImage({ id: "abc/1" }, ask, 1);
    // An Update has another picture at a new address: the first one's answer is kept for a day.
    warmShareImage({ id: "abc/1" }, ask, 2);
    warmShareImage({ id: "r1", ranking: true }, ask);
    expect(ask.mock.calls).toEqual([
      ["/og/l/abc%2F1.png?drawn=1", { priority: "low" }],
      ["/og/l/abc%2F1.png?drawn=2", { priority: "low" }],
    ]);
    // A failed ask is nobody's business.
    expect(() =>
      warmShareImage({ id: "x" }, async () => {
        throw new Error("offline");
      }),
    ).not.toThrow();
  });
});

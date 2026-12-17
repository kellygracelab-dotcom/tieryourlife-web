import { describe, expect, it, vi } from "vitest";
import { approveList, loadApprovals, loadHouseLists } from "./admin";
import type { ApiClient } from "./client";
import {
  checkPictures,
  loadKeptOut,
  loadListStats,
  loadOneListStats,
  PICTURE_CHECKS_MAX,
  saveMarks,
} from "./communityAdmin";
import { parseApiError } from "./errors";

function recordingClient(...answers: unknown[]) {
  const request = vi.fn(async () => (answers.length > 1 ? answers.shift() : answers[0]));
  const client: ApiClient = { request: request as ApiClient["request"] };
  return { client, request };
}

const row = {
  id: "l 1",
  title: "Best pizza",
  withdrawn: false,
  list: null,
  house: false,
  offNew: true,
  offHome: false,
  staffPick: false,
  houseShelf: null,
  popularScore: 42,
  popularPlace: 3,
  publishedAt: 1,
};

describe("the Community tab's routes (CONTRACT, The Community tab; Proxy #264)", () => {
  it("sends only the marks that change, and reads the list's row back", async () => {
    const { client, request } = recordingClient(row);
    const saved = await saveMarks(client, "l 1", { offNew: true });
    expect(request).toHaveBeenCalledWith("PUT", "/lists/admin/marks/l%201", {
      body: { offNew: true },
    });
    expect(saved).toMatchObject({ id: "l 1", offNew: true, offHome: false, popularPlace: 3 });
  });

  it("reads the lists kept out, with anything missing taken as off", async () => {
    const { client, request } = recordingClient({ lists: [{ id: "a", title: "A" }] });
    const rows = await loadKeptOut(client);
    expect(request).toHaveBeenCalledWith("GET", "/lists/admin/kept-out");
    expect(rows).toEqual([
      expect.objectContaining({ id: "a", offNew: false, offHome: false, staffPick: false }),
    ]);
  });

  it("asks List stats for 30 days by Opened, most first, unless told otherwise", async () => {
    const { client, request } = recordingClient({ lists: [], total: 0 });
    await loadListStats(client, { window: { period: "30" } });
    expect(request).toHaveBeenLastCalledWith("GET", "/lists/admin/list-stats", {
      query: { period: "30", sort: "opened", order: "desc" },
    });
    await loadListStats(client, {
      window: { from: "2026-12-01", to: "2026-12-10" },
      who: "house",
      section: "food",
      mark: "staffPick",
      sort: "title",
      order: "asc",
      offset: 50,
      limit: 50,
    });
    expect(request).toHaveBeenLastCalledWith("GET", "/lists/admin/list-stats", {
      query: {
        from: "2026-12-01",
        to: "2026-12-10",
        who: "house",
        section: "food",
        mark: "staffPick",
        sort: "title",
        order: "asc",
        offset: "50",
        limit: "50",
      },
    });
  });

  it("reads a row's figures: a dash for a share under 20 openings, a new place", async () => {
    const { client } = recordingClient({
      period: { from: "2026-11-18", to: "2026-12-17", todayIsPartial: true },
      previous: { from: "2026-10-19", to: "2026-11-17" },
      summary: { publishedByPeople: 5, openedPeople: 100 },
      previousSummary: null,
      total: 1,
      nextOffset: null,
      lists: [{ ...row, opened: 12, took: 2, rankings: 1, share: null, placeChange: "new" }],
    });
    const stats = await loadListStats(client, { window: { period: "30" } });
    expect(stats.period).toEqual({ from: "2026-11-18", to: "2026-12-17", todayIsPartial: true });
    expect(stats.summary.publishedByPeople).toBe(5);
    expect(stats.summary.authors).toBe(0);
    expect(stats.previousSummary).toBeNull();
    expect(stats.lists[0]).toMatchObject({
      opened: 12,
      share: null,
      placeChange: "new",
      inNew: false,
      featured: false,
      previous: null,
    });
  });

  it("reads one list's 90 days, oldest first, with its bands", async () => {
    const { client, request } = recordingClient({
      ...row,
      opened: 30,
      days: [
        { day: "2026-12-16", opened: 3, took: 1, inNew: true },
        { day: "2026-12-17", opened: 0, featured: true, estimated: true },
      ],
    });
    const one = await loadOneListStats(client, "l 1", { period: "7" });
    expect(request).toHaveBeenCalledWith("GET", "/lists/admin/list-stats/l%201", {
      query: { period: "7" },
    });
    expect(one.days).toEqual([
      expect.objectContaining({ day: "2026-12-16", opened: 3, took: 1, inNew: true }),
      expect.objectContaining({ day: "2026-12-17", featured: true, estimated: true }),
    ]);
  });

  it("checks pictures sixty at a time, and keeps an unreadable one as unknown", async () => {
    const urls = Array.from({ length: PICTURE_CHECKS_MAX + 1 }, (_, at) => `https://p/${at}`);
    const { client, request } = recordingClient(
      {
        checks: [
          {
            url: "https://p/0",
            check: { width: 800, height: 500, luminance: 0.1, dim: true, narrow: true, ok: false },
          },
        ],
      },
      { checks: [{ url: "https://p/60", check: null, why: "not_ours" }] },
    );
    const looks = await checkPictures(client, urls);
    expect(request).toHaveBeenCalledTimes(2);
    expect(request).toHaveBeenNthCalledWith(1, "POST", "/lists/admin/picture-checks", {
      body: { urls: urls.slice(0, PICTURE_CHECKS_MAX) },
    });
    expect(request).toHaveBeenNthCalledWith(2, "POST", "/lists/admin/picture-checks", {
      body: { urls: [`https://p/${PICTURE_CHECKS_MAX}`] },
    });
    expect(looks.get("https://p/0")).toMatchObject({ dim: true, narrow: true, ok: false });
    expect(looks.get("https://p/60")).toBeNull();
  });

  it("approves a list off the home page in one call", async () => {
    const { client, request } = recordingClient(undefined);
    await approveList(client, "a b", { offHome: true });
    expect(request).toHaveBeenCalledWith("POST", "/lists/a%20b/approve", {
      body: { offHome: true },
    });
    await approveList(client, "a b");
    expect(request).toHaveBeenLastCalledWith("POST", "/lists/a%20b/approve");
  });

  it("reads a waiting list's hint, and leaves out a topic it does not know", async () => {
    const { client } = recordingClient({
      lists: [
        { id: "a", title: "Cocktails", hint: { topic: "alcohol", word: "vodka" } },
        { id: "b", title: "Cats", hint: { topic: "weather", word: "rain" } },
        { id: "c", title: "Dogs", hint: null },
      ],
    });
    const { lists } = await loadApprovals(client);
    expect(lists.map((one) => one.hint ?? null)).toEqual([
      { topic: "alcohol", word: "vodka" },
      null,
      null,
    ]);
  });

  it("names the refusals of a list kept off the home page and of a house list", () => {
    expect(parseApiError(409, JSON.stringify({ code: "OFF_HOME" }))).toEqual({ kind: "offHome" });
    expect(parseApiError(409, JSON.stringify({ code: "HOUSE_LIST" }))).toEqual({
      kind: "houseList",
    });
  });

  it("reads a house list's shelf, display only, and none when it has none", async () => {
    const list = { id: "h", title: "Home", authorUid: "u", category: "food", itemCount: 3 };
    const { client } = recordingClient({
      lists: [
        { ...list, houseShelf: 2 },
        { ...list, id: "g", houseShelf: null },
      ],
    });
    const { lists } = await loadHouseLists(client);
    expect(lists.map((one) => one.houseShelf ?? null)).toEqual([2, null]);
  });
});

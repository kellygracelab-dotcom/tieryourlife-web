import { describe, expect, it, vi } from "vitest";
import type { ApiClient } from "./client";
import {
  BAN_LENGTHS,
  leaveListUp,
  loadReports,
  settleSubject,
  subjectsOf,
  takeDownList,
} from "./moderation";

function recordingClient(result: unknown) {
  const request = vi.fn(async () => result);
  const client: ApiClient = { request: request as ApiClient["request"] };
  return { client, request };
}

describe("moderation", () => {
  it("reads the queue", async () => {
    const { client, request } = recordingClient({ reports: [] });
    await expect(loadReports(client)).resolves.toEqual({ reports: [], subjects: [] });
    expect(request).toHaveBeenCalledWith("GET", "/lists/reports");
  });

  it("takes a list down with or without a ban, and leaves one up", async () => {
    const { client, request } = recordingClient(undefined);
    await takeDownList(client, "a b", "month");
    expect(request).toHaveBeenCalledWith("POST", "/lists/a%20b/takedown", {
      body: { ban: "month" },
    });
    await takeDownList(client, "x", null);
    expect(request).toHaveBeenLastCalledWith("POST", "/lists/x/takedown", { body: { ban: null } });
    await leaveListUp(client, "x");
    expect(request).toHaveBeenLastCalledWith("POST", "/lists/x/dismiss");
    expect(BAN_LENGTHS).toEqual(["week", "month", "three_months", "six_months", "forever"]);
  });

  // Audit WB33: reports about rankings, people and faces (CONTRACT, 03.12.2026).
  it("reads the rankings, people and faces in the queue, and an older server's queue without them", async () => {
    const ranking = {
      kind: "ranking",
      target: { kind: "ranking", listId: "abc", uid: "u5" },
      listId: "abc",
      uid: "u5",
      name: "olena",
      photoUrl: null,
      reasons: ["hate", "spam", "made_up"],
      notes: ["Slurs"],
      reportCount: 2,
      newestAtMs: 5,
      gone: true,
      // Reported on a link, where the person's own cards are (26.12.2026).
      linkCode: "abcdefgh",
    };
    const { client } = recordingClient({
      reports: [],
      subjects: [
        ranking,
        {
          kind: "avatar",
          target: { kind: "avatar", uid: "u6" },
          listId: null,
          uid: "u6",
          name: "",
          photoUrl: "https://img/face.jpg",
          reasons: ["sexual"],
          notes: [],
          reportCount: 1,
          newestAtMs: 4,
          gone: false,
        },
        // What this site cannot send back is left out, not guessed at.
        { kind: "list", target: { kind: "list", listId: "x" } },
        { kind: "author", target: { kind: "author" } },
        "nonsense",
      ],
    });
    const { subjects } = await loadReports(client);
    expect(subjects).toHaveLength(2);
    expect(subjects?.[0]).toEqual({ ...ranking, reasons: ["hate", "spam"] });
    expect(subjects?.[1]).toMatchObject({
      kind: "avatar",
      target: { kind: "avatar", uid: "u6" },
      name: "",
      photoUrl: "https://img/face.jpg",
      gone: false,
    });
    expect(subjectsOf(undefined)).toEqual([]);
    const older = recordingClient({ reports: [] });
    await expect(loadReports(older.client)).resolves.toEqual({ reports: [], subjects: [] });
  });

  it("settles a subject with its target as given: dismissed, taken down, with or without a ban", async () => {
    const { client, request } = recordingClient(undefined);
    const ranking = { kind: "ranking", listId: "abc", uid: "u5" } as const;
    await settleSubject(client, ranking, "dismiss");
    expect(request).toHaveBeenLastCalledWith("POST", "/lists/report/settle", {
      body: { target: ranking, decision: "dismiss" },
    });
    await settleSubject(client, ranking, "takedown", null);
    expect(request).toHaveBeenLastCalledWith("POST", "/lists/report/settle", {
      body: { target: ranking, decision: "takedown" },
    });
    await settleSubject(client, { kind: "avatar", uid: "u6" }, "takedown", "month");
    expect(request).toHaveBeenLastCalledWith("POST", "/lists/report/settle", {
      body: { target: { kind: "avatar", uid: "u6" }, decision: "takedown", ban: "month" },
    });
    await settleSubject(client, { kind: "author", uid: "u7" }, "takedown", "forever");
    expect(request).toHaveBeenLastCalledWith("POST", "/lists/report/settle", {
      body: { target: { kind: "author", uid: "u7" }, decision: "takedown", ban: "forever" },
    });
  });

  it("never sends a person's takedown without a ban: a person is taken down by one", async () => {
    const { client, request } = recordingClient(undefined);
    await expect(
      settleSubject(client, { kind: "author", uid: "u7" }, "takedown", null),
    ).rejects.toThrow();
    expect(request).not.toHaveBeenCalled();
    await settleSubject(client, { kind: "author", uid: "u7" }, "dismiss");
    expect(request).toHaveBeenCalledTimes(1);
  });
});

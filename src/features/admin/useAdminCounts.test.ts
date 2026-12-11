import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AdminCounts } from "../../api/admin";
import {
  noteAdminDecision,
  paneCountOf,
  resetAdminCountsForTests,
  SETTLE_MS,
  totalOf,
  useAdminCounts,
  useAdminQueues,
} from "./useAdminCounts";

vi.mock("../../lib/api", async () => (await import("../../test/apiMock")).apiStubs());

beforeEach(resetAdminCountsForTests);
afterEach(resetAdminCountsForTests);

/** The tab hidden and shown again, as switching away and back does. */
function comeBack() {
  Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
  document.dispatchEvent(new Event("visibilitychange"));
}

describe("useAdminCounts", () => {
  it("adds the open reports and the proposals the backend counts", async () => {
    const load = vi.fn(async () => ({ reports: 3, proposals: 4 }));
    const { result } = renderHook(() => useAdminCounts("u1", 1, load));
    await waitFor(() => expect(result.current).toBe(7));
  });

  it("adds lists awaiting approval, held Updates and reports about rankings, people and faces", async () => {
    const load = vi.fn(async () => ({
      reports: 1,
      proposals: 2,
      awaitingApproval: 5,
      updatesAwaiting: 4,
      subjectReports: 3,
    }));
    const { result } = renderHook(() => useAdminCounts("u1", 0, load));
    await waitFor(() => expect(result.current).toBe(15));
  });

  it("falls back to the reports the menu holds when the backend has no count", async () => {
    const load = vi.fn(async () => Promise.reject(new Error("404")));
    const { result } = renderHook(() => useAdminCounts("u1", 2, load));
    await waitFor(() => expect(load).toHaveBeenCalled());
    expect(result.current).toBe(2);
  });

  it("asks again once something is decided, and the count falls", async () => {
    let waiting: AdminCounts = { reports: 3, proposals: 1 };
    const load = vi.fn(async () => waiting);
    const { result } = renderHook(() => useAdminCounts("u1", 3, load));
    await waitFor(() => expect(result.current).toBe(4));
    waiting = { reports: 0, proposals: 0 };
    act(() => noteAdminDecision());
    await waitFor(() => expect(result.current).toBe(0));
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("asks nothing for somebody who is not staff", () => {
    const load = vi.fn(async () => ({ reports: 9, proposals: 9 }));
    const { result } = renderHook(() => useAdminCounts(null, 0, load));
    expect(result.current).toBe(0);
    act(() => noteAdminDecision());
    comeBack();
    expect(load).not.toHaveBeenCalled();
  });
});

describe("the shared count", () => {
  it("is asked for once however many parts show it, and every part shows the same", async () => {
    const load = vi.fn(async () => ({ reports: 1, proposals: 1, awaitingApproval: 2 }));
    const { result } = renderHook(() => ({
      bar: useAdminCounts("u1", 0, load),
      menu: useAdminCounts("u1", 0, load),
      panes: useAdminQueues("u1", load),
    }));
    await waitFor(() => expect(result.current.bar).toBe(4));
    expect(result.current.menu).toBe(4);
    expect(result.current.panes).toEqual({ reports: 1, proposals: 1, awaitingApproval: 2 });
    expect(load).toHaveBeenCalledTimes(1);
    // A part shown later reads the answer there is rather than asking again.
    const later = renderHook(() => useAdminCounts("u1", 0, load));
    expect(later.result.current).toBe(4);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("asks again when the tab is back in front, once for the tab and the window together", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    let waiting: AdminCounts = { reports: 1, proposals: 0 };
    const load = vi.fn(async () => waiting);
    const { result } = renderHook(() => useAdminCounts("u1", 0, load));
    await waitFor(() => expect(result.current).toBe(1));
    vi.setSystemTime(Date.now() + SETTLE_MS + 1);
    waiting = { reports: 1, proposals: 0, awaitingApproval: 2 };
    act(() => {
      comeBack();
      window.dispatchEvent(new Event("focus"));
    });
    await waitFor(() => expect(result.current).toBe(3));
    expect(load).toHaveBeenCalledTimes(2);
    // The focus that follows the tab's return straight away asks nothing more.
    act(() => window.dispatchEvent(new Event("focus")));
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("asks nothing while the tab is hidden", async () => {
    const load = vi.fn(async () => ({ reports: 1, proposals: 0 }));
    renderHook(() => useAdminCounts("u1", 0, load));
    await waitFor(() => expect(load).toHaveBeenCalledTimes(1));
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });
    document.dispatchEvent(new Event("visibilitychange"));
    expect(load).toHaveBeenCalledTimes(1);
    comeBack();
  });

  it("is never asked for on a timer", async () => {
    vi.useFakeTimers();
    const interval = vi.spyOn(window, "setInterval");
    const load = vi.fn(async () => ({ reports: 2, proposals: 0 }));
    const { result } = renderHook(() => useAdminCounts("u1", 0, load));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(result.current).toBe(2);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60 * 60 * 1000);
    });
    expect(load).toHaveBeenCalledTimes(1);
    expect(interval).not.toHaveBeenCalled();
    interval.mockRestore();
  });

  it("asks once more after a decision made while a question was out", async () => {
    const answers: ((value: AdminCounts) => void)[] = [];
    const load = vi.fn(() => new Promise<AdminCounts>((resolve) => answers.push(resolve)));
    const { result } = renderHook(() => useAdminCounts("u1", 0, load));
    expect(load).toHaveBeenCalledTimes(1);
    // Two decisions while the first question is out: one more question, not two.
    act(() => {
      noteAdminDecision();
      noteAdminDecision();
    });
    expect(load).toHaveBeenCalledTimes(1);
    await act(async () => answers[0]!({ reports: 5, proposals: 0 }));
    await waitFor(() => expect(load).toHaveBeenCalledTimes(2));
    await act(async () => answers[1]!({ reports: 3, proposals: 0 }));
    expect(result.current).toBe(3);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("starts over for another account", async () => {
    const load = vi.fn(async () => ({ reports: 4, proposals: 0 }));
    const { result, rerender } = renderHook(({ uid }) => useAdminCounts(uid, 0, load), {
      initialProps: { uid: "u1" as string | null },
    });
    await waitFor(() => expect(result.current).toBe(4));
    rerender({ uid: null });
    expect(result.current).toBe(0);
    rerender({ uid: "u2" });
    await waitFor(() => expect(load).toHaveBeenCalledTimes(2));
  });
});

describe("paneCountOf", () => {
  const counts: AdminCounts = {
    reports: 2,
    proposals: 3,
    awaitingApproval: 4,
    updatesAwaiting: 5,
    subjectReports: 6,
  };

  it("gives each queue pane its own count and the other panes none", () => {
    expect(paneCountOf(counts, "approvals")).toBe(4);
    expect(paneCountOf(counts, "updates")).toBe(5);
    expect(paneCountOf(counts, "reports")).toBe(8);
    expect(paneCountOf(counts, "proposals")).toBe(3);
    expect(paneCountOf(counts, "sections")).toBe(0);
    expect(paneCountOf(null, "approvals")).toBe(0);
    expect(paneCountOf({ reports: 0, proposals: 0 }, "updates")).toBe(0);
  });
});

describe("totalOf", () => {
  it("takes the server's total when it gives one", () => {
    expect(totalOf({ reports: 1, proposals: 1, awaitingApproval: 1, total: 7 })).toBe(7);
    expect(totalOf({ reports: 0, proposals: 0, total: 0 })).toBe(0);
  });

  it("adds the five queues up for an older backend", () => {
    expect(
      totalOf({
        reports: 1,
        proposals: 2,
        awaitingApproval: 3,
        updatesAwaiting: 4,
        subjectReports: 5,
      }),
    ).toBe(15);
  });
});

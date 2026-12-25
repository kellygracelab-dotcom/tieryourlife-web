import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadScheduledJobs, scheduledJobsOf } from "../../api/admin";
import { setStrings } from "../../strings";
import { ScheduledJobs, tookText, whenText } from "./ScheduledJobs";

vi.mock("../../lib/api", async () => (await import("../../test/apiMock")).apiStubs());

const NOW = Date.UTC(2026, 11, 25, 19);
const MINUTE = 60_000;

const job = (id: string, over: object = {}) => ({
  id,
  everyMinutes: 15,
  state: "ok",
  lastStartedAtMs: NOW - 5 * MINUTE,
  lastOkAtMs: NOW - 5 * MINUTE,
  lastTookMs: 1400,
  lastFailure: null,
  failuresInRow: 0,
  ...over,
});

const open = (failing: number, ...jobs: object[]) =>
  render(<ScheduledJobs load={async () => scheduledJobsOf({ atMs: NOW, failing, jobs })} />);

const block = async () => (await screen.findByText("Scheduled jobs")).closest("details")!;

afterEach(() => setStrings("en", null));

describe("ScheduledJobs", () => {
  it("is one closed line while every job works", async () => {
    open(0, job("copyPicturesSoon"));
    const line = await block();
    expect(line.open).toBe(false);
    expect(line).toHaveTextContent("All working");
    expect(line).toHaveTextContent(
      "Fetches the pictures of new listsEvery 15 min · Last success: 5 minutes ago · took 1.4 sec",
    );
  });

  it("is open and says how many need attention, and what went wrong in each", async () => {
    open(
      1,
      job("sweepGuests", {
        everyMinutes: 1440,
        state: "partly",
        lastOkAtMs: null,
        lastFailure: { atMs: NOW - 5 * MINUTE, kind: "partly", code: "8", parts: ["bans", "new"] },
        failuresInRow: 3,
      }),
    );
    const line = await block();
    expect(line.open).toBe(true);
    expect(line).toHaveTextContent("Need attention: 1");
    const row = within(line).getByRole("listitem");
    expect(row).toHaveTextContent("Daily · Last start: 5 minutes ago · Last success: none yet");
    expect(row).toHaveTextContent(
      "Last failure: 5 minutes ago · in a row: 3 · not done: bans, new · error 8",
    );
    expect(within(row).getByText("Partly done")).toHaveClass("stats-jobs__state--alarm");
  });

  it("marks a late job, and keeps a failure long past without a mark", async () => {
    open(
      1,
      job("scorePopular", { state: "late" }),
      job("sweepSearch", {
        lastFailure: { atMs: NOW - 50 * 60 * MINUTE, kind: "failed", code: null, parts: [] },
      }),
    );
    const [late, well] = within(await block()).getAllByRole("listitem");
    expect(within(late!).getByText("Late")).toHaveClass("stats-jobs__state--alarm");
    expect(well).toHaveTextContent("Last failure: 2 days ago");
    expect(within(well!).getByText("Working")).toHaveClass("stats-jobs__state--ok");
  });

  it("shows a job and a state it does not know as they come", async () => {
    open(0, job("constructor", { state: "resting", lastTookMs: null }));
    const line = await block();
    expect(line).toHaveTextContent("constructor");
    expect(line).toHaveTextContent("resting");
  });

  it("offers another try when the answer did not come", async () => {
    const load = vi
      .fn<() => Promise<ReturnType<typeof scheduledJobsOf>>>()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue(scheduledJobsOf({ atMs: NOW, failing: 0, jobs: [] }));
    render(<ScheduledJobs load={load} />);
    await userEvent.click(await screen.findByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.getByText("All working")).toBeInTheDocument());
  });
});

describe("the times of a job", () => {
  it("says how long ago, never in the future", () => {
    expect(whenText(NOW + MINUTE, NOW)).toBe("this minute");
    expect(whenText(NOW - 90 * MINUTE, NOW)).toBe("1 hour ago");
    expect(whenText(NOW - 47 * 60 * MINUTE, NOW)).toBe("yesterday");
  });

  it("says how long it took in seconds, then in minutes", () => {
    expect(tookText(340)).toBe("0.3 sec");
    expect(tookText(312_000)).toBe("5.2 min");
  });
});

describe("loadScheduledJobs", () => {
  it("asks the backend and reads what is missing as not known", async () => {
    const request = vi.fn(async () => ({ jobs: [{ id: "x", lastFailure: {} }, null] }));
    const answer = await loadScheduledJobs({ request } as never);
    expect(request).toHaveBeenCalledWith("GET", "/lists/admin/jobs");
    expect(answer.failing).toBe(0);
    expect(answer.jobs[0]).toMatchObject({ id: "x", lastOkAtMs: null, lastFailure: null });
    expect(answer.jobs).toHaveLength(2);
  });
});

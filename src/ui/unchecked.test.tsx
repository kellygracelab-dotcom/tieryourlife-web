import { act, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { ApiFailure, type ApiError } from "../api/errors";
import { SessionContext, type Session } from "../app/session";
import { rankingFailureText } from "../features/boards/copyRanking";
import { followFailureText, useFollow } from "../features/community/useFollow";
import { useReporting } from "../features/community/useReporting";
import { failureText } from "../features/editor/failureText";
import { rankFailureText } from "../features/ranking/failureText";
import type { SnackbarNotice } from "./Snackbar";
import { noticeOf, uncheckedText } from "./unchecked";

vi.mock("../lib/api", async () => (await import("../test/apiMock")).apiStubs());

const error: ApiError = { kind: "appUnverified" };
const refuse = () => Promise.reject(new ApiFailure(error));

/** The server's 401 APP_UNVERIFIED on a write: "Try again" could never work, only a reload (27.12.2026). */
describe("a browser the server could not check", () => {
  it("is told to reload, by every text and notice of a refused write", () => {
    const words = uncheckedText();
    expect(words).toMatch(/Reload the page and try again\.$/);
    expect(failureText(error, "new")).toBe(words);
    expect(failureText(error, "edit")).toBe(words);
    expect(rankFailureText(error)).toBe(words);
    expect(rankingFailureText(error, [])).toBe(words);
    expect(followFailureText("unchecked")).toBe(words);
    const other = { text: "Other" };
    expect(noticeOf(error, other)).toMatchObject({ text: words, action: { text: "Reload" } });
    expect(noticeOf({ kind: "offline" }, other)).toBe(other);
  });

  it("is told so when a report is refused, not to try again", async () => {
    const notify = vi.fn<(notice: SnackbarNotice) => void>();
    const Place = () => {
      const { startSubject, dialog } = useReporting({
        report: refuse,
        reportSubject: refuse,
        notify,
      });
      return (
        <>
          <button
            onClick={() => startSubject({ target: { kind: "link", code: "abcdefgh" }, name: null })}
          >
            open
          </button>
          {dialog}
        </>
      );
    };
    render(<Place />);
    await userEvent.click(screen.getByRole("button", { name: "open" }));
    const dialog = screen.getByRole("dialog");
    await userEvent.click(within(dialog).getByRole("radio", { name: "Spam or advertising" }));
    await userEvent.click(within(dialog).getByRole("button", { name: "Report" }));
    await waitFor(() => expect(notify).toHaveBeenCalled());
    expect(notify.mock.calls.at(-1)![0]).toMatchObject({
      text: uncheckedText(),
      action: { text: "Reload" },
    });
  });

  it.each([false, true])("is told so when following is refused, from following %s", async (was) => {
    const session = { account: { kind: "signedIn", uid: "me" } } as unknown as Session;
    const wrapper = ({ children }: { children: ReactNode }) => (
      <SessionContext value={session}>{children}</SessionContext>
    );
    const deps = {
      state: async () => ({ following: was, followers: 1 }),
      follow: refuse,
      unfollow: refuse,
    };
    const { result } = renderHook(() => useFollow("ana", deps), { wrapper });
    await waitFor(() => expect(result.current.following).toBe(was));
    act(() => void result.current.toggle());
    await waitFor(() => expect(result.current.failed).toBe("unchecked"));
    expect(result.current.following).toBe(was);
  });
});

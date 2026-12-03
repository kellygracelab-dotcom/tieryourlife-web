import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { ApiError } from "../api/errors";
import { strings } from "../strings";
import { ListPageTrouble } from "./ListPageStates";

const show = (error: ApiError, reload = vi.fn(), retry = vi.fn()) => {
  render(<ListPageTrouble error={error} retry={retry} words={strings.list} reload={reload} />);
  return { reload, retry };
};

// Audit WB13 (BU04, WU01; 03.12): a list that exists and one that does not get
// the same words when the browser's check fails, and the same way on.
describe("ListPageTrouble (unverifiedListMakesNoExistenceClaim)", () => {
  it("says nothing of the list when the check failed, and opens the page afresh on request", async () => {
    const { reload, retry } = show({ kind: "appUnverified" });
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      "Couldn’t check this browser",
    );
    expect(document.body).not.toHaveTextContent(/still there|not available|taken down/i);
    await userEvent.click(screen.getByRole("button", { name: "Open the page again" }));
    expect(reload).toHaveBeenCalledTimes(1);
    expect(retry).not.toHaveBeenCalled();
  });

  it("leads home from a list that is gone, and retries a failure that may pass", async () => {
    show({ kind: "notFound" });
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      "This list isn’t available",
    );
    expect(screen.getByRole("link", { name: "Go to the front page" })).toHaveAttribute("href", "/");
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    document.body.innerHTML = "";

    const { retry } = show({ kind: "unavailable" });
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(retry).toHaveBeenCalledTimes(1);
  });
});

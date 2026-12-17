import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import type { FeedTop, FeedTopChoice } from "../../api/admin";
import { NO_MARKS, type MarkChange, type Marks, type StaffListRow } from "../../api/communityAdmin";
import { ApiFailure } from "../../api/errors";
import { Snackbar, type SnackbarNotice } from "../../ui/Snackbar";
import {
  houseOf,
  refusalText,
  switchChange,
  UNDO_MS,
  useListActions,
  type ListActionsDeps,
  type MenuList,
} from "./listActions";
import { ListMenuItems } from "./ListMenu";

vi.mock("../../lib/api", async () => (await import("../../test/apiMock")).apiStubs());

const NOW = Date.UTC(2026, 11, 17, 12);

describe("switchChange", () => {
  it("flips one mark and keeps what Undo sends back", () => {
    expect(switchChange(NO_MARKS, "new")).toEqual({
      change: { offNew: true },
      undo: { offNew: false },
    });
    expect(switchChange({ ...NO_MARKS, staffPick: true }, "pick")).toEqual({
      change: { staffPick: false },
      undo: { staffPick: true },
    });
  });

  it("gives a Staff pick back on Undo of Keep off the home page, which took it away", () => {
    expect(switchChange({ ...NO_MARKS, staffPick: true }, "home")).toEqual({
      change: { offHome: true },
      undo: { offHome: false, staffPick: true },
    });
  });
});

describe("refusalText", () => {
  it("says plainly why a list kept off the home page can’t be Featured", () => {
    expect(refusalText({ kind: "offHome" })).toBe(
      "This list is kept off the home page, so it can’t be Featured or a Staff pick. Show it on the home page first.",
    );
    expect(refusalText({ kind: "houseList" })).toBe("A House list can’t be a Staff pick.");
    expect(refusalText({ kind: "feedTopFull" })).toBe(
      "Three at most. Remove one from Featured first.",
    );
  });
});

function Harness({
  list,
  deps,
  owner,
  came,
}: {
  list: MenuList;
  deps: ListActionsDeps;
  owner: boolean;
  /** The marks the list was read with, before anything on the page changed them. */
  came?: Partial<Marks>;
}) {
  const [notice, setNotice] = useState<SnackbarNotice | null>(null);
  const actions = useListActions({ notify: setNotice, deps });
  return (
    <>
      <ul>
        <ListMenuItems
          list={list}
          marks={actions.marksOf(list.id, { house: list.house, ...came })}
          actions={actions}
          owner={owner}
        />
      </ul>
      {notice !== null && <span data-testid="ms">{notice.ms}</span>}
      <Snackbar notice={notice} onDone={() => setNotice(null)} />
    </>
  );
}

const depsOf = () => ({
  saveMarks: vi.fn(async (id: string, change: MarkChange): Promise<StaffListRow> => ({
    ...NO_MARKS,
    ...change,
    id,
    title: "Best pizza",
    withdrawn: false,
    list: null,
    publishedAt: null,
  })),
  loadFeedTop: vi.fn(async (): Promise<FeedTop> => ({ max: 3, lists: [], updatedAtMs: null })),
  saveFeedTop: vi.fn(async (lists: readonly FeedTopChoice[]): Promise<FeedTop> => ({
    max: 3,
    lists: lists.map((one) => ({ ...one, active: true, shown: true, list: null })),
    updatedAtMs: NOW,
  })),
  now: () => NOW,
});

describe("the list menu (BRIEF v2, section 5)", () => {
  it("names each switch by what it does now, and its opposite once on", async () => {
    const deps = depsOf();
    render(<Harness list={{ id: "p", title: "Best pizza", house: false }} deps={deps} owner />);
    await userEvent.click(screen.getByRole("button", { name: "Make it a Staff pick" }));
    expect(deps.saveMarks).toHaveBeenCalledWith("p", { staffPick: true });
    expect(await screen.findByText("“Best pizza” is a Staff pick")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Remove Staff pick" })).toBeInTheDocument();
    // Undo stays five seconds.
    expect(screen.getByTestId("ms")).toHaveTextContent(String(UNDO_MS));
    await userEvent.click(screen.getByRole("button", { name: "Keep off the home page" }));
    expect(deps.saveMarks).toHaveBeenLastCalledWith("p", { offHome: true });
    expect(
      await screen.findByRole("button", { name: "Show on the home page" }),
    ).toBeInTheDocument();
  });

  it("takes off a mark the list came with, as its item says (QA 17.12, D3)", async () => {
    const deps = depsOf();
    const { unmount } = render(
      <Harness
        list={{ id: "p", title: "Best pizza", house: false }}
        deps={deps}
        owner
        came={{ staffPick: true }}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "Remove Staff pick" }));
    expect(deps.saveMarks).toHaveBeenCalledWith("p", { staffPick: false });
    expect(await screen.findByText("“Best pizza” is no longer a Staff pick")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(deps.saveMarks).toHaveBeenLastCalledWith("p", { staffPick: true });
    unmount();
    render(
      <Harness
        list={{ id: "p", title: "Best pizza", house: false }}
        deps={deps}
        owner
        came={{ offNew: true, offHome: true }}
      />,
    );
    expect(screen.getByRole("button", { name: "Show on the home page" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Put back in New" }));
    expect(deps.saveMarks).toHaveBeenLastCalledWith("p", { offNew: false });
  });

  it("knows a House list by its missing author, as the Proxy sends one (QA 17.12, D2)", () => {
    expect(houseOf({ anonymous: true })).toBe(true);
    expect(houseOf({ authorUid: "tyl-editorial" })).toBe(true);
    expect(houseOf({ authorUid: "u-mia" })).toBe(false);
    expect(houseOf(null)).toBe(false);
  });

  it("has no Staff pick item for a House list, and Pin to top for the owner only", () => {
    const { unmount } = render(
      <Harness list={{ id: "h", title: "Home", house: true }} deps={depsOf()} owner />,
    );
    expect(screen.queryByRole("button", { name: /Staff pick/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Pin to top" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open the list" })).toHaveAttribute("href", "/l/h");
    unmount();
    render(
      <Harness
        list={{ id: "p", title: "Best pizza", house: false }}
        deps={depsOf()}
        owner={false}
      />,
    );
    expect(screen.queryByRole("button", { name: "Pin to top" })).toBeNull();
  });

  it("refuses a Staff pick for a list kept off the home page, in plain words", async () => {
    const deps = depsOf();
    deps.saveMarks.mockRejectedValueOnce(new ApiFailure({ kind: "offHome" }));
    render(<Harness list={{ id: "p", title: "Best pizza", house: false }} deps={deps} owner />);
    await userEvent.click(screen.getByRole("button", { name: "Make it a Staff pick" }));
    expect(
      await screen.findByText(/kept off the home page, so it can’t be Featured or a Staff pick/),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Make it a Staff pick" })).toBeInTheDocument();
  });

  it("pins for 7 days, and Undo takes it off again", async () => {
    const deps = depsOf();
    render(<Harness list={{ id: "p", title: "Best pizza", house: false }} deps={deps} owner />);
    await userEvent.click(screen.getByRole("button", { name: "Pin to top" }));
    expect(await screen.findByText("“Best pizza” is Featured until Dec 24")).toBeInTheDocument();
    expect(deps.saveFeedTop).toHaveBeenCalledWith([{ id: "p", untilMs: NOW + 7 * 86_400_000 }]);
    deps.loadFeedTop.mockResolvedValueOnce({
      max: 3,
      lists: [{ id: "p", untilMs: NOW + 7 * 86_400_000, active: true, shown: true, list: null }],
      updatedAtMs: NOW,
    });
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(deps.saveFeedTop).toHaveBeenLastCalledWith([]));
    expect(await screen.findByText("Undone")).toBeInTheDocument();
  });
});

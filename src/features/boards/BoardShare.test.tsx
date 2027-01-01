import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Shared } from "../ranking/share";
import { BoardShare, sharedOf } from "./BoardShare";
import { addToPool, arrangeItems, liveItems, newBoard, type Board } from "./model";
import { boardView } from "./view";

const mocks = vi.hoisted(() => ({
  draw: vi.fn((_canvas: unknown, _ranking: Shared) => new Promise<never>(() => undefined)),
  load: vi.fn(),
  save: vi.fn(),
}));
vi.mock("../ranking/share", async (original) => ({
  ...(await original<typeof import("../ranking/share")>()),
  drawOn: mocks.draw,
}));
vi.mock("../../lib/api", async () => ({
  ...(await import("../../test/apiMock")).apiStubs(),
  loadListAsWritten: mocks.load,
}));
vi.mock("../ranking/link", async (original) => ({
  ...(await original<typeof import("../ranking/link")>()),
  saveLinkAsFar: mocks.save,
}));
vi.mock("../../lib/linkPicture", () => ({ drawLinkPicture: vi.fn(), drawRankingPicture: vi.fn() }));

const site = window.location.origin;
const films = (extra: Partial<Board> = {}): Board => {
  let n = 0;
  const next = () => `u${n++}`;
  const board = addToPool(
    newBoard("b", "Films", 1, next),
    ["Heat", "Alien"].map((title) => ({ title, imageUrl: null })),
    1,
    next,
  );
  const [heat, alien] = liveItems(board).map((item) => item.uid);
  return { ...arrangeItems(board, [[heat!], [alien!], [], [], []], 1), ...extra };
};
const drawing = (board: Board) => boardView(board, "Untitled");

describe("sharedOf", () => {
  const of = (extra: Partial<Board>, house?: string | null) => {
    const board = films(extra);
    return sharedOf(board, drawing(board), "Mia", house);
  };

  it("names the author and the address of one's own list that is out", () => {
    expect(of({ publishedId: "L1" })).toMatchObject({
      list: { authorName: "Mia" },
      address: `${site}/l/L1`,
      mine: false,
      unpublished: false,
    });
    expect(of({ publishedId: "L1", anonymous: true }).list.authorName).toBe("");
  });

  it("leads to the site from a list that is not out, and from one a moderator holds", () => {
    expect(of({})).toMatchObject({ address: site, mine: false, unpublished: true });
    expect(of({ publishedId: "L1", heldForReview: true })).toMatchObject({
      address: site,
      unpublished: false,
    });
  });

  it("is My ranking on a copy of somebody's list, which is no unpublished list of one's own", () => {
    expect(of({ takenFrom: "theirs" })).toMatchObject({ mine: true, unpublished: false });
    // Sent out as a list of one's own, it is one.
    expect(of({ takenFrom: "theirs", publishedId: "L1" })).toMatchObject({ mine: false });
  });

  it("is the house's on a house board", () => {
    expect(of({ takenFrom: "H1" }, "H1")).toMatchObject({
      address: `${site}/l/H1`,
      mine: false,
      unpublished: false,
    });
  });
});

describe("BoardShare", () => {
  beforeEach(() => {
    mocks.load.mockReset();
    mocks.save.mockReset().mockResolvedValue({ code: "abcdefgh", unseen: 0 });
  });
  const open = (board: Board, more: Partial<Parameters<typeof BoardShare>[0]> = {}) => {
    const notify = vi.fn();
    render(
      <BoardShare
        board={board}
        drawing={drawing(board)}
        owner={null}
        name={null}
        copy={null}
        onPublish={vi.fn()}
        notify={notify}
        onLink={vi.fn()}
        onSignIn={vi.fn()}
        onClose={vi.fn()}
        {...more}
      />,
    );
    return { notify, box: screen.getByRole("dialog", { name: "Share your ranking" }) };
  };

  it("gives a guest's copy of somebody's list the link to the guest's own ranking, not the list's", async () => {
    const write = vi.fn(async (_text: string) => undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: write },
      configurable: true,
    });
    const board = films({ takenFrom: "theirs" });
    mocks.load.mockResolvedValue({ ...drawing(board).list, id: "theirs", version: 1 });
    const { box } = open(board);
    expect(box).toHaveTextContent("Opens your ranking");
    expect(screen.queryByRole("button", { name: "Publish and get a link" })).toBeNull();
    await waitFor(() => expect(mocks.load).toHaveBeenCalledWith("theirs"));
    await userEvent.click(screen.getByRole("button", { name: "Copy link" }));
    await waitFor(() => expect(write).toHaveBeenCalledWith(`${site}/r/abcdefgh`));

    await userEvent.click(screen.getByRole("button", { name: /Link to the list/ }));
    expect(write).toHaveBeenLastCalledWith(`${site}/l/theirs`);
    Reflect.deleteProperty(navigator, "clipboard");
  });

  it("says a list out behind its board opens without the latest changes", () => {
    const { box } = open(films({ publishedId: "L1", publishedEditedAt: 0, editedAt: 5 }));
    expect(box).toHaveTextContent("Opens the published list, without your latest changes");
  });

  it("offers a list that is not out to be published, and one held by a moderator nothing", () => {
    open(films());
    expect(screen.getByRole("button", { name: "Publish and get a link" })).toBeVisible();
  });

  it("has the picture alone for a list a moderator holds", () => {
    open(films({ publishedId: "L1", heldForReview: true }));
    expect(screen.queryByRole("button", { name: /link/i })).toBeNull();
    expect(screen.getByRole("button", { name: "Save picture" })).toBeVisible();
  });
});

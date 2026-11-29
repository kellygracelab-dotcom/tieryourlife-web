import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { HeldUpdate } from "../../api/admin";
import { ApiFailure } from "../../api/errors";
import type { ListSummary, PublishedList } from "../../api/types";
import { SessionContext, type Session } from "../../app/session";
import {
  UpdatesPane,
  type ApproveUpdate,
  type LoadUpdate,
  type LoadUpdates,
  type RefuseUpdate,
} from "./UpdatesPane";

vi.mock("../../lib/api", async () => ({
  ...(await import("../../test/apiMock")).apiStubs(),
}));

const staff: Session["account"] = {
  kind: "signedIn",
  uid: "mod1",
  displayName: "Danylo",
  photoUrl: null,
};

const summary = (title: string, extra: Partial<ListSummary> = {}): ListSummary => ({
  id: "L1",
  title,
  authorUid: "u2",
  authorName: "Fern",
  authorPhotoUrl: null,
  category: "food",
  itemCount: 3,
  coverImageUrl: null,
  previewImages: ["https://img/a.jpg"],
  tierColors: [],
  updatedAt: 0,
  takeCount: 0,
  ...extra,
});

const held = (id: string, revision: number, extra: Partial<HeldUpdate> = {}): HeldUpdate => ({
  id,
  revision,
  submittedAt: Date.now() - 60_000,
  why: { words: { sexual: 0.7 }, pictures: [] },
  before: summary(`Pizza ${id}`, { id, collageUrl: "https://img/collage.webp" }),
  after: summary(`Pizza ${id} v2`, {
    id,
    itemCount: 4,
    previewImages: ["https://img/a.jpg", "https://img/b.jpg"],
  }),
  publishedBy: { uid: "u2", name: "Fern" },
  ...extra,
});

const whole = (title: string, cards: string[]): PublishedList =>
  ({
    ...summary(title),
    tiers: [{ label: "S", color: "#f00" }],
    items: cards.map((card, at) => ({ id: `i${at}`, title: card, tierIndex: 0 })),
  }) as unknown as PublishedList;

const load = vi.fn<LoadUpdates>();
const loadOne = vi.fn<LoadUpdate>();
const approve = vi.fn<ApproveUpdate>();
const refuse = vi.fn<RefuseUpdate>();

const open = () =>
  render(
    <SessionContext.Provider
      value={{
        account: staff,
        signIn: async () => ({ kind: "cancelled" }),
        signOut: async () => undefined,
        refresh: () => undefined,
      }}
    >
      <UpdatesPane load={load} loadOne={loadOne} approve={approve} refuse={refuse} />
    </SessionContext.Provider>,
  );

// Each Update is a card in the queue; its reasons are a list of their own inside it.
const cards = () =>
  within(screen.getByRole("list", { name: "Updates to check" }))
    .getAllByRole("listitem")
    .filter((item) => item.classList.contains("queue__card"));

beforeEach(() => {
  load.mockReset();
  loadOne.mockReset();
  approve.mockReset();
  refuse.mockReset();
});

describe("UpdatesPane: Updates held for staff (Danylo, 29.11)", () => {
  it("shows each Update with the list as it is and as it would be, and why it waits", async () => {
    load.mockResolvedValue({
      updates: [
        held("a", 3, {
          why: {
            words: null,
            pictures: [
              { name: "p1.webp", adult: "POSSIBLE", racy: "LIKELY", violence: "UNLIKELY" },
            ],
          },
        }),
        held("b", 1),
      ],
    });
    open();
    expect(await screen.findByText("2 updates waiting")).toBeInTheDocument();
    const [first, second] = cards();
    expect(within(first!).getByRole("heading", { name: "Pizza a v2" })).toBeInTheDocument();
    expect(within(first!).getByText("Now")).toBeInTheDocument();
    expect(within(first!).getByText("Pizza a")).toBeInTheDocument();
    expect(within(first!).getByText("Update")).toBeInTheDocument();
    expect(within(first!).getByText("by Fern")).toBeInTheDocument();
    expect(
      within(first!).getByText("Picture: adult possible, racy likely, violence unlikely"),
    ).toBeInTheDocument();
    // The picture on the edge is blurred until staff choose to look.
    const picture = within(first!).getByRole("button", { name: "Show this picture" });
    expect(picture).toHaveAttribute("aria-pressed", "false");
    expect(picture.querySelector("img")?.getAttribute("src")).toContain("published/a/p1.webp");
    await userEvent.click(picture);
    expect(picture).toHaveAttribute("aria-pressed", "true");
    expect(within(second!).getByText("Words: 0.70 sexual")).toBeInTheDocument();
    expect(within(second!).getByRole("link", { name: "Open list" })).toHaveAttribute(
      "href",
      "/l/b",
    );
  });

  it("compares the cards of both versions, read whole when asked", async () => {
    load.mockResolvedValue({ updates: [held("a", 3)] });
    loadOne.mockResolvedValue({
      ...held("a", 3),
      before: whole("Pizza a", ["Margherita", "Marinara"]),
      after: whole("Pizza a v2", ["Margherita", "Marinara", "Hawaiian"]),
    });
    open();
    await userEvent.click(await screen.findByRole("button", { name: "Compare cards" }));
    expect(loadOne).toHaveBeenCalledWith("a");
    expect(await screen.findByText("Margherita, Marinara, Hawaiian")).toBeInTheDocument();
    expect(screen.getByText("Margherita, Marinara")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Hide cards" }));
    expect(screen.queryByText("Margherita, Marinara, Hawaiian")).toBeNull();
  });

  it("approves with the revision looked at, and the Update leaves the queue", async () => {
    load.mockResolvedValue({ updates: [held("a", 3), held("b", 1)] });
    approve.mockResolvedValue();
    open();
    await screen.findByText("2 updates waiting");
    await userEvent.click(within(cards()[0]!).getByRole("button", { name: "Approve update" }));
    expect(approve).toHaveBeenCalledWith("a", 3);
    expect(await screen.findByText("Approved. Everyone sees the update now.")).toBeInTheDocument();
    expect(screen.getByText("1 update waiting")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Pizza a v2" })).toBeNull();
  });

  it("refuses only with a reason, which the author reads; Escape takes it back", async () => {
    load.mockResolvedValue({ updates: [held("a", 3)] });
    refuse.mockResolvedValue();
    open();
    await userEvent.click(await screen.findByRole("button", { name: "Refuse" }));
    const field = screen.getByLabelText("Why? The author will read this.");
    expect(field).toHaveFocus();
    expect(field).toHaveAttribute("maxLength", "500");
    const send = screen.getByRole("button", { name: "Refuse update" });
    expect(send).toBeDisabled();
    await userEvent.type(field, "   ");
    expect(send).toBeDisabled();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByLabelText("Why? The author will read this.")).toBeNull();
    expect(screen.getByRole("button", { name: "Refuse" })).toHaveFocus();

    await userEvent.click(screen.getByRole("button", { name: "Refuse" }));
    await userEvent.type(screen.getByLabelText("Why? The author will read this."), " Nudity ");
    await userEvent.click(screen.getByRole("button", { name: "Refuse update" }));
    expect(refuse).toHaveBeenCalledWith("a", "Nudity", 3);
    expect(
      await screen.findByText("Refused. Everyone still sees the list as it was."),
    ).toBeInTheDocument();
    expect(screen.getAllByText("No updates waiting").length).toBeGreaterThan(0);
  });

  it("reads the queue again when the author sent a newer Update meanwhile", async () => {
    load
      .mockResolvedValueOnce({ updates: [held("a", 3)] })
      .mockResolvedValueOnce({ updates: [held("a", 4)] });
    approve.mockRejectedValueOnce(new ApiFailure({ kind: "updateChanged", revision: 4 }));
    approve.mockResolvedValueOnce();
    open();
    await userEvent.click(await screen.findByRole("button", { name: "Approve update" }));
    expect(
      await screen.findByText("The author sent a newer update. Look at it again."),
    ).toBeInTheDocument();
    await waitFor(() => expect(load).toHaveBeenCalledTimes(2));
    await userEvent.click(await screen.findByRole("button", { name: "Approve update" }));
    expect(approve).toHaveBeenLastCalledWith("a", 4);
  });

  it("keeps a failed decision to try again, the reason and all", async () => {
    load.mockResolvedValue({ updates: [held("a", 3)] });
    refuse.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce();
    open();
    await userEvent.click(await screen.findByRole("button", { name: "Refuse" }));
    await userEvent.type(screen.getByLabelText("Why? The author will read this."), "Gore");
    await userEvent.click(screen.getByRole("button", { name: "Refuse update" }));
    const bar = await screen.findByRole("alert");
    await userEvent.click(within(bar).getByRole("button", { name: "Try again" }));
    expect(refuse).toHaveBeenNthCalledWith(2, "a", "Gore", 3);
    expect(
      await screen.findByText("Refused. Everyone still sees the list as it was."),
    ).toBeInTheDocument();
  });

  it("says when nothing waits, and when the queue could not be read", async () => {
    load.mockResolvedValueOnce({ updates: [] });
    const { unmount } = open();
    expect(
      await screen.findByText(/Updates with words or pictures worth a look/),
    ).toBeInTheDocument();
    unmount();
    load.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce({ updates: [] });
    open();
    expect(await screen.findByText("Couldn’t load the updates waiting.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(
      await screen.findByText(/Updates with words or pictures worth a look/),
    ).toBeInTheDocument();
  });
});

import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ListNotes } from "../../api/listNotes";
import type { PublishedList } from "../../api/types";
import { listTexts } from "./cardTexts";
import { useListTexts } from "./useCardTexts";

const mocks = vi.hoisted(() => ({
  loadListAsWritten: vi.fn<(id: string) => Promise<PublishedList>>(),
  loadListNotes: vi.fn<(id: string) => Promise<ListNotes>>(),
}));
vi.mock("../../lib/api", async () => ({
  ...(await import("../../test/apiMock")).apiStubs(),
  ...mocks,
}));

const list = {
  tiers: [{ label: "S", caption: null, colorLight: "#b03a32", colorDark: "#f1948c" }],
  items: Array.from({ length: 9 }, (_, at) => ({
    title: `Film ${at}`,
    imageUrl: at === 0 ? "https://img.test/0.png" : null,
    tierIndex: at === 8 ? null : 0,
  })),
  notes: { version: 2, cards: [0, 1, 2, 3, 4, 5, 8] },
} as unknown as PublishedList;
const notes: ListNotes = {
  version: 2,
  notes: [0, 1, 2, 3, 4, 5, 8].map((at) => ({ at, text: `Words ${at}` })),
};

function Entry({ id = "L1", count, blurred }: { id?: string; count?: number; blurred?: boolean }) {
  const { ready, block } = useListTexts(id, count, blurred);
  return (
    <>
      {block}
      <button disabled={!ready}>Approve</button>
    </>
  );
}

beforeEach(() => {
  mocks.loadListAsWritten.mockResolvedValue(list);
  mocks.loadListNotes.mockResolvedValue(notes);
});
afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe("the words on the cards of a list in a queue", () => {
  it("asks for none where the list shows none", () => {
    render(<Entry />);
    expect(screen.getByRole("button", { name: "Approve" })).toBeEnabled();
    expect(mocks.loadListNotes).not.toHaveBeenCalled();
  });

  it("shows five of them and how many there are, and the rest when asked", async () => {
    render(<Entry count={7} />);
    expect(screen.getByText("Card texts · 7")).toBeVisible();
    expect(screen.getByRole("button", { name: "Approve" })).toBeDisabled();
    expect(await screen.findByText("Words 0")).toBeVisible();
    expect(screen.getByRole("button", { name: "Approve" })).toBeEnabled();
    expect(screen.queryByText("Words 5")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Show 2 more" }));
    expect(screen.getByText("Words 8").closest("li")).toHaveTextContent("Film 8Words 8");
  });

  it("cuts long words after six lines, and shows them whole when asked", async () => {
    vi.spyOn(Element.prototype, "scrollHeight", "get").mockReturnValue(300);
    vi.spyOn(Element.prototype, "clientHeight", "get").mockReturnValue(120);
    mocks.loadListNotes.mockResolvedValue({ version: 2, notes: [{ at: 1, text: "Long words" }] });
    render(<Entry count={1} />);
    const words = await screen.findByText("Long words");
    expect(words).toHaveClass("card-texts__words--cut");
    await userEvent.click(screen.getByRole("button", { name: "Show the whole text" }));
    expect(words).not.toHaveClass("card-texts__words--cut");
    vi.restoreAllMocks();
  });

  it("waits for the entry to be on the screen", async () => {
    let seen: (entries: { isIntersecting: boolean }[]) => void = () => undefined;
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        constructor(callback: typeof seen) {
          seen = callback;
        }
        observe() {}
        disconnect() {}
      },
    );
    render(<Entry count={7} />);
    act(() => seen([{ isIntersecting: false }]));
    expect(mocks.loadListNotes).not.toHaveBeenCalled();
    act(() => seen([{ isIntersecting: true }]));
    await waitFor(() => expect(mocks.loadListNotes).toHaveBeenCalledExactlyOnceWith("L1"));
    expect(await screen.findByText("Words 0")).toBeVisible();
  });

  it("keeps a picture blurred where the queue's are", async () => {
    render(<Entry count={7} blurred />);
    await screen.findByText("Words 0");
    expect(document.querySelectorAll(".card-texts__poster--blurred")).toHaveLength(1);
  });

  it("puts no words of another version on the cards", () => {
    expect(() => listTexts(list, { ...notes, version: 3 })).toThrow();
  });
});

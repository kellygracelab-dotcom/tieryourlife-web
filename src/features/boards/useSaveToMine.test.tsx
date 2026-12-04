import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import type { PublishedList } from "../../api/types";
import { GUEST, SessionContext, type Session } from "../../app/session";
import type { Account } from "../../lib/account";
import { memoryStore } from "../../lib/storage";
import { usage } from "../../lib/usage";
import type { SnackbarNotice } from "../../ui/Snackbar";
import type { Rows } from "../tierboard/model";
import { mineOfCopy } from "./listCopies";
import { itemsIn, liveItems, poolTier, rankedTiers, type Board } from "./model";
import { boardsRepository, type BoardsRepository } from "./repository";
import { useSaveToMine, type Shown } from "./useSaveToMine";

const list = (cover: string | null = null): PublishedList => ({
  id: "L1",
  title: "Albums",
  authorUid: "u1",
  authorName: "danylo",
  authorPhotoUrl: null,
  category: "music",
  itemCount: 3,
  coverImageUrl: cover,
  previewImages: [],
  tierColors: [],
  updatedAt: 9,
  takeCount: 0,
  tiers: [
    { label: "S", caption: null, colorLight: "#b03a32", colorDark: "#f1948c" },
    { label: "A", caption: null, colorLight: "#b03a32", colorDark: "#f1948c" },
  ],
  items: [
    { title: "A", imageUrl: "https://img/a.jpg", tierIndex: 0 },
    { title: "B", imageUrl: null, tierIndex: 1 },
    { title: "C", imageUrl: null, tierIndex: null },
  ],
});

const author = (of: PublishedList): Shown => ({
  whose: "author",
  rows: [[0], [1]],
  tiers: of.tiers,
});
const mine = (of: PublishedList, rows: Rows | null, poolOrder?: readonly number[]): Shown => ({
  whose: "mine",
  rows,
  tiers: of.tiers,
  ...(poolOrder === undefined ? {} : { poolOrder }),
});

/** The list with a fourth card, so the pool can hold three in an order of one's own. */
const four = (): PublishedList => {
  const of = list();
  return {
    ...of,
    itemCount: 4,
    items: [...of.items, { title: "D", imageUrl: null, tierIndex: null }],
  };
};

const signedIn: Account = { kind: "signedIn", uid: "me", displayName: null, photoUrl: null };

function Harness({
  of,
  shown,
  repository,
  notify,
  take,
}: {
  of: PublishedList;
  shown: Shown;
  repository: BoardsRepository;
  notify: (notice: SnackbarNotice) => void;
  take: () => Promise<void>;
}) {
  const saving = useSaveToMine(of, shown, notify, { repository, now: () => 7, take });
  return (
    <button type="button" onClick={saving.start}>
      {saving.saved ? "Saved" : "Save"}
    </button>
  );
}

function show(
  of: PublishedList,
  shown: Shown,
  repository = boardsRepository(memoryStore()),
  account: Account = GUEST,
) {
  const notify = vi.fn<(notice: SnackbarNotice) => void>();
  const take = vi.fn(async () => undefined);
  const session: Session = {
    account,
    signIn: () => Promise.resolve({ kind: "failed", code: "no-session" }),
    signOut: () => Promise.resolve(),
    refresh: () => undefined,
  };
  const page = (next: Shown) => (
    <SessionContext.Provider value={session}>
      <MemoryRouter>
        <Routes>
          <Route
            path="/"
            element={
              <Harness of={of} shown={next} repository={repository} notify={notify} take={take} />
            }
          />
          <Route path="/b/:uid" element={<h1>the board</h1>} />
        </Routes>
      </MemoryRouter>
    </SessionContext.Provider>
  );
  const { rerender, unmount } = render(page(shown));
  return { repository, notify, take, unmount, rerender: (next: Shown) => rerender(page(next)) };
}

const titlesIn = (board: Board) => [
  ...rankedTiers(board).map((tier) => itemsIn(board, tier.uid).map((item) => item.title)),
  itemsIn(board, poolTier(board)!.uid).map((item) => item.title),
];

describe("useSaveToMine", () => {
  it("saves the author's arrangement on Author, with the list's cover, and then reads Saved and opens it", async () => {
    const { repository, notify, take } = show(
      list("https://img/cover.jpg"),
      author(list()),
      undefined,
      signedIn,
    );
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    const [board] = repository.all();
    expect(titlesIn(board!)).toEqual([["A"], ["B"], ["C"]]);
    expect(board).toMatchObject({
      takenFrom: "L1",
      authorName: "danylo",
      coverImageUrl: "https://img/cover.jpg",
      coverImageUrls: ["https://img/cover.jpg"],
    });
    expect(take).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({ text: "Saved to your lists.", action: expect.anything() }),
    );
    // No question asked, no second copy: the button opens the board now.
    expect(screen.queryByRole("dialog")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Saved" }));
    expect(screen.getByRole("heading", { name: "the board" })).toBeInTheDocument();
    expect(repository.all()).toHaveLength(1);
  });

  it("leaves a list without a cover to its cards' collage", async () => {
    const { repository } = show(list(), mine(list(), null));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(repository.all()[0]).toMatchObject({ coverImageUrl: null, coverImageUrls: [] });
    expect(titlesIn(repository.all()[0]!)).toEqual([[], [], ["A", "B", "C"]]);
  });

  it("makes one board of a list however often Save is pressed, and puts what is shown on it", async () => {
    const of = list();
    const step = vi.spyOn(usage, "step");
    const count = vi.spyOn(usage, "count");
    onTestFinished(() => {
      vi.restoreAllMocks();
    });
    const { repository, notify, take, rerender } = show(of, mine(of, [[2], []]));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(repository.all()).toHaveLength(1);
    // A board of one's own, taken from the list to rank it.
    expect(step.mock.calls).toEqual([["first_board"]]);
    expect(count.mock.calls).toEqual([["board.ranked"]]);
    const uid = repository.all()[0]!.uid;
    expect(titlesIn(repository.all()[0]!)).toEqual([["C"], [], ["A", "B"]]);
    expect(screen.getByRole("button", { name: "Saved" })).toBeInTheDocument();

    // Mine moved on: Save again updates the same board, with a way back.
    rerender(mine(of, [[2, 0], [1]]));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(repository.all()).toHaveLength(1);
    expect(repository.all()[0]!.uid).toBe(uid);
    expect(titlesIn(repository.all()[0]!)).toEqual([["C", "A"], ["B"], []]);
    expect(take).toHaveBeenCalledTimes(1);
    // The same board: no second one made.
    expect(count).toHaveBeenCalledTimes(1);
    const undo = notify.mock.calls.at(-1)![0].action!;
    expect(undo.text).toBe("Undo");
    undo.onClick();
    expect(titlesIn(repository.get(uid)!)).toEqual([["C"], [], ["A", "B"]]);

    // The author's arrangement on the switch goes on the same board too.
    rerender(author(of));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(repository.all()).toHaveLength(1);
    expect(titlesIn(repository.get(uid)!)).toEqual([["A"], ["B"], ["C"]]);
  });

  it("makes no second board on a double click: the second click opens the first", async () => {
    const of = list();
    const { repository, take } = show(of, mine(of, [[2], []]));
    await userEvent.dblClick(screen.getByRole("button", { name: "Save" }));
    expect(repository.all()).toHaveLength(1);
    expect(take).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("heading", { name: "the board" })).toBeInTheDocument();
  });

  it("opens a board the person made their own (a card added) rather than putting the list over it", async () => {
    const of = list();
    const { repository, rerender } = show(of, mine(of, [[0], []]));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    const board = repository.all()[0]!;
    const pool = poolTier(board)!;
    repository.save({
      ...board,
      items: [
        ...board.items,
        { ...liveItems(board)[0]!, uid: "extra", title: "Mine", tierUid: pool.uid, position: 9 },
      ],
    });
    rerender(author(of));
    expect(screen.getByRole("button", { name: "Saved" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Saved" }));
    expect(screen.getByRole("heading", { name: "the board" })).toBeInTheDocument();
    expect(liveItems(repository.get(board.uid)!)).toHaveLength(4);
  });

  it("reuses a copy already in one's lists, one made on another visit or device", async () => {
    const of = list();
    const first = show(of, author(of));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    const repository = first.repository;
    first.rerender(mine(of, [[1], [0]]));
    // A later visit: a fresh page over the same boards.
    const again = show(of, mine(of, [[1], [0]]), repository);
    await userEvent.click(screen.getAllByRole("button", { name: "Save" }).at(-1)!);
    expect(repository.all()).toHaveLength(1);
    expect(again.take).not.toHaveBeenCalled();
  });
  it("saves a move made only inside the pool over the copy, and reads Saved once the copy holds it (audit WB17: W12)", async () => {
    const of = four();
    const { repository, rerender, unmount } = show(of, mine(of, [[0], []], [1, 2, 3]));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    const uid = repository.all()[0]!.uid;
    expect(titlesIn(repository.get(uid)!)).toEqual([["A"], [], ["B", "C", "D"]]);

    // Two pool cards swapped, nothing else: the copy does not hold that yet.
    rerender(mine(of, [[0], []], [1, 3, 2]));
    expect(screen.getByRole("button", { name: "Save" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(repository.all()).toHaveLength(1);
    expect(titlesIn(repository.get(uid)!)).toEqual([["A"], [], ["B", "D", "C"]]);
    expect(screen.getByRole("button", { name: "Saved" })).toBeInTheDocument();

    // The copy read anew, as its board and Mine open it: the same rows and pool.
    expect(mineOfCopy(repository.get(uid)!, of)).toEqual({ rows: [[0], []], poolOrder: [1, 3, 2] });
    unmount();
    show(of, mine(of, [[0], []], [1, 3, 2]), repository);
    expect(screen.getByRole("button", { name: "Saved" })).toBeInTheDocument();
  });

  it("saves the pool's new order together with a move into a tier on a repeated Save (audit WB17: W12)", async () => {
    const of = four();
    const { repository, rerender, unmount } = show(of, mine(of, [[0], []], [1, 2, 3]));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    const uid = repository.all()[0]!.uid;

    // C goes into A, and D moves in front of B in the pool.
    rerender(mine(of, [[0], [2]], [3, 1]));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(titlesIn(repository.get(uid)!)).toEqual([["A"], ["C"], ["D", "B"]]);
    expect(screen.getByRole("button", { name: "Saved" })).toBeInTheDocument();
    expect(mineOfCopy(repository.get(uid)!, of)).toEqual({ rows: [[0], [2]], poolOrder: [3, 1] });
    unmount();
    show(of, mine(of, [[0], [2]], [3, 1]), repository);
    expect(screen.getByRole("button", { name: "Saved" })).toBeInTheDocument();
  });

  it("keeps the pool's order on a guest's first Save, and tells the guest the copy is in this browser (audit WB17: W12)", async () => {
    const of = four();
    const { repository, notify, rerender } = show(of, mine(of, [[0], []], [3, 1, 2]));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(titlesIn(repository.all()[0]!)).toEqual([["A"], [], ["D", "B", "C"]]);
    expect(screen.getByRole("button", { name: "Saved" })).toBeInTheDocument();
    expect(notify).toHaveBeenLastCalledWith(
      expect.objectContaining({
        text: "Saved to your lists. Only this browser has it: sign in to keep it on every device.",
        action: expect.objectContaining({ text: "Open" }),
      }),
    );

    // The repeat goes on the same board in this browser: said once is enough.
    rerender(mine(of, [[0], []], [1, 2, 3]));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(titlesIn(repository.all()[0]!)).toEqual([["A"], [], ["B", "C", "D"]]);
    expect(notify).toHaveBeenLastCalledWith(
      expect.objectContaining({ text: "Saved to your lists." }),
    );
  });
});

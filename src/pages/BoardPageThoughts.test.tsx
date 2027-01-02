import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiFailure } from "../api/errors";
import type { NotesChange, NotesToSend, OwnListNote, OwnListNotes } from "../api/listNotes";
import type { PublishedList } from "../api/types";
import { SessionContext, type Session } from "../app/session";
import type { PublishingDeps } from "../features/boards/BoardSettings";
import {
  addToPool,
  arrangeItems,
  liveItems,
  newBoard,
  setDisplayMode,
  type Board,
} from "../features/boards/model";
import { setNote } from "../features/boards/notes";
import { boardsRepository, type BoardsRepository } from "../features/boards/repository";
import { resetThoughtsForTests } from "../features/boards/thoughtsKept";
import { loadPlayScreens } from "../features/play/usePlay";
import { memoryStore } from "../lib/storage";
import { BoardPage } from "./BoardPage";

/*
 * Who sees the words on the cards of a list that is out (DESIGN «Показать мои
 * мысли», 1 to 3), against a server that keeps to the contract: nothing goes
 * out nobody was asked about, and nothing is said done before it is.
 */

vi.mock("../lib/api", async () => (await import("../test/apiMock")).apiStubs());
vi.mock("../lib/firebase", () => ({
  getFirebaseAuth: () => ({
    currentUser: { uid: "me", isAnonymous: false, getIdToken: () => Promise.resolve("t") },
  }),
}));

const member: Session["account"] = {
  kind: "signedIn",
  uid: "me",
  displayName: "Danylo",
  photoUrl: null,
};

/** Films, out as they are; the words are by the cards' names. */
const films = (notes: Record<string, string>, out = true): Board => {
  let n = 0;
  const next = () => `u${n++}`;
  const made = addToPool(
    newBoard("films", "Films", 100, next),
    ["Ex Machina", "The Witch", "Climax", "Heat", "Alien"].map((title) => ({
      title,
      imageUrl: null,
    })),
    100,
    next,
  );
  const board = arrangeItems(made, [[liveItems(made)[1]!.uid], [], [], [], []], 100);
  return liveItems(made).reduce(
    (now, { uid, title }) => setNote(now, uid, notes[title] ?? "", 200),
    {
      ...board,
      category: "film_tv",
      ...(out
        ? { publishedId: "L1", publishedEditedAt: 100, editedAt: 100, publishedRevision: 1 }
        : {}),
      authorName: "Danylo",
    } as Board,
  );
};
const uidOf = (board: Board, title: string) =>
  board.items.find((item) => item.title === title)!.uid;

/** The server's side of the words, as the contract has it. */
function server(start: Partial<OwnListNotes> = {}) {
  const now: OwnListNotes = {
    version: 1,
    show: null,
    hidden: [],
    notes: [],
    waiting: null,
    ...start,
  };
  let revision = 1;
  const sent: (NotesToSend | undefined)[] = [];
  const changes: NotesChange[] = [];
  const fails = { change: false, send: false, load: false };
  const without = (notes: OwnListNote[]) =>
    now.show === true ? notes.filter((note) => !now.hidden.includes(note.card)) : [];
  const take = (notes: NotesToSend | undefined) => {
    sent.push(notes);
    if (fails.send) {
      return Promise.reject(new ApiFailure({ kind: "invalid", detail: null, code: null }));
    }
    revision += 1;
    if (notes !== undefined) {
      if (notes.show !== undefined) now.show = notes.show;
      now.hidden = [...new Set([...now.hidden, ...(notes.hide ?? [])])];
      now.notes = without(notes.cards);
      now.version += 1;
    }
    return Promise.resolve({
      id: "L1",
      revision,
      topicId: null,
      outcome: "updated" as const,
      ...(now.show === null
        ? {}
        : {
            notes: {
              version: now.version,
              show: now.show,
              cards: now.notes.map((note) => note.at),
              hidden: [...now.hidden],
            },
          }),
    });
  };
  const publishing: PublishingDeps = {
    publish: vi.fn((request) => take(request.notes)),
    republish: vi.fn((_id, request) => take(request.notes)),
    unpublish: vi.fn(() => Promise.resolve()),
    loadOriginal: () => Promise.reject(new Error("not here")),
    readList: () => Promise.resolve({} as PublishedList),
    thoughts: {
      load: vi.fn(() =>
        fails.load ? Promise.reject(new Error("away")) : Promise.resolve(structuredClone(now)),
      ),
      change: vi.fn((_id, change) => {
        changes.push(change);
        if (fails.change) return Promise.reject(new ApiFailure({ kind: "unavailable" }));
        if ("version" in change && change.version !== now.version) {
          return Promise.reject(
            new ApiFailure({
              kind: "notesChanged",
              choice: { version: now.version, show: now.show, hidden: now.hidden },
            }),
          );
        }
        if ("show" in change) now.show = change.show;
        if ("hide" in change) now.hidden = [...now.hidden, ...change.hide];
        if ("unhide" in change) {
          now.hidden = now.hidden.filter((card) => !change.unhide!.includes(card));
        }
        now.notes = without(now.notes);
        now.version += 1;
        return Promise.resolve({ version: now.version, show: now.show, hidden: [...now.hidden] });
      }),
    },
  };
  return { now, sent, changes, fails, publishing };
}

let clock = 1000;
const open = async (board: Board, publishing: PublishingDeps) => {
  const repository = boardsRepository(memoryStore());
  repository.save(board);
  const router = createMemoryRouter(
    [
      {
        path: "/b/:uid",
        element: (
          <BoardPage
            repository={repository}
            now={() => ++clock}
            publishing={publishing}
            houseStore={memoryStore()}
            houseRepository={boardsRepository(memoryStore())}
          />
        ),
      },
    ],
    { initialEntries: ["/b/films"] },
  );
  render(
    <SessionContext.Provider
      value={{
        account: member,
        signIn: () => Promise.resolve({ kind: "cancelled" }),
        signOut: () => Promise.resolve(),
        refresh: () => undefined,
      }}
    >
      <RouterProvider router={router} />
    </SessionContext.Provider>,
  );
  if (board.publishedId !== null) {
    await waitFor(() => expect(publishing.thoughts!.load).toHaveBeenCalled());
  }
  return repository;
};

const edit = (repository: BoardsRepository) => {
  const board = repository.get("films")!;
  repository.save({ ...board, title: `Films ${++clock}`, editedAt: clock });
};
const header = () => document.querySelector<HTMLButtonElement>(".list-head .publish-button");
const update = async () => {
  await waitFor(() => expect(header()).toHaveAccessibleName("Update"));
  await userEvent.click(header()!);
};
const question = (name: string) => screen.findByRole("dialog", { name });
const FIRST = "Show your thoughts in this list?";
const textsOf = (notes: NotesToSend | undefined) => notes?.cards.map((note) => note.text);
const openCard = (name: string) =>
  userEvent.dblClick(screen.getByRole("button", { name: new RegExp(`^${name}`) }));
const openSettings = async () => {
  await userEvent.click(screen.getByLabelText("More about this list"));
  await userEvent.click(screen.getByRole("button", { name: "Publishing settings" }));
};

/** The window a copy goes out from, and its one button. */
const openPublishOf = async () => {
  await waitFor(() => expect(header()).not.toBeNull());
  await userEvent.click(header()!);
  const box = within(await screen.findByRole("dialog"));
  expect(box.queryByRole("switch")).toBeNull();
  const buttons = box.getAllByRole("button");
  await userEvent.click(buttons[buttons.length - 1]!);
};

beforeAll(async () => {
  await loadPlayScreens();
});
beforeEach(() => {
  resetThoughtsForTests();
  localStorage.clear();
  sessionStorage.clear();
});

describe("the first words on a list that is out", () => {
  it("are asked about by Update, and go out with it once shown", async () => {
    const { publishing, sent, changes } = server();
    edit(await open(films({ "The Witch": "Cold", Heat: "Loud" }), publishing));
    await update();
    const asked = within(await question(FIRST));
    expect(asked.getByRole("heading", { name: FIRST })).toHaveFocus();
    expect(asked.getByText("Cold")).toBeInTheDocument();
    expect(sent).toEqual([]);
    await userEvent.click(asked.getByRole("button", { name: "Show" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(changes).toEqual([{ show: true, version: 1 }]);
    expect(textsOf(sent[0])).toEqual(["Cold", "Loud"]);
    expect(screen.queryByRole("dialog")).toBeNull();
    // Out, and nothing left to send.
    await waitFor(() => expect(header()).not.toHaveAccessibleName("Update"));
  });

  it("stay home on Keep to myself: the list goes without them and is not asked about again", async () => {
    const { publishing, sent, changes } = server();
    const repository = await open(films({ "The Witch": "Cold" }), publishing);
    edit(repository);
    await update();
    await userEvent.click(
      within(await question(FIRST)).getByRole("button", { name: "Keep to myself" }),
    );
    await waitFor(() => expect(sent).toEqual([undefined]));
    expect(changes).toEqual([{ show: false }]);
    await waitFor(() => expect(header()?.getAttribute("aria-busy") ?? null).toBeNull());
    edit(repository);
    await update();
    await waitFor(() => expect(sent).toEqual([undefined, undefined]));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("closed, by the cross or Escape, sends nothing and asks again the next time", async () => {
    const { publishing, sent, changes } = server();
    edit(await open(films({ "The Witch": "Cold" }), publishing));
    await update();
    await userEvent.click(within(await question(FIRST)).getByRole("button", { name: "Close" }));
    await update();
    await question(FIRST);
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect([sent, changes]).toEqual([[], []]);
    await waitFor(() => expect(header()).toHaveAccessibleName("Update"));
  });

  it("are not a reason for Update by themselves", async () => {
    const { publishing } = server();
    await open(films({ "The Witch": "Cold" }), publishing);
    await new Promise((done) => setTimeout(done, 20));
    expect(header()).toBeNull();
  });

  it("say when the choice did not get to the server, and nothing went out", async () => {
    const { publishing, sent, fails } = server();
    edit(await open(films({ "The Witch": "Cold" }), publishing));
    await update();
    fails.change = true;
    const asked = within(await question(FIRST));
    await userEvent.click(asked.getByRole("button", { name: "Show" }));
    expect(await asked.findByRole("alert")).toHaveTextContent("Couldn’t save this.");
    expect(sent).toEqual([]);
    fails.change = false;
    await userEvent.click(asked.getByRole("button", { name: "Show" }));
    await waitFor(() => expect(textsOf(sent[0])).toEqual(["Cold"]));
  });

  it("close with nothing sent where another device chose meanwhile", async () => {
    const { publishing, sent, now } = server();
    edit(await open(films({ "The Witch": "Cold" }), publishing));
    await update();
    const asked = within(await question(FIRST));
    Object.assign(now, { version: 7, show: false });
    await userEvent.click(asked.getByRole("button", { name: "Show" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(await screen.findByText(/You changed this on another device/)).toBeInTheDocument();
    expect(sent).toEqual([]);
  });

  it("go without a word about them where the server does not say how it stands", async () => {
    const { publishing, sent, fails } = server();
    fails.load = true;
    edit(await open(films({ "The Witch": "Cold" }), publishing));
    await update();
    await waitFor(() => expect(sent).toEqual([undefined]));
  });

  it("are asked about once, though the Update after the answer did not go through", async () => {
    const { publishing, sent, changes, fails } = server();
    edit(await open(films({ "The Witch": "Cold" }), publishing));
    await update();
    fails.send = true;
    await userEvent.click(within(await question(FIRST)).getByRole("button", { name: "Show" }));
    const again = await screen.findByRole("button", { name: "Try again" }, { timeout: 8000 });
    fails.send = false;
    const tried = sent.length;
    await userEvent.click(again);
    await waitFor(() => expect(sent.length).toBeGreaterThan(tried));
    expect(textsOf(sent.at(-1))).toEqual(["Cold"]);
    expect(changes).toHaveLength(1);
  }, 15_000);
});

describe("words on a list that shows them", () => {
  const shown = (notes: Record<string, string>, out: Record<string, string>) => {
    const board = films(notes);
    const placed = Object.entries(out).map(([title, text], at) => ({
      at,
      card: uidOf(board, title),
      text,
    }));
    return { board, ...server({ show: true, version: 3, notes: placed }) };
  };

  it("corrected, make Update and go without a question", async () => {
    const { board, publishing, sent } = shown({ "The Witch": "Warm" }, { "The Witch": "Cold" });
    await open(board, publishing);
    await update();
    await waitFor(() => expect(textsOf(sent[0])).toEqual(["Warm"]));
    expect(screen.queryByRole("dialog")).toBeNull();
    await waitFor(() => expect(header()?.getAttribute("aria-busy") ?? null).toBeNull());
  });

  it("new, are asked about; kept, they are hidden with the same Update", async () => {
    const { board, publishing, sent, now } = shown(
      { "The Witch": "Cold", Heat: "Loud", Alien: "Dark" },
      { "The Witch": "Cold" },
    );
    await open(board, publishing);
    await update();
    const asked = within(await question("Everyone will see 2 new thoughts"));
    expect(asked.queryByText("Cold")).toBeNull();
    await userEvent.click(asked.getByRole("button", { name: "Keep to myself" }));
    await waitFor(() => expect(textsOf(sent[0])).toEqual(["Cold"]));
    expect(sent[0]!.hide).toEqual([uidOf(board, "Heat"), uidOf(board, "Alien")]);
    expect(now.hidden).toHaveLength(2);
  });

  it("names three cards and counts the rest", async () => {
    const { board, publishing } = shown(
      { "Ex Machina": "a", "The Witch": "b", Climax: "c", Heat: "d", Alien: "e" },
      {},
    );
    await open(board, publishing);
    await update();
    const asked = within(await question("Everyone will see 5 new thoughts"));
    expect(asked.getAllByRole("listitem")).toHaveLength(4);
    expect(asked.getByText("and 2 more")).toBeInTheDocument();
  });

  it("are hidden from the card's page at once, and said hidden only once the server did it", async () => {
    const { board, publishing, changes, fails } = shown(
      { "The Witch": "Cold" },
      { "The Witch": "Cold" },
    );
    await open(board, publishing);
    await openCard("The Witch");
    const page = within(screen.getByRole("dialog", { name: "The Witch" }));
    expect(page.getByText("Everyone sees this")).toBeInTheDocument();
    fails.change = true;
    await userEvent.click(page.getByRole("button", { name: /^Hide your text/ }));
    expect(await page.findByText("Couldn’t hide it. Everyone still sees this")).toBeInTheDocument();
    expect(page.queryByText("Hidden from others")).toBeNull();
    fails.change = false;
    await userEvent.click(page.getByText("Try again"));
    expect(await page.findByText("Hidden from others")).toBeInTheDocument();
    expect(changes.at(-1)).toEqual({ hide: [uidOf(board, "The Witch")] });
    // Shown again, it waits for an Update, which asks about it as about a new one.
    await userEvent.click(page.getByRole("button", { name: /^Show your text/ }));
    expect(await page.findByText("Everyone will see this after you update")).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    await update();
    await question("Everyone will see 1 new thought");
  });

  it("say who will read them all the while they are written", async () => {
    const { board, publishing } = shown({ "The Witch": "Cold" }, { "The Witch": "Cold" });
    await open(board, publishing);
    await openCard("Heat");
    const page = within(screen.getByRole("dialog", { name: "Heat" }));
    expect(page.getByText("Everyone will see this after you update")).toBeInTheDocument();
    expect(page.queryByRole("button", { name: /^Hide/ })).toBeNull();
    await userEvent.click(page.getByRole("button", { name: "Your thoughts on Heat" }));
    await userEvent.type(page.getByRole("textbox"), "Loud");
    await new Promise((done) => setTimeout(done, 400));
    expect(page.getByText("Everyone will see this after you update")).toBeInTheDocument();
    expect(page.queryByText("Saved")).toBeNull();
  });

  it("are turned off in Publishing settings once the server says so", async () => {
    const { board, publishing, changes, fails } = shown(
      { "The Witch": "Cold", Heat: "Loud" },
      { "The Witch": "Cold" },
    );
    await open(board, publishing);
    await openSettings();
    const toggle = screen.getByRole("switch", { name: "Show my thoughts" });
    expect(toggle).toBeChecked();
    expect(toggle).toHaveAccessibleDescription(
      "Everyone sees the text on 1 card. The text on 1 card goes out with the next update.",
    );
    fails.change = true;
    await userEvent.click(toggle);
    expect(await screen.findByText(/^Couldn’t turn it off/)).toBeInTheDocument();
    expect(toggle).toBeChecked();
    fails.change = false;
    await userEvent.click(toggle);
    await waitFor(() => expect(toggle).not.toBeChecked());
    expect(changes.at(-1)).toEqual({ show: false });
    expect(toggle).toHaveAccessibleDescription("2 cards have text. Only you see it.");
  });

  it("asks from the window's own Update, in its place", async () => {
    const { board, publishing, sent } = shown({ "The Witch": "Cold" }, {});
    await open(board, publishing);
    await openSettings();
    await userEvent.click(
      within(screen.getByRole("dialog", { name: "Films" })).getByRole("button", { name: "Update" }),
    );
    const asked = within(await question("Everyone will see 1 new thought"));
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    await userEvent.click(asked.getByRole("button", { name: "Update" }));
    await waitFor(() => expect(textsOf(sent[0])).toEqual(["Cold"]));
  });
});

describe("Show to others on a card's page", () => {
  it("says the list will update, and does it with every card's words but the hidden", async () => {
    const board = films({ "The Witch": "Cold", Heat: "Loud", Alien: "Dark" });
    const { publishing, sent, changes } = server({
      show: false,
      version: 4,
      hidden: [uidOf(board, "Heat"), uidOf(board, "Alien")],
    });
    await open(board, publishing);
    await openCard("Heat");
    const page = within(screen.getByRole("dialog", { name: "Heat" }));
    expect(page.getByText("Only you see this")).toBeInTheDocument();
    await userEvent.click(page.getByText("Show to others"));
    const asked = within(await question(FIRST));
    expect(
      asked.getByText("The list will update, and everyone will see the text on 2 cards."),
    ).toBeInTheDocument();
    await userEvent.click(asked.getByRole("button", { name: "Cancel" }));
    expect([sent, changes]).toEqual([[], []]);

    await userEvent.click(page.getByText("Show to others"));
    await userEvent.click(within(await question(FIRST)).getByRole("button", { name: "Show" }));
    await waitFor(() => expect(textsOf(sent[0])).toEqual(["Cold", "Loud"]));
    expect(changes).toEqual([{ show: true, version: 4, unhide: [uidOf(board, "Heat")] }]);
    expect(await page.findByText("Everyone sees this")).toBeInTheDocument();
  });

  it("closes where another device chose meanwhile, and says so on the page under it", async () => {
    const { publishing, sent, now } = server({ show: false });
    await open(films({ Heat: "Loud" }), publishing);
    await openCard("Heat");
    const page = within(screen.getByRole("dialog", { name: "Heat" }));
    await userEvent.click(await page.findByText("Show to others"));
    const asked = within(await question(FIRST));
    Object.assign(now, { version: 9, show: true });
    await userEvent.click(asked.getByRole("button", { name: "Show" }));
    expect(await page.findByText(/You changed this on another device/)).toBeVisible();
    expect(screen.queryByRole("dialog", { name: FIRST })).toBeNull();
    expect(screen.getAllByText(/You changed this on another device/)).toHaveLength(1);
    expect(sent).toEqual([]);
  });

  it("is not offered on a list that is not out", async () => {
    const { publishing } = server();
    await open(films({ Heat: "Loud" }, false), publishing);
    await openCard("Heat");
    const page = within(screen.getByRole("dialog", { name: "Heat" }));
    expect(page.getByText("Only you see this")).toBeInTheDocument();
    expect(page.queryByText("Show to others")).toBeNull();
  });
});

describe("what was answered", () => {
  const MORE = "Everyone will see 1 new thought";
  const answerMore = async (word: "Update" | "Keep to myself") =>
    userEvent.click(within(await question(MORE)).getByRole("button", { name: word }));
  const tryAgain = () => screen.findByRole("button", { name: "Try again" }, { timeout: 8000 });

  it("is sent by Try again after Show to others, asked nothing more", async () => {
    const { publishing, sent, fails } = server({ show: false });
    await open(films({ Heat: "Loud" }), publishing);
    await openCard("Heat");
    const page = within(screen.getByRole("dialog", { name: "Heat" }));
    await userEvent.click(await page.findByText("Show to others"));
    fails.send = true;
    await userEvent.click(within(await question(FIRST)).getByRole("button", { name: "Show" }));
    const again = await tryAgain();
    fails.send = false;
    await userEvent.click(again);
    await waitFor(() => expect(sent).toHaveLength(2));
    expect(textsOf(sent[1])).toEqual(["Loud"]);
  });

  it("does not stand after showing was turned off and on again", async () => {
    const { publishing, sent, fails } = server({ show: true, version: 3 });
    const repository = await open(films({ Heat: "Loud" }), publishing);
    edit(repository);
    await update();
    fails.send = true;
    await answerMore("Update");
    await tryAgain();
    fails.send = false;
    await openSettings();
    const toggle = () => screen.getByRole("switch", { name: "Show my thoughts" });
    await userEvent.click(toggle());
    await waitFor(() => expect(toggle()).not.toBeChecked());
    await userEvent.click(toggle());
    await waitFor(() => expect(toggle()).toBeChecked());
    await userEvent.keyboard("{Escape}");
    await update();
    await question(MORE);
    expect(sent).toHaveLength(1);
  });

  it("does not stand for a card hidden since and shown again", async () => {
    const { publishing, sent, fails } = server({ show: true, version: 3 });
    const repository = await open(films({ Heat: "Loud" }), publishing);
    edit(repository);
    await update();
    fails.send = true;
    await answerMore("Update");
    await tryAgain();
    fails.send = false;
    await openCard("Heat");
    const page = within(screen.getByRole("dialog", { name: "Heat" }));
    await userEvent.click(await page.findByText("Hide"));
    await page.findByText("Hidden from others");
    await userEvent.click(page.getByText("Show"));
    await page.findByText("Everyone will see this after you update");
    await userEvent.keyboard("{Escape}");
    await update();
    await question(MORE);
    expect(sent).toHaveLength(1);
  });

  it("with Keep to myself is what the card's page says, though the Update failed", async () => {
    const { publishing, fails } = server({ show: true, version: 3 });
    const repository = await open(films({ Heat: "Loud" }), publishing);
    edit(repository);
    await update();
    fails.send = true;
    await answerMore("Keep to myself");
    await tryAgain();
    await openCard("Heat");
    const page = within(screen.getByRole("dialog", { name: "Heat" }));
    expect(await page.findByText("Only you see this")).toBeVisible();
  });

  it("while another Update is on its way goes right after it", async () => {
    const { publishing, sent } = server({ show: false });
    const republish = publishing.republish;
    let go: () => void = () => undefined;
    const held = new Promise<void>((done) => (go = done));
    publishing.republish = vi.fn(async (...given: Parameters<typeof republish>) => {
      if (vi.mocked(publishing.republish).mock.calls.length === 1) await held;
      return republish(...given);
    });
    const repository = await open(films({ Heat: "Loud" }), publishing);
    edit(repository);
    await update();
    await waitFor(() => expect(publishing.republish).toHaveBeenCalledTimes(1));
    await openCard("Heat");
    const page = within(screen.getByRole("dialog", { name: "Heat" }));
    await userEvent.click(await page.findByText("Show to others"));
    await userEvent.click(within(await question(FIRST)).getByRole("button", { name: "Show" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: FIRST })).toBeNull());
    expect(publishing.republish).toHaveBeenCalledTimes(1);
    go();
    await waitFor(() => expect(sent).toHaveLength(2));
    expect(textsOf(sent[1])).toEqual(["Loud"]);
    expect(await page.findByText("Everyone sees this")).toBeInTheDocument();
  });
});

describe("the line under the words", () => {
  it("keeps the focus through a Hide from the keyboard", async () => {
    const board = films({ Heat: "Loud" });
    const { publishing } = server({
      show: true,
      notes: [{ at: 1, card: uidOf(board, "Heat"), text: "Loud" }],
    });
    await open(board, publishing);
    await openCard("Heat");
    const page = within(screen.getByRole("dialog", { name: "Heat" }));
    (await page.findByText("Hide")).focus();
    await userEvent.keyboard("{Enter}");
    await page.findByText("Hidden from others");
    expect(page.getByText("Show")).toHaveFocus();
  });
});

describe("a first publication whose answer was lost", () => {
  it("takes back the words erased before it went again", async () => {
    const board = films({ Heat: "Loud" }, false);
    const { publishing, now, sent } = server({
      show: true,
      notes: [{ at: 1, card: uidOf(board, "Heat"), text: "Loud" }],
    });
    publishing.publish = vi.fn(() =>
      Promise.resolve({ id: "L1", revision: 1, topicId: null, existing: true }),
    );
    const repository = await open(board, publishing);
    repository.save(setNote(repository.get("films")!, uidOf(board, "Heat"), "", 300));
    await waitFor(() => expect(header()).toHaveAccessibleName("Publish"));
    await userEvent.click(header()!);
    await userEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: /^Publish$/ }),
    );
    await waitFor(() => expect(sent).toEqual([{ cards: [] }]));
    expect(now.notes).toEqual([]);
  });
});

describe("a copy of one's own list", () => {
  it("is published without a word about them: its window had no switch", async () => {
    const { publishing, sent } = server();
    publishing.loadOriginal = () =>
      Promise.resolve({
        id: "S1",
        authorUid: "me",
        title: "Films",
        category: "film_tv",
        tiers: [],
        items: [],
      } as unknown as PublishedList);
    await open({ ...films({ Heat: "Loud" }, false), takenFrom: "S1" }, publishing);
    await openPublishOf();
    await waitFor(() => expect(sent).toEqual([undefined]));
  });
});

describe("the ranked list's own card page", () => {
  it("says who sees the words too", async () => {
    const board = films({ "The Witch": "Cold" });
    const { publishing } = server({
      show: true,
      notes: [{ at: 0, card: uidOf(board, "The Witch"), text: "Cold" }],
    });
    await open(setDisplayMode(board, "FLAT_RANKED", 100), publishing);
    await userEvent.click(screen.getByRole("button", { name: /The Witch/ }));
    await userEvent.click(screen.getByRole("button", { name: "Open" }));
    expect(
      await within(screen.getByRole("dialog", { name: "The Witch" })).findByText(
        "Everyone sees this",
      ),
    ).toBeInTheDocument();
  });
});

describe("a first publication", () => {
  const openPublish = async () => {
    await userEvent.click(header()!);
    return within(screen.getByRole("dialog", { name: "Publish “Films”" }));
  };

  it("has the switch off, and says so to the server", async () => {
    const { publishing, sent } = server();
    await open(films({ Heat: "Loud" }, false), publishing);
    const window_ = await openPublish();
    const toggle = window_.getByRole("switch", { name: "Show my thoughts" });
    expect(toggle).not.toBeChecked();
    await userEvent.click(window_.getByRole("button", { name: "Publish" }));
    await waitFor(() => expect(sent).toEqual([{ show: false, cards: [] }]));
  });

  it("sends the words once it is on, and forgets the switch with a window closed", async () => {
    const { publishing, sent } = server();
    await open(films({ Heat: "Loud" }, false), publishing);
    let window_ = await openPublish();
    await userEvent.click(window_.getByRole("switch"));
    expect(window_.getByRole("switch")).toHaveAccessibleDescription(
      "Everyone will see the text on 1 card.",
    );
    await userEvent.click(window_.getByRole("button", { name: "Cancel" }));
    window_ = await openPublish();
    expect(window_.getByRole("switch")).not.toBeChecked();
    await userEvent.click(window_.getByRole("switch"));
    await userEvent.click(window_.getByRole("button", { name: "Publish" }));
    await waitFor(() => expect(textsOf(sent[0])).toEqual(["Loud"]));
    expect(sent[0]!.show).toBe(true);
  });

  // The answer of an earlier publish was lost: the list is there, made with another choice.
  it.each([
    [true, null, { show: true, version: 1 }],
    [false, true, { show: false }],
  ] as const)(
    "met by the list already out, says the switch (%s) to it apart, before the words go",
    async (on, was, change) => {
      const { publishing, sent, changes } = server({ show: was });
      publishing.publish = vi.fn(() =>
        Promise.resolve({ id: "L1", revision: 1, topicId: null, existing: true }),
      );
      await open(films({ Heat: "Loud" }, false), publishing);
      const window_ = await openPublish();
      if (on) await userEvent.click(window_.getByRole("switch"));
      await userEvent.click(window_.getByRole("button", { name: "Publish" }));
      await waitFor(() => expect(sent).toHaveLength(1));
      expect(changes).toEqual([change]);
      expect(sent[0]).toEqual({ cards: on ? [expect.objectContaining({ text: "Loud" })] : [] });
    },
  );

  it("sends no words over the list already out when the choice did not get through", async () => {
    const { publishing, sent, fails } = server({ show: true });
    fails.change = true;
    publishing.publish = vi.fn(() =>
      Promise.resolve({ id: "L1", revision: 1, topicId: null, existing: true }),
    );
    await open(films({ Heat: "Loud" }, false), publishing);
    const window_ = await openPublish();
    await userEvent.click(window_.getByRole("button", { name: "Publish" }));
    await waitFor(() => expect(publishing.thoughts!.change).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(sent).toEqual([]);
  });

  it("says nothing of it where no card has words", async () => {
    const { publishing, sent } = server();
    await open(films({}, false), publishing);
    const window_ = await openPublish();
    expect(window_.queryByRole("switch")).toBeNull();
    await userEvent.click(window_.getByRole("button", { name: "Publish" }));
    await waitFor(() => expect(sent).toEqual([undefined]));
  });
});

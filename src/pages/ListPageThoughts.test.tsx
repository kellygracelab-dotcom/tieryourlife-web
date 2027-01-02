import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { ListNotes } from "../api/listNotes";
import type { PublishedList } from "../api/types";
import { routes } from "../app/routes";
import { SessionContext, type Session } from "../app/session";
import { AS_COMMUNITY } from "../features/boards/ownList";
import { useHiddenStoreForTests } from "../features/community/useHidden";
import { memoryStore } from "../lib/storage";

const mocks = vi.hoisted(() => ({
  loadList: vi.fn<(id: string) => Promise<PublishedList>>(),
  loadListAsWritten: vi.fn<(id: string) => Promise<PublishedList>>(),
  loadListNotes: vi.fn<(id: string) => Promise<ListNotes>>(),
  report: vi.fn<(id: string, request: unknown) => Promise<void>>(),
}));
vi.mock("../lib/api", async () => ({
  ...(await import("../test/apiMock")).apiStubs(),
  ...mocks,
  followState: vi.fn(async () => ({ following: false })),
  preloadNeedsAccount: () => false,
  listAtHand: () => undefined,
}));

const WORDS = "We saw it in an empty hall. https://example.com/film";
const OTHER = "The goat is the best of them.";

const card = (title: string, tierIndex: number | null, imageUrl: string | null = null) => ({
  title,
  imageUrl,
  tierIndex,
});

/** Four films, words on the first, the third and the one left unplaced. */
const list: PublishedList = {
  id: "abc",
  title: "Every A24 film, ranked",
  authorUid: "u1",
  authorName: "Mara",
  authorPhotoUrl: null,
  category: "film_tv",
  itemCount: 4,
  coverImageUrl: null,
  previewImages: [],
  tierColors: [],
  updatedAt: 5,
  takeCount: 0,
  rankingCount: 0,
  tiers: [
    { label: "S", caption: null, colorLight: "#b03a32", colorDark: "#f1948c" },
    { label: "A", caption: null, colorLight: "#3a64b0", colorDark: "#9ab4e8" },
  ],
  items: [
    card("Ex Machina", 1, "https://image.tmdb.org/t/p/w500/a.jpg"),
    card("Moonlight", 1),
    card("The Witch", 0),
    card("Lamb", null),
  ],
  notes: { version: 3, cards: [0, 2, 3] },
};

const notes: ListNotes = {
  version: 3,
  notes: [
    { at: 0, text: WORDS },
    { at: 2, text: OTHER },
    { at: 3, text: "Not placed yet." },
  ],
};

const guest: Session["account"] = { kind: "guest" } as Session["account"];
const author: Session["account"] = {
  kind: "signedIn",
  uid: "u1",
  displayName: "Mara",
  photoUrl: null,
};

const open = (account: Session["account"] = guest, state?: unknown) => {
  const router = createMemoryRouter(routes, { initialEntries: [{ pathname: "/l/abc", state }] });
  render(
    <SessionContext.Provider
      value={{
        account,
        signIn: async () => ({ kind: "cancelled" }),
        signOut: async () => undefined,
        refresh: () => undefined,
      }}
    >
      <RouterProvider router={router} />
    </SessionContext.Provider>,
  );
  return router;
};

// A corner unfolding is a corner gone.
const noted = () =>
  [...document.querySelectorAll(".tile.noted:not(.noted--unfolds)")].map((tile) =>
    tile.getAttribute("aria-label"),
  );
const tile = (name: string) => screen.findByRole("button", { name });
const cardPage = (name: string) => screen.findByRole("dialog", { name });

beforeAll(async () => {
  await Promise.all([import("./ListPage"), import("./BoardPage")]);
});
beforeEach(() => {
  localStorage.clear();
  useHiddenStoreForTests(memoryStore());
  mocks.loadList.mockResolvedValue(list);
  mocks.loadListAsWritten.mockResolvedValue(list);
  mocks.loadListNotes.mockResolvedValue(notes);
  mocks.report.mockResolvedValue(undefined);
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("somebody else's list with its author's words", () => {
  it("folds the corners of the cards that have them, and asks for the words at once", async () => {
    open();
    await tile("Ex Machina, has text");
    expect(noted().sort()).toEqual([
      "Ex Machina, has text",
      "Lamb, has text",
      "The Witch, has text",
    ]);
    expect(mocks.loadListNotes).toHaveBeenCalledExactlyOnceWith("abc");
  });

  it("asks for nothing on a list without any", async () => {
    const { notes: _none, ...plain } = list;
    mocks.loadList.mockResolvedValue(plain);
    open();
    await tile("Ex Machina");
    expect(noted()).toEqual([]);
    expect(mocks.loadListNotes).not.toHaveBeenCalled();
  });

  it("opens the card with a double press, and goes by the rows over the cards with words", async () => {
    open();
    await userEvent.dblClick(await tile("The Witch, has text"));
    const page = await cardPage("The Witch");
    expect(await within(page).findByText(OTHER)).toBeVisible();
    await userEvent.click(within(page).getByRole("button", { name: "Next card" }));
    expect(await within(await cardPage("Ex Machina")).findByText(WORDS)).toBeVisible();
    await userEvent.keyboard("{ArrowRight}");
    const last = await cardPage("Lamb");
    expect(within(last).getByRole("button", { name: "Next card" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
  });

  it("has the words as text alone, and whose they are", async () => {
    open();
    await userEvent.dblClick(await tile("Ex Machina, has text"));
    const page = await cardPage("Ex Machina");
    await within(page).findByText(WORDS);
    expect(within(page).getAllByRole("link")).toHaveLength(1);
    expect(within(page).getByRole("link", { name: "Mara" })).toHaveAttribute("href", "/u/u1");
    expect(within(page).getByText(WORDS)).toHaveAttribute("dir", "auto");
    expect(page.querySelector(".seen-line, textarea, input")).toBeNull();
  });

  it("names nobody where the author gave no name", async () => {
    mocks.loadList.mockResolvedValue({
      ...list,
      authorName: "Anonymous",
      authorNameMissing: true,
    });
    open();
    await userEvent.dblClick(await tile("Ex Machina, has text"));
    const page = await cardPage("Ex Machina");
    await within(page).findByText(WORDS);
    expect(within(page).queryByRole("link")).toBeNull();
  });

  it("closes by Escape with the focus on the card again", async () => {
    open();
    const pressed = await tile("The Witch, has text");
    await userEvent.dblClick(pressed);
    await cardPage("The Witch");
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(pressed).toHaveFocus();
  });

  it("closes the open menu alone by Escape", async () => {
    open();
    await userEvent.dblClick(await tile("Ex Machina, has text"));
    const page = await cardPage("Ex Machina");
    await userEvent.click(within(page).getByRole("button", { name: /More for Ex Machina/ }));
    expect(
      screen.getAllByRole("menuitem").map((one) => one.textContent?.replace("open_in_full", "")),
    ).toEqual(["View picture", "Report this text"]);
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("menu")).toBeNull();
    expect(page).toBeVisible();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("reports the list with the card's name in the note, never its words", async () => {
    open();
    await userEvent.dblClick(await tile("Ex Machina, has text"));
    const page = await cardPage("Ex Machina");
    await userEvent.click(within(page).getByRole("button", { name: /More for Ex Machina/ }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Report this text" }));
    const form = await screen.findByRole("dialog", { name: "Report this list" });
    const note = within(form).getByRole("textbox");
    expect(note).toHaveValue("Text on the card “Ex Machina”");
    await userEvent.type(note, " is rude");
    await userEvent.click(within(form).getAllByRole("radio")[0]!);
    await userEvent.click(within(form).getByRole("button", { name: "Report" }));
    expect(mocks.report).toHaveBeenCalledOnce();
    const [id, sent] = mocks.report.mock.calls[0]!;
    expect(id).toBe("abc");
    expect(sent).toMatchObject({ note: "Text on the card “Ex Machina” is rude" });
    expect(JSON.stringify(sent)).not.toContain("empty hall");
  });

  it("opens before the words are here, and says when they did not come", async () => {
    let refuse: (reason: unknown) => void = () => undefined;
    mocks.loadListNotes.mockReturnValueOnce(new Promise((_, reject) => (refuse = reject)));
    open();
    await userEvent.dblClick(await tile("Ex Machina, has text"));
    const page = await cardPage("Ex Machina");
    expect(within(page).getByRole("status")).toBeVisible();
    await act(async () => refuse(new TypeError("offline")));
    expect(await within(page).findByRole("alert")).toHaveTextContent("Couldn’t load the text");
    await userEvent.click(within(page).getByRole("button", { name: "Try again" }));
    expect(await within(page).findByText(WORDS)).toBeVisible();
  });

  it("unfolds the corner of words taken back since the page was made", async () => {
    mocks.loadListNotes.mockResolvedValue({ version: 4, notes: [{ at: 2, text: OTHER }] });
    open();
    await waitFor(() => expect(noted()).toEqual(["The Witch, has text"]));
    await userEvent.dblClick(await tile("Ex Machina"));
    expect(screen.queryByRole("dialog", { name: "Ex Machina" })).toBeNull();
  });

  it("reads the list again when it was updated since, and not for ever", async () => {
    const updated = { ...list, updatedAt: 9 };
    mocks.loadListNotes.mockResolvedValue({ ...notes, version: 4 });
    mocks.loadListAsWritten.mockResolvedValue(updated);
    open();
    await waitFor(() => expect(mocks.loadList).toHaveBeenCalledTimes(2));
    await act(() => new Promise((done) => setTimeout(done, 50)));
    // A copy that stays old is not asked for over and over, and no word stands on a wrong card.
    expect(mocks.loadList).toHaveBeenCalledTimes(2);
    await userEvent.dblClick(await tile("Ex Machina, has text"));
    const page = await cardPage("Ex Machina");
    expect(await within(page).findByRole("alert")).toBeVisible();
    expect(screen.queryByText(WORDS)).toBeNull();
  });

  it("keeps them off one's own version of the list", async () => {
    open();
    await tile("Ex Machina, has text");
    await userEvent.click(screen.getByRole("button", { name: "Moonlight" }));
    await userEvent.keyboard("1");
    await screen.findByRole("tablist", { name: "Whose arrangement to show" });
    expect(noted()).toEqual([]);
    await userEvent.click(screen.getByRole("tab", { name: "Author’s ranking" }));
    expect(noted()).toHaveLength(3);
    // Read alone, one press opens it.
    await userEvent.click(await tile("The Witch, has text"));
    expect(await within(await cardPage("The Witch")).findByText(OTHER)).toBeVisible();
  });

  it("keeps none of the words in the browser", async () => {
    open();
    await userEvent.dblClick(await tile("Ex Machina, has text"));
    await within(await cardPage("Ex Machina")).findByText(WORDS);
    await userEvent.keyboard("{Escape}");
    await userEvent.click(screen.getByRole("button", { name: "Moonlight" }));
    await userEvent.keyboard("1");
    await userEvent.click(screen.getAllByRole("button", { name: /^Save/ })[0]!);
    const kept = JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage });
    expect(kept).toContain("Moonlight");
    expect(kept).not.toContain("empty hall");
  });
});

it("shows one's own list as others see it, with no way to report it", async () => {
  open(author, AS_COMMUNITY);
  await userEvent.click(await tile("Ex Machina, has text"));
  const page = await cardPage("Ex Machina");
  await within(page).findByText(WORDS);
  await userEvent.click(within(page).getByRole("button", { name: /More for Ex Machina/ }));
  expect(screen.getAllByRole("menuitem")).toHaveLength(1);
});

import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiFailure } from "../../api/errors";
import type { PublishedList } from "../../api/types";
import type { Arranged, NoLink } from "./link";
import { ShareRanking } from "./ShareRanking";

const mocks = vi.hoisted(() => ({
  draw: vi.fn(),
  hand: vi.fn(),
  save: vi.fn(),
  off: vi.fn(),
  made: vi.fn(),
  another: vi.fn(),
  picture: vi.fn(),
  reload: vi.fn(),
  leaving: vi.fn(() => false),
}));
vi.mock("./share", () => ({ drawRanking: mocks.draw, handRanking: mocks.hand }));
vi.mock("../../lib/linkPicture", () => ({ drawRankingPicture: mocks.picture }));
vi.mock("../../lib/shareAgain", () => ({
  reloadedToShare: () => false,
  leavingToShare: () => mocks.leaving(),
  reloadToShare: mocks.reload,
}));
vi.mock("./link", async (original) => ({
  ...(await original<typeof import("./link")>()),
  saveLinkAsFar: mocks.save,
  turnLinkOff: mocks.off,
  linkMadeFor: mocks.made,
  showsAnother: mocks.another,
}));

const list = { id: "abc", title: "Pizza styles" } as PublishedList;
const ranking = { list, rows: [[1], [0]] };
const blob = new Blob(["png"], { type: "image/png" });

const said = vi.fn();
const changed = vi.fn();
const arranged: Arranged = {
  listId: "abc",
  version: 5,
  count: 2,
  rows: [[1], [0]],
  pool: [],
  removed: [],
  own: [],
  over: 0,
};
const own = ["a", "b", "c", "d"].map((key) => ({ key, title: key }));
const plan = vi.fn<() => Promise<Arranged | NoLink>>();
const signIn = vi.fn();
const link = {
  listId: "abc",
  at: { version: "draft:one", copy: null },
  arranged: plan,
  owner: null as string | null,
  onChange: changed,
  onSignIn: signIn,
};
const copyLink = vi.fn();

/** The page's part: a Share button the window stands under. */
function Page() {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  return (
    <>
      <button
        type="button"
        onClick={(event) => {
          event.currentTarget.focus();
          setAnchor(event.currentTarget);
        }}
      >
        Open
      </button>
      {anchor !== null && (
        <ShareRanking
          ranking={ranking}
          link={link}
          address="https://tieryourlife.com/l/abc"
          anchor={anchor}
          onCopyLink={copyLink}
          onSaid={said}
          onClose={() => setAnchor(null)}
        />
      )}
    </>
  );
}

const opener = () => screen.getByRole("button", { name: "Open", hidden: true });
const main = (name = "Save picture") => screen.getByRole("button", { name });
const copyMine = () => screen.getByRole("button", { name: "Copy link" });
const gone = () => expect(screen.queryByRole("dialog")).toBeNull();
async function openWindow() {
  render(<Page />);
  await userEvent.click(opener());
  return screen.getByRole("dialog", { name: "Share your ranking" });
}

/** A clipboard that takes pictures; `write` is given what the press handed over. */
function clipboard(write: (items: unknown[]) => Promise<void>) {
  vi.stubGlobal(
    "ClipboardItem",
    class {
      data: Record<string, unknown>;
      constructor(data: Record<string, unknown>) {
        this.data = data;
      }
    },
  );
  Object.defineProperty(navigator, "clipboard", { value: { write }, configurable: true });
}

beforeEach(() => {
  mocks.save.mockReset().mockResolvedValue({ code: "abcdefgh", unseen: 0 });
  mocks.picture.mockReset();
  mocks.off.mockReset().mockResolvedValue(undefined);
  mocks.made.mockReset().mockReturnValue(null);
  mocks.another.mockReset().mockResolvedValue(false);
  link.owner = null;
  plan.mockReset().mockResolvedValue(arranged);
  changed.mockReset();
  signIn.mockReset();
  mocks.draw.mockReset().mockResolvedValue(blob);
  mocks.hand.mockReset().mockResolvedValue("saved");
  said.mockReset();
  copyLink.mockReset();
  Object.assign(URL, { createObjectURL: () => "blob:tyl/1", revokeObjectURL: vi.fn() });
});

afterEach(() => {
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, "clipboard");
  Reflect.deleteProperty(navigator, "share");
  Reflect.deleteProperty(navigator, "canShare");
  delete (URL as Partial<typeof URL>).createObjectURL;
  delete (URL as Partial<typeof URL>).revokeObjectURL;
});

describe("ShareRanking", () => {
  it("says before the press that the link shows another version, and no more after it", async () => {
    mocks.another.mockResolvedValue(true);
    await openWindow();
    const told = await screen.findByText(/shows another version of your ranking/);
    expect(mocks.save).not.toHaveBeenCalled();
    await userEvent.click(copyMine());
    await waitFor(() => expect(told).not.toBeInTheDocument());
    expect(mocks.save.mock.calls[0]![0]).toMatchObject({ from: "draft:one" });
  });

  it("draws the ranking as it opens, says whose it is, and saves it", async () => {
    const box = await openWindow();
    expect(copyMine()).toHaveFocus();
    expect(box).toHaveTextContent("Opens your ranking");
    expect(mocks.draw).toHaveBeenCalledWith(list, [[1], [0]], "https://tieryourlife.com/l/abc");
    expect(await screen.findByRole("img")).toHaveAccessibleName("My ranking · Pizza styles");

    await userEvent.click(main());
    await waitFor(gone);
    expect(mocks.hand).toHaveBeenCalledWith(blob, "Pizza styles", "https://tieryourlife.com/l/abc");
    expect(said).toHaveBeenCalledWith("Picture saved to your downloads");
    // Drawn once, however many presses.
    expect(mocks.draw).toHaveBeenCalledTimes(1);
    expect(opener()).toHaveFocus();
  });

  it("copies the link under its own words, and closes on Escape and a press outside", async () => {
    await openWindow();
    await userEvent.click(
      screen.getByRole("button", {
        name: /Link to the list\s*Opens the list without your ranking/,
      }),
    );
    expect(copyLink).toHaveBeenCalledTimes(1);
    gone();

    await userEvent.click(opener());
    await userEvent.keyboard("{Escape}");
    gone();
    expect(opener()).toHaveFocus();

    await userEvent.click(opener());
    await userEvent.click(document.querySelector(".share-ranking-scrim")!);
    gone();
    expect(said).not.toHaveBeenCalled();
  });

  it("offers Copy picture only where the browser copies images, and gives it the picture still being drawn", async () => {
    await openWindow();
    expect(screen.queryByRole("button", { name: "Copy picture" })).toBeNull();
    await userEvent.keyboard("{Escape}");

    let drawn: (value: Blob) => void = () => undefined;
    mocks.draw.mockReturnValue(new Promise<Blob>((resolve) => (drawn = resolve)));
    const write = vi.fn(async ([item]: unknown[]) => {
      await (item as { data: Record<string, Promise<Blob>> }).data["image/png"];
    });
    clipboard(write);
    await userEvent.click(opener());
    await userEvent.click(screen.getByRole("button", { name: "Copy picture" }));
    // Within the press, before the picture is there: Safari refuses a later one.
    expect(write).toHaveBeenCalledTimes(1);
    expect(said).not.toHaveBeenCalled();
    await act(async () => drawn(blob));
    await waitFor(gone);
    expect(said).toHaveBeenCalledWith("Picture copied");
  });

  it("saves the picture when the clipboard refuses it", async () => {
    clipboard(() => Promise.reject(new DOMException("no", "NotAllowedError")));
    await openWindow();
    await userEvent.click(screen.getByRole("button", { name: "Copy picture" }));
    await waitFor(gone);
    expect(said.mock.calls).toEqual([["Picture saved to your downloads"]]);
  });

  it("says a picture that could not be made, and makes it again at the next press", async () => {
    mocks.draw.mockRejectedValueOnce(new Error("no canvas"));
    await openWindow();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Could not make the image. Try again.",
    );
    await userEvent.click(main());
    await waitFor(gone);
    expect(mocks.draw).toHaveBeenCalledTimes(2);
    expect(said).toHaveBeenCalledWith("Picture saved to your downloads");
  });

  it("stays, and says nothing of a file, when the picture is shown to be saved by hand", async () => {
    mocks.hand.mockResolvedValue("held");
    await openWindow();
    await userEvent.click(main());
    await waitFor(() => expect(mocks.hand).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(main()).toHaveAttribute("aria-disabled", "false"));
    expect(screen.getByRole("dialog", { name: "Share your ranking" })).toBeVisible();
    expect(said).not.toHaveBeenCalled();
  });

  it("saves nothing once it is closed while the picture is drawn", async () => {
    let drawn: (value: Blob) => void = () => undefined;
    mocks.draw.mockReturnValue(new Promise<Blob>((resolve) => (drawn = resolve)));
    await openWindow();
    await userEvent.click(main());
    expect(main("Making the image…")).toHaveAttribute("aria-disabled", "true");
    await userEvent.keyboard("{Escape}");
    await act(async () => drawn(blob));
    expect(mocks.hand).not.toHaveBeenCalled();
    expect(said).not.toHaveBeenCalled();
  });

  it("sends the picture where a phone's share sheet takes one, and stays when the sheet is closed", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query === "(pointer: coarse)" }));
    Object.assign(navigator, { share: vi.fn(), canShare: () => true });
    mocks.hand.mockResolvedValueOnce("closed").mockResolvedValueOnce("sent");
    await openWindow();
    await userEvent.click(main("Share as image"));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    await userEvent.click(main("Share as image"));
    await waitFor(gone);
    expect(said).not.toHaveBeenCalled();
  });

  it("makes the link at the press and never before, copies it and shows it", async () => {
    const write = vi.fn(async () => undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: write },
      configurable: true,
    });
    await openWindow();
    await waitFor(() => expect(plan).toHaveBeenCalledTimes(1));
    expect(mocks.save).not.toHaveBeenCalled();
    await userEvent.click(copyMine());
    expect(await screen.findByText("Link copied")).toBeVisible();
    // Its picture is drawn while the person picks whom to send it to.
    expect(mocks.picture.mock.calls).toEqual([["abcdefgh", "en"]]);
    expect(mocks.save).toHaveBeenCalledWith(
      { ...arranged, from: "draft:one" },
      null,
      expect.anything(),
    );
    const address = `${window.location.origin}/r/abcdefgh`;
    expect(screen.getByRole("textbox", { name: "Your ranking’s address" })).toHaveValue(address);
    expect(write).toHaveBeenCalledWith(address);
    expect(changed).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Turn off the link" })).toBeVisible();
  });

  it("leaves the address to be copied by hand when the browser refuses", async () => {
    await openWindow();
    await userEvent.click(copyMine());
    expect(await screen.findByText("Copy the address by hand:")).toBeVisible();
    expect(screen.getByRole("textbox")).toHaveValue(`${window.location.origin}/r/abcdefgh`);
  });

  it("tells a guest the link leaves their own cards out, and how it would show them", async () => {
    plan.mockResolvedValue({ ...arranged, own });
    const box = await openWindow();
    await waitFor(() => expect(box).toHaveTextContent("Your own cards (4) can’t be seen by"));
    expect(box).toHaveTextContent("Sign in to share a link with your own cards");
    expect(box).toHaveTextContent("with later changes. You can turn it off here");
    await userEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(signIn).toHaveBeenCalledTimes(1);
    gone();
  });

  it("tells an account who will see their own cards, and of the ones past the fiftieth", async () => {
    link.owner = "me";
    plan.mockResolvedValue({ ...arranged, own, over: 3 });
    const box = await openWindow();
    await waitFor(() =>
      expect(box).toHaveTextContent("Anyone with the link will see your own cards and the photos"),
    );
    expect(box).toHaveTextContent("Your own cards (3) can’t be seen by");
    expect(box).not.toHaveTextContent("Sign in");
    expect(box).not.toHaveTextContent("you add later");
  });

  it("has no link for a guest who placed only cards of their own", async () => {
    plan.mockResolvedValue({ ...arranged, rows: [[2], []], own });
    const box = await openWindow();
    await waitFor(() => expect(box).toHaveTextContent("at least one of the list’s cards"));
    expect(copyMine()).toHaveAttribute("aria-disabled", "true");
  });

  it("says what the link leaves out before a press that came too early copies anything", async () => {
    let answer!: (now: Arranged) => void;
    plan.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const box = await openWindow();
    await userEvent.click(copyMine());
    expect(screen.getByRole("button", { name: /Making/ })).toHaveAttribute("aria-disabled", "true");
    await act(async () => answer({ ...arranged, own }));
    expect(box).toHaveTextContent("Your own cards (4) can’t be seen by");
    expect(mocks.save).not.toHaveBeenCalled();
    expect(screen.queryByRole("alert")).toBeNull();
    await userEvent.click(copyMine());
    expect(await screen.findByRole("textbox")).toBeVisible();
    expect(mocks.save).toHaveBeenCalledTimes(1);
  });

  it("makes the link at an early press when there is nothing to say first", async () => {
    let answer!: (now: Arranged) => void;
    plan.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    await openWindow();
    await userEvent.click(copyMine());
    await act(async () => answer(arranged));
    expect(await screen.findByRole("textbox")).toBeVisible();
    expect(mocks.save).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["gone", "The original list isn’t available anymore"],
    ["empty", "A link needs at least one of the list’s cards in a tier"],
  ] as const)("offers the picture alone when there can be no link: %s", async (why, words) => {
    plan.mockResolvedValue(why);
    const box = await openWindow();
    await waitFor(() => expect(box).toHaveTextContent(words));
    expect(copyMine()).toHaveAttribute("aria-disabled", "true");
    await userEvent.click(copyMine());
    expect(mocks.save).not.toHaveBeenCalled();
    expect(main()).toHaveAttribute("aria-disabled", "false");
    expect(screen.queryByRole("button", { name: /Link to the list/ }) === null).toBe(
      why === "gone",
    );
  });

  it("says the link has none of one's own cards when they were not taken", async () => {
    link.owner = "me";
    plan.mockResolvedValue({ ...arranged, own: own.slice(0, 2), over: 1 });
    mocks.save.mockResolvedValue({ code: "abcdefgh", unseen: 2 });
    const box = await openWindow();
    expect(await screen.findByText(/will see your own cards/)).toBeVisible();
    await userEvent.click(copyMine());
    expect((await screen.findByRole<HTMLInputElement>("textbox")).value).toMatch(/abcdefgh$/);
    expect(box).toHaveTextContent("Your own cards (3) can’t be seen by this link yet");
    expect(box).not.toHaveTextContent("will see your own cards");
  });

  it("says a link that could not be made, and makes it at the next press", async () => {
    mocks.save.mockRejectedValueOnce(new Error("no"));
    await openWindow();
    await userEvent.click(copyMine());
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not make the link");
    await userEvent.click(copyMine());
    expect(await screen.findByRole("textbox")).toBeVisible();
  });

  it("makes no link while the page is on its way to be loaded again", async () => {
    mocks.save.mockRejectedValue(new ApiFailure({ kind: "appUnverified" }));
    await openWindow();
    await userEvent.click(copyMine());
    await userEvent.click(await screen.findByRole("button", { name: "Reload" }));
    expect(mocks.reload).toHaveBeenCalledExactlyOnceWith("abc");
    expect(copyMine()).toHaveAttribute("aria-disabled", "true");
    await userEvent.click(copyMine());
    expect(mocks.save).toHaveBeenCalledTimes(1);
  });

  it("goes on waiting in a window opened again before the page has gone", async () => {
    mocks.leaving.mockReturnValueOnce(true);
    await openWindow();
    expect(copyMine()).toHaveAttribute("aria-disabled", "true");
    await userEvent.click(copyMine());
    expect(mocks.save).not.toHaveBeenCalled();
  });

  it.each([null, "me"])("turns the link off once it is asked again: %s", async (owner) => {
    link.owner = owner;
    mocks.made.mockReturnValue("abcdefgh");
    const box = await openWindow();
    // A guest's is theirs in this browser alone.
    expect(box.textContent.includes("only turn this link off in this browser")).toBe(
      owner === null,
    );
    // An account's goes on showing the cards it was told of, and says how a new one gets there.
    expect(box.textContent.includes("A card of your own you add later")).toBe(owner !== null);
    await userEvent.click(screen.getByRole("button", { name: "Turn off the link" }));
    expect(mocks.off).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toHaveTextContent("The address will stop opening");
    await userEvent.click(screen.getByRole("button", { name: "Turn off the link" }));
    await waitFor(gone);
    expect(mocks.off).toHaveBeenCalledWith("abcdefgh", "abc", expect.anything());
    expect(said).toHaveBeenCalledWith("The link is off");
    expect(changed).toHaveBeenCalledTimes(1);
  });
});

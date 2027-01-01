import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiFailure } from "../../api/errors";
import type { PublishedList } from "../../api/types";
import type { Arranged, NoLink } from "./link";
import { ShareRanking } from "./ShareRanking";

const mocks = vi.hoisted(() => ({
  draw: vi.fn(),
  keep: vi.fn(),
  send: vi.fn(),
  sendLink: vi.fn(),
  save: vi.fn(),
  off: vi.fn(),
  made: vi.fn(),
  another: vi.fn(),
  picture: vi.fn(),
  reload: vi.fn(),
  leaving: vi.fn(() => false),
}));
vi.mock("./share", async (original) => ({
  ...(await original<typeof import("./share")>()),
  drawOn: mocks.draw,
}));
vi.mock("./handing", async (original) => ({
  ...(await original<typeof import("./handing")>()),
  keepPicture: mocks.keep,
  sendPicture: mocks.send,
  sendLink: mocks.sendLink,
}));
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
const jpeg = new Blob(["jpeg"], { type: "image/jpeg" });
const png = new Blob(["png"], { type: "image/png" });
const picture = { jpeg, png: async () => png };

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

const showInRankings = vi.fn();

/** The page's part: a Share button that opens the window. */
function Page({ phone }: { phone: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={(event) => {
          event.currentTarget.focus();
          setOpen(true);
        }}
      >
        Open
      </button>
      {open && (
        <ShareRanking
          ranking={ranking}
          link={link}
          address="https://tieryourlife.com/l/abc"
          onCopyLink={copyLink}
          {...(phone && { onShowInRankings: showInRankings })}
          onSaid={said}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

const opener = () => screen.getByRole("button", { name: "Open", hidden: true });
const main = (name = "Save picture") => screen.getByRole("button", { name });
const copyMine = () => screen.getByRole("button", { name: "Copy link" });
const gone = () => expect(screen.queryByRole("dialog")).toBeNull();
async function openWindow(phone = false) {
  render(<Page phone={phone} />);
  await userEvent.click(opener());
  return screen.getByRole("dialog", { name: "Share your ranking" });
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
  mocks.draw.mockReset().mockResolvedValue(picture);
  mocks.keep.mockReset().mockResolvedValue("saved");
  mocks.send.mockReset().mockResolvedValue("sent");
  mocks.sendLink.mockReset().mockResolvedValue("sent");
  showInRankings.mockReset();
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

  it("draws the ranking as it opens, says whose it is, and saves it, and stays", async () => {
    const box = await openWindow();
    expect(box).toHaveTextContent("Opens your ranking");
    expect(mocks.draw.mock.calls[0]!.slice(1, 3)).toEqual([
      { ...ranking, address: "https://tieryourlife.com/l/abc", mine: true },
      "whole",
    ]);
    // Seen large at a press, once it is drawn.
    const look = screen.getByRole("button", { name: /My ranking · Pizza styles/ });
    await waitFor(() => expect(look).not.toHaveAttribute("aria-disabled"));

    await userEvent.click(main());
    await waitFor(() => expect(said).toHaveBeenCalledWith("Picture saved to your downloads"));
    expect(mocks.keep).toHaveBeenCalledWith(jpeg, "Pizza styles");
    expect(box).toBeVisible();
    // Drawn once, however many presses.
    await userEvent.click(main());
    expect(mocks.draw).toHaveBeenCalledTimes(1);
  });

  it("copies the list's link in a row of its own, and closes on Escape and a press outside", async () => {
    await openWindow();
    await userEvent.click(
      screen.getByRole("button", {
        name: /Link to the list\s*Opens the list without your ranking/,
      }),
    );
    expect(copyLink).toHaveBeenCalledTimes(1);

    await userEvent.keyboard("{Escape}");
    gone();
    expect(opener()).toHaveFocus();

    await userEvent.click(opener());
    await userEvent.click(document.querySelector(".share-window-scrim")!);
    gone();
    expect(said).not.toHaveBeenCalled();
  });

  it("shows one's rows among the list's rankings where the page's head has no room for it", async () => {
    await openWindow();
    expect(screen.queryByRole("button", { name: /Show in Rankings/ })).toBeNull();
    cleanup();
    await openWindow(true);
    await userEvent.click(screen.getByRole("button", { name: /Show in Rankings/ }));
    expect(showInRankings).toHaveBeenCalledTimes(1);
    gone();
  });

  it("sends the link by a phone's share sheet, and waits for another press when the first was too long ago", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query === "(pointer: coarse)" }));
    Object.assign(navigator, { share: vi.fn(), canShare: () => true });
    mocks.sendLink.mockResolvedValueOnce("late");
    await openWindow();
    const share = screen.getByRole("button", { name: "Share link" });
    await userEvent.click(share);
    const address = `${window.location.origin}/r/abcdefgh`;
    expect(await screen.findByRole("textbox")).toHaveValue(address);
    await userEvent.click(share);
    await waitFor(() => expect(screen.queryByRole("textbox")).toBeNull());
    expect(mocks.sendLink.mock.calls).toEqual(
      Array.from({ length: 2 }, () => [{ title: "Pizza styles", url: address }]),
    );
    // Made once.
    expect(mocks.save).toHaveBeenCalledTimes(1);
    // The picture goes with one's own link from now on.
    await userEvent.click(screen.getByRole("button", { name: "Share image" }));
    expect(mocks.send).toHaveBeenCalledWith(jpeg, "Pizza styles", address);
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
    expect(await screen.findByRole("button", { name: "Link copied" })).toBeVisible();
    // Its picture is drawn while the person picks whom to send it to.
    expect(mocks.picture.mock.calls).toEqual([["abcdefgh", "en"]]);
    expect(mocks.save).toHaveBeenCalledWith(
      { ...arranged, from: "draft:one" },
      null,
      expect.anything(),
    );
    const address = `${window.location.origin}/r/abcdefgh`;
    // On the clipboard: no address to copy by hand.
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(write).toHaveBeenCalledWith(address);
    expect(changed).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: /^Turn off the link/ })).toBeVisible();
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
    expect(main()).not.toHaveAttribute("aria-disabled");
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
    await userEvent.click(screen.getByRole("button", { name: /^Turn off the link/ }));
    expect(mocks.off).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toHaveTextContent("The address will stop opening");
    await userEvent.click(screen.getByRole("button", { name: /^Turn off the link/ }));
    await waitFor(gone);
    expect(mocks.off).toHaveBeenCalledWith("abcdefgh", "abc", expect.anything());
    expect(said).toHaveBeenCalledWith("The link is off");
    expect(changed).toHaveBeenCalledTimes(1);
  });
});

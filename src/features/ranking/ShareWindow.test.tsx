import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PublishedList } from "../../api/types";
import { usage } from "../../lib/usage";
import type { Progress, Shared } from "./share";
import { ShareList, type ListLink } from "./ShareList";

const mocks = vi.hoisted(() => ({
  draw: vi.fn(),
  keep: vi.fn(),
  send: vi.fn(),
  sendLink: vi.fn(),
  show: vi.fn(),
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
vi.mock("./HeldPicture", () => ({ showPicture: mocks.show }));
vi.mock("../../lib/linkPicture", () => ({ drawLinkPicture: vi.fn() }));

const jpeg = new Blob(["jpeg"], { type: "image/jpeg" });
const png = new Blob(["png"], { type: "image/png" });
const picture = { jpeg, png: async () => png };
const address = "https://tieryourlife.com/l/L1";
const ranked = (cards: number, more: Partial<Shared> = {}): Shared => ({
  list: { id: "L1", title: "Films" } as PublishedList,
  rows: [Array.from({ length: cards }, (_, n) => n), []],
  address,
  mine: false,
  ...more,
});
const out: ListLink = { kind: "out", hook: "My S tier: Heat. What’s yours?", behind: false };

const said = vi.fn();
const closed = vi.fn();
const open = (ranking = ranked(3), link: ListLink = out) => {
  const view = render(<ShareList ranking={ranking} link={link} onSaid={said} onClose={closed} />);
  return { ...view, box: screen.getByRole("dialog", { name: "Share your ranking" }) };
};
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const buttons = () =>
  [...document.querySelectorAll(".share-window__act")].map(
    // What it says now, without the words that only hold its width.
    (one) => one.querySelector(".share-window__said:not([aria-hidden]) > :last-child")!.textContent,
  );
const counted = vi.spyOn(usage, "count");
const names = () => counted.mock.calls.map(([name]) => name);

/** A clipboard that takes pictures; `write` is given what the press handed over. */
function clipboard(
  write: (items: unknown[]) => Promise<void>,
  writeText: (text: string) => Promise<void> = async () => undefined,
) {
  vi.stubGlobal(
    "ClipboardItem",
    class {
      data: Record<string, unknown>;
      constructor(data: Record<string, unknown>) {
        this.data = data;
      }
    },
  );
  Object.defineProperty(navigator, "clipboard", {
    value: { write, writeText },
    configurable: true,
  });
}
const phone = (sheet: boolean) => {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query === "(pointer: coarse)" }));
  if (sheet) Object.assign(navigator, { share: vi.fn(), canShare: () => true });
};

beforeEach(() => {
  counted.mockClear();
  mocks.draw.mockReset().mockResolvedValue(picture);
  mocks.keep.mockReset().mockResolvedValue("saved");
  mocks.send.mockReset().mockResolvedValue("sent");
  mocks.sendLink.mockReset().mockResolvedValue("sent");
  mocks.show.mockReset().mockResolvedValue(undefined);
  said.mockReset();
  closed.mockReset();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  for (const name of ["clipboard", "share", "canShare"]) Reflect.deleteProperty(navigator, name);
});

describe("what the window offers", () => {
  it("has Copy picture first on a computer, then Save picture and Copy link", () => {
    clipboard(async () => undefined);
    const { box } = open();
    expect(buttons()).toEqual(["Copy picture", "Save picture", "Copy link"]);
    expect(button("Copy picture")).toHaveClass("btn--filled");
    expect(box).toHaveTextContent("Opens the list for others to rank");
  });

  it("has Save picture first where the browser copies no pictures", () => {
    open();
    expect(buttons()).toEqual(["Save picture", "Copy link"]);
    expect(button("Save picture")).toHaveClass("btn--filled");
  });

  it("has Share image and Share link on a phone, Save picture under them", () => {
    phone(true);
    open();
    expect(buttons()).toEqual(["Share image", "Share link"]);
    expect(button("Share image")).toHaveClass("btn--filled");
    expect(button("Save picture")).toHaveClass("share-window__row");
  });

  it("has Save picture and Copy link inside another app, and on a phone whose sheet takes no files", () => {
    phone(false);
    open();
    expect(buttons()).toEqual(["Save picture", "Copy link"]);
  });

  it("offers the whole list or the short picture from 41 cards, and draws each once", async () => {
    const { unmount } = open(ranked(40));
    expect(screen.queryByRole("radiogroup")).toBeNull();
    unmount();
    mocks.draw.mockClear();

    open(ranked(41));
    expect(screen.getByRole("radio", { name: "Whole list" })).toBeChecked();
    await userEvent.click(screen.getByRole("radio", { name: "Short" }));
    await userEvent.click(screen.getByRole("radio", { name: "Whole list" }));
    expect(mocks.draw.mock.calls.map((call) => call[2])).toEqual(["whole", "short"]);
  });

  it("has the short picture alone past six hundred", () => {
    open(ranked(601));
    expect(screen.queryByRole("radiogroup")).toBeNull();
    expect(mocks.draw.mock.calls[0]![2]).toBe("short");
  });

  it("says when the link opens the list without the latest changes", () => {
    const { box } = open(ranked(3), { ...out, behind: true });
    expect(box).toHaveTextContent("Opens the published list, without your latest changes");
  });
});

describe("the picture", () => {
  it("shows how far it is while it is drawn, and opens large once it is", async () => {
    let tell!: (progress: Progress) => void;
    let drawn!: (made: typeof picture) => void;
    mocks.draw.mockImplementation((_canvas, _ranking, _kind, onProgress) => {
      tell = onProgress;
      return new Promise((resolve) => (drawn = resolve));
    });
    open();
    const look = button(/^View picture|Films$/);
    expect(look).toHaveAttribute("aria-disabled", "true");
    act(() => tell({ come: 1, all: 2, height: 1271 }));
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "48");
    await act(async () => drawn(picture));
    expect(screen.queryByRole("progressbar")).toBeNull();
    await userEvent.click(look);
    await waitFor(() => expect(mocks.show).toHaveBeenCalledWith(jpeg, "Films", { toHold: false }));
  });

  it("is promised to the clipboard within the press, still being drawn (Safari)", async () => {
    let drawn!: (made: typeof picture) => void;
    mocks.draw.mockReturnValue(new Promise((resolve) => (drawn = resolve)));
    const got: unknown[] = [];
    const write = vi.fn(async ([item]: unknown[]) => {
      got.push(await (item as { data: Record<string, Promise<Blob>> }).data["image/png"]);
    });
    clipboard(write);
    open();
    await userEvent.click(button("Copy picture"));
    // A write begun after the picture is there would be refused.
    expect(write).toHaveBeenCalledTimes(1);
    expect(button("Copy picture")).toHaveAttribute("aria-busy", "true");
    await act(async () => drawn(picture));
    expect(await screen.findByRole("button", { name: "Picture copied" })).toBeVisible();
    expect(got).toEqual([png]);
    expect(names()).toEqual(["share.image"]);
    expect(closed).not.toHaveBeenCalled();
  });

  it("says Picture copied for two seconds", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    clipboard(async () => undefined);
    open();
    await userEvent.click(button("Copy picture"), { advanceTimers: vi.advanceTimersByTime });
    await screen.findByRole("button", { name: "Picture copied" });
    act(() => void vi.advanceTimersByTime(2_000));
    expect(button("Copy picture")).toBeVisible();
  });

  it("is saved when the clipboard refuses it, and Copy is not offered again", async () => {
    clipboard(() => Promise.reject(new DOMException("no", "NotAllowedError")));
    open();
    await userEvent.click(button("Copy picture"));
    await waitFor(() => expect(said.mock.calls).toEqual([["Picture saved to your downloads"]]));
    expect(screen.queryByRole("button", { name: "Copy picture" })).toBeNull();
  });

  it("is drawn again at the next press when it could not be", async () => {
    mocks.draw.mockRejectedValueOnce(new Error("no canvas"));
    open();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Could not make the image. Try again.",
    );
    await userEvent.click(button("Save picture"));
    await waitFor(() => expect(said).toHaveBeenCalledWith("Picture saved to your downloads"));
    expect(mocks.draw).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("says nothing of a file when it is shown to be held and saved by hand", async () => {
    mocks.keep.mockResolvedValue("held");
    open();
    await userEvent.click(button("Save picture"));
    await waitFor(() => expect(mocks.keep).toHaveBeenCalledTimes(1));
    expect(said).not.toHaveBeenCalled();
  });

  it("is saved for nobody once the window is closed while it is drawn", async () => {
    let drawn!: (made: typeof picture) => void;
    mocks.draw.mockReturnValue(new Promise((resolve) => (drawn = resolve)));
    const { unmount } = open();
    await userEvent.click(button("Save picture"));
    const signal = mocks.draw.mock.calls[0]![4] as AbortSignal;
    unmount();
    expect(signal.aborted).toBe(true);
    await act(async () => drawn(picture));
    expect(mocks.keep).not.toHaveBeenCalled();
    expect(names()).toEqual([]);
  });

  it("goes to a phone's share sheet with the address; closed or too late it counts for nothing, refused it is saved", async () => {
    phone(true);
    mocks.send
      .mockResolvedValueOnce("closed")
      .mockResolvedValueOnce("late")
      .mockResolvedValueOnce("sent")
      .mockResolvedValueOnce("refused");
    open();
    const share = async () => {
      await userEvent.click(button("Share image"));
      await waitFor(() => expect(button("Share image")).not.toHaveAttribute("aria-busy"));
    };
    await share();
    await share();
    expect(names()).toEqual([]);
    await share();
    expect(mocks.send).toHaveBeenLastCalledWith(jpeg, "Films", address);
    expect(names()).toEqual(["share.image"]);
    expect(mocks.keep).not.toHaveBeenCalled();
    await share();
    expect(mocks.keep).toHaveBeenCalledTimes(1);
  });
});

describe("the link of one's own list", () => {
  it("is copied, and shown to be copied by hand where the browser refuses", async () => {
    const write = vi.fn(async (_text: string) => undefined);
    clipboard(async () => undefined, write);
    const { unmount } = open();
    await userEvent.click(button("Copy link"));
    expect(await screen.findByRole("button", { name: "Link copied" })).toBeVisible();
    expect(write).toHaveBeenCalledWith(address);
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(names()).toEqual(["share.link"]);
    unmount();

    counted.mockClear();
    clipboard(
      async () => undefined,
      () => Promise.reject(new DOMException("no", "NotAllowedError")),
    );
    open();
    await userEvent.click(button("Copy link"));
    expect(await screen.findByText("Copy the address by hand:")).toBeVisible();
    expect(screen.getByRole("textbox")).toHaveValue(address);
    expect(names()).toEqual([]);
  });

  it("goes to a phone's share sheet with the line that asks", async () => {
    phone(true);
    open();
    await userEvent.click(button("Share link"));
    expect(mocks.sendLink).toHaveBeenCalledWith({
      text: "My S tier: Heat. What’s yours?",
      url: address,
    });
    await waitFor(() => expect(names()).toEqual(["share.link"]));
  });

  it("is got by publishing while the list is not out: everybody shares the picture", async () => {
    clipboard(async () => undefined);
    const onPublish = vi.fn();
    const { box } = open(ranked(3, { unpublished: true }), { kind: "publish", onPublish });
    expect(buttons()).toEqual(["Copy picture", "Save picture", "Publish and get a link"]);
    expect(button("Publish and get a link")).toHaveClass("btn--outlined");
    expect(box).toHaveTextContent("Everyone will be able to see this list and your name.");
    expect(box).not.toHaveTextContent(/doesn.t publish/);
    await userEvent.click(button("Save picture"));
    await waitFor(() => expect(names()).toEqual(["share.image", "share.image.unpublished"]));

    await userEvent.click(button("Publish and get a link"));
    expect(names().at(-1)).toBe("share.publish");
    expect(closed).toHaveBeenCalledTimes(1);
    expect(onPublish).toHaveBeenCalledTimes(1);
  });

  it("is handed over at once on a list just published for it", async () => {
    const write = vi.fn(async (_text: string) => undefined);
    clipboard(async () => undefined, write);
    open(ranked(3), { ...out, fresh: true });
    expect(screen.getByRole("textbox")).toHaveValue(address);
    expect(await screen.findByRole("button", { name: "Link copied" })).toBeVisible();
    expect(write).toHaveBeenCalledTimes(1);
  });

  it("has neither a link nor a way to one while a moderator looks at the list", () => {
    open(ranked(3), { kind: "none" });
    expect(buttons()).toEqual(["Save picture"]);
  });
});

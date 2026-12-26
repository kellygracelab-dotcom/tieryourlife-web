import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PublishedList } from "../../api/types";
import { ShareRanking } from "./ShareRanking";

const mocks = vi.hoisted(() => ({ draw: vi.fn(), hand: vi.fn() }));
vi.mock("./share", () => ({ drawRanking: mocks.draw, handRanking: mocks.hand }));

const list = { id: "abc", title: "Pizza styles" } as PublishedList;
const ranking = { list, rows: [[1], [0]] };
const blob = new Blob(["png"], { type: "image/png" });

const said = vi.fn();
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
  it("draws the ranking as it opens, says whose it is, and saves it", async () => {
    const box = await openWindow();
    expect(main()).toHaveFocus();
    expect(mocks.draw).toHaveBeenCalledWith(list, [[1], [0]], "https://tieryourlife.com/l/abc");
    expect(await screen.findByRole("img")).toHaveAccessibleName("My ranking · Pizza styles");
    expect(box).toHaveTextContent("Your rows, ready to post.");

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
      screen.getByRole("button", { name: /Copy link\s*Opens the list without your ranking/ }),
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
    await userEvent.click(main("Share"));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    await userEvent.click(main("Share"));
    await waitFor(gone);
    expect(said).not.toHaveBeenCalled();
  });
});

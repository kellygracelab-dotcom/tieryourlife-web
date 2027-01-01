import { act } from "@testing-library/react";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import {
  copiesPictures,
  copyPicture,
  fileNameFor,
  keepPicture,
  sendPicture,
  sendsPictures,
  waysHere,
} from "./handing";

const picture = new Blob(["jpeg"], { type: "image/jpeg" });
const THREADS =
  "Mozilla/5.0 (Linux; Android 16; wv) Chrome/143.0 Mobile Safari/537.36 Barcelona 361.0";

const inside = (userAgent: string) => {
  const agent = vi.spyOn(navigator, "userAgent", "get").mockReturnValue(userAgent);
  onTestFinished(() => agent.mockRestore());
};
const touch = () =>
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query === "(pointer: coarse)" }));
const sheet = (share: () => Promise<void>, canShare = true) =>
  Object.assign(navigator, { share, canShare: () => canShare });

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  for (const name of ["clipboard", "share", "canShare"]) Reflect.deleteProperty(navigator, name);
});

describe("waysHere", () => {
  it("is the clipboard on a computer, even one with a share sheet", () => {
    sheet(async () => undefined);
    expect(waysHere()).toBe("clipboard");
  });

  it("is the sheet on a phone that sends files, and plain on one that does not or inside another app", () => {
    touch();
    expect(waysHere()).toBe("plain");
    sheet(async () => undefined, false);
    expect(waysHere()).toBe("plain");
    sheet(async () => undefined);
    expect(waysHere()).toBe("sheet");
    inside(THREADS);
    expect(sendsPictures()).toBe(false);
    expect(waysHere()).toBe("plain");
  });
});

describe("the clipboard", () => {
  it("takes pictures only where the browser says so", () => {
    expect(copiesPictures()).toBe(false);
    const supports = vi.fn((type: string) => type === "image/png");
    vi.stubGlobal("ClipboardItem", Object.assign(class {}, { supports }));
    Object.defineProperty(navigator, "clipboard", {
      value: { write: vi.fn() },
      configurable: true,
    });
    expect(copiesPictures()).toBe(true);
    supports.mockReturnValue(false);
    expect(copiesPictures()).toBe(false);
  });

  it("is asked in the press itself, with the picture still promised", () => {
    const write = vi.fn(() => new Promise<void>(() => undefined));
    vi.stubGlobal(
      "ClipboardItem",
      class {
        data: unknown;
        constructor(data: unknown) {
          this.data = data;
        }
      },
    );
    Object.defineProperty(navigator, "clipboard", { value: { write }, configurable: true });
    const png = new Promise<Blob>(() => undefined);
    void copyPicture(png);
    expect(write).toHaveBeenCalledWith([expect.objectContaining({ data: { "image/png": png } })]);
  });
});

describe("sendPicture", () => {
  it("gives the sheet the file and the address, and says what came of it", async () => {
    const share = vi.fn<(data: ShareData) => Promise<void>>(async () => undefined);
    Object.assign(navigator, { share });
    expect(await sendPicture(picture, "Films", "host/l/L1")).toBe("sent");
    const [data] = share.mock.calls[0]!;
    expect(data).toMatchObject({ title: "Films", text: "Films\nhost/l/L1" });
    expect(data.files![0]!.name).toBe("films-tieryourlife.jpg");
    for (const [name, sent] of [
      ["AbortError", "closed"],
      ["NotAllowedError", "late"],
      ["DataError", "refused"],
    ] as const) {
      share.mockRejectedValueOnce(new DOMException("no", name));
      expect(await sendPicture(picture, "Films", "host/l/L1")).toBe(sent);
    }
  });
});

describe("fileNameFor", () => {
  it.each([
    ["Oscar films 2025!", "oscar-films-2025-tieryourlife.jpg"],
    ["  ", "ranking-tieryourlife.jpg"],
    ["Фильмы — 2025", "фильмы-2025-tieryourlife.jpg"],
    ["a".repeat(80), `${"a".repeat(60)}-tieryourlife.jpg`],
  ])("names %s as %s", (title, expected) => {
    expect(fileNameFor(title)).toBe(expected);
  });
});

describe("keepPicture", () => {
  it("saves a file, and lets go of its address only after the browser has read it", async () => {
    vi.useFakeTimers();
    const revokeObjectURL = vi.fn();
    Object.assign(URL, { createObjectURL: () => "blob:tyl/1", revokeObjectURL });
    const clicked: HTMLAnchorElement[] = [];
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      clicked.push(this);
    });
    onTestFinished(() => {
      click.mockRestore();
      delete (URL as Partial<typeof URL>).createObjectURL;
      delete (URL as Partial<typeof URL>).revokeObjectURL;
    });
    expect(await keepPicture(picture, "Films")).toBe("saved");
    expect(clicked[0]).toMatchObject({ download: "films-tieryourlife.jpg", href: "blob:tyl/1" });
    expect(clicked[0]!.isConnected).toBe(false);
    expect(revokeObjectURL).not.toHaveBeenCalled();
    vi.advanceTimersByTime(60_000);
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:tyl/1");
  });

  it("shows the picture to be held inside another app, and says no file was saved", async () => {
    inside(THREADS);
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click");
    onTestFinished(() => click.mockRestore());
    let how: unknown;
    await act(async () => {
      how = await keepPicture(picture, "Films");
    });
    expect(how).toBe("held");
    expect(click).not.toHaveBeenCalled();
    const view = document.querySelector<HTMLElement>(".held-picture")!;
    expect(view.querySelector("img")).toHaveAttribute(
      "src",
      `data:image/jpeg;base64,${btoa("jpeg")}`,
    );
    expect(view.querySelector("img")).toHaveAttribute("alt", "Films");
    expect(view).toHaveTextContent(/Press and hold the picture/);
    await act(async () => view.querySelector("button")!.click());
    expect(document.querySelector(".held-picture")).toBeNull();
  });
});

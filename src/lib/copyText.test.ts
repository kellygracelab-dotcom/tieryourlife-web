import { afterEach, describe, expect, it, vi } from "vitest";
import { copyText } from "./copyText";

const LINK = "https://tieryourlife.com/l/abc";
const clipboard = (writeText?: (text: string) => Promise<void>) =>
  Object.defineProperty(navigator, "clipboard", {
    value: writeText === undefined ? undefined : { writeText },
    configurable: true,
  });
/** The browser's copy command, which takes what is selected at that moment. */
function command(allowed: boolean) {
  const taken: string[] = [];
  document.execCommand = vi.fn(() => {
    const field = document.activeElement as HTMLTextAreaElement;
    taken.push(field.value.slice(field.selectionStart, field.selectionEnd));
    return allowed;
  });
  return taken;
}

afterEach(() => {
  Reflect.deleteProperty(navigator, "clipboard");
  Reflect.deleteProperty(document, "execCommand");
  document.body.innerHTML = "";
});

describe("copyText", () => {
  it("puts the text on the clipboard, and nothing else, where it may", async () => {
    const write = vi.fn(async () => undefined);
    clipboard(write);
    const taken = command(true);
    await copyText(LINK);
    expect(write).toHaveBeenCalledWith(LINK);
    expect(taken).toEqual([]);
  });

  it.each([
    ["refuses", () => Promise.reject(new DOMException("no", "NotAllowedError"))],
    ["is not there", undefined],
  ])("copies by the older command when the clipboard %s", async (_, write) => {
    clipboard(write);
    const taken = command(true);
    document.body.innerHTML = "<button>Share</button>";
    const button = document.querySelector("button")!;
    button.focus();
    await copyText(LINK);
    expect(taken).toEqual([LINK]);
    // Nothing is left behind, and the focus is where it was.
    expect(document.querySelector("textarea")).toBeNull();
    expect(button).toHaveFocus();
  });

  it("promises a text on its way within the press, for Safari", async () => {
    const given: Record<string, Promise<Blob>>[] = [];
    vi.stubGlobal(
      "ClipboardItem",
      class {
        constructor(data: Record<string, Promise<Blob>>) {
          given.push(data);
        }
      },
    );
    const write = vi.fn(async () => void (await given[0]!["text/plain"]));
    Object.defineProperty(navigator, "clipboard", { value: { write }, configurable: true });
    let come: (text: string) => void = () => undefined;
    const copying = copyText(new Promise<string>((resolve) => (come = resolve)));
    expect(write).toHaveBeenCalledTimes(1);
    come(LINK);
    await copying;
    expect((await given[0]!["text/plain"]!).size).toBe(LINK.length);
    vi.unstubAllGlobals();
  });

  it("copies a text on its way once it comes where a promise is refused, and fails with it", async () => {
    const write = vi.fn(async () => undefined);
    clipboard(write);
    await copyText(Promise.resolve(LINK));
    expect(write).toHaveBeenCalledWith(LINK);
    await expect(copyText(Promise.reject(new Error("no link")))).rejects.toThrow("no link");
  });

  it("says no when the browser allows neither", async () => {
    clipboard();
    await expect(copyText(LINK)).rejects.toThrow();
    command(false);
    await expect(copyText(LINK)).rejects.toThrow();
    expect(document.querySelector("textarea")).toBeNull();
  });
});

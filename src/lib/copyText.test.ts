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

  it("says no when the browser allows neither", async () => {
    clipboard();
    await expect(copyText(LINK)).rejects.toThrow();
    command(false);
    await expect(copyText(LINK)).rejects.toThrow();
    expect(document.querySelector("textarea")).toBeNull();
  });
});

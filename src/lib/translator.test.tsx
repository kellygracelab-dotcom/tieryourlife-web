import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { installTranslatorGuard, letterKept } from "./translator";

const translated = (words: string) => {
  const font = document.createElement("font");
  font.textContent = `«${words}»`;
  return font;
};
/** What a translator does: each text out, <font> in its place; one way or the other. */
const WAYS = {
  replaced: (text: Text) => text.replaceWith(translated(text.data)),
  "put before, then taken out": (text: Text) => {
    text.before(translated(text.data));
    text.remove();
  },
};
async function translate(root: Element, swap: (text: Text) => void) {
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const texts: Text[] = [];
  while (walk.nextNode()) texts.push(walk.currentNode as Text);
  await act(async () => texts.forEach(swap));
}

/** Texts side by side, as React keeps them: each a node of its own. */
const Line = ({ n, more }: { n: number; more: boolean }) => (
  <p data-testid="line">
    {n}
    {more ? " and more" : null}
    {" cards "}
    {more ? <b>bold</b> : null}
    {"end"}
  </p>
);

describe("the page under a translator", () => {
  let off: () => void;
  beforeEach(() => {
    off = installTranslatorGuard();
  });
  afterEach(() => off());

  it.each(Object.entries(WAYS))("goes on when its texts are %s", async (_, swap) => {
    const { rerender, unmount } = render(<Line n={1} more />);
    const line = screen.getByTestId("line");
    await translate(line, swap);
    expect(line).toHaveTextContent("«1»« and more»« cards »«bold»«end»");

    // Taken away with what stood for it, and new words said.
    rerender(<Line n={2} more={false} />);
    await act(async () => undefined);
    expect(line).toHaveTextContent("2« cards »«end»");
    // And back, each in its place.
    rerender(<Line n={3} more />);
    await act(async () => undefined);
    expect(line).toHaveTextContent("3 and more« cards »bold«end»");
    unmount();
    expect(document.querySelector("font")).toBeNull();
  });

  it("changes nothing for a page nobody translates", () => {
    const { rerender } = render(<Line n={1} more />);
    rerender(<Line n={2} more={false} />);
    expect(screen.getByTestId("line")).toHaveTextContent("2 cards end");
    const [a, b] = [document.createElement("i"), document.createElement("i")];
    expect(() => a.removeChild(b)).toThrow();
    expect(() => a.insertBefore(document.createElement("b"), b)).toThrow();
  });
});

describe("letterKept", () => {
  it.each(["S", "A", "SS", "A+", "Б", "1"])("keeps the letter %s", (label) =>
    expect(letterKept(label)).toEqual({ translate: "no" }),
  );
  it.each(["Meh", "Masterpiece", "Шедевр", "最高", ""])("leaves the word %s to it", (label) =>
    expect(letterKept(label)).toEqual({}),
  );
});

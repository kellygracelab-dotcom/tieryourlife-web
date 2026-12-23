import { describe, expect, it } from "vitest";
import { nameInHint } from "./KeysHint";

describe("a card's name in the line on how to place it", () => {
  it.each([
    ["Up", "Up"],
    ["Eternal Sunshine of Mind", "Eternal Sunshine of Mind"],
    ["Home Alone 2: Lost in New York", "Home Alone 2: Lost in N…"],
    // Nothing is left hanging before the dots.
    ["The Lord of the Rings: The Two Towers", "The Lord of the Rings…"],
    ["千と千尋の神隠し", "千と千尋の神隠し"],
    ["名探偵コナン 時計じかけの摩天楼", "名探偵コナン 時計じか…"],
  ])("%s", (name, shown) => expect(nameInHint(name)).toBe(shown));
});

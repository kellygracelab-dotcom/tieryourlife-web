import { describe, expect, it } from "vitest";
import { pairCards } from "./sameCards";

const card = (title: string, imageUrl: string | null = null) => ({ title, imageUrl });

describe("the cards of one version of a list found in another", () => {
  it("goes by name with picture, then name alone, then picture alone", () => {
    const from = [card("Dog", "d1"), card("Cat", "c1"), card("Bunny", "r1"), card("Fox", "f1")];
    const to = [card("Rabbit", "r1"), card("Cat", "c2"), card("Dog", "d2"), card("Dog", "d1")];
    expect(pairCards(from, to)).toEqual([3, 1, 0, null]);
  });

  it("takes each card once, so two of one name stay two", () => {
    expect(pairCards([card("A"), card("A"), card("A")], [card("A"), card("A")])).toEqual([
      0,
      1,
      null,
    ]);
  });

  it("does not take no name, or no picture, for a likeness", () => {
    expect(pairCards([card("", "a"), card("X")], [card("", "b"), card("Y")])).toEqual([null, null]);
  });

  it("reads past the spaces around a name", () => {
    expect(pairCards([card(" New  York ")], [card("New York")])).toEqual([0]);
  });
});

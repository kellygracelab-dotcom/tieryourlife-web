import { renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PlayBoard } from "./board";
import {
  DUEL_CARDS,
  duelPictureUrl,
  PAIR_FIRST_MS,
  upcomingCards,
  usePicturesAhead,
} from "./duelPictures";
import { currentPair, newGame, pick, skip } from "./game";
import { EVERYTHING } from "./chosen";

const published = "https://tieryourlife.com/img/original/published/abc12345/w-1";
const card = { width: 300, height: 422 };

describe("duelPictureUrl", () => {
  it("takes the copy that covers the card's longer side on this screen, once", () => {
    expect(duelPictureUrl(published, card, 1)).toBe("/img/800/published/abc12345/w-1?v=3");
    expect(duelPictureUrl(published, { width: 160, height: 225 }, 1)).toBe(
      "/img/400/published/abc12345/w-1?v=3",
    );
    expect(duelPictureUrl(published, card, 2)).toBe("/img/1200/published/abc12345/w-1?v=3");
    // Quality first: past the largest copy, the original.
    expect(duelPictureUrl(published, card, 3)).toBe("/img/original/published/abc12345/w-1?v=3");
  });

  it("takes TMDB's poster for the screen's density, and any other address as it is", () => {
    const tmdb = "https://image.tmdb.org/t/p/w500/abc.jpg";
    expect(duelPictureUrl(tmdb, card, 1)).toMatch(
      /^https:\/\/image\.tmdb\.org\/t\/p\/w\d+\/abc\.jpg$/,
    );
    expect(duelPictureUrl(tmdb, card, 1)).not.toBe(duelPictureUrl(tmdb, card, 3));
    expect(duelPictureUrl("https://example.com/a.png", card, 2)).toBe("https://example.com/a.png");
  });
});

describe("upcomingCards", () => {
  const ids = ["a", "b", "c", "d", "e", "f", "g", "h"];

  it("names the cards of every pair the next answer can bring, not those on screen", () => {
    const game = newGame("bracket", ids, EVERYTHING, 7, 0);
    const now = currentPair(game)!;
    const shown = now.map((at) => game.ids[at]);
    const next = upcomingCards(game, 1);
    for (const after of [pick(game, now[0]), pick(game, now[1]), skip(game)]) {
      for (const at of currentPair(after) ?? []) {
        const id = after.ids[at]!;
        if (!shown.includes(id)) expect(next).toContain(id);
      }
    }
    for (const id of shown) expect(next).not.toContain(id);
  });

  it("looks two answers ahead, at most so many cards, and nothing after the last duel", () => {
    const game = newGame("bracket", ids, EVERYTHING, 7, 0);
    expect(upcomingCards(game, 2, 3)).toHaveLength(3);
    expect(upcomingCards(game, 2).length).toBeGreaterThan(upcomingCards(game, 1).length);
    expect(upcomingCards(newGame("hill", ["a", "b"], EVERYTHING, 7, 0))).toEqual([]);
  });
});

describe("usePicturesAhead", () => {
  const ids = ["a", "b", "c", "d", "e", "f", "g", "h"];
  const board = {
    cards: new Map(
      ids.map((id) => [
        id,
        { id, name: id, imageUrl: `https://tieryourlife.com/img/original/published/l1/${id}` },
      ]),
    ),
    tiers: [],
    pool: ids,
    order: ids,
  } as unknown as PlayBoard;
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("asks for the next pairs only once the pair on the screen has come (QA, 29.11: it came last of six)", async () => {
    vi.useFakeTimers();
    const asked: string[] = [];
    const decoding: (() => void)[] = [];
    class FakeImage {
      decoding = "auto";
      complete = false;
      set src(value: string) {
        asked.push(value);
      }
      decode() {
        return new Promise<void>((done) => decoding.push(done));
      }
    }
    vi.stubGlobal("Image", FakeImage);
    const game = newGame("bracket", ids, EVERYTHING, 7, 0);
    const onScreen = currentPair(game)!.map((at) => game.ids[at]!);
    renderHook(() => usePicturesAhead(board, game, card, 1, DUEL_CARDS));
    const names = () => asked.map((src) => src.split("/").at(-1)!.replace("?v=3", ""));
    expect(names().sort()).toEqual([...onScreen].sort());
    for (const done of decoding.splice(0)) done();
    await vi.advanceTimersByTimeAsync(0);
    expect(names().length).toBeGreaterThan(2);
    expect(names().slice(2)).toEqual(upcomingCards(game));
  });

  it("does not wait longer than a while for a pair that does not come", async () => {
    vi.useFakeTimers();
    const asked: string[] = [];
    vi.stubGlobal(
      "Image",
      class {
        decoding = "auto";
        complete = false;
        set src(value: string) {
          asked.push(value);
        }
        decode() {
          return new Promise<void>(() => undefined);
        }
      },
    );
    const game = newGame("bracket", ids, EVERYTHING, 7, 0);
    renderHook(() => usePicturesAhead(board, game, card, 1, DUEL_CARDS));
    expect(asked).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(PAIR_FIRST_MS);
    expect(asked.length).toBeGreaterThan(2);
  });
});

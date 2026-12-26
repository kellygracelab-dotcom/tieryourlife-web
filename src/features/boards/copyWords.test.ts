import { describe, expect, it } from "vitest";
import type { PublishedList } from "../../api/types";
import { memoryStore } from "../../lib/storage";
import { listIn } from "../../lib/translated";
import {
  asSaved,
  copyWordsOf,
  forgetCopyWords,
  inWords,
  keepCopyWords,
  readCopyWords,
  wordedBoards,
} from "./copyWords";
import { liveItems, rankedTiers, renameItem, type Board } from "./model";
import { boardFromList } from "./publish";
import { boardsRepository } from "./repository";
import { apiPicture, pagePicture } from "../../test/addresses";

const tier = (label: string, caption: string | null = null) => ({
  label,
  caption,
  colorLight: "#aa0000",
  colorDark: "#aa0000",
});
const list = {
  id: "dogs",
  title: "Dog breeds",
  names: { uk: "Породи собак", ru: "Породы собак" },
  authorUid: "a",
  authorName: "TierYourLife",
  authorPhotoUrl: null,
  category: "animals",
  itemCount: 3,
  coverImageUrl: null,
  previewImages: [],
  tierColors: [],
  updatedAt: 10,
  takeCount: 0,
  tiers: [tier("S", "Best friends"), tier("Fine")],
  items: [
    { title: "Husky", imageUrl: "https://x/husky", credit: null, tierIndex: null },
    { title: "Pug", imageUrl: "https://x/pug", credit: null, tierIndex: null },
    { title: "Boxer", imageUrl: "https://x/boxer", credit: null, tierIndex: null },
  ],
  translations: {
    uk: { Husky: "Хаскі", Pug: "Мопс", "Best friends": "Найкращі друзі", Fine: "Нормально" },
    ru: { Husky: "Хаски", Pug: "Мопс", "Best friends": "Лучшие друзья", Fine: "Нормально" },
  },
} as unknown as PublishedList;

let n = 0;
const uid = () => `u${n++}`;
const savedIn = (locale: string): Board => boardFromList(listIn(list, locale), null, 1, uid);
const names = (board: Board) => liveItems(board).map((item) => item.title);
const read = (board: Board, locale: string, from = list) =>
  inWords(board, copyWordsOf(board, from, locale));

describe("a copy in the reader's language", () => {
  it("speaks it whatever language it was saved in", () => {
    for (const saved of ["en", "uk", "ru"]) {
      const shown = read(savedIn(saved), "uk");
      expect(shown.title).toBe("Породи собак");
      expect(names(shown)).toEqual(["Хаскі", "Мопс", "Boxer"]);
      expect(rankedTiers(shown).map((one) => [one.label, one.caption])).toEqual([
        ["S", "Найкращі друзі"],
        ["Нормально", null],
      ]);
    }
    expect(names(read(savedIn("uk"), "en"))).toEqual(["Husky", "Pug", "Boxer"]);
    expect(read(savedIn("uk"), "de").title).toBe("Dog breeds");
  });

  it("leaves a name the person gave, and a card of their own", () => {
    const saved = savedIn("en");
    const renamed = renameItem(saved, saved.items[0]!.uid, "My Rex", 2);
    const { sourceIndex: _, ...own } = saved.items[1]!;
    const board = { ...renamed, items: [...renamed.items, { ...own, uid: "own" }] };
    expect(names(read(board, "uk")).sort()).toEqual(["Boxer", "My Rex", "Pug", "Мопс"].sort());
  });

  it("compares a card with its own place in the list, not with the whole of it", () => {
    const saved = savedIn("en");
    const renamed = renameItem(saved, saved.items[0]!.uid, "Pug", 2);
    expect(names(read(renamed, "uk"))).toEqual(["Pug", "Мопс", "Boxer"]);
  });

  it("finds the card by its picture once the author has moved the list on", () => {
    const later = { ...list, updatedAt: 20, items: [...list.items].reverse() };
    expect(names(read(savedIn("en"), "uk", later))).toEqual(["Хаскі", "Мопс", "Boxer"]);
    const without = { ...later, items: later.items.slice(0, 2) };
    expect(names(read(savedIn("en"), "uk", without))).toEqual(["Husky", "Мопс", "Boxer"]);
  });

  it("finds it so under either address one picture of ours comes by", () => {
    const under = (picture: typeof pagePicture, updatedAt: number, items = list.items) => ({
      ...list,
      updatedAt,
      items: items.map((item) => ({ ...item, imageUrl: picture("dogs", `w-${item.title}`) })),
    });
    const saved = boardFromList(under(pagePicture, 10), null, 1, uid);
    const later = under(apiPicture, 20, [...list.items].reverse());
    expect(names(read(saved, "uk", later))).toEqual(["Хаскі", "Мопс", "Boxer"]);
  });

  it("is nobody else's list, nor one that is out as a list of its own", () => {
    const saved = savedIn("en");
    const other = { ...list, id: "cats" };
    expect(read(saved, "uk", other)).toBe(saved);
    const out = { ...saved, publishedId: "mine" };
    expect(read(out, "uk")).toBe(out);
  });
});

describe("what is kept", () => {
  const over = (board: Board) => {
    const kept = boardsRepository(memoryStore());
    kept.save(board);
    const words = copyWordsOf(board, list, "uk");
    return { kept, shown: wordedBoards(kept, () => words) };
  };

  it("keeps the saved words when a card is only moved, and the name when one is given", () => {
    const board = savedIn("en");
    const { kept, shown } = over(board);
    const first = board.items[0]!.uid;
    const seen = shown.get(board.uid)!;
    expect(shown.get(board.uid)).toBe(seen);
    expect(renameItem(seen, first, "Хаскі", 5)).toBe(seen);
    shown.save({ ...seen, favouritedAt: 5 });
    expect(kept.get(board.uid)).toMatchObject({ title: "Dog breeds", favouritedAt: 5 });
    expect(names(kept.get(board.uid)!)).toEqual(["Husky", "Pug", "Boxer"]);
    shown.save(renameItem(shown.get(board.uid)!, first, "Рекс", 6));
    expect(names(kept.get(board.uid)!)).toEqual(["Рекс", "Pug", "Boxer"]);
    expect(names(shown.get(board.uid)!)).toEqual(["Рекс", "Мопс", "Boxer"]);
  });

  it("goes out in the words on screen: published, it keeps them", () => {
    const board = savedIn("en");
    const { kept, shown } = over(board);
    shown.save({ ...shown.get(board.uid)!, publishedId: "mine" });
    expect(names(kept.get(board.uid)!)).toEqual(["Хаскі", "Мопс", "Boxer"]);
    expect(kept.get(board.uid)!.title).toBe("Породи собак");
  });

  it("goes back to the saved words from the drawn ones", () => {
    const board = savedIn("ru");
    const words = copyWordsOf(board, list, "uk");
    expect(asSaved(inWords(board, words), words)).toEqual(board);
  });

  it("is remembered for the language it was found for, and forgotten with the board", () => {
    const store = memoryStore();
    const board = savedIn("en");
    const words = copyWordsOf(board, list, "uk");
    keepCopyWords(store, board.uid, "uk", words);
    expect(readCopyWords(store, board.uid, "uk")).toEqual(words);
    expect(readCopyWords(store, board.uid, "uk")).toBe(readCopyWords(store, board.uid, "uk"));
    expect(readCopyWords(store, board.uid, "en")).toBeNull();
    forgetCopyWords(store, new Set([board.uid]));
    expect(readCopyWords(store, board.uid, "uk")).not.toBeNull();
    forgetCopyWords(store, new Set());
    expect(readCopyWords(store, board.uid, "uk")).toBeNull();
    store.write("tyl:copy-words:x", '{"locale":"uk","words":{"cards":{"a":1},"tiers":{}}}');
    expect(readCopyWords(store, "x", "uk")).toBeNull();
  });
});

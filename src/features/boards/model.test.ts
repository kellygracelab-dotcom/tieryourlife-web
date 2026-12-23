import { describe, expect, it } from "vitest";
import {
  addTier,
  addStandardTiers,
  addToPool,
  arrangeBoards,
  arrangeItems,
  BOARD_LIMITS,
  coverFocusOf,
  editTier,
  favouriteChangedAtOf,
  isBehind,
  hasOneFullTier,
  isNarrowed,
  isSavedCopy,
  itemsIn,
  liveItems,
  markedTitle,
  MAX_RANKED_TIERS,
  moveItem,
  newBoard,
  nextTierLabel,
  poolCount,
  poolTier,
  pictureOfCard,
  previewsOf,
  rankedCount,
  rankedTiers,
  removeTier,
  rename,
  renameItem,
  reorderTiers,
  restoreBoard,
  restoreItem,
  restoreTier,
  setCategory,
  setCover,
  setCoverFocus,
  setPictureFocus,
  cardFocusByPicture,
  setFavourite,
  setPublished,
  setRanking,
  setUpdateReview,
  sentAsItIs,
  setTopic,
  shouldGroup,
  standardRows,
  withoutAddedTiers,
  takeFavourite,
  tierShares,
  trashBoard,
  trashEntriesOf,
  putBack,
  pictureOf,
  setPicture,
  toPoolFront,
  removeItem,
  withoutTrash,
  type Board,
} from "./model";
import { fingerprintText } from "./fingerprint";
import { parseBoard } from "./repository";
import { setStrings } from "../../strings";

/** Uids a test can read: t0…t5 for the tiers, then i0, i1… for the cards. */
const uids = () => {
  let n = 0;
  return () => `u${n++}`;
};

const board = (now = 1000): { board: Board; next: () => string } => {
  const next = uids();
  return { board: newBoard("board", "Films", now, next), next };
};

const titlesIn = (b: Board, tierUid: string) => itemsIn(b, tierUid).map((item) => item.title);

describe("a new board", () => {
  it("starts with the phone's five lettered tiers, no captions, and an empty pool last", () => {
    const { board: b } = board();
    expect(rankedTiers(b).map((tier) => tier.label)).toEqual(["S", "A", "B", "C", "D"]);
    expect(rankedTiers(b).every((tier) => tier.caption === null)).toBe(true);
    expect(rankedTiers(b).map((tier) => tier.colorLight)).toEqual([
      "#B03A32",
      "#C06A25",
      "#B88A00",
      "#3F7F55",
      "#3C6E99",
    ]);
    const pool = poolTier(b);
    expect(pool?.isPool).toBe(true);
    expect(pool?.position).toBe(5);
    // The phone's name: the account refuses a tier with none.
    expect(pool?.label).toBe("Unranked");
    expect(b.items).toEqual([]);
    expect(b.editedAt).toBe(1000);
    expect(b.deletedAt).toBeNull();
  });

  it("clips a long title to what the account keeps", () => {
    const b = rename(board().board, "x".repeat(100), 2000);
    expect(b.title).toHaveLength(BOARD_LIMITS.title);
    expect(b.editedAt).toBe(2000);
    // The same name again is not an edit.
    expect(rename(b, b.title, 3000)).toBe(b);
  });

  it("trims a title, keeps the old one for an empty one, and never halves an emoji", () => {
    const b = board().board;
    expect(rename(b, "   Spaced   out   ", 2000).title).toBe("Spaced out");
    expect(rename(b, "   ", 2000)).toBe(b);
    const long = `${"a".repeat(BOARD_LIMITS.title - 1)}😀tail`;
    expect(rename(b, long, 2000).title).toBe("a".repeat(BOARD_LIMITS.title - 1));
    expect(newBoard("n", long, 1000, () => "t").title).toBe("a".repeat(BOARD_LIMITS.title - 1));
  });

  it("gives way to a mark that tells it apart, so the account keeps the mark", () => {
    expect(markedTitle("Films", "(from this device)")).toBe("Films (from this device)");
    const marked = markedTitle("x".repeat(BOARD_LIMITS.title), "(from this device)");
    expect(marked).toHaveLength(BOARD_LIMITS.title);
    expect(marked.endsWith(" (from this device)")).toBe(true);
  });
});

describe("cards", () => {
  it("puts each new group before existing cards and lets another add precede outstanding pictures", () => {
    const { board: empty, next } = board();
    const cards = (...titles: string[]) => titles.map((title) => ({ title, imageUrl: null }));
    const before = addToPool(empty, cards("A", "B"), 1, next);
    const oldKeys = new Set(before.items.map((item) => item.uid));
    const x = addToPool(before, cards("X"), 2, next, oldKeys);
    const z = addToPool(x, cards("Z"), 3, next);
    const y = addToPool(z, cards("Y"), 4, next, oldKeys);
    const pool = poolTier(y)!.uid;
    expect(titlesIn(y, pool)).toEqual(["Z", "X", "Y", "A", "B"]);
    expect(itemsIn(y, pool).map((item) => item.position)).toEqual([0, 1, 2, 3, 4]);
    expect(titlesIn(addToPool(before, cards("X", "Y"), 5, next), pool)).toEqual([
      "X",
      "Y",
      "A",
      "B",
    ]);
  });

  it("land in the pool in the order given, named, and the board is touched", () => {
    const { board: b0, next } = board();
    const b = addToPool(
      b0,
      [
        { title: "Dune", imageUrl: "https://x/dune.jpg", source: "TMDB" },
        { title: "  ", imageUrl: null },
        { title: "Heat", imageUrl: null },
      ],
      2000,
      next,
    );
    const pool = poolTier(b)!.uid;
    expect(titlesIn(b, pool)).toEqual(["Dune", "Heat"]);
    expect(itemsIn(b, pool).map((item) => item.position)).toEqual([0, 1]);
    expect(itemsIn(b, pool)[0]?.source).toBe("TMDB");
    expect(itemsIn(b, pool)[1]?.source).toBe("MANUAL");
    expect(b.editedAt).toBe(2000);
    expect(poolCount(b)).toBe(2);
    expect(rankedCount(b)).toBe(0);
    // A picture is enough for a card: it keeps no name (Danylo, 23.11).
    const pictured = addToPool(b0, [{ title: "  ", imageUrl: "https://x/garden.jpg" }], 2001, next);
    expect(titlesIn(pictured, poolTier(pictured)!.uid)).toEqual([""]);
  });

  it("refuse to go past the account's ceiling", () => {
    const { board: b0, next } = board();
    const many = Array.from({ length: BOARD_LIMITS.items + 5 }, (_, i) => ({
      title: `c${i}`,
      imageUrl: null,
    }));
    expect(liveItems(addToPool(b0, many, 1, next))).toHaveLength(BOARD_LIMITS.items);
  });

  it("move between tiers and along one, in reading order, and the rows renumber", () => {
    const { board: b0, next } = board();
    const b1 = addToPool(
      b0,
      ["a", "b", "c"].map((title) => ({ title, imageUrl: null })),
      1,
      next,
    );
    const [s, a] = rankedTiers(b1);
    const pool = poolTier(b1)!;
    const [ia, ib, ic] = itemsIn(b1, pool.uid);
    const b2 = moveItem(b1, ia!.uid, s!.uid, 0, 2);
    const b3 = moveItem(b2, ib!.uid, s!.uid, 0, 3);
    expect(titlesIn(b3, s!.uid)).toEqual(["b", "a"]);
    expect(titlesIn(b3, pool.uid)).toEqual(["c"]);
    expect(itemsIn(b3, pool.uid)[0]?.position).toBe(0);
    // Along the row: a to the front.
    const b4 = moveItem(b3, ia!.uid, s!.uid, 0, 4);
    expect(titlesIn(b4, s!.uid)).toEqual(["a", "b"]);
    // Past the end means last; the same place again changes nothing.
    const b5 = moveItem(b4, ic!.uid, a!.uid, 99, 5);
    expect(titlesIn(b5, a!.uid)).toEqual(["c"]);
    expect(moveItem(b5, ic!.uid, a!.uid, 0, 6)).toBe(b5);
    // A tier that is not there, or a card that is not: nothing happens.
    expect(moveItem(b5, ic!.uid, "nowhere", 0, 7)).toBe(b5);
    expect(moveItem(b5, "nobody", s!.uid, 0, 7)).toBe(b5);
  });

  it("take a whole arrangement from the board on screen, and keep the pool's order", () => {
    const { board: b0, next } = board();
    const b1 = addToPool(
      b0,
      ["a", "b", "c", "d"].map((title) => ({ title, imageUrl: null })),
      1,
      next,
    );
    const [s, a] = rankedTiers(b1);
    const pool = poolTier(b1)!;
    const [ia, ib, ic, id] = itemsIn(b1, pool.uid).map((item) => item.uid);
    const b2 = arrangeItems(b1, [[ic!, ia!], [id!], [], [], []], 2);
    expect(titlesIn(b2, s!.uid)).toEqual(["c", "a"]);
    expect(titlesIn(b2, a!.uid)).toEqual(["d"]);
    expect(titlesIn(b2, pool.uid)).toEqual(["b"]);
    expect(b2.editedAt).toBe(2);
    // The same rows again: the same board, untouched.
    expect(arrangeItems(b2, [[ic!, ia!], [id!], [], [], []], 3)).toBe(b2);
    // Back to the pool: after the cards already there.
    const b3 = arrangeItems(b2, [[ia!], [], [], [], []], 4);
    expect(titlesIn(b3, pool.uid)).toEqual(["b", "c", "d"]);
    // A uid the board does not have is ignored; a card named twice is placed once.
    const b4 = arrangeItems(b3, [["ghost", ib!, ib!], [], [], [], []], 5);
    expect(titlesIn(b4, s!.uid)).toEqual(["b"]);
  });

  it("take the pool's order as drawn, and leave a card it does not name in its place", () => {
    const { board: b0, next } = board();
    const b1 = addToPool(
      b0,
      ["a", "b", "c", "d"].map((title) => ({ title, imageUrl: null })),
      1,
      next,
    );
    const [s] = rankedTiers(b1);
    const pool = poolTier(b1)!;
    const [ia, ib, ic, id] = itemsIn(b1, pool.uid).map((item) => item.uid);
    // Dragged within the pool: d to the front.
    const b2 = arrangeItems(b1, [[], [], [], [], []], 2, [id!, ia!, ib!, ic!]);
    expect(titlesIn(b2, pool.uid)).toEqual(["d", "a", "b", "c"]);
    expect(itemsIn(b2, pool.uid).map((item) => item.position)).toEqual([0, 1, 2, 3]);
    // The same order again: the same board.
    expect(arrangeItems(b2, [[], [], [], [], []], 3, [id!, ia!, ib!, ic!])).toBe(b2);
    // From a tier to the pool, where it was dropped.
    const b3 = arrangeItems(b2, [[ib!], [], [], [], []], 4, [id!, ia!, ic!]);
    expect(titlesIn(b3, s!.uid)).toEqual(["b"]);
    const b4 = arrangeItems(b3, [[], [], [], [], []], 5, [id!, ib!, ia!, ic!]);
    expect(titlesIn(b4, pool.uid)).toEqual(["d", "b", "a", "c"]);
    // A card the drawn order does not know yet keeps its place among them.
    const b5 = arrangeItems(b4, [[], [], [], [], []], 6, [ic!, ia!, id!]);
    expect(titlesIn(b5, pool.uid)).toEqual(["c", "b", "a", "d"]);
  });

  it("are removed for good, not to the trash, and Undo puts them back where they were", () => {
    const { board: b0, next } = board();
    const b1 = addToPool(
      b0,
      ["a", "b", "c"].map((title) => ({ title, imageUrl: null })),
      1,
      next,
    );
    const s = rankedTiers(b1)[0]!;
    const pool = poolTier(b1)!;
    const [ia, ib, ic] = itemsIn(b1, pool.uid).map((item) => item.uid);
    const b2 = arrangeItems(b1, [[ia!, ib!, ic!], [], [], [], []], 2);
    const card = b2.items.find((item) => item.uid === ib)!;
    const b3 = removeItem(b2, ib!, 3);
    expect(titlesIn(b3, s.uid)).toEqual(["a", "c"]);
    expect(itemsIn(b3, s.uid).map((item) => item.position)).toEqual([0, 1]);
    expect(b3.items.some((item) => item.uid === ib)).toBe(false);
    expect(b3.editedAt).toBe(3);
    expect(trashEntriesOf([b3])).toEqual([]);
    // Undo: back between a and c, where it was.
    const b4 = putBack(b3, card, 4);
    expect(titlesIn(b4, s.uid)).toEqual(["a", "b", "c"]);
    expect(b4.items.find((item) => item.uid === ib)?.deletedAt).toBeNull();
    // Removing what is not there, or putting back what is, is nothing.
    expect(removeItem(b3, ib!, 5)).toBe(b3);
    expect(putBack(b4, card, 5)).toBe(b4);
  });

  it("take their picture off the cover, unless another card still shows it", () => {
    const { board: b0, next } = board();
    const b1 = addToPool(
      b0,
      [
        { title: "holiday", imageUrl: "https://x/h.jpg" },
        { title: "poster", imageUrl: "https://x/p.jpg" },
        { title: "poster again", imageUrl: "https://x/p.jpg" },
      ],
      1,
      next,
    );
    const [holiday, poster] = liveItems(b1).map((item) => item.uid);
    const covered = setCover(b1, ["https://x/h.jpg"], 2);
    const gone = removeItem(covered, holiday!, 3);
    expect(gone.coverImageUrls).toEqual([]);
    expect(gone.coverImageUrl).toBeNull();
    const collage = setCover(b1, ["https://x/h.jpg", "https://x/p.jpg"], 2);
    expect(removeItem(collage, holiday!, 3)).toMatchObject({
      coverImageUrls: ["https://x/p.jpg"],
      coverImageUrl: "https://x/p.jpg",
    });
    expect(removeItem(collage, poster!, 3).coverImageUrls).toEqual(collage.coverImageUrls);
  });

  // CONTRACT, Cover focus: only a cover of one picture has a place to be looked at.
  it("keep a focus on a cover of one picture until the cover changes", () => {
    const { board: b0, next } = board();
    const b1 = addToPool(
      b0,
      [
        { title: "holiday", imageUrl: "https://x/h.jpg" },
        { title: "poster", imageUrl: "https://x/p.jpg" },
      ],
      1,
      next,
    );
    const [holiday] = liveItems(b1).map((item) => item.uid);
    const covered = setCover(b1, ["https://x/h.jpg"], 2);
    expect(coverFocusOf(covered)).toBeNull();
    const placed = setCoverFocus(covered, { x: 0.123456, y: 0.2, zoom: 1.555 }, 3);
    expect(placed.coverFocus).toEqual({ x: 0.1235, y: 0.2, zoom: 1.56 });
    expect(placed.editedAt).toBe(3);
    expect(setCoverFocus(placed, { x: 0.1235, y: 0.2, zoom: 1.56 }, 4)).toBe(placed);
    // The middle is kept: on a tall picture it is not the default (SPEC, second round).
    expect(setCoverFocus(placed, { x: 0.5, y: 0.5, zoom: 1 }, 4).coverFocus).toEqual({
      x: 0.5,
      y: 0.5,
      zoom: 1,
    });
    expect(setCoverFocus(placed, null, 4)).not.toHaveProperty("coverFocus");
    // Another picture, a collage, or the cover card gone: the old place says nothing of it.
    expect(setCover(placed, ["https://x/p.jpg"], 4)).not.toHaveProperty("coverFocus");
    const collage = setCover(placed, ["https://x/h.jpg", "https://x/p.jpg"], 4);
    expect(collage).not.toHaveProperty("coverFocus");
    expect(setCoverFocus(collage, { x: 0.2, y: 0.2, zoom: 2 }, 5)).toBe(collage);
    expect(removeItem(placed, holiday!, 4)).not.toHaveProperty("coverFocus");
    // A focus read from somewhere on a collage is never drawn.
    expect(coverFocusOf({ ...collage, coverFocus: { x: 0.2, y: 0.2, zoom: 2 } })).toBeNull();
  });

  // QA A13: a cover of the person's own photo goes by that photo's id.
  it("name a cover of a card's own photo by its id, and drop the id when the card goes", () => {
    const { board: b0, next } = board();
    const own = "https://x/o/users%2Fu%2Fpictures%2Fpic-1?alt=media";
    const b1 = addToPool(
      b0,
      [
        { title: "holiday", imageUrl: own, pictureId: "pic-1" },
        { title: "poster", imageUrl: "https://x/p.jpg" },
      ],
      1,
      next,
    );
    const [holiday] = liveItems(b1).map((item) => item.uid);
    const covered = setCover(b1, [own], 2);
    expect(covered.coverPictureId).toBe("pic-1");
    expect(setCover(covered, ["https://x/p.jpg"], 3).coverPictureId).toBeNull();
    expect(setCover(covered, [own, "https://x/p.jpg"], 3).coverPictureId).toBeNull();
    const gone = removeItem(covered, holiday!, 3);
    expect(gone.coverPictureId).toBeNull();
    expect(
      putBack(
        gone,
        covered.items.find((item) => item.uid === holiday)!,
        4,
        [own],
      ).coverPictureId,
    ).toBe("pic-1");
  });

  it("bring their picture back into the cover on Undo, in its old place", () => {
    const { board: b0, next } = board();
    const b1 = addToPool(
      b0,
      [
        { title: "one", imageUrl: "https://x/1.jpg" },
        { title: "two", imageUrl: "https://x/2.jpg" },
        { title: "three", imageUrl: "https://x/3.jpg" },
      ],
      1,
      next,
    );
    const two = liveItems(b1).find((item) => item.title === "two")!;
    const collage = setCover(b1, ["https://x/2.jpg", "https://x/1.jpg", "https://x/3.jpg"], 2);
    const gone = removeItem(collage, two.uid, 3);
    expect(gone.coverImageUrls).toEqual(["https://x/1.jpg", "https://x/3.jpg"]);
    const back = putBack(gone, two, 4, collage.coverImageUrls);
    expect(back.coverImageUrls).toEqual(collage.coverImageUrls);
    expect(back.coverImageUrl).toBeNull();
    // A cover the card was never part of stays as it is.
    expect(putBack(removeItem(b1, two.uid, 3), two, 4, []).coverImageUrls).toEqual([]);
  });

  it("come back to the pool on Undo when their tier has gone meanwhile", () => {
    const { board: b0, next } = board();
    const b1 = addToPool(b0, [{ title: "a", imageUrl: null }], 1, next);
    const s = rankedTiers(b1)[0]!;
    const ia = liveItems(b1)[0]!.uid;
    const b2 = moveItem(b1, ia, s.uid, 0, 2);
    const card = b2.items.find((item) => item.uid === ia)!;
    const b3 = removeTier(removeItem(b2, ia, 3), s.uid, 4);
    const b4 = putBack(b3, card, 5);
    expect(titlesIn(b4, poolTier(b4)!.uid)).toEqual(["a"]);
  });
});

/** A card in the trash as a device from before, or the phone, may still send one. */
const trashedElsewhere = (board: Board, itemUid: string, at: number): Board => ({
  ...board,
  items: board.items.map((item) => (item.uid === itemUid ? { ...item, deletedAt: at } : item)),
});

describe("tiers", () => {
  it("are added at the end with the next letter, the pool staying last", () => {
    const { board: b0, next } = board();
    expect(nextTierLabel(b0)).toBe("E");
    const b1 = addTier(
      b0,
      { label: "E", caption: " fine ", colorLight: "#111111", colorDark: "#eeeeee" },
      2,
      next,
    );
    expect(rankedTiers(b1).map((tier) => tier.label)).toEqual(["S", "A", "B", "C", "D", "E"]);
    expect(rankedTiers(b1)[5]?.caption).toBe("fine");
    expect(poolTier(b1)?.position).toBe(6);
    expect(nextTierLabel(b1)).toBe("F");
    // Not past the ceiling the account keeps, the pool counted among the tiers, and not without a label.
    let b = b1;
    for (let i = 0; i < 20; i++) {
      b = addTier(
        b,
        { label: `t${i}`, caption: null, colorLight: "#111111", colorDark: "#eeeeee" },
        3,
        next,
      );
    }
    expect(rankedTiers(b)).toHaveLength(MAX_RANKED_TIERS);
    expect(b.tiers).toHaveLength(BOARD_LIMITS.tiers);
    expect(
      addTier(
        b1,
        { label: " ", caption: null, colorLight: "#111111", colorDark: "#eeeeee" },
        3,
        next,
      ),
    ).toBe(b1);
  });

  it("are renamed, captioned and recoloured, but the pool is not", () => {
    const { board: b0 } = board();
    const s = rankedTiers(b0)[0]!;
    const b1 = editTier(
      b0,
      s.uid,
      { label: "Top", caption: "", colorLight: "#000000", colorDark: "#ffffff" },
      2,
    );
    expect(rankedTiers(b1)[0]).toMatchObject({
      label: "Top",
      caption: null,
      colorLight: "#000000",
    });
    expect(
      editTier(
        b1,
        s.uid,
        { label: "Top", caption: null, colorLight: "#000000", colorDark: "#ffffff" },
        3,
      ),
    ).toBe(b1);
    const pool = poolTier(b0)!;
    expect(
      editTier(
        b0,
        pool.uid,
        { label: "x", caption: null, colorLight: "#000000", colorDark: "#ffffff" },
        2,
      ),
    ).toBe(b0);
  });

  it("go away with their cards to the pool, and come back with them", () => {
    const { board: b0, next } = board();
    const b1 = addToPool(
      b0,
      ["a", "b", "c"].map((title) => ({ title, imageUrl: null })),
      1,
      next,
    );
    const [s, a] = rankedTiers(b1);
    const pool = poolTier(b1)!;
    const [ia, ib] = itemsIn(b1, pool.uid).map((item) => item.uid);
    const b2 = arrangeItems(b1, [[ia!], [ib!], [], [], []], 2);
    const b3 = removeTier(b2, s!.uid, 3);
    expect(rankedTiers(b3).map((tier) => tier.label)).toEqual(["A", "B", "C", "D"]);
    expect(rankedTiers(b3).map((tier) => tier.position)).toEqual([0, 1, 2, 3]);
    expect(poolTier(b3)?.position).toBe(4);
    expect(titlesIn(b3, pool.uid)).toEqual(["c", "a"]);
    expect(titlesIn(b3, a!.uid)).toEqual(["b"]);
    const b4 = restoreTier(b3, s!, [ia!], 4);
    expect(rankedTiers(b4).map((tier) => tier.label)).toEqual(["S", "A", "B", "C", "D"]);
    expect(titlesIn(b4, s!.uid)).toEqual(["a"]);
    expect(titlesIn(b4, pool.uid)).toEqual(["c"]);
    expect(poolTier(b4)?.position).toBe(5);
    // The last tier stays; the pool cannot go.
    let one = b4;
    for (const tier of rankedTiers(b4).slice(1)) one = removeTier(one, tier.uid, 5);
    expect(rankedTiers(one)).toHaveLength(1);
    expect(removeTier(one, rankedTiers(one)[0]!.uid, 6)).toBe(one);
    expect(removeTier(one, pool.uid, 6)).toBe(one);
  });

  describe("placed into S–D by Play, all cards in one tier (design brief of 22.12)", () => {
    /** Three cards, all in the board's one tier, called `label`. */
    const oneTier = (label: string) => {
      const { board: b0, next } = board();
      let one = addToPool(
        b0,
        ["a", "b", "c"].map((title) => ({ title, imageUrl: null })),
        1,
        next,
      );
      for (const tier of rankedTiers(one).slice(1)) one = removeTier(one, tier.uid, 2);
      const [own] = rankedTiers(one);
      one = editTier(one, own!.uid, { ...own!, label, colorLight: "#123456" }, 2);
      return { one: arrangeItems(one, [one.items.map((item) => item.uid)], 3), own: own!, next };
    };
    const labelsOf = (b: Board) => rankedTiers(b).map((tier) => tier.label);

    it("is for a board of one tier with everything in it", () => {
      const { one, own } = oneTier("Films");
      expect(hasOneFullTier(one)).toBe(true);
      expect(standardRows(one)!.left).toBe(own.uid);
      const [first, ...rest] = itemsIn(one, own.uid).map((item) => item.uid);
      expect(standardRows(arrangeItems(one, [rest], 4))).toBeNull();
      expect(first).toBeDefined();
      expect(standardRows(board().board)).toBeNull();
    });

    it("puts the letters above the board's own tier, its cards where they were", () => {
      const { one, own, next } = oneTier("Films");
      const { board: six, added } = addStandardTiers(one, 4, next);
      expect(labelsOf(six)).toEqual(["S", "A", "B", "C", "D", "Films"]);
      expect(added).toEqual(
        rankedTiers(six)
          .slice(0, 5)
          .map((tier) => tier.uid),
      );
      expect(itemsIn(six, own.uid)).toHaveLength(3);
      expect(poolTier(six)!.position).toBe(6);
    });

    it("lets a tier named by a letter stand for it", () => {
      const { one, own, next } = oneTier("b");
      expect(standardRows(one)!.left).toBeNull();
      const { board: five, added } = addStandardTiers(one, 4, next);
      expect(labelsOf(five)).toEqual(["S", "A", "b", "C", "D"]);
      expect(rankedTiers(five)[2]!.uid).toBe(own.uid);
      expect(added).toHaveLength(4);
    });

    it("goes again, but for a tier renamed or filled meanwhile", () => {
      const { one, own, next } = oneTier("Films");
      const { board: six, added } = addStandardTiers(one, 4, next);
      expect(rankedTiers(withoutAddedTiers(six, added, 5))).toEqual(rankedTiers(one));

      const [s, a] = rankedTiers(six);
      const named = editTier(six, s!.uid, { ...s!, label: "Best" }, 5);
      const [first] = itemsIn(named, own.uid);
      const filled = moveItem(named, first!.uid, a!.uid, 0, 6);
      expect(labelsOf(withoutAddedTiers(filled, added, 7))).toEqual(["Best", "A", "Films"]);
      // A card of it in the trash comes back to it: that tier stays too.
      const binned = trashedElsewhere(filled, first!.uid, 7);
      expect(labelsOf(withoutAddedTiers(binned, added, 8))).toEqual(["Best", "A", "Films"]);
      expect(withoutAddedTiers(one, added, 8)).toBe(one);
    });
  });

  it("take their trashed cards to the pool when they go, so the trash keeps them", () => {
    const { board: b0, next } = board();
    const b1 = addToPool(b0, [{ title: "a", imageUrl: null }], 1, next);
    const [s] = rankedTiers(b1);
    const pool = poolTier(b1)!;
    const [ia] = itemsIn(b1, pool.uid).map((item) => item.uid);
    const b2 = trashedElsewhere(arrangeItems(b1, [[ia!], [], [], [], []], 2), ia!, 3);
    const b3 = removeTier(b2, s!.uid, 4);
    const trashed = b3.items.find((item) => item.uid === ia);
    expect(trashed).toMatchObject({ tierUid: pool.uid });
    expect(trashed?.deletedAt).toBe(3);
    // Read back as the account and this browser read it: the card is still there, in the trash.
    const again = parseBoard(JSON.parse(JSON.stringify(b3)));
    expect(again?.items.find((item) => item.uid === ia)?.deletedAt).toBe(3);
    // Restored, it comes back to the pool.
    expect(titlesIn(restoreItem(again!, ia!, 5), pool.uid)).toEqual(["a"]);
  });

  it("are reordered, with a tier not named keeping to the end", () => {
    const { board: b0 } = board();
    const [s, a, b, c, d] = rankedTiers(b0).map((tier) => tier.uid);
    const b1 = reorderTiers(b0, [d!, c!, "ghost", s!], 2);
    expect(rankedTiers(b1).map((tier) => tier.label)).toEqual(["D", "C", "S", "A", "B"]);
    expect(rankedTiers(b1).map((tier) => tier.position)).toEqual([0, 1, 2, 3, 4]);
    expect(reorderTiers(b1, [d!, c!, s!, a!, b!], 3)).toBe(b1);
  });
});

describe("the board's card", () => {
  it("counts what is ranked and what waits, and shares the bar among the tiers", () => {
    const { board: b0, next } = board();
    const b1 = addToPool(
      b0,
      ["a", "b", "c"].map((title, i) => ({ title, imageUrl: i === 0 ? "https://x/a.jpg" : null })),
      1,
      next,
    );
    const [ia, ib] = liveItems(b1).map((item) => item.uid);
    const b2 = arrangeItems(b1, [[ia!], [ib!], [], [], []], 2);
    expect(rankedCount(b2)).toBe(2);
    expect(poolCount(b2)).toBe(1);
    expect(tierShares(b2).map((share) => share.count)).toEqual([1, 1, 0, 0, 0]);
    expect(previewsOf(b2)).toEqual(["https://x/a.jpg"]);
  });

  // Night W7 (18.11.2026): no blank tile in the automatic collage.
  it("draws its collage from the cards that have a picture only", () => {
    const { board: b0, next } = board();
    const b1 = addToPool(
      b0,
      [
        { title: "none", imageUrl: null },
        { title: "empty", imageUrl: "" },
        { title: "phone's own", imageUrl: "content://media/external/images/1" },
        { title: "file", imageUrl: "file:///sdcard/a.jpg" },
        { title: "pictured", imageUrl: "https://x/a.jpg" },
        { title: "again", imageUrl: "https://x/a.jpg" },
        { title: "another", imageUrl: "https://x/b.jpg" },
      ],
      1,
      next,
    );
    expect(previewsOf(b1)).toEqual(["https://x/a.jpg", "https://x/b.jpg"]);
    expect(liveItems(b1).map(pictureOfCard)).toEqual([
      null,
      null,
      null,
      null,
      "https://x/a.jpg",
      "https://x/a.jpg",
      "https://x/b.jpg",
    ]);
  });
});

describe("the list of boards", () => {
  const at = (uid: string, editedAt: number, extra: Partial<Board> = {}): Board => ({
    ...newBoard(uid, uid, editedAt, uids()),
    ...extra,
  });

  it("puts starred boards first by the time they were starred, then the rest newest first", () => {
    const boards = [
      at("old", 1),
      at("new", 3),
      at("star1", 2, { favouritedAt: 10 }),
      at("star2", 0, { favouritedAt: 20 }),
      at("gone", 5, { deletedAt: 6 }),
    ];
    const arranged = arrangeBoards(boards, "recent");
    expect(arranged.favourites.map((b) => b.uid)).toEqual(["star2", "star1"]);
    expect(arranged.rest.map((b) => b.uid)).toEqual(["new", "old"]);
    expect(shouldGroup(arranged, false)).toBe(true);
    expect(shouldGroup(arranged, true)).toBe(false);
    expect(shouldGroup(arrangeBoards([at("x", 1)], "recent"), false)).toBe(false);
  });

  it("orders the rest by name, by most ranked and by most in the pool, the last touch breaking ties", () => {
    /** A board with `ranked` cards in S and `waiting` in the pool. */
    const filled = (uid: string, editedAt: number, ranked: number, waiting: number) => {
      const next = uids();
      const b = addToPool(
        newBoard(uid, uid, editedAt, next),
        Array.from({ length: ranked + waiting }, (_, i) => ({ title: `c${i}`, imageUrl: null })),
        editedAt,
        next,
      );
      const s = liveItems(b)
        .slice(0, ranked)
        .map((item) => item.uid);
      return { ...arrangeItems(b, [s, [], [], [], []], editedAt), editedAt };
    };
    const boards = [
      filled("banana", 1, 1, 5),
      filled("Apple", 2, 4, 0),
      filled("cherry", 3, 0, 2),
      filled("apple", 4, 1, 1),
    ];
    const order = (sort: Parameters<typeof arrangeBoards>[1]) =>
      arrangeBoards(boards, sort).rest.map((b) => b.uid);
    expect(order("recent")).toEqual(["apple", "cherry", "Apple", "banana"]);
    expect(order("name")).toEqual(["apple", "Apple", "banana", "cherry"]);
    expect(order("ranked")).toEqual(["Apple", "apple", "banana", "cherry"]);
    expect(order("pool")).toEqual(["banana", "cherry", "apple", "Apple"]);
  });

  it("shows the ones in progress, the public ones and the copies of somebody else's, and narrows by words", () => {
    const next = uids();
    const waiting = addToPool(
      newBoard("waiting", "waiting", 4, next),
      [{ title: "a", imageUrl: null }],
      4,
      next,
    );
    const [card] = liveItems(waiting).map((item) => item.uid);
    const done = { ...arrangeItems(waiting, [[card!], [], [], [], []], 5), uid: "done" };
    const boards = [
      at("films", 1, { publishedId: "p1", authorName: "danylo" }),
      at("saved", 2, { authorName: "someone" }),
      at("Pizza in Lisbon", 3),
      waiting,
      done,
    ];
    const ids = (filters: Parameters<typeof arrangeBoards>[2]) =>
      arrangeBoards(boards, "recent", filters).rest.map((b) => b.uid);
    expect(ids({ show: "all" })).toHaveLength(5);
    // Nothing ranked yet, or something still in the pool; every card placed is done.
    expect(ids({ show: "inProgress" })).toEqual(["waiting", "Pizza in Lisbon", "saved", "films"]);
    expect(ids({ show: "public" })).toEqual(["films"]);
    // A list one published carries one's own name: it is not somebody else's.
    expect(ids({ show: "saved" })).toEqual(["saved"]);
    // A copy taken from a published list is saved too, even before its author's name comes.
    expect(isSavedCopy(at("copy", 6, { takenFrom: "L9" }))).toBe(true);
    expect(isSavedCopy(boards[0]!)).toBe(false);
    expect(isSavedCopy(boards[2]!)).toBe(false);
    expect(ids({ query: "PIZ" })).toEqual(["Pizza in Lisbon"]);
    expect(ids({ query: "  " })).toHaveLength(5);
    expect(isNarrowed({ show: "all", query: " " })).toBe(false);
    expect(isNarrowed({ show: "saved" })).toBe(true);
    expect(isNarrowed({ query: "x" })).toBe(true);
  });

  it("finds a title typed without its capital İ or its accents", () => {
    const boards = [at("İstanbul Hatırası", 1), at("Pokémon cards", 2), at("Iğdır Ovası", 3)];
    const ids = (query: string) =>
      arrangeBoards(boards, "recent", { query }).rest.map((b) => b.uid);
    expect(ids("istanbul")).toEqual(["İstanbul Hatırası"]);
    expect(ids("pokemon")).toEqual(["Pokémon cards"]);
    expect(ids("ığdır")).toEqual(["Iğdır Ovası"]);
  });

  it("orders by name in the site's language, not the browser's", () => {
    const boards = ["Ćwiczenia", "Czytanie", "Śpiew", "Szachy"].map((title, i) => at(title, i));
    try {
      setStrings("pl", {});
      expect(arrangeBoards(boards, "name").rest.map((b) => b.uid)).toEqual([
        "Czytanie",
        "Ćwiczenia",
        "Szachy",
        "Śpiew",
      ]);
    } finally {
      setStrings("en", null);
    }
  });

  it("forgets the topic with the section it belongs to, and leaves the copy behind on a new one", () => {
    const b = { ...at("x", 1), category: "games" as const };
    const topic = { id: "t1", name: "Pokémon" };
    const withTopic = setTopic(b, topic, 2);
    expect(withTopic).toMatchObject({ topic, editedAt: 2 });
    expect(setTopic(withTopic, { ...topic }, 3)).toBe(withTopic);
    expect(setCategory(withTopic, "games", 4)).toBe(withTopic);
    expect(setCategory(withTopic, "anime", 4)).toMatchObject({ category: "anime", topic: null });
    expect(setTopic(withTopic, null, 5).topic).toBeNull();
  });

  it("stars and unstars without touching the edit time, and says when the star changed", () => {
    const b = at("x", 1);
    const starred = setFavourite(b, 9, 9);
    expect(starred).toMatchObject({ favouritedAt: 9, favouriteChangedAt: 9, editedAt: 1 });
    expect(setFavourite(starred, 9, 12)).toBe(starred);
    expect(setFavourite(starred, null, 12)).toMatchObject({
      favouritedAt: null,
      favouriteChangedAt: 12,
      editedAt: 1,
    });
    // Not an edit: the fingerprint stays, and a published list is not behind for it.
    const out = { ...b, publishedId: "p1", publishedEditedAt: 1 };
    expect(fingerprintText(setFavourite(out, 9, 9))).toBe(fingerprintText(out));
    expect(isBehind(setFavourite(out, 9, 9))).toBe(false);
  });

  it("counts a star from before the account kept it from when it was given", () => {
    expect(favouriteChangedAtOf(at("x", 1))).toBeNull();
    expect(favouriteChangedAtOf(at("x", 1, { favouritedAt: 7 }))).toBe(7);
    expect(favouriteChangedAtOf(at("x", 1, { favouritedAt: null, favouriteChangedAt: 8 }))).toBe(8);
  });

  it("takes the account's star only when it changed later, and nothing else with it", () => {
    const starred = at("x", 1, { favouritedAt: 7, favouriteChangedAt: 7 });
    // Unstarred later on another device.
    expect(takeFavourite(starred, null, 9)).toEqual({
      ...starred,
      favouritedAt: null,
      favouriteChangedAt: 9,
    });
    // Older, or the same moment, or not said at all: the star here stays.
    expect(takeFavourite(starred, null, 5)).toBe(starred);
    expect(takeFavourite(starred, null, 7)).toBe(starred);
    expect(takeFavourite(starred, null, undefined)).toBe(starred);
    // A star from before the account kept it counts from when it was given.
    const old = at("x", 1, { favouritedAt: 7 });
    expect(takeFavourite(old, null, 6)).toBe(old);
    expect(takeFavourite(old, 8, 8)).toMatchObject({ favouritedAt: 8, favouriteChangedAt: 8 });
    expect(takeFavourite(at("x", 1), 4, 4)).toMatchObject({ favouritedAt: 4, editedAt: 1 });
  });

  it("keeps up to six chosen pictures for the cover, one alone being the cover itself", () => {
    const b = at("x", 1);
    const one = setCover(b, ["https://x/1.jpg"], 2);
    expect(one.coverImageUrl).toBe("https://x/1.jpg");
    const many = setCover(
      one,
      Array.from({ length: 8 }, (_, i) => `https://x/${i}.jpg`),
      3,
    );
    expect(many.coverImageUrls).toHaveLength(6);
    expect(many.coverImageUrl).toBeNull();
    expect(setCover(many, many.coverImageUrls, 4)).toBe(many);
  });
});

describe("the trash", () => {
  it("lists deleted boards only, newest first, and empties", () => {
    const { board: b0, next } = board();
    const b1 = addToPool(
      b0,
      ["a", "b"].map((title) => ({ title, imageUrl: null })),
      1,
      next,
    );
    const [ia] = liveItems(b1).map((item) => item.uid);
    // A card trashed by a device from before: hidden, not listed.
    const live = trashedElsewhere(b1, ia!, 5);
    const gone = trashBoard(newBoard("other", "Other", 1, uids()), 7);
    const older = trashBoard(newBoard("older", "Older", 1, uids()), 6);
    const entries = trashEntriesOf([live, older, gone]);
    expect(entries.map((entry) => entry.board.uid)).toEqual(["other", "older"]);
    expect(entries[0]).toMatchObject({ deletedAt: 7, itemCount: 0 });
    expect(restoreBoard(gone).deletedAt).toBeNull();
    expect(restoreBoard(live)).toBe(live);
    expect(trashBoard(gone, 9)).toBe(gone);
    // To the trash and back, a list keeps its last edit and so its place in Recent.
    expect(gone.editedAt).toBe(1);
    expect(restoreBoard(gone).editedAt).toBe(1);

    const emptied = withoutTrash([live, gone]);
    expect(emptied.map((b) => b.uid)).toEqual(["board"]);
    expect(emptied[0]?.items.map((item) => item.title)).toEqual(["b"]);
    // Nothing in the trash: the same boards back.
    expect(withoutTrash([b1])[0]).toBe(b1);
  });
});

describe("a card's picture changed", () => {
  const cards = () => {
    const { board: b0, next } = board();
    const b1 = addToPool(
      b0,
      [
        {
          title: "Dune",
          imageUrl: "https://x/old.jpg",
          credit: "Old credit",
          attribution: { source: "tmdb", id: "tmdb:movie:1" },
        },
        { title: "Heat", imageUrl: null },
      ],
      1,
      next,
    );
    const [dune, heat] = liveItems(b1);
    return { b1, dune: dune!, heat: heat! };
  };
  const fresh = {
    imageUrl: "https://x/new.jpg",
    pictureId: "p9",
    credit: null,
    attribution: { source: "web", link: "https://site.test/dune" },
    source: "MANUAL" as const,
  };

  it("keeps the card's name and place, and takes the new picture with what goes with it", () => {
    const { b1, dune } = cards();
    const b2 = setPicture(b1, dune.uid, fresh, 5);
    const after = liveItems(b2).find((item) => item.uid === dune.uid)!;
    expect(after).toMatchObject({
      title: "Dune",
      tierUid: dune.tierUid,
      position: dune.position,
      imageUrl: "https://x/new.jpg",
      pictureId: "p9",
      credit: null,
      attribution: { source: "web", link: "https://site.test/dune" },
      source: "MANUAL",
    });
    expect(b2.editedAt).toBe(5);
    // Undo gives the old one back, whole.
    const back = setPicture(b2, dune.uid, pictureOf(dune), 6);
    expect(liveItems(back).find((item) => item.uid === dune.uid)).toMatchObject({
      imageUrl: "https://x/old.jpg",
      pictureId: null,
      credit: "Old credit",
      attribution: { source: "tmdb", id: "tmdb:movie:1" },
    });
  });

  it("keeps the place chosen on a picture when the same picture comes again, and not on another", () => {
    const { b1, dune } = cards();
    const placed = { x: 0.3, y: 0.2, zoom: 1.5 };
    // The link's answer lands, the editor places it, and the same answer lands once more.
    const landed = setPicture(b1, dune.uid, fresh, 5);
    const adjusted = setPictureFocus(landed, dune.uid, placed, 6);
    const again = setPicture(adjusted, dune.uid, { ...fresh, credit: "Filled later" }, 7);
    expect(liveItems(again).find((item) => item.uid === dune.uid)).toMatchObject({
      imageUrl: "https://x/new.jpg",
      credit: "Filled later",
      pictureFocus: placed,
    });
    // Another picture starts at its default.
    const other = setPicture(adjusted, dune.uid, { ...fresh, imageUrl: "https://x/other.jpg" }, 7);
    expect(liveItems(other).find((item) => item.uid === dune.uid)).not.toHaveProperty(
      "pictureFocus",
    );
    // The same address as another copy (another id) is another picture too.
    const copy = setPicture(adjusted, dune.uid, { ...fresh, pictureId: "p10" }, 7);
    expect(liveItems(copy).find((item) => item.uid === dune.uid)).not.toHaveProperty(
      "pictureFocus",
    );
    // A focus said with the picture is the one it goes with: Undo's, none included.
    const told = setPicture(adjusted, dune.uid, { ...fresh, pictureFocus: null }, 7);
    expect(liveItems(told).find((item) => item.uid === dune.uid)).not.toHaveProperty(
      "pictureFocus",
    );
  });

  it("drops the attribution with the picture, and changes nothing for a card that is gone", () => {
    const { b1, dune } = cards();
    const none = setPicture(
      b1,
      dune.uid,
      { imageUrl: null, pictureId: null, credit: null, source: "MANUAL" },
      5,
    );
    expect(liveItems(none).find((item) => item.uid === dune.uid)).not.toHaveProperty("attribution");
    expect(setPicture(b1, "nobody", fresh, 5)).toBe(b1);
    const removed = removeItem(b1, dune.uid, 2);
    expect(setPicture(removed, dune.uid, fresh, 5)).toBe(removed);
  });

  it("puts the new picture on the cover in the old one's place, unless another card shows the old", () => {
    const { b1, dune } = cards();
    const covered = setCover(b1, ["https://x/a.jpg", "https://x/old.jpg"], 2);
    expect(setPicture(covered, dune.uid, fresh, 5).coverImageUrls).toEqual([
      "https://x/a.jpg",
      "https://x/new.jpg",
    ]);
    expect(setPicture(covered, dune.uid, { ...fresh, imageUrl: null }, 5).coverImageUrls).toEqual([
      "https://x/a.jpg",
    ]);
    const twice = addToPool(
      covered,
      [{ title: "Dune again", imageUrl: "https://x/old.jpg" }],
      3,
      () => "again",
    );
    expect(setPicture(twice, dune.uid, fresh, 5).coverImageUrls).toEqual(covered.coverImageUrls);
  });

  it("puts a card at the front of the pool, the rest after it in their order", () => {
    const { b1, heat } = cards();
    const pool = poolTier(b1)!;
    const b2 = toPoolFront(b1, heat.uid, 5);
    expect(titlesIn(b2, pool.uid)).toEqual(["Heat", "Dune"]);
  });
});

describe("a card's focus", () => {
  const made = () => {
    let n = 0;
    const next = () => `u${n++}`;
    return addToPool(
      newBoard("b", "Animals", 1, next),
      [
        { title: "Fox", imageUrl: "https://x/fox.jpg" },
        { title: "Words", imageUrl: null },
      ],
      1,
      next,
    );
  };

  it("keeps where a card's picture is looked at, rounded, until its picture changes", () => {
    const b = made();
    const [fox, words] = b.items;
    const placed = setPictureFocus(b, fox!.uid, { x: 0.123456, y: 0.5, zoom: 1.234 }, 2);
    expect(placed.items[0]!.pictureFocus).toEqual({ x: 0.1235, y: 0.5, zoom: 1.23 });
    expect(placed.editedAt).toBe(2);
    expect(setPictureFocus(placed, fox!.uid, { x: 0.1235, y: 0.5, zoom: 1.23 }, 3)).toBe(placed);
    expect(cardFocusByPicture(placed).get("https://x/fox.jpg")).toEqual({
      x: 0.1235,
      y: 0.5,
      zoom: 1.23,
    });
    // Null puts back the picture's default; a card without a picture has none.
    expect(setPictureFocus(placed, fox!.uid, null, 3).items[0]).not.toHaveProperty("pictureFocus");
    expect(setPictureFocus(b, words!.uid, { x: 0.2, y: 0.2, zoom: 1 }, 3)).toBe(b);
    // Another picture starts at its own default.
    const changed = setPicture(
      placed,
      fox!.uid,
      { imageUrl: "https://x/fox2.jpg", pictureId: null, credit: null, source: "MANUAL" },
      4,
    );
    expect(changed.items[0]).not.toHaveProperty("pictureFocus");
    // Undo gives the old picture back with its focus.
    const back = setPicture(changed, fox!.uid, pictureOf(placed.items[0]!), 5);
    expect(back.items[0]!.pictureFocus).toEqual({ x: 0.1235, y: 0.5, zoom: 1.23 });
    // Read back only on a card with a picture.
    expect(parseBoard(placed)?.items[0]?.pictureFocus).toEqual({ x: 0.1235, y: 0.5, zoom: 1.23 });
    const odd = {
      ...placed,
      items: [placed.items[0]!, { ...words!, pictureFocus: { x: 0.2, y: 0.2, zoom: 1 } }],
    };
    expect(parseBoard(odd)?.items[1]).not.toHaveProperty("pictureFocus");
  });

  it("renames a card within the title's limit, touches the board and changes what syncs (W22)", () => {
    const { board: b, next } = board();
    const pooled = addToPool(
      b,
      [{ title: "Untitled card", imageUrl: "https://x/up.jpg" }],
      2,
      next,
    );
    const [card] = liveItems(pooled);
    const named = renameItem(pooled, card!.uid, "  Grandma's   garden ", 7);
    expect(named.items.find((item) => item.uid === card!.uid)?.title).toBe("Grandma's garden");
    expect(named.editedAt).toBe(7);
    expect(fingerprintText(named)).not.toBe(fingerprintText(pooled));
    // Cut at the limit, as a title typed anywhere else.
    const long = renameItem(pooled, card!.uid, "x".repeat(BOARD_LIMITS.title + 20), 8);
    expect(long.items.find((item) => item.uid === card!.uid)?.title).toHaveLength(
      BOARD_LIMITS.title,
    );
    // A card with a picture may lose its name: it shows the picture alone (Danylo, 23.11).
    const nameless = renameItem(named, card!.uid, "   ", 9);
    expect(nameless.items.find((item) => item.uid === card!.uid)?.title).toBe("");
    expect(nameless.editedAt).toBe(9);
    // One without a picture keeps its name; the same name, a card thrown away or none leave it be.
    const words = addToPool(b, [{ title: "Dune", imageUrl: null }], 2, next);
    const [word] = liveItems(words);
    expect(renameItem(words, word!.uid, "   ", 9)).toBe(words);
    expect(renameItem(named, card!.uid, "Grandma's garden", 9)).toBe(named);
    expect(renameItem(named, "nobody", "New", 9)).toBe(named);
    const gone = removeItem(named, card!.uid, 9);
    expect(renameItem(gone, card!.uid, "New", 10)).toBe(gone);
  });
});

describe("a sending time guessed from the list", () => {
  const guessed = () => ({
    ...newBoard("g", "Games", 1000, () => "t"),
    publishedId: "L1",
    editedAt: 6500,
    publishedEditedAt: 1000,
    publishedEditedAtGuessed: true as const,
  });

  it("is the board's own once the list shows the board as it is", () => {
    const settled = sentAsItIs(guessed());
    expect(settled.publishedEditedAt).toBe(6500);
    expect(settled.publishedEditedAtGuessed).toBeUndefined();
    expect(isBehind(settled)).toBe(false);
  });

  it("is known, not guessed, once the board is sent from here", () => {
    expect(setPublished(guessed(), "L1", "Danylo", 7000).publishedEditedAtGuessed).toBeUndefined();
    expect(setRanking(guessed(), "L2", 7000).publishedEditedAtGuessed).toBeUndefined();
  });
});

// An Update held for staff (CONTRACT, Updates held for staff; 29.11.2026).
describe("setUpdateReview", () => {
  const out = (): Board => ({ ...newBoard("b", "Films", 1000, uids()), publishedId: "L1" });
  const refusal = { reason: "Nudity", at: 5000 };

  it("marks an Update waiting, a refusal with its reason, or neither", () => {
    const waiting = setUpdateReview(out(), true, null);
    expect(waiting.updateUnderReview).toBe(true);
    expect(waiting.updateRefused).toBeUndefined();
    const refused = setUpdateReview(waiting, false, refusal);
    expect(refused.updateUnderReview).toBeUndefined();
    expect(refused.updateRefused).toEqual(refusal);
    const cleared = setUpdateReview(refused, false, null);
    expect("updateUnderReview" in cleared).toBe(false);
    expect("updateRefused" in cleared).toBe(false);
  });

  it("is the same board when nothing changes", () => {
    const refused = setUpdateReview(out(), false, refusal);
    expect(setUpdateReview(refused, false, { ...refusal })).toBe(refused);
    const plain = out();
    expect(setUpdateReview(plain, false, null)).toBe(plain);
  });

  it("is cleared by the next publish or ranking sent from here", () => {
    const waiting = setUpdateReview(out(), true, null);
    expect(setPublished(waiting, "L1", "Danylo", 7000).updateUnderReview).toBeUndefined();
    const refused = setUpdateReview(out(), false, refusal);
    expect(setPublished(refused, "L1", "Danylo", 7000).updateRefused).toBeUndefined();
    expect(setRanking(refused, "L2", 7000).updateRefused).toBeUndefined();
  });

  it("is kept on this device, and read back as it was written", () => {
    const refused = setUpdateReview(setUpdateReview(out(), true, null), false, refusal);
    expect(parseBoard(JSON.parse(JSON.stringify(refused)))).toMatchObject({
      updateRefused: refusal,
    });
    const waiting = setUpdateReview(out(), true, null);
    expect(parseBoard(JSON.parse(JSON.stringify(waiting)))?.updateUnderReview).toBe(true);
    // A broken refusal from an old or foreign copy is left out, not drawn.
    expect(
      parseBoard(JSON.parse(JSON.stringify({ ...out(), updateRefused: { reason: " ", at: 1 } })))
        ?.updateRefused,
    ).toBeUndefined();
  });
});

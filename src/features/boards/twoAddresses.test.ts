import { describe, expect, it } from "vitest";
import type { ReaderRanking } from "../../api/community";
import type { PublishedList } from "../../api/types";
import { pairCards } from "../../lib/sameCards";
import { listIn } from "../../lib/translated";
import { apiPicture, pagePicture } from "../../test/addresses";
import { copyRankingOf } from "./copyRanking";
import { holdsArrangement, mineOfCopy, rearrangeCopy } from "./listCopies";
import { addToPool, arrangeItems, itemsIn, liveItems, rankedTiers, type Board } from "./model";
import { ownCardsOfRanking, withOwnCards } from "./ownCards";
import { boardFromList } from "./publish";
import { arrangedOf } from "./rankingLink";
import { onListNow, seenOf } from "./unsavedVersion";

/*
 * The Coordinator, 26.12.2026, on the live site: three cards placed on a list
 * opened by its address, and Share said that a link needs one placed. The
 * board was begun from the page's own data and compared with the backend's
 * answer, and the two name one picture differently.
 */

const ID = "i1koQWICRLkaghzQbFZN";
const titles = ["Oxxxymiron", "Face", "Allj", "Mot"];

const listWith = (picture: typeof pagePicture, updatedAt = 7, names = titles): PublishedList =>
  ({
    id: ID,
    title: "Rappers",
    authorUid: "house",
    authorName: "TierYourLife",
    category: "music",
    itemCount: names.length,
    coverImageUrl: null,
    previewImages: [],
    updatedAt,
    tiers: ["S", "A"].map((label) => ({
      label,
      caption: null,
      colorLight: "#111111",
      colorDark: "#222222",
    })),
    items: names.map((title) => ({ title, imageUrl: picture(ID, `w-${title}`), tierIndex: null })),
    translations: { uk: { Face: "Фейс" } },
  }) as unknown as PublishedList;

const page = listWith(pagePicture);
const api = listWith(apiPicture);

let n = 0;
const uid = () => `u${n++}`;
const uidsOf = (board: Board, ...names: string[]) =>
  names.map((title) => liveItems(board).find((card) => card.title === title)!.uid);
/** Mot and Face in S, Allj in A, Oxxxymiron left. */
const placed = (board: Board) =>
  arrangeItems(board, [uidsOf(board, "Mot", "Face"), uidsOf(board, "Allj")], 200);

describe.each([
  ["begun from the page's data, compared with the backend's answer", page, api],
  ["begun from the backend's answer, compared with the page's data", api, page],
])("a board %s", (_, from, source) => {
  const board = placed(boardFromList(from, null, 100, uid));

  it("has a link, with no cards of one's own", () => {
    expect(arrangedOf(board, source)).toMatchObject({
      rows: [[3, 1], [2]],
      pool: [0],
      removed: [],
      own: [],
      over: 0,
    });
  });

  it("is a ranking of the list's cards alone", () => {
    expect(copyRankingOf(board, source)).toMatchObject({
      rows: [[3, 1], [2]],
      pool: [0],
      addedCards: [],
    });
  });

  it("is so without the places too, as a board saved before them", () => {
    const old = {
      ...board,
      origin: undefined,
      items: board.items.map((card) => ({ ...card, sourceIndex: undefined })),
    };
    expect(copyRankingOf(old, source)).toMatchObject({ rows: [[3, 1], [2]], addedCards: [] });
  });

  it("keeps the one card that is one's own as one's own", () => {
    const more = addToPool(
      board,
      [{ title: "Mine", imageUrl: pagePicture("other", "x") }],
      210,
      uid,
    );
    expect(arrangedOf(more, source)).toMatchObject({ removed: [], own: [{ title: "Mine" }] });
  });

  it("is still the list's copy: its arrangement is read, compared and changed", () => {
    expect(mineOfCopy(board, source)).toEqual({ rows: [[3, 1], [2]], poolOrder: [0] });
    expect(holdsArrangement(board, source, [[3, 1], [2]])).toBe(true);
    expect(holdsArrangement(board, source, [[0], [2]])).toBe(false);
    const moved = rearrangeCopy(board, source, [[0], []], 300)!;
    expect(itemsIn(moved, rankedTiers(moved)[0]!.uid).map((card) => card.title)).toEqual([
      "Oxxxymiron",
    ]);
  });

  it("stays as it is over the same version of the list", () => {
    const version = { board, seen: seenOf(from), copy: null };
    expect(onListNow(version, source, 300, uid)).toBe(board);
  });

  it("finds its cards in the author's next version, renamed ones by their picture", () => {
    const next = { ...source, updatedAt: 8 };
    next.items = source.items.map((item) =>
      item.title === "Face" ? { ...item, title: "Ivan Dryomin" } : item,
    );
    const now = onListNow({ board, seen: seenOf(from), copy: null }, next, 300, uid);
    expect(arrangedOf(now, next)).toMatchObject({ rows: [[3, 1], [2]], removed: [], own: [] });
    // The picture kept beside the board may be under either address as well.
    const mixed = onListNow({ board, seen: seenOf(source), copy: null }, next, 300, uid);
    expect(arrangedOf(mixed, next)).toMatchObject({ rows: [[3, 1], [2]], removed: [], own: [] });
    expect(liveItems(mixed)[0]!.imageUrl).toBe(next.items[0]!.imageUrl);
  });

  it("pairs by the picture alone when every name is another", () => {
    const other = source.items.map((item, at) => ({ ...item, title: `N${at}` }));
    expect(pairCards(from.items, other)).toEqual([0, 1, 2, 3]);
  });
});

/** The site's address until 20.11.2026, as the backend's answers named pictures from 09.11 on. */
const oldApiPicture = (listId: string, name: string) =>
  apiPicture(listId, name).replace("tieryourlife.com", "tieryourlife.web.app");

// Both rankings found with the list's cards as one's own had them under translated names too.
describe("a board begun in the reader's language", () => {
  const uk = { Oxxxymiron: "Оксимирон", Face: "Фейс", Allj: "Элджей", Mot: "Мот" };
  const inUk = (picture: typeof pagePicture) => ({ ...listWith(picture), translations: { uk } });

  it.each([
    ["the page's data and the backend's answer", pagePicture, apiPicture],
    ["the backend's answer and the page's data", apiPicture, pagePicture],
    ["the page's data and the backend's answer of November", pagePicture, oldApiPicture],
    ["a board of November and the backend's answer now", oldApiPicture, apiPicture],
  ])("has every card of the list in its place: %s", (_name, from, to) => {
    const begun = boardFromList(listIn(inUk(from), "uk"), null, 100, uid);
    const board = arrangeItems(
      begun,
      [uidsOf(begun, "Мот", "Фейс"), uidsOf(begun, "Элджей", "Оксимирон")],
      200,
    );
    const source = inUk(to);
    expect(copyRankingOf(board, source)).toMatchObject({
      rows: [
        [3, 1],
        [2, 0],
      ],
      pool: [],
      addedCards: [],
    });
    expect(arrangedOf(board, source)).toMatchObject({ removed: [], own: [] });
  });
});

describe("a card whose translation was put right after the copy was saved", () => {
  const inUk = (picture: typeof pagePicture, face: string, updatedAt = 7) => ({
    ...listWith(picture, updatedAt),
    translations: { uk: { Face: face } },
  });
  const begun = boardFromList(listIn(inUk(pagePicture, "Обличчя"), "uk"), null, 100, uid);
  const board = arrangeItems(begun, [uidsOf(begun, "Обличчя", "Mot"), []], 200);

  it.each([
    ["a person's list, whose version stays", 7],
    ["a house list, whose version moves on", 8],
  ])("is the list's still: %s", (_name, version) => {
    const source = inUk(apiPicture, "Фейс", version);
    expect(copyRankingOf(board, source)).toMatchObject({ rows: [[1, 3], []], addedCards: [] });
    expect(arrangedOf(board, source)).toMatchObject({ rows: [[1, 3], []], removed: [], own: [] });
  });

  it("is one's own with a picture of one's own, or added beside the list's", () => {
    const source = inUk(apiPicture, "Фейс");
    const face = uidsOf(board, "Обличчя")[0]!;
    const change = (what: object) => ({
      ...board,
      items: board.items.map((card) => (card.uid === face ? { ...card, ...what } : card)),
    });
    for (const own of [
      change({ pictureId: "p1", imageUrl: null }),
      change({ imageUrl: "https://image.tmdb.org/t/p/w500/a.jpg" }),
      change({ sourceIndex: undefined }),
    ])
      expect(arrangedOf(own, source)).toMatchObject({ removed: [1], own: [{ title: "Обличчя" }] });
  });

  it("is the one at its place when two of the list share a picture", () => {
    const twins = (names: string[]) => {
      const list = listWith(apiPicture, 7, names);
      return { ...list, items: list.items.map((i) => ({ ...i, imageUrl: apiPicture(ID, "one") })) };
    };
    const saved = boardFromList(twins(["Old A", "Old B"]), null, 100, uid);
    const arranged = arrangeItems(saved, [uidsOf(saved, "Old B"), uidsOf(saved, "Old A")], 200);
    expect(arrangedOf(arranged, twins(["New A", "New B"]))).toMatchObject({ rows: [[1], [0]] });
  });
});

describe("a ranking sent before 26.12.2026 with the list's cards as one's own", () => {
  // As the backend keeps an added card: a copy in the ranking's folder, named for the list's.
  const kept = (title: string, name: string) => ({
    title,
    imageUrl: apiPicture(`ranking-${ID}_me`, name),
    tierIndex: null,
    credit: null,
  });
  const ranking = {
    addedCards: [
      kept("Mot", `${ID}-w-Mot_p_8a0c3861-52af-470b-9ded-871cab9bf046`),
      kept("Фейс", `${ID}-w-Face`),
      kept("Mine", "w-0cd646cd4326a7484e4a7239cf6cfe38"),
      // The list's name on another picture is the person's own card.
      kept("Allj", "w-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"),
    ],
    allRows: [[4, 6, 5], [7]],
  } as unknown as ReaderRanking;

  it("sends only the person's own again", () => {
    const own = ownCardsOfRanking(ranking, api)!;
    expect(own.addedCards.map((card) => card.title)).toEqual(["Mine", "Allj"]);
    expect(withOwnCards([[3, 1], [2]], 4, own).rows).toEqual([
      [3, 1, 4],
      [2, 5],
    ]);
  });

  it("has none when all were the list's", () => {
    const all = { ...ranking, addedCards: ranking.addedCards!.slice(0, 2), allRows: [[4, 5], []] };
    expect(ownCardsOfRanking(all, api)).toBeNull();
  });
});

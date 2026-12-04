import { describe, expect, it } from "vitest";
import type { PublishedList } from "../../api/types";
import { newBoard, setPublished } from "./model";
import { boardForOwnList, publishedCollageOf } from "./ownList";
import { matchPublicArt } from "./boardCollage";
import { coverOf } from "./publish";

const uids = () => {
  let n = 0;
  return () => `u${n++}`;
};

const tier = (label: string) => ({
  label,
  caption: null,
  colorLight: "#ff0000",
  colorDark: "#aa0000",
});

const ownAnonymous: PublishedList = {
  id: "L9",
  title: "Films",
  anonymous: true,
  mine: true,
  authorUid: "",
  authorName: "",
  authorPhotoUrl: null,
  category: "film_tv",
  itemCount: 3,
  coverImageUrl: null,
  previewImages: [],
  tierColors: [],
  updatedAt: 1,
  takeCount: 0,
  topicId: "t1",
  topicName: "A24",
  tiers: [tier("S"), tier("A")],
  items: [
    {
      title: "Alpha",
      imageUrl: "https://img.test/a.jpg",
      credit: "Photo by Ann Example (CC BY 4.0)",
      tierIndex: 0,
    },
    {
      title: "Beta",
      imageUrl: "https://img.test/b.jpg",
      credit: "Bob Lens / Wikimedia",
      tierIndex: 1,
    },
    { title: "Gamma", imageUrl: null, tierIndex: null },
  ],
};

const noCopies = () => Promise.reject(new Error("nothing to copy back"));

describe("boardForOwnList", () => {
  it("comes back as nameless as the list went out, in its topic, with every credit", async () => {
    const board = await boardForOwnList(ownAnonymous, null, noCopies, 5, uids());
    expect(board.publishedId).toBe("L9");
    expect(board.anonymous).toBe(true);
    expect(board.topic).toEqual({ id: "t1", name: "A24" });
    expect(board.items.map((item) => [item.title, item.credit])).toEqual([
      ["Alpha", "Photo by Ann Example (CC BY 4.0)"],
      ["Beta", "Bob Lens / Wikimedia"],
      ["Gamma", null],
    ]);
  });

  it("keeps each picture's attribution, a catalogue copy's original address with it, and none on one's own photo brought back", async () => {
    const feed = (name: string) =>
      `https://firebasestorage.googleapis.com/v0/b/tyl.appspot.com/o/published%2FL9%2F${name}?alt=media`;
    const fox = {
      source: "inaturalist",
      author: "Ann",
      originalUrl: "https://inaturalist-open-data.s3.amazonaws.com/photos/1/original.jpg",
    };
    const list: PublishedList = {
      ...ownAnonymous,
      items: [
        { title: "Fox", imageUrl: feed("w-0123456789abcdef0123456789abcdef"), attribution: fox },
        // Not one the backend would name, but if it did, one's own photo again names nobody.
        { title: "Holiday", imageUrl: feed("h"), attribution: { source: "web" } },
        {
          title: "Poster",
          imageUrl: "https://image.tmdb.org/t/p/w500/p.jpg",
          attribution: { source: "tmdb" },
        },
      ],
    };
    const copyBack = async () => ({
      pictureId: "own-h",
      previewUrl: "https://firebasestorage.googleapis.com/v0/b/tyl/o/users%2Fme%2Fpictures%2Fh",
    });
    const board = await boardForOwnList(list, null, copyBack, 5, uids());
    const [fromFox, holiday, poster] = board.items;
    expect(fromFox?.attribution).toEqual(fox);
    expect(holiday?.pictureId).toBe("own-h");
    expect(holiday).not.toHaveProperty("attribution");
    expect(poster?.attribution).toEqual({ source: "tmdb" });
  });

  it("leaves the list's copy of a board's shared catalogue copy where it is, credit and all", async () => {
    const feed = (name: string) =>
      `https://firebasestorage.googleapis.com/v0/b/tyl.appspot.com/o/published%2FL9%2F${name}?alt=media`;
    const poster = {
      source: "tmdb",
      originalUrl: "https://image.tmdb.org/t/p/w500/p.jpg",
    };
    const copied = feed("catalogue-w-0123456789abcdef0123456789abcdef");
    const list: PublishedList = {
      ...ownAnonymous,
      coverImageUrl: copied,
      items: [{ title: "Poster", imageUrl: copied, attribution: poster, tierIndex: 0 }],
    };
    const board = await boardForOwnList(list, null, noCopies, 5, uids());
    expect(board.items[0]).toMatchObject({
      imageUrl: copied,
      pictureId: null,
      attribution: poster,
    });
    expect(board.coverPictureId).toBeNull();
    expect(board.coverImageUrl).toBe(copied);
  });

  it("keeps a cover of one's own photo as that photo brought back, and a chosen collage in its order", async () => {
    const feed = (name: string) =>
      `https://firebasestorage.googleapis.com/v0/b/tyl.appspot.com/o/published%2FL9%2F${name}?alt=media`;
    const mine = {
      ...ownAnonymous,
      items: [
        { title: "Holiday", imageUrl: feed("h"), tierIndex: 0 },
        { title: "Poster", imageUrl: "https://img.test/p.jpg", tierIndex: 1 },
      ],
    };
    const copyBack = async (url: string) => ({
      pictureId: `own-${url.includes("%2Fh") ? "h" : "x"}`,
      previewUrl: "https://firebasestorage.googleapis.com/v0/b/tyl/o/users%2Fme%2Fpictures%2Fh",
    });
    const covered = await boardForOwnList(
      { ...mine, coverImageUrl: feed("h"), previewImages: [] },
      null,
      copyBack,
      5,
      uids(),
    );
    // An Update with nothing changed names the same photo, by its id.
    expect(coverOf(covered)).toEqual({
      coverImageUrl: null,
      coverPictureId: "own-h",
      coverImageUrls: [],
      coverFocus: null,
    });

    const separate = await boardForOwnList(
      { ...mine, coverImageUrl: feed("separate"), previewImages: [] },
      null,
      copyBack,
      5,
      uids(),
    );
    expect(coverOf(separate)).toEqual({
      coverImageUrl: null,
      coverImageUrls: [],
      coverPictureId: "own-x",
      coverFocus: null,
    });
    const collage = await boardForOwnList(
      { ...mine, previewImages: ["https://img.test/p.jpg", feed("h")] },
      null,
      copyBack,
      5,
      uids(),
    );
    expect(collage.coverImageUrls).toEqual([
      "https://img.test/p.jpg",
      "https://firebasestorage.googleapis.com/v0/b/tyl/o/users%2Fme%2Fpictures%2Fh",
    ]);
    // The first cards' art the backend draws for a list without a choice is no choice.
    const drawn = await boardForOwnList(
      { ...mine, previewImages: [feed("h"), "https://img.test/p.jpg"] },
      null,
      copyBack,
      5,
      uids(),
    );
    expect(drawn.coverImageUrls).toEqual([]);
  });

  it("sends a picture a copy took from another list out again by its address, and brings back only one's own (QA P22)", async () => {
    const feed = (name: string) =>
      `https://firebasestorage.googleapis.com/v0/b/tyl.appspot.com/o/published%2FL9%2F${name}?alt=media`;
    const borrowed = feed("AbCdEfGhIjKlMnOpQrSt-poster");
    const copied: string[] = [];
    const copyBack = async (url: string) => {
      copied.push(url);
      return {
        pictureId: "own-h",
        previewUrl: "https://firebasestorage.googleapis.com/v0/b/tyl/o/users%2Fme%2Fpictures%2Fh",
      };
    };
    const board = await boardForOwnList(
      {
        ...ownAnonymous,
        picturesFrom: ["AbCdEfGhIjKlMnOpQrSt"],
        items: [
          { title: "Holiday", imageUrl: feed("h"), tierIndex: 0 },
          { title: "Poster", imageUrl: borrowed, tierIndex: 1 },
        ],
        previewImages: [borrowed, feed("h")],
        coverImageUrl: null,
      },
      null,
      copyBack,
      5,
      uids(),
    );
    expect(copied).toEqual([feed("h")]);
    const poster = board.items.find((item) => item.title === "Poster")!;
    expect(poster).toMatchObject({ imageUrl: borrowed, pictureId: null });
    expect(board.coverImageUrls).toEqual([
      borrowed,
      "https://firebasestorage.googleapis.com/v0/b/tyl/o/users%2Fme%2Fpictures%2Fh",
    ]);
  });

  it("sends a picture from another site the backend kept out again by its address, unchanged (QA S11)", async () => {
    const feed = (name: string) =>
      `https://firebasestorage.googleapis.com/v0/b/tyl.appspot.com/o/published%2FL9%2F${name}?alt=media`;
    const fetched = feed(`w-${"0123456789abcdef".repeat(2)}`);
    // A later publication attempt names its copy with a `_p_` suffix.
    const attempt = feed(
      `w-${"fedcba9876543210".repeat(2)}_p_0b5e7c1a-2d3f-4a6b-8c9d-0e1f2a3b4c5d`,
    );
    const copied: string[] = [];
    const copyBack = async (url: string) => {
      copied.push(url);
      return {
        pictureId: "own-h",
        previewUrl: "https://firebasestorage.googleapis.com/v0/b/tyl/o/h",
      };
    };
    const board = await boardForOwnList(
      {
        ...ownAnonymous,
        items: [
          { title: "Holiday", imageUrl: feed("h"), tierIndex: 0 },
          { title: "Found", imageUrl: fetched, tierIndex: 1 },
          { title: "Again", imageUrl: attempt, tierIndex: 1 },
        ],
        previewImages: [fetched],
        coverImageUrl: null,
      },
      null,
      copyBack,
      5,
      uids(),
    );
    expect(copied).toEqual([feed("h")]);
    expect(board.items.find((item) => item.title === "Found")).toMatchObject({
      imageUrl: fetched,
      pictureId: null,
    });
    expect(board.coverImageUrls).toEqual([fetched]);
  });

  it("stays named when the list went out with its author's name, and in no topic when it had none", async () => {
    const named = { ...ownAnonymous, anonymous: false, topicId: null, topicName: null };
    const board = await boardForOwnList(named, null, noCopies, 5, uids());
    expect(board.anonymous).toBe(false);
    expect(board.topic).toBeNull();
  });
});

// Danylo, 29.11: Your lists as fast as Community, one picture for a published board.
describe("publishedCollageOf", () => {
  let n = 0;
  const next = () => `u${++n}`;
  const board = newBoard("b1", "Films", 100, next);

  it("keeps the exact public URL through unrelated edits and drops it when the visible order changes", async () => {
    const urls = ["https://img.test/a", "https://img.test/b"];
    const out = { ...setPublished(board, "testlist1", null, 200), coverImageUrls: urls };
    const url = "/img/collage/testlist1.webp?v=123abc";
    const art = await matchPublicArt(out, "testlist1", { previewImages: urls, collageUrl: url });
    const known = { ...out, publishedCollage: art! };
    expect(publishedCollageOf(known)).toBe(url);
    expect(publishedCollageOf({ ...known, title: "Renamed", editedAt: 888 })).toBe(url);
    expect(publishedCollageOf({ ...known, coverImageUrls: [...urls].reverse() })).toBeNull();
    expect(publishedCollageOf({ ...known, publishedId: "anotherlist" })).toBeNull();
  });

  it("is none for a board not out, changed since, held or deleted", () => {
    const out = setPublished(board, "list1", null, 200);
    expect(publishedCollageOf(board)).toBeNull();
    expect(publishedCollageOf({ ...out, editedAt: 300 })).toBeNull();
    expect(publishedCollageOf({ ...out, heldForReview: true })).toBeNull();
    expect(publishedCollageOf({ ...out, deletedAt: 400 })).toBeNull();
  });
});

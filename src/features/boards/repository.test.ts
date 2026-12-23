import { afterEach, describe, expect, it, vi } from "vitest";
import { localStorageStore, memoryStore, resetStorageTroubleForTests } from "../../lib/storage";
import { addToPool, newBoard, poolTier } from "./model";
import { shuffled } from "../play/engine";
import { boardKey, boardsRepository, HOUSE_BOARD_PREFIX, parseBoard } from "./repository";

const uids = () => {
  let n = 0;
  return () => `u${n++}`;
};

describe("parseBoard", () => {
  // CONTRACT, Boards (since 14.12.2026): kept with the content, only for its list.
  it("reads what a board knows of its list, as kept here or as the account sends it", () => {
    const raw = JSON.parse(JSON.stringify(addToPool(newBoard("b", "B", 1, uids()), [], 1, uids())));
    expect(
      parseBoard({ ...raw, publishedId: "L1", publishedRevision: 3, topicId: "t1" }),
    ).toMatchObject({ publishedRevision: 3, publishedTopicId: "t1" });
    expect(
      parseBoard({ ...raw, publishedId: "L1", publishedRevision: 3, publishedTopicId: null }),
    ).toMatchObject({ publishedRevision: 3, publishedTopicId: null });
    const odd = parseBoard({ ...raw, publishedId: "L1", publishedRevision: -1, topicId: 5 })!;
    expect(odd.publishedRevision).toBeUndefined();
    expect(odd.publishedTopicId).toBeUndefined();
    const none = parseBoard({ ...raw, publishedRevision: null, topicId: null })!;
    expect(none).not.toHaveProperty("publishedRevision");
    expect(none).not.toHaveProperty("publishedTopicId");
    expect(parseBoard({ ...raw, publishedRevision: 3, topicId: "t1" })).not.toHaveProperty(
      "publishedRevision",
    );
  });

  // Audit WB09 (AVW 3, 03.12): read from the account with no owner yet, a card
  // named by its photo's id alone keeps its focus; a card with no picture has none.
  it("keeps a card's focus when its own photo comes by id alone, and none without a picture", () => {
    const board = addToPool(
      newBoard("b1", "Films", 1, uids()),
      [{ title: "Dune", imageUrl: null }],
      2,
      () => "card",
    );
    const focus = { x: 0.2, y: 0.8, zoom: 2 };
    const [card] = board.items;
    const read = (item: Record<string, unknown>) =>
      parseBoard({ ...board, items: [{ ...card, ...item }] })?.items[0];
    expect(read({ pictureId: "photo-test", imageUrl: null, pictureFocus: focus })).toMatchObject({
      pictureId: "photo-test",
      imageUrl: null,
      pictureFocus: focus,
    });
    expect(
      read({ pictureId: null, imageUrl: "https://x/d.jpg", pictureFocus: focus }),
    ).toMatchObject({ pictureFocus: focus });
    expect(read({ pictureId: null, imageUrl: null, pictureFocus: focus })).not.toHaveProperty(
      "pictureFocus",
    );
  });

  it("reads a smart game only with its tiers, 1 to its cards, and keeps them", () => {
    const board = newBoard("b1", "Films", 1, uids());
    const game = {
      kind: "smart",
      count: 3,
      seed: 4,
      refine: false,
      ids: ["a", "b", "c"],
      history: [[0, 1, 0]],
      round: 0,
      startedAt: 9,
    };
    expect(parseBoard({ ...board, play: { ...game, tiers: 3 } })?.play?.tiers).toBe(3);
    expect(parseBoard({ ...board, play: game })?.play).toBeNull();
    expect(parseBoard({ ...board, play: { ...game, tiers: 4 } })?.play).toBeNull();
    expect(parseBoard({ ...board, play: { ...game, tiers: 0 } })?.play).toBeNull();
    // Other kinds have no tiers: the account drops them, and so does this site.
    expect(
      parseBoard({ ...board, play: { ...game, kind: "hill", tiers: 3 } })?.play,
    ).not.toHaveProperty("tiers");
  });

  it("reads the tiers a game places into, and drops a game that contradicts itself as the account does", () => {
    const board = newBoard("b1", "Films", 1, uids());
    const game = {
      kind: "swiss",
      count: 3,
      seed: 4,
      refine: false,
      ids: ["a", "b", "c"],
      history: [[0, 1, 0]],
      round: 1,
      startedAt: 9,
    };
    const read = (over: Record<string, unknown>) =>
      parseBoard({ ...board, play: { ...game, ...over } })?.play;
    const into = ["t-s", "t-b"];
    expect(read({ into })).toEqual({ ...game, into });
    expect(read({ into, leaveRest: true, scope: ["t-s"] })).toEqual({
      ...game,
      scope: ["t-s"],
      into,
      leaveRest: true,
    });
    // Said as none: read as absent.
    expect(read({ into: null, leaveRest: null })).toEqual(game);
    expect(read({ into, leaveRest: false })).toEqual({ ...game, into });
    for (const wrong of [
      { into: [] },
      { into: ["t-s", "t-s"] },
      { into: ["t-s", 1] },
      { into: ["t-s", " "] },
      { into: "t-s" },
      { into: Array.from({ length: 65 }, (_, i) => `t${i}`) },
      { leaveRest: true },
      { into, leaveRest: 1 },
      { into, scope: ["t-s"], keepTier: true },
    ]) {
      expect(read(wrong), JSON.stringify(wrong)).toBeNull();
    }
    // Again from this device's own copy.
    const kept = parseBoard({ ...board, play: { ...game, into, leaveRest: true } });
    expect(parseBoard(JSON.parse(JSON.stringify(kept)))?.play).toEqual(kept?.play);
  });

  it("keeps a game of a kind it does not know as it came, and again from this device's copy", () => {
    const board = newBoard("b1", "Films", 1, uids());
    const later = { kind: "elo", count: 2, cards: ["a", "b"], extra: { deep: [1, null] } };
    const read = parseBoard({ ...board, play: later });
    expect(read?.play).toBeNull();
    expect(read?.otherPlay).toEqual(later);
    expect(parseBoard(JSON.parse(JSON.stringify(read)))?.otherPlay).toEqual(later);
    expect(parseBoard({ ...board, play: null })).not.toHaveProperty("otherPlay");
    expect(parseBoard({ ...board, play: { kind: 7 } })).not.toHaveProperty("otherPlay");
  });

  it("plays the games over a placed board that hold together, and keeps others as they came", () => {
    const board = newBoard("b1", "Films", 1, uids());
    const base = { count: 4, seed: 1, refine: false, ids: ["a", "b", "c", "d"] };
    const rest = { history: [[0, 2, null]], round: 0, startedAt: 9, tiers: 2 };
    const place = { kind: "place", ...base, ...rest, into: ["t-s", "t-a"] };
    const edges = { kind: "edges", ...base, ...rest, groups: [2, 2], into: ["t-s", "t-a"] };
    for (const game of [place, edges]) {
      const read = (over: object) => parseBoard({ ...board, play: { ...game, ...over } })!;
      expect(JSON.stringify(read({}).play)).toBe(JSON.stringify(game));
      expect(read({})).not.toHaveProperty("otherPlay");
      const older = parseBoard({ ...board, play: null, otherPlay: game });
      expect(older?.play).toEqual(game);
      for (const wrong of [
        { tiers: 3 },
        { into: undefined },
        { refine: true },
        { leaveRest: true },
        { scope: ["t-s"], keepTier: true },
        ...(game === edges ? [{ groups: [1, 2] }, { groups: undefined }] : [{ into: ["t-s"] }]),
      ]) {
        const kept = read(wrong);
        expect(kept.play, JSON.stringify(wrong)).toBeNull();
        expect(kept.otherPlay).toEqual({ ...game, ...wrong });
      }
    }
  });

  it("plays a Quick sort that holds together, and keeps one that does not as it came", () => {
    const board = newBoard("b1", "Films", 1, uids());
    // The first, third and fourth cards shown went into the first tier.
    const order = shuffled(4, 1);
    const top = (places: number[]) => places.map((place) => order[place]!).sort((a, b) => a - b);
    const sorted = [0, 1, 0, 0];
    const [first, second] = top([0, 2, 3]) as [number, number, number];
    const quick = {
      ...{ kind: "quick", count: 4, seed: 1, refine: false, ids: ["a", "b", "c", "d"] },
      ...{ history: [[first, second, first]], sorted, round: 0, startedAt: 9, tiers: 2 },
      into: ["t-s", "t-a"],
    };
    const read = (over: object) => parseBoard({ ...board, play: { ...quick, ...over } })!;
    expect(JSON.stringify(read({}).play)).toBe(JSON.stringify(quick));
    expect(read({})).not.toHaveProperty("otherPlay");
    // A tab from before its screens writes the board with it kept whole.
    const older = parseBoard({ ...board, play: null, otherPlay: quick });
    expect(older?.play).toEqual(quick);
    expect(older).not.toHaveProperty("otherPlay");
    const out = order[1]!;
    for (const wrong of [
      { sorted: undefined },
      { sorted: "0" },
      { history: [], sorted: [0, 2] },
      { history: [], sorted: [-2] },
      { history: [], sorted: [0.5] },
      { history: [], sorted: [0, 0, 0, 0, 0] },
      { sorted: [0, 1, 0] },
      { history: [[first, out, null]] },
      { tiers: 3 },
      { refine: true },
      { into: undefined },
      { into: ["t-s"], tiers: 1, sorted: [0, 0, 0, 0] },
      { into: Array.from({ length: 7 }, (_, i) => `t${i}`), tiers: 7 },
      { leaveRest: true },
      { scope: ["t-s"], keepTier: true },
    ]) {
      const kept = read(wrong);
      expect(kept.play, JSON.stringify(wrong)).toBeNull();
      expect(kept.otherPlay).toEqual({ ...quick, ...wrong });
    }
    // Any other game that contradicts itself is still dropped.
    expect(parseBoard({ ...board, play: { ...quick, kind: "swiss", tiers: 1, into: [] } })).toEqual(
      expect.objectContaining({ play: null }),
    );
  });

  it("keeps this device's note of its last game write with the game, and nothing odd (QA 22.12, Д1)", () => {
    const board = newBoard("b1", "Films", 1, uids());
    const play = {
      kind: "hill",
      count: 2,
      seed: 1,
      refine: false,
      ids: ["a", "b"],
      history: [],
      round: 0,
      startedAt: 5,
    };
    const note = { at: 9, play: "stamp" };
    const read = parseBoard({ ...board, play, playSavedAt: note });
    expect(read?.playSavedAt).toEqual(note);
    expect(parseBoard(JSON.parse(JSON.stringify(read)))?.playSavedAt).toEqual(note);
    // No game, no note; a note that does not hold together is none.
    expect(parseBoard({ ...board, play: null, playSavedAt: note })).not.toHaveProperty(
      "playSavedAt",
    );
    for (const odd of [null, 5, { at: "9", play: "s" }, { at: 9, play: "" }, { at: 9 }]) {
      expect(parseBoard({ ...board, play, playSavedAt: odd })).not.toHaveProperty("playSavedAt");
    }
  });

  it("reads when the star last changed, and none for anything but a time", () => {
    const board = newBoard("b1", "Films", 1, uids());
    expect(parseBoard({ ...board, favouritedAt: 5, favouriteChangedAt: 6 })).toMatchObject({
      favouritedAt: 5,
      favouriteChangedAt: 6,
    });
    expect(parseBoard({ ...board, favouritedAt: null, favouriteChangedAt: 6 })).toMatchObject({
      favouritedAt: null,
      favouriteChangedAt: 6,
    });
    expect(parseBoard(board)).not.toHaveProperty("favouriteChangedAt");
    expect(parseBoard({ ...board, favouriteChangedAt: "6" })).not.toHaveProperty(
      "favouriteChangedAt",
    );
  });

  it("reads an anonymous board from the account, and takes anything but true for no", () => {
    const board = newBoard("b1", "Films", 1, () => "t");
    expect(parseBoard({ ...board, anonymous: true })?.anonymous).toBe(true);
    expect(parseBoard({ ...board, anonymous: "yes" })?.anonymous).toBe(false);
    const { anonymous: _left, ...without } = board;
    expect(parseBoard(without)?.anonymous).toBe(false);
  });

  it("reads a cover's focus in range, the middle too, and none for anything else", () => {
    const board = { ...newBoard("b1", "Films", 1, uids()), coverImageUrls: ["https://c"] };
    const focus = { x: 0.3, y: 0.15, zoom: 2 };
    expect(parseBoard({ ...board, coverFocus: focus })?.coverFocus).toEqual(focus);
    expect(parseBoard({ ...board, coverFocus: { x: 0.5, y: 0.5, zoom: 1 } })?.coverFocus).toEqual({
      x: 0.5,
      y: 0.5,
      zoom: 1,
    });
    expect(parseBoard({ ...board, coverFocus: { x: 2, y: 0.5, zoom: 1 } })).not.toHaveProperty(
      "coverFocus",
    );
    expect(parseBoard({ ...board, coverFocus: null })).not.toHaveProperty("coverFocus");
  });

  // QA A13: the account names an own-photo cover by id, and leaves the field out when there is none.
  it("reads the cover's own photo by id, none when the account leaves it out, and finds it for an older board", () => {
    const board = newBoard("b1", "Films", 1, uids());
    expect(parseBoard({ ...board, coverPictureId: "gallery-1" })?.coverPictureId).toBe("gallery-1");
    const { coverPictureId: _left, ...without } = board;
    expect(parseBoard(without)?.coverPictureId).toBeNull();
    expect(parseBoard({ ...board, coverPictureId: "../x" })?.coverPictureId).toBeNull();
    const pool = poolTier(board)!;
    const own = "https://x/o/users%2Fu%2Fpictures%2Fpic-1?alt=media";
    const older = {
      ...without,
      coverImageUrl: own,
      coverImageUrls: [own],
      items: [
        {
          uid: "i1",
          pictureId: "pic-1",
          tierUid: pool.uid,
          position: 0,
          title: "Holiday",
          imageUrl: own,
          source: "MANUAL",
          deletedAt: null,
        },
      ],
    };
    expect(parseBoard(older)?.coverPictureId).toBe("pic-1");
  });

  it("reads a picture's credit as the backend keeps it, and none where there is none", () => {
    const board = newBoard("b1", "Films", 1, uids());
    const pool = poolTier(board)!;
    const card = (uid: string, credit: unknown) => ({
      uid,
      pictureId: null,
      tierUid: pool.uid,
      position: 0,
      title: uid,
      imageUrl: null,
      ...(credit === undefined ? {} : { credit }),
      source: "MANUAL",
      deletedAt: null,
    });
    const read = parseBoard({
      ...board,
      items: [card("a", "  (c)  Jane	 Doe "), card("b", "   "), card("c", 4), card("d", undefined)],
    });
    expect(read?.items.map((item) => item.credit)).toEqual(["(c) Jane Doe", null, null, null]);
    expect(
      parseBoard({ ...board, items: [card("e", "x".repeat(1100))] })?.items[0]?.credit,
    ).toHaveLength(1000);
  });

  it("keeps a picture's attribution through a save and a load, and loads a board kept before it", () => {
    const store = memoryStore();
    const repository = boardsRepository(store);
    const next = uids();
    const board = addToPool(
      newBoard("b1", "Animals", 1, next),
      [
        {
          title: "Red fox",
          imageUrl: "https://firebasestorage.googleapis.com/v0/b/x/o/published%2Fl1%2Fw-0f",
          attribution: {
            source: "inaturalist",
            author: "Ann",
            license: "CC BY 4.0",
            originalUrl: "https://inaturalist-open-data.s3.amazonaws.com/photos/1/original.jpg",
          },
        },
        { title: "Fennec", imageUrl: "https://x/n.jpg" },
      ],
      2,
      next,
    );
    repository.save(board);
    const [fox, fennec] = repository.get("b1")!.items;
    expect(fox?.attribution).toEqual({
      source: "inaturalist",
      author: "Ann",
      license: "CC BY 4.0",
      originalUrl: "https://inaturalist-open-data.s3.amazonaws.com/photos/1/original.jpg",
    });
    expect(fennec).not.toHaveProperty("attribution");
    // Kept by an older self: no attribution at all, and it loads as it was.
    const older = JSON.parse(store.read(boardKey("b1"))!) as { items: Record<string, unknown>[] };
    for (const item of older.items) delete item.attribution;
    const elsewhere = memoryStore();
    elsewhere.write(boardKey("b1"), JSON.stringify(older));
    const loaded = boardsRepository(elsewhere);
    expect(loaded.get("b1")?.items.map((item) => item.title)).toEqual(["Red fox", "Fennec"]);
    expect(loaded.get("b1")?.items.some((item) => "attribution" in item)).toBe(false);
    // On a card without a picture, or broken, there is none.
    const pool = poolTier(board)!;
    const card = (imageUrl: string | null, attribution: unknown) => ({
      uid: "c",
      pictureId: null,
      tierUid: pool.uid,
      position: 0,
      title: "c",
      imageUrl,
      attribution,
      source: "MANUAL",
      deletedAt: null,
    });
    expect(
      parseBoard({ ...board, items: [card(null, { source: "tmdb" })] })?.items[0],
    ).not.toHaveProperty("attribution");
    expect(
      parseBoard({ ...board, items: [card("https://x/a.jpg", "tmdb")] })?.items[0],
    ).not.toHaveProperty("attribution");
  });

  it("reads back what was written, whole", () => {
    const board = newBoard("b1", "Films", 5, uids());
    expect(parseBoard(JSON.parse(JSON.stringify(board)))).toEqual(board);
  });

  it("takes a board the account kept: no local fields, cards by tier uid", () => {
    const kept = {
      uid: "b1",
      title: "Films",
      displayMode: "HORIZONTAL_SCROLL",
      category: "film_tv",
      coverImageUrl: null,
      coverImageUrls: ["https://x/1.jpg"],
      authorName: "danylo",
      publishedId: "p1",
      deletedAt: null,
      tiers: [
        {
          uid: "t1",
          position: 0,
          label: "S",
          caption: null,
          colorLight: "#b03a32",
          colorDark: "#f1948c",
          isPool: false,
        },
        {
          uid: "pool",
          position: 1,
          label: "",
          caption: null,
          colorLight: "#dad7e0",
          colorDark: "#46464f",
          isPool: true,
        },
      ],
      items: [
        {
          uid: "i1",
          pictureId: "pic",
          tierUid: "t1",
          position: 0,
          title: "Dune",
          imageUrl: null,
          source: "TMDB",
          deletedAt: null,
        },
        {
          uid: "i2",
          pictureId: null,
          tierUid: "gone",
          position: 0,
          title: "Lost",
          imageUrl: null,
          source: "MANUAL",
          deletedAt: null,
        },
      ],
    };
    const board = parseBoard(kept);
    expect(board).toMatchObject({
      uid: "b1",
      displayMode: "HORIZONTAL_SCROLL",
      category: "film_tv",
      publishedId: "p1",
      editedAt: 0,
      favouritedAt: null,
      arrivedFrom: null,
    });
    // A card naming a tier that is not there is dropped, not guessed at.
    expect(board?.items.map((item) => item.uid)).toEqual(["i1"]);
    // A pool this site kept with no name gets the phone's, or the account refuses the board.
    expect(board?.tiers.map((tier) => tier.label)).toEqual(["S", "Unranked"]);
    expect(board?.items[0]?.pictureId).toBe("pic");
  });

  it("reads a card with a picture and the old default name as one with no name (Danylo, 23.11)", () => {
    const board = parseBoard({
      uid: "b1",
      title: "Games",
      tiers: [
        {
          uid: "pool",
          label: "Unranked",
          colorLight: "#000000",
          colorDark: "#ffffff",
          isPool: true,
        },
      ],
      items: [
        {
          uid: "i1",
          tierUid: "pool",
          position: 0,
          title: "Untitled card",
          imageUrl: "https://x/a.jpg",
        },
        {
          uid: "i2",
          tierUid: "pool",
          position: 1,
          title: "Карточка без названия",
          imageUrl: null,
          pictureId: "p2",
        },
        { uid: "i3", tierUid: "pool", position: 2, title: "Untitled card", imageUrl: null },
        { uid: "i4", tierUid: "pool", position: 3, title: "", imageUrl: "https://x/d.jpg" },
      ],
    });
    expect(board?.items.map((item) => item.title)).toEqual(["", "", "Untitled card", ""]);
  });

  it("gives a board without a pool one, and refuses what is not a board", () => {
    const board = parseBoard({
      uid: "b1",
      title: "x",
      tiers: [{ uid: "t1", label: "S", colorLight: "#000000", colorDark: "#ffffff" }],
    });
    expect(poolTier(board!)).toMatchObject({ isPool: true, label: "Unranked" });
    expect(board?.tiers[0]?.position).toBe(0);
    expect(board?.category).toBeNull();
    expect(parseBoard(null)).toBeNull();
    expect(parseBoard({ title: "no uid", tiers: [] })).toBeNull();
    expect(parseBoard({ uid: "b", tiers: [] })).toBeNull();
    expect(parseBoard({ uid: "b", tiers: [{ label: "no uid" }] })).toBeNull();
    expect(
      parseBoard({ uid: "b", title: "x", tiers: [{ uid: "t", colorLight: "red" }] })?.tiers[0]
        ?.colorLight,
    ).toBe("#DAD7E0");
  });

  it("keeps a section's id it does not know, rather than unfiling the list", () => {
    const categoryOf = (category: unknown) =>
      parseBoard({ uid: "b", category, tiers: [{ uid: "t", label: "S" }] })?.category;
    expect(categoryOf("street-food")).toBe("street-food");
    expect(categoryOf("s-k3j9x2ab")).toBe("s-k3j9x2ab");
    expect(categoryOf("film_tv")).toBe("film_tv");
    expect(categoryOf("")).toBeNull();
    expect(categoryOf(7)).toBeNull();
  });

  it("reads the display mode by the phone's names, and this site's old name for the ranked column", () => {
    const modeOf = (displayMode: unknown) =>
      parseBoard({ uid: "b", displayMode, tiers: [{ uid: "t", label: "S" }] })?.displayMode;
    expect(modeOf("WRAP")).toBe("WRAP");
    expect(modeOf("HORIZONTAL_SCROLL")).toBe("HORIZONTAL_SCROLL");
    expect(modeOf("FLAT_RANKED")).toBe("FLAT_RANKED");
    expect(modeOf("RANKED")).toBe("FLAT_RANKED");
    expect(modeOf("SIDEWAYS")).toBe("WRAP");
    expect(modeOf(undefined)).toBe("WRAP");
  });

  it("keeps this device's topic, and drops one it cannot read", () => {
    const topicOf = (topic: unknown) =>
      parseBoard({ uid: "b", topic, tiers: [{ uid: "t", label: "S" }] })?.topic;
    expect(topicOf({ id: "t1", name: "Pokémon" })).toEqual({ id: "t1", name: "Pokémon" });
    // Learnt from a moderator's move, it stays learnt after a reload.
    expect(topicOf({ id: "t1", name: "Pokémon", learned: true })).toEqual({
      id: "t1",
      name: "Pokémon",
      learned: true,
    });
    expect(topicOf({ id: "", name: "Pokémon" })).toBeNull();
    expect(topicOf({ id: "t1" })).toBeNull();
    // A name proposed here, not sent yet, and one sent and waiting.
    expect(topicOf({ id: null, name: "Space operas" })).toEqual({ id: null, name: "Space operas" });
    expect(topicOf({ name: " " })).toBeNull();
    expect(topicOf({ id: "t9", name: "Space operas", waiting: true })).toEqual({
      id: "t9",
      name: "Space operas",
      waiting: true,
    });
    expect(topicOf("t1")).toBeNull();
    expect(topicOf(undefined)).toBeNull();
  });
});

describe("the repository", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    resetStorageTroubleForTests();
  });

  // A browser told to block the site: the list made now lasts the visit.
  it("keeps a new board's title and cards while the browser blocks the site", () => {
    vi.spyOn(window, "localStorage", "get").mockImplementation(() => {
      throw new DOMException("denied", "SecurityError");
    });
    const repo = boardsRepository(localStorageStore);
    const board = { ...newBoard("b1", "Films", 1, uids()), title: "Films" };
    expect(repo.save(board)).toBe(false);
    expect(repo.get("b1")?.title).toBe("Films");
    repo.save({ ...board, title: "Films, ranked" });
    expect(repo.all().map((one) => one.title)).toEqual(["Films, ranked"]);
  });

  it("keeps the house's boards apart from one's own on the same device", () => {
    const store = memoryStore();
    const own = boardsRepository(store);
    const house = boardsRepository(store, HOUSE_BOARD_PREFIX);
    house.save(newBoard("h1", "Best ramen", 1, uids()));
    own.save(newBoard("b1", "Films", 1, uids()));
    expect(own.all().map((board) => board.uid)).toEqual(["b1"]);
    expect(house.all().map((board) => board.uid)).toEqual(["h1"]);
    expect(store.read("tyl:houseBoard:h1")).not.toBeNull();
    expect(store.read(boardKey("h1"))).toBeNull();
    house.remove("h1");
    expect(house.all()).toEqual([]);
    expect(own.get("b1")).not.toBeNull();
  });

  it("keeps one key per board, hands back the same array until something changes, and tells its listeners", () => {
    const store = memoryStore();
    const repo = boardsRepository(store);
    const listener = vi.fn();
    repo.subscribe(listener);
    expect(repo.all()).toEqual([]);
    const first = repo.all();
    expect(repo.all()).toBe(first);

    const a = newBoard("a", "A", 1, uids());
    repo.save(a);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(store.read(boardKey("a"))).toContain('"title":"A"');
    expect(repo.all()).toEqual([a]);
    expect(repo.get("a")).toEqual(a);
    expect(repo.get("b")).toBeNull();

    repo.saveAll([newBoard("b", "B", 2, uids()), { ...a, title: "A2" }]);
    expect(
      repo
        .all()
        .map((board) => board.title)
        .sort(),
    ).toEqual(["A2", "B"]);
    repo.remove("a");
    expect(repo.all().map((board) => board.uid)).toEqual(["b"]);
    expect(listener).toHaveBeenCalledTimes(3);
  });

  it("hands back the same board for one that did not change when another is saved", () => {
    const repo = boardsRepository(memoryStore());
    repo.saveAll([newBoard("a", "A", 1, uids()), newBoard("b", "B", 1, uids())]);
    const a = repo.get("a");
    const b = repo.get("b")!;
    repo.save({ ...b, title: "B2" });
    expect(repo.get("a")).toBe(a);
    expect(repo.get("b")).not.toBe(b);
    expect(repo.get("b")?.title).toBe("B2");
  });

  it("leaves a key it cannot read alone, and other keys of the site untouched", () => {
    const store = memoryStore();
    store.write(boardKey("broken"), "{not json");
    store.write(boardKey("empty"), JSON.stringify({ uid: "empty", tiers: [] }));
    store.write("tyl:locale", "uk");
    const repo = boardsRepository(store);
    expect(repo.all()).toEqual([]);
    expect(store.read(boardKey("broken"))).toBe("{not json");
    expect(store.read("tyl:locale")).toBe("uk");
  });

  it("hears another tab writing a board", () => {
    const store = memoryStore();
    const repo = boardsRepository(store);
    const listener = vi.fn();
    const stop = repo.subscribe(listener);
    const before = repo.all();
    store.write(boardKey("x"), JSON.stringify(newBoard("x", "X", 1, uids())));
    // Not seen yet: the store said nothing.
    expect(repo.all()).toBe(before);
    window.dispatchEvent(new StorageEvent("storage", { key: boardKey("x") }));
    expect(listener).toHaveBeenCalledTimes(1);
    expect(repo.all().map((board) => board.uid)).toEqual(["x"]);
    window.dispatchEvent(new StorageEvent("storage", { key: "tyl:locale" }));
    expect(listener).toHaveBeenCalledTimes(1);
    stop();
    window.dispatchEvent(new StorageEvent("storage", { key: boardKey("x") }));
    expect(listener).toHaveBeenCalledTimes(1);
  });
});

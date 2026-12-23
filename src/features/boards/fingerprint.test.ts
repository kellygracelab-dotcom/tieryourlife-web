import { describe, expect, it } from "vitest";
import {
  canonicalOtherPlay,
  canonicalPlay,
  fingerprintOf,
  fingerprintText,
  laterGame,
} from "./fingerprint";
import { parseBoard, playOf } from "./repository";
import vectors from "./play-fingerprint-vectors.json";
import type { Board } from "./model";

const board = (over: Partial<Board> = {}): Board => ({
  uid: "board-1",
  title: "Sci-fi films",
  displayMode: "WRAP",
  category: null,
  coverImageUrl: null,
  coverImageUrls: [],
  coverPictureId: null,
  authorName: null,
  publishedId: null,
  takenFrom: null,
  rankingOf: null,
  deletedAt: null,
  tiers: [
    {
      uid: "tier-s",
      position: 0,
      label: "S",
      caption: "Masterpiece",
      colorLight: "#B03A32",
      colorDark: "#F1948C",
      isPool: false,
    },
    {
      uid: "tier-pool",
      position: 1,
      label: "Unranked",
      caption: null,
      colorLight: "#3A3A3A",
      colorDark: "#CFCFCF",
      isPool: true,
    },
  ],
  items: [
    {
      uid: "item-1",
      pictureId: null,
      tierUid: "tier-s",
      position: 0,
      title: "Arrival",
      imageUrl: null,
      credit: null,
      source: "MANUAL",
      deletedAt: null,
    },
    {
      uid: "item-2",
      pictureId: null,
      tierUid: "tier-s",
      position: 1,
      title: "Dune",
      imageUrl: null,
      credit: null,
      source: "MANUAL",
      deletedAt: null,
    },
  ],
  editedAt: 5,
  favouritedAt: null,
  arrivedFrom: null,
  publishedEditedAt: null,
  topic: null,
  anonymous: false,
  play: null,
  ...over,
});

describe("the fingerprint", () => {
  // Both digests were worked out apart from this code, with the phone's rules
  // (length-prefixed fields, tiers and cards by uid, "~|" for nothing).
  it("uses the Android ordering for positional bindings and the saved ranking choice", () => {
    const copy = board({
      takenFrom: "SRC",
      origin: { listId: "SRC", version: 125 },
      rankingChoice: "private",
      anonymous: true,
    });
    const text = fingerprintText({
      ...copy,
      items: copy.items.map((item, sourceIndex) => ({ ...item, sourceIndex })),
    });
    expect(text).toContain("11:sourceIndex|1:0|6:item-2|");
    expect(text).toContain("11:sourceIndex|1:1|");
    expect(text).toMatch(/6:origin\|3:SRC\|3:125\|7:private\|9:anonymous\|$/);
  });

  it("hashes the way the phone does", async () => {
    expect(await fingerprintOf(board())).toBe(
      "0b16834695e174e611125c65f03e0a0c4e819defecffd1a2124cd7964e0a96d5",
    );
    const other = board({
      uid: "b",
      title: "Фильмы",
      displayMode: "FLAT_RANKED",
      category: "film_tv",
      coverImageUrl: "https://x/c.jpg",
      coverImageUrls: ["https://x/1.jpg", "https://x/2.jpg"],
      authorName: "danylo",
      publishedId: "ignored",
      deletedAt: 1700000000000,
      tiers: [
        {
          uid: "t2",
          position: 1,
          label: "",
          caption: null,
          colorLight: "#DAD7E0",
          colorDark: "#46464F",
          isPool: true,
        },
        {
          uid: "t1",
          position: 0,
          label: "S",
          caption: "лучшие",
          colorLight: "#B03A32",
          colorDark: "#F1948C",
          isPool: false,
        },
      ],
      items: [
        {
          uid: "i2",
          pictureId: null,
          tierUid: "t1",
          position: 1,
          title: "Heat",
          imageUrl: "https://x/h.jpg",
          credit: null,
          source: "MANUAL",
          deletedAt: 1700000000001,
        },
        {
          uid: "i1",
          pictureId: "pic-1",
          tierUid: "t1",
          position: 0,
          title: "Dune",
          imageUrl: "blob:local",
          credit: null,
          source: "TMDB",
          deletedAt: null,
        },
      ],
    });
    expect(await fingerprintOf(other)).toBe(
      "24bcee869dde251d21764fb7e73870c7912a17c80982fc8bf03269178fb2e2f2",
    );
  });

  it("ignores what is this device's own, and the published id", () => {
    const a = fingerprintText(board());
    expect(
      fingerprintText(
        board({ editedAt: 99, favouritedAt: 1, arrivedFrom: "x", topic: { id: "t", name: "T" } }),
      ),
    ).toBe(a);
    expect(fingerprintText(board({ publishedId: "p1" }))).toBe(a);
  });

  it("leaves a picture's credit out, as the phone and the backend do", () => {
    const plain = board();
    const credited = { ...plain, items: plain.items.map((item) => ({ ...item, credit: "Jane" })) };
    expect(fingerprintText(credited)).toBe(fingerprintText(plain));
  });

  it("changes with what matters: a name, a move, a colour, a card in the trash, a collage", () => {
    const a = fingerprintText(board());
    expect(fingerprintText(board({ title: "Films" }))).not.toBe(a);
    const swapped = board();
    swapped.items = swapped.items.map((item) => ({ ...item, position: 1 - item.position }));
    expect(fingerprintText(swapped)).not.toBe(a);
    const recoloured = board();
    recoloured.tiers = recoloured.tiers.map((tier) => ({ ...tier, colorLight: "#000000" }));
    expect(fingerprintText(recoloured)).not.toBe(a);
    const trashed = board();
    trashed.items = trashed.items.map((item, i) => (i === 0 ? { ...item, deletedAt: 7 } : item));
    expect(fingerprintText(trashed)).not.toBe(a);
    expect(fingerprintText(board({ coverImageUrls: ["a", "b"] }))).not.toBe(a);
    // One picture alone is no collage: the phone keeps nothing for it.
    expect(fingerprintText(board({ coverImageUrls: ["a"] }))).toBe(a);
  });

  // QA A13: the cover's term is the id when the cover is an own photo, as pictureOf is for a card.
  it("names an own-photo cover by its id, whatever address this browser shows it from", () => {
    const byId = fingerprintText(board({ coverPictureId: "gallery-1" }));
    expect(
      fingerprintText(board({ coverPictureId: "gallery-1", coverImageUrl: "https://a" })),
    ).toBe(byId);
    expect(byId).toBe(fingerprintText(board({ coverImageUrl: "gallery-1" })));
    expect(byId).not.toBe(fingerprintText(board()));
  });

  it("reads the same whatever order the rows come in", () => {
    const a = board();
    const shuffled = board({ tiers: [...a.tiers].reverse(), items: [...a.items].reverse() });
    expect(fingerprintText(shuffled)).toBe(fingerprintText(a));
  });

  it("is unchanged for a board that is not anonymous, and says anonymous last when it is", () => {
    const plain = fingerprintText(board());
    expect(fingerprintText(board({ anonymous: false }))).toBe(plain);
    const anonymous = fingerprintText(board({ anonymous: true }));
    expect(anonymous.startsWith(plain)).toBe(true);
    expect(anonymous).not.toBe(plain);
  });

  // CONTRACT, Cover focus: a client that sends the focus puts it in the fingerprint.
  it("adds the cover's focus at the very end, in whole numbers, whenever it has one", () => {
    const covered = { coverImageUrl: "https://c", coverImageUrls: ["https://c"] };
    const plain = fingerprintText(board(covered));
    // The middle chosen on a tall picture is a focus of its own (SPEC, second round).
    expect(fingerprintText(board({ ...covered, coverFocus: { x: 0.5, y: 0.5, zoom: 1 } }))).toBe(
      `${plain}10:coverFocus|4:5000|4:5000|3:100|`,
    );
    // A collage has no focus to draw, so none to compare.
    expect(
      fingerprintText(
        board({
          coverImageUrls: ["https://c", "https://d"],
          coverFocus: { x: 0.3, y: 0.15, zoom: 2 },
        }),
      ),
    ).toBe(fingerprintText(board({ coverImageUrls: ["https://c", "https://d"] })));
    // The vector agreed with the app.
    expect(
      fingerprintText(
        board({
          uid: "u",
          title: "T",
          tiers: [],
          items: [],
          ...covered,
          play: null,
          coverFocus: { x: 0.3, y: 0.15, zoom: 2 },
        }),
      ),
    ).toBe("1:u|1:T|4:WRAP|~|9:https://c|~|~|~|10:coverFocus|4:3000|4:1500|3:200|");
  });

  it("writes the anonymous field in the phone's bytes, after everything else", () => {
    // The vector agreed with the app: a board with no tiers, its other fields absent or empty.
    expect(
      fingerprintText(
        board({
          uid: "u",
          title: "T",
          displayMode: "WRAP",
          tiers: [],
          items: [],
          anonymous: true,
        }),
      ),
    ).toBe("1:u|1:T|4:WRAP|~|~|~|~|~|9:anonymous|");
  });

  it("carries a game in progress last, as the canonical JSON the app writes (the proxy's shared example)", () => {
    const example =
      '{"kind":"swiss","count":4,"seed":7,"refine":false,"ids":["a","b","c","d"],' +
      '"history":[[0,1,0],[2,3,null]],"round":1,"startedAt":1793146000000,"scope":["t-s"],"keepTier":true}';
    const play = playOf(JSON.parse(example));
    expect(play).not.toBeNull();
    expect(canonicalPlay(play!)).toBe(example);
    expect(
      fingerprintText(
        board({
          uid: "u",
          title: "T",
          displayMode: "WRAP",
          tiers: [],
          items: [],
          anonymous: true,
          play,
        }),
      ),
    ).toBe(`1:u|1:T|4:WRAP|~|~|~|~|~|9:anonymous|${example.length}:${example}|`);
  });

  it("leaves a smart game's tiers out, as the phones already out there do", () => {
    const answered =
      '{"kind":"smart","count":3,"seed":2,"refine":false,"ids":["a","b","c"],' +
      '"history":[[0,1,0]],"round":0,"startedAt":5,"tiers":3,"scope":["t-s"]}';
    expect(canonicalPlay(playOf(JSON.parse(answered))!)).toBe(answered.replace(',"tiers":3', ""));
  });

  it("carries a game of a kind this site does not know by the phone's keys", () => {
    expect(
      canonicalOtherPlay({
        extra: 1,
        keepTier: true,
        scope: ["s"],
        round: null,
        count: 2,
        kind: "elo",
        history: [[0, 1, null]],
      }),
    ).toBe('{"kind":"elo","count":2,"history":[[0,1,null]],"scope":["s"],"keepTier":true}');
    expect(canonicalOtherPlay({ kind: "elo", scope: [], keepTier: "yes" })).toBe('{"kind":"elo"}');
    const later = { kind: "elo", count: 2 };
    expect(
      fingerprintText(
        board({
          uid: "u",
          title: "T",
          displayMode: "WRAP",
          tiers: [],
          items: [],
          anonymous: true,
          otherPlay: later,
        }),
      ),
    ).toBe(
      `1:u|1:T|4:WRAP|~|~|~|~|~|9:anonymous|${JSON.stringify(later).length}:${JSON.stringify(later)}|`,
    );
  });

  it("leaves this device's note of its last game write out of the fingerprint (QA 22.12, Д1)", async () => {
    const play = playOf({
      kind: "hill",
      count: 2,
      seed: 1,
      refine: false,
      ids: ["a", "b"],
      history: [],
      round: 0,
      startedAt: 5,
    })!;
    const plain = board({ play });
    const noted = board({ play, playSavedAt: { at: 9, play: "stamp" } });
    expect(fingerprintText(noted)).toBe(fingerprintText(plain));
    expect(await fingerprintOf(noted)).toBe(await fingerprintOf(plain));
  });

  it("writes a game in its normal form: no empty scope, keepTier only when true with one tier", () => {
    const base = {
      kind: "hill",
      count: 2,
      seed: 1,
      refine: false,
      ids: ["a", "b"],
      history: [],
      round: 0,
      startedAt: 5,
    };
    expect(canonicalPlay(playOf({ ...base, scope: [], keepTier: false })!)).toBe(
      '{"kind":"hill","count":2,"seed":1,"refine":false,"ids":["a","b"],"history":[],"round":0,"startedAt":5}',
    );
    expect(playOf({ ...base, scope: ["s", "a"], keepTier: true })?.keepTier).toBeUndefined();
    expect(playOf({ ...base, ids: ["a"] })).toBeNull();
    expect(playOf({ ...base, history: [[0, 2, 0]] })).toBeNull();
  });

  it("hashes the three shared boards to the app's own SHA-256", async () => {
    const example =
      '{"kind":"swiss","count":4,"seed":7,"refine":false,"ids":["a","b","c","d"],' +
      '"history":[[0,1,0],[2,3,null]],"round":1,"startedAt":1793146000000,"scope":["t-s"],"keepTier":true}';
    const shared = { uid: "u", title: "T", displayMode: "WRAP" as const, tiers: [], items: [] };
    expect(await fingerprintOf(board(shared))).toBe(
      "8e5ded7251916b6817519d19b768e298cb2e38b195ef08173f4e22c50189b27f",
    );
    expect(await fingerprintOf(board({ ...shared, anonymous: true }))).toBe(
      "b7c68568ab4c48be25a724e26ef8f14ac5f940178b556a1cb4afb7183c717394",
    );
    expect(
      await fingerprintOf(board({ ...shared, anonymous: true, play: playOf(JSON.parse(example)) })),
    ).toBe("b97bfcf2595276d8399cacd16b85ec5341c62ae5ea9916330b394bf61c9cea89");
  });

  // CONTRACT, Cover focus (Proxy #142): each card's focus, by uid, after the cover's.
  it("adds each pictured card's focus at the very end, by uid, in whole numbers", () => {
    const plain = board();
    const [arrival, dune] = plain.items;
    const pictured = {
      items: [
        { ...dune!, imageUrl: "https://x/d.jpg", pictureFocus: { x: 0.3, y: 0.15, zoom: 2 } },
        { ...arrival!, imageUrl: "https://x/a.jpg", pictureFocus: { x: 0.5, y: 0.5, zoom: 1 } },
      ],
    };
    const without = fingerprintText(
      board({ items: pictured.items.map(({ pictureFocus: _f, ...item }) => item) }),
    );
    expect(fingerprintText(board(pictured))).toBe(
      `${without}12:pictureFocus|6:item-1|4:5000|4:5000|3:100|12:pictureFocus|6:item-2|4:3000|4:1500|3:200|`,
    );
    // A card without a picture has no focus to draw.
    expect(
      fingerprintText(
        board({ items: [{ ...arrival!, pictureFocus: { x: 0.2, y: 0.2, zoom: 1 } }, dune!] }),
      ),
    ).toBe(fingerprintText(plain));
  });
});

// Agreed with Android, 29.11 (its latestGame): both sides pick the same game.
// The Proxy's own file, byte for byte (#272): Android and Backend check the same.
describe("the shared examples of a game in a board's fingerprint", () => {
  const shared = { uid: "u", title: "T", displayMode: "WRAP" as const, tiers: [], items: [] };
  for (const { about, game, canonical, boardText, sha256 } of vectors.cases) {
    it(about, async () => {
      // Read as from the account: a known kind as play, any other kept whole.
      const read = parseBoard({ uid: "u", tiers: [{ uid: "pool", isPool: true }], play: game })!;
      expect(JSON.stringify(read.play ?? read.otherPlay)).toBe(JSON.stringify(game));
      const { play, otherPlay } = read;
      // Kept whole, as the site before Quick sort's screens keeps it, it stands for the same.
      if (play !== null) expect(canonicalOtherPlay({ ...play })).toBe(canonical);
      expect(play === null ? canonicalOtherPlay(otherPlay!) : canonicalPlay(play)).toBe(canonical);
      const whole = board({ ...shared, play, ...(otherPlay === undefined ? {} : { otherPlay }) });
      expect(fingerprintText(whole)).toBe(boardText);
      expect(await fingerprintOf(whole)).toBe(sha256);
    });
  }

  it("takes sorted only as a list", () => {
    expect(canonicalOtherPlay({ kind: "quick", history: [], sorted: "0", round: 0 })).toBe(
      '{"kind":"quick","history":[],"round":0}',
    );
  });
});

describe("laterGame", () => {
  it("counts Quick sort's answers with its duels", () => {
    const quick = (sorted: number[], duels: number) =>
      board({
        play: null,
        otherPlay: {
          kind: "quick",
          startedAt: 100,
          sorted,
          history: Array.from({ length: duels }, () => [0, 1, 0]),
        },
      });
    expect(laterGame(quick([0, -1, 1], 0), quick([0, -1], 0))).toBe("here");
    expect(laterGame(quick([0, -1], 0), quick([0, -1, 1], 0))).toBe("there");
    expect(laterGame(quick([0, 0, 1], 2), quick([0, 0, 1], 1))).toBe("here");
    expect(laterGame(quick([0], 0), quick([1], 0))).toBe("there");
    // Played here or kept whole, counted alike.
    const played = (sorted: number[]) => {
      const { otherPlay, ...rest } = quick(sorted, 0);
      return { ...rest, play: otherPlay } as unknown as Board;
    };
    expect(laterGame(played([0, 1]), quick([0], 0))).toBe("here");
    expect(laterGame(played([0]), quick([0, 1], 0))).toBe("there");
  });

  const playing = (startedAt: number, answered: number): Board =>
    board({
      play: {
        kind: "swiss",
        count: 2,
        seed: 1,
        refine: false,
        ids: ["a", "b"],
        history: Array.from({ length: answered }, () => [0, 1, 0] as [number, number, number]),
        round: 1,
        startedAt,
      },
    });
  it("keeps the game begun later, then the one further on, then the account's", () => {
    expect(laterGame(playing(200, 1), playing(100, 9))).toBe("here");
    expect(laterGame(playing(100, 9), playing(200, 1))).toBe("there");
    expect(laterGame(playing(100, 5), playing(100, 3))).toBe("here");
    expect(laterGame(playing(100, 3), playing(100, 5))).toBe("there");
    expect(laterGame(playing(100, 3), playing(100, 3))).toBe("there");
  });
  it("keeps a game over none at all", () => {
    expect(laterGame(board({ play: null }), playing(100, 1))).toBe("there");
    expect(laterGame(playing(100, 1), board({ play: null }))).toBe("here");
  });
});

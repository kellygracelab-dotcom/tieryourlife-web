import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  claimHashOf,
  claimMatches,
  CODE_ALPHABET,
  CODE_LENGTH,
  dayKey,
  decideClaim,
  decideClaimToken,
  decideEdit,
  decideListId,
  decideRemover,
  decideTierLabels,
  firstImageOf,
  fromStoredRows,
  isCode,
  isKeptBy,
  makeCode,
  MAX_CLAIM_TOKEN_LENGTH,
  MIN_WRITE_GAP_MS,
  newestFirst,
  placedCount,
  shownSnapshot,
  snapshotOf,
  summaryOf,
  tooSoon,
  toStoredRows,
  withTierLabels,
  type RankingSummary,
  type StoredOwner,
} from "../src/ranking";

describe("stored rows", () => {
  it("wrap each row in a map, because Firestore refuses nested arrays, and unwrap it", () => {
    const stored = toStoredRows([[2, 0], [], [1]]);
    assert.deepEqual(stored, [{ items: [2, 0] }, { items: [] }, { items: [1] }]);
    assert.deepEqual(fromStoredRows(stored), [[2, 0], [], [1]]);
  });

  it("read anything odd as empty rows rather than throwing", () => {
    assert.deepEqual(fromStoredRows(null), []);
    assert.deepEqual(fromStoredRows([null, {}, { items: "x" }, { items: [1, "a", 2.5] }]), [
      [],
      [],
      [],
      [1],
    ]);
  });
});

describe("decideListId", () => {
  it("takes a Firestore id and nothing that could climb out of one", () => {
    assert.equal(decideListId({ listId: "wMRMFDxo8UejcAi2VVMW" }), "wMRMFDxo8UejcAi2VVMW");
    assert.equal(decideListId({ listId: "a/b" }), null);
    assert.equal(decideListId({ listId: "short" }), null);
    assert.equal(decideListId({}), null);
    assert.equal(decideListId(undefined), null);
  });
});

describe("codes", () => {
  it("are eight characters from an alphabet without look-alikes", () => {
    assert.equal(CODE_LENGTH, 8);
    for (const ch of "0O1lI") assert.equal(CODE_ALPHABET.includes(ch), false);
    const code = makeCode(() => 0);
    assert.equal(code, CODE_ALPHABET[0]!.repeat(8));
    assert.equal(isCode(code), true);
  });

  it("use every value the random source gives", () => {
    let i = 0;
    const code = makeCode((max) => i++ % max);
    assert.equal(code, CODE_ALPHABET.slice(0, 8));
  });

  it("are told apart from anything else", () => {
    assert.equal(isCode("abcdefgh"), true);
    assert.equal(isCode("abcdefg"), false);
    assert.equal(isCode("abcdefg0"), false);
    assert.equal(isCode("ABCDEFGH"), false);
    assert.equal(isCode(42), false);
  });
});

describe("tooSoon", () => {
  it("lets the first write through and holds the next one for a moment", () => {
    assert.equal(tooSoon(null, 10_000), false);
    assert.equal(tooSoon(10_000, 10_000 + MIN_WRITE_GAP_MS - 1), true);
    assert.equal(tooSoon(10_000, 10_000 + MIN_WRITE_GAP_MS), false);
  });
});

describe("dayKey", () => {
  it("is the UTC day", () => {
    assert.equal(dayKey(Date.UTC(2026, 8, 12, 23, 59)), "2026-09-12");
    assert.equal(dayKey(Date.UTC(2026, 8, 13, 0, 0)), "2026-09-13");
  });
});

describe("snapshotOf", () => {
  it("keeps what the board needs and only https pictures", () => {
    const snapshot = snapshotOf({
      title: "Films",
      authorName: "danylo",
      authorPhotoUrl: "http://insecure/face",
      category: "film_tv",
      tiers: [{ label: "S", caption: null, colorLight: "#b03a32", colorDark: "#f1948c" }],
      items: [
        { title: "Ex Machina", imageUrl: "https://img/ex.jpg", tierIndex: 0 },
        { title: "Old", imageUrl: null },
      ],
      authorUid: "secret",
    });
    assert.deepEqual(snapshot, {
      title: "Films",
      authorName: "danylo",
      authorPhotoUrl: null,
      category: "film_tv",
      tiers: [{ label: "S", caption: null, colorLight: "#b03a32", colorDark: "#f1948c" }],
      items: [
        { title: "Ex Machina", imageUrl: "https://img/ex.jpg", tierIndex: 0 },
        { title: "Old", imageUrl: null, tierIndex: null },
      ],
    });
    assert.equal("authorUid" in snapshot, false);
  });

  it("keeps no name of an editorial list, and never the author's uid", () => {
    const snapshot = snapshotOf({
      title: "Pixar",
      authorUid: "tyl-editorial",
      authorName: "Danylo Petrov",
      authorPhotoUrl: "https://lh3/face.jpg",
      category: "film_tv",
      tiers: [],
      items: [],
    });
    assert.deepEqual(snapshot, {
      title: "Pixar",
      editorial: true,
      authorName: "",
      authorPhotoUrl: null,
      category: "film_tv",
      tiers: [],
      items: [],
    });
    assert.equal("authorUid" in snapshot, false);
    // The backend saying so itself does the same.
    assert.equal(snapshotOf({ authorUid: "u1", authorName: "x", anonymous: true }).editorial, true);
  });

  it("keeps the language the list was written in, and takes it from the list for one kept before", () => {
    const list = { title: "x", authorUid: "u1", language: "fa" };
    const kept = snapshotOf(list);
    assert.equal(kept.language, "fa");
    assert.equal(shownSnapshot(kept, null).language, "fa");
    assert.equal("language" in snapshotOf({ title: "x" }), false);
    assert.equal("language" in snapshotOf({ title: "x", language: 5 }), false);

    const before = snapshotOf({ title: "x", authorUid: "u1" });
    assert.deepEqual(shownSnapshot(before, list), { ...before, language: "fa" });
    assert.equal("language" in shownSnapshot(before, null), false);
  });

  it("shows a ranking kept earlier without the name once its list is editorial or gone", () => {
    const kept = snapshotOf({ title: "Pixar", authorUid: "u1", authorName: "danylo" });
    assert.equal(shownSnapshot(kept, { authorUid: "u1" }), kept);
    // The list is gone, perhaps with its author's account: the name goes too.
    assert.deepEqual(shownSnapshot(kept, null), {
      ...kept,
      editorial: true,
      authorName: "",
      authorPhotoUrl: null,
    });
    assert.deepEqual(shownSnapshot(kept, { authorUid: "tyl-editorial" }), {
      ...kept,
      editorial: true,
      authorName: "",
      authorPhotoUrl: null,
    });
  });

  it("keeps the pictures' credits and a house list's words, only those it shows", () => {
    const snapshot = snapshotOf({
      title: "Best sci-fi films",
      authorUid: "tyl-editorial",
      tiers: [{ label: "S", caption: "Masterpiece", colorLight: "#f00", colorDark: "#a00" }],
      items: [
        { title: "Arrival", imageUrl: "https://img/a.jpg", credit: " Jane Doe, CC BY 2.0 " },
        { title: "Alien", imageUrl: null, credit: "  " },
      ],
      translations: {
        ru: {
          "Best sci-fi films": "Лучшая фантастика",
          Masterpiece: "Шедевр",
          Arrival: "Прибытие",
          "A card taken off since": "Карточка, которой уже нет",
          Alien: 5,
        },
        de: { Unused: "Unbenutzt" },
        fr: "not words",
      },
    });
    assert.deepEqual(
      snapshot.items.map((item) => item.credit),
      ["Jane Doe, CC BY 2.0", undefined],
    );
    assert.equal("credit" in (snapshot.items[1] ?? {}), false);
    assert.deepEqual(snapshot.translations, {
      ru: {
        "Best sci-fi films": "Лучшая фантастика",
        Masterpiece: "Шедевр",
        Arrival: "Прибытие",
      },
    });
    assert.equal("translations" in snapshotOf({ title: "x", translations: {} }), false);
  });

  it("survives a document with fields missing", () => {
    const snapshot = snapshotOf({ title: 5, authorName: undefined });
    assert.deepEqual(snapshot, {
      title: "",
      authorName: "",
      authorPhotoUrl: null,
      category: "other",
      tiers: [],
      items: [],
    });
  });
});

describe("decideTierLabels and withTierLabels", () => {
  const snapshot = snapshotOf({
    title: "Films",
    tiers: [
      { label: "S", caption: "Masterpiece", colorLight: "#f00", colorDark: "#a00" },
      { label: "A", caption: null, colorLight: "#0f0", colorDark: "#0a0" },
    ],
    items: [],
  });

  it("takes a reader's words, one a tier, and the list's where a tier has none", () => {
    const decision = decideTierLabels({ tierLabels: ["Top", " "] }, 2);
    assert.deepEqual(decision, { ok: true, labels: ["Top", null] });
    const kept = withTierLabels(snapshot, decision.ok ? decision.labels : null);
    assert.deepEqual(
      kept.tiers.map((tier) => [tier.label, tier.caption]),
      [
        ["Top", "Masterpiece"],
        ["A", null],
      ],
    );
  });

  it("leaves the list's words when none are sent", () => {
    assert.deepEqual(decideTierLabels({ rows: [] }, 2), { ok: true, labels: null });
    assert.equal(withTierLabels(snapshot, null), snapshot);
    assert.equal(withTierLabels(snapshot, [null, null]), snapshot);
  });

  it("refuses words that do not fit the tiers", () => {
    for (const tierLabels of [["Top"], "Top", [5, null], ["x".repeat(81), null]]) {
      const decision = decideTierLabels({ tierLabels }, 2);
      assert.equal(decision.ok, false, JSON.stringify(tierLabels));
    }
  });
});

describe("claim tokens", () => {
  it("are kept as their sha256 hex and matched against it", () => {
    assert.equal(
      claimHashOf("abc"),
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
    assert.equal(claimMatches(claimHashOf("abc"), "abc"), true);
    assert.equal(claimMatches(claimHashOf("abc"), "abd"), false);
  });

  it("never match a hash of another length, and do not throw on one", () => {
    assert.equal(claimMatches("", "abc"), false);
    assert.equal(claimMatches(claimHashOf("abc").slice(1), "abc"), false);
  });
});

describe("decideClaimToken", () => {
  it("takes a non-empty string up to the longest token handed out", () => {
    const longest = "x".repeat(MAX_CLAIM_TOKEN_LENGTH);
    assert.equal(decideClaimToken({ claimToken: "t" }), "t");
    assert.equal(decideClaimToken({ claimToken: longest }), longest);
  });

  const refusals: [string, unknown][] = [
    ["no body", null],
    ["no token", {}],
    ["an empty token", { claimToken: "" }],
    ["a token that is not text", { claimToken: 42 }],
    ["a token longer than any handed out", { claimToken: "x".repeat(MAX_CLAIM_TOKEN_LENGTH + 1) }],
  ];
  for (const [name, body] of refusals) {
    it(`refuses ${name}`, () => {
      assert.equal(decideClaimToken(body), null);
    });
  }
});

describe("decideEdit", () => {
  it("accepts a new arrangement for the ranking's own tiers and cards", () => {
    assert.deepEqual(decideEdit({ rows: [[2], [0, 1]] }, 2, 3), { ok: true, rows: [[2], [0, 1]] });
  });

  it("accepts an explicitly reset ranking with a full ordered pool", () => {
    assert.deepEqual(decideEdit({ rows: [[], []], poolOrder: [2, 0, 1] }, 2, 3), {
      ok: true,
      rows: [[], []],
      poolOrder: [2, 0, 1],
    });
    for (const poolOrder of [
      [2, 0],
      [0, 0, 2],
      [0, 1, 3],
      [0, -1, 1],
    ]) {
      assert.equal(decideEdit({ rows: [[], []], poolOrder }, 2, 3).ok, false);
    }
  });

  const refusals: [string, unknown][] = [
    ["no body", null],
    ["no rows", {}],
    ["rows for another number of tiers", { rows: [[0]] }],
    ["a card outside the list", { rows: [[3], []] }],
    ["a card placed twice", { rows: [[0], [0]] }],
    ["nothing placed", { rows: [[], []] }],
  ];
  for (const [name, body] of refusals) {
    it(`refuses ${name} with 400 INVALID`, () => {
      const decision = decideEdit(body, 2, 3);
      assert.equal(decision.ok, false);
      if (!decision.ok) {
        assert.equal(decision.status, 400);
        assert.equal(decision.code, "INVALID");
      }
    });
  }
});

describe("decideRemover and isKeptBy", () => {
  const owner = (ownerUid: string | null, ownerAnonymous: boolean): StoredOwner => ({
    ownerUid,
    ownerAnonymous,
    claimHash: claimHashOf("token"),
  });
  const account = { uid: "person", isAnonymous: false };
  const guest = { uid: "person", isAnonymous: true };

  const allowed: [string, StoredOwner, typeof account, string | null][] = [
    ["the account that keeps it", owner("person", false), account, null],
    ["the guest who made it", owner("person", true), guest, null],
    ["that guest once signed in, before it is claimed", owner("person", true), account, null],
    ["another guest of the same browser, by the token", owner("before", true), guest, "token"],
    ["the token's holder when the guest is gone", owner(null, true), account, "token"],
  ];
  for (const [name, stored, identity, token] of allowed) {
    it(`lets ${name} turn the link off`, () => {
      assert.deepEqual(decideRemover(stored, identity, token), { ok: true });
    });
  }

  const refusals: [string, StoredOwner, typeof account, string | null][] = [
    ["another account", owner("someone", false), account, null],
    ["the token once an account keeps it", owner("someone", false), guest, "token"],
    ["a guest under an account's uid", owner("person", false), guest, null],
    ["another guest without the token", owner("before", true), guest, null],
    ["a wrong token", owner("before", true), guest, "nekot"],
  ];
  for (const [name, stored, identity, token] of refusals) {
    it(`refuses ${name} with 403 NOT_YOURS`, () => {
      const decision = decideRemover(stored, identity, token);
      assert.equal(decision.ok, false);
      if (!decision.ok) {
        assert.equal(decision.status, 403);
        assert.equal(decision.code, "NOT_YOURS");
      }
    });
  }

  it("calls a ranking kept only by its account", () => {
    assert.equal(isKeptBy(owner("person", false), "person"), true);
    assert.equal(isKeptBy(owner("someone", false), "person"), false);
    assert.equal(isKeptBy(owner("person", true), "person"), false);
    assert.equal(isKeptBy(owner(null, false), "person"), false);
  });

  it("is nobody's when nobody is asking", () => {
    assert.equal(isKeptBy(owner("person", false), null), false);
  });
});

describe("decideClaim", () => {
  const token = "the-token";
  const owned = (ownerUid: string | null, ownerAnonymous: boolean): StoredOwner => ({
    ownerUid,
    ownerAnonymous,
    claimHash: claimHashOf(token),
  });

  it("hands a guest's ranking to the account showing the token", () => {
    assert.deepEqual(decideClaim(owned("guest", true), "person", token), { ok: true, write: true });
  });

  it("hands a ranking nobody owns to the account showing the token", () => {
    assert.deepEqual(decideClaim(owned(null, false), "person", token), { ok: true, write: true });
  });

  it("keeps a ranking the same account already kept, with nothing to write", () => {
    assert.deepEqual(decideClaim(owned("person", false), "person", token), {
      ok: true,
      write: false,
    });
  });

  it("stops calling the owner a guest once that uid has signed in", () => {
    assert.deepEqual(decideClaim(owned("person", true), "person", token), {
      ok: true,
      write: true,
    });
  });

  const refusals: [string, StoredOwner, string, number, string][] = [
    ["a wrong token for a guest's ranking", owned("guest", true), "other", 403, "NOT_YOURS"],
    ["a wrong token for a ranking nobody owns", owned(null, false), "other", 403, "NOT_YOURS"],
    ["a wrong token even from the owner", owned("person", false), "other", 403, "NOT_YOURS"],
    ["a ranking another account keeps", owned("someone", false), token, 409, "CLAIMED"],
  ];
  for (const [name, owner, offered, status, code] of refusals) {
    it(`refuses ${name} with ${status} ${code}`, () => {
      const decision = decideClaim(owner, "person", offered);
      assert.equal(decision.ok, false);
      if (!decision.ok) {
        assert.equal(decision.status, status);
        assert.equal(decision.code, code);
      }
    });
  }
});

describe("placedCount", () => {
  it("counts the cards across every row", () => {
    assert.equal(placedCount([[2, 0], [], [1]]), 3);
    assert.equal(placedCount([]), 0);
  });
});

describe("firstImageOf", () => {
  it("skips cards without a picture and anything that is not https", () => {
    const items = [
      { title: "a", imageUrl: null, tierIndex: null },
      { title: "b", imageUrl: "http://x/b", tierIndex: null },
      { title: "c", imageUrl: "https://x/c", tierIndex: null },
    ];
    assert.equal(firstImageOf(items), "https://x/c");
    assert.equal(firstImageOf([]), null);
  });
});

describe("summaryOf", () => {
  const snapshot = snapshotOf({
    title: "Films",
    authorName: "danylo",
    authorPhotoUrl: "https://img/face",
    category: "film_tv",
    tiers: [{ label: "S" }, { label: "A" }],
    items: [
      { title: "Old", imageUrl: null },
      { title: "Ex Machina", imageUrl: "https://img/ex.jpg" },
      { title: "Her", imageUrl: "https://img/her.jpg" },
    ],
  });

  it("is the card of a ranking: what it ranked, how far, and its first picture", () => {
    const summary = summaryOf(
      "abcdefgh",
      {
        listId: "wMRMFDxo8UejcAi2VVMW",
        snapshot,
        rows: toStoredRows([[2], [1]]),
        createdAt: { toMillis: () => 1_700_000_000_000 },
      },
      { authorUid: "danylo-uid" },
    );
    assert.deepEqual(summary, {
      code: "abcdefgh",
      listId: "wMRMFDxo8UejcAi2VVMW",
      title: "Films",
      authorName: "danylo",
      authorPhotoUrl: "https://img/face",
      category: "film_tv",
      placed: 2,
      itemCount: 3,
      imageUrl: "https://img/ex.jpg",
      createdAt: 1_700_000_000_000,
    });
  });

  it("has no picture when no card has one, and no time before the server stamped it", () => {
    const summary = summaryOf(
      "abcdefgh",
      {
        listId: "wMRMFDxo8UejcAi2VVMW",
        snapshot: { ...snapshot, items: [{ title: "Old", imageUrl: null, tierIndex: null }] },
        rows: null,
      },
      { authorUid: "danylo-uid" },
    );
    assert.equal(summary.imageUrl, null);
    assert.equal(summary.placed, 0);
    assert.equal(summary.itemCount, 1);
    assert.equal(summary.createdAt, 0);
  });

  it("names nobody once the list stands without its author, or is gone", () => {
    const doc = { listId: "wMRMFDxo8UejcAi2VVMW", snapshot, rows: toStoredRows([[2], [1]]) };
    for (const list of [{ authorUid: "danylo-uid", anonymous: true }, null]) {
      const summary = summaryOf("abcdefgh", doc, list);
      assert.equal(summary.authorName, "", JSON.stringify(list));
      assert.equal(summary.authorPhotoUrl, null, JSON.stringify(list));
      assert.equal(summary.title, "Films");
    }
  });
});

describe("newestFirst", () => {
  const card = (code: string, createdAt: number): RankingSummary => ({
    code,
    listId: "wMRMFDxo8UejcAi2VVMW",
    title: "",
    authorName: "",
    authorPhotoUrl: null,
    category: "other",
    placed: 0,
    itemCount: 0,
    imageUrl: null,
    createdAt,
  });

  it("puts the latest ranking first and leaves the given order alone", () => {
    const given = [card("aaaaaaaa", 1), card("cccccccc", 3), card("bbbbbbbb", 2)];
    const codes = (list: RankingSummary[]) => list.map((item) => item.code);
    assert.deepEqual(codes(newestFirst(given)), ["cccccccc", "bbbbbbbb", "aaaaaaaa"]);
    assert.deepEqual(codes(given), ["aaaaaaaa", "cccccccc", "bbbbbbbb"]);
  });
});

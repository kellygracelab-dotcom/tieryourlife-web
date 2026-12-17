import { describe, expect, it } from "vitest";
import type { ApiError } from "../../api/errors";
import type { SectionStats } from "../../api/sections";
import { memoryStore, type KeyValueStore } from "../../lib/storage";
import { builtInSection, sectionOf, type Section } from "./model";
import {
  changesOf,
  fileUnderChoices,
  forgetProposal,
  graphemeCount,
  isSectionName,
  KEPT_KEY,
  KEPT_PICTURE_KEY,
  keepProposal,
  myWaiting,
  readKeptProposal,
  tidySectionName,
  translationsOf,
  troubleOf,
  wordsOf,
} from "./proposal";

const stats = (id: string, more: Partial<SectionStats> = {}): SectionStats => ({
  id,
  listCount: 0,
  followerCount: 0,
  newThisWeek: 0,
  collage: [],
  following: false,
  ...more,
});

const ids = (sections: readonly Section[]) => sections.map((one) => one.id);

describe("a proposal's name", () => {
  it("is kept with its spaces collapsed and trimmed", () => {
    expect(tidySectionName("  Street   food \n")).toBe("Street food");
  });

  it("follows the backend: 1 to 24 characters as a person counts them, a letter or a digit among them", () => {
    expect(isSectionName("Go")).toBe(true);
    // One character is a name now (Proxy #150): 車, S.
    expect(isSectionName("車")).toBe(true);
    expect(isSectionName("  G  ")).toBe(true);
    expect(isSectionName("--")).toBe(false);
    expect(isSectionName("")).toBe(false);
    expect(isSectionName("a".repeat(24))).toBe(true);
    expect(isSectionName("a".repeat(25))).toBe(false);
    // Graphemes: 👍🏽 is one, though two code points and four UTF-16 units.
    expect(graphemeCount("👍🏽")).toBe(1);
    expect(isSectionName(`${"👍🏽".repeat(23)}a`)).toBe(true);
    expect(isSectionName(`${"👍🏽".repeat(24)}a`)).toBe(false);
    expect(isSectionName("Їжа")).toBe(true);
  });
});

describe("what a proposer sees", () => {
  const sections = [
    sectionOf(stats("mine", { name: "Mine", status: "pending", proposerUid: "u1" })),
    sectionOf(stats("theirs", { name: "Theirs", status: "pending", proposerUid: "u2" })),
    sectionOf(stats("unsaid", { name: "Unsaid", status: "pending" })),
    builtInSection("food"),
  ];

  it("counts only the person's own waiting proposals", () => {
    expect(ids(myWaiting(sections, "u1"))).toEqual(["mine", "unsaid"]);
  });

  it("files lists under approved sections in the owner's order, Other last", () => {
    const choices = fileUnderChoices([
      builtInSection("other"),
      sectionOf(stats("late", { name: "Late", status: "approved", approvedAt: 9 })),
      builtInSection("games"),
      sectionOf(stats("pinned", { name: "Pinned", status: "approved", rank: 0 })),
      builtInSection("anime"),
      ...sections,
    ]);
    expect(ids(choices)).toEqual(["pinned", "anime", "games", "food", "late", "other"]);
  });
});

describe("a refusal, placed", () => {
  const invalid = (code: string, more: { id?: string; why?: string } = {}): ApiError => ({
    kind: "invalid",
    detail: null,
    code,
    ...more,
  });

  it.each([
    [invalid("NAME_TAKEN", { id: "food" }), { kind: "nameTaken", id: "food" }],
    [invalid("NAME_TAKEN"), { kind: "nameTaken", id: null }],
    [invalid("BAD_NAME"), { kind: "badName" }],
    [
      { ...invalid("BAD_NAME"), field: "names.ja" },
      { kind: "badName", field: "names.ja" },
    ],
    [invalid("TOO_MANY_PENDING"), { kind: "tooMany" }],
    [invalid("BAD_PICTURE", { why: "too_small" }), { kind: "tooSmall" }],
    // Any shape goes since Proxy #268: an old not_16_10 is no answer of its own any more.
    [invalid("BAD_PICTURE", { why: "not_16_10" }), { kind: "failed" }],
    [invalid("BAD_PICTURE", { why: "not_image" }), { kind: "notImage" }],
    // A picture that went missing on the way goes again with the next try.
    [invalid("BAD_PICTURE", { why: "missing" }), { kind: "failed" }],
    [invalid("BAD_ICON"), { kind: "badIcon" }],
    [invalid("BAD_FILE_UNDER"), { kind: "badFileUnder" }],
    // Where the picture was placed, out of range (Proxy #269): the bar's, the picture stays.
    [{ ...invalid("INVALID"), field: "pictureFocus" }, { kind: "badFocus" }],
    [{ ...invalid("INVALID"), field: "category" }, { kind: "failed" }],
    [{ kind: "tooManyRequests", code: "TOO_MANY_PROPOSALS" }, { kind: "tooManyToday" }],
    [
      { kind: "banned", until: null },
      { kind: "banned", until: null },
    ],
    [
      { kind: "banned", until: 1798070400000 },
      { kind: "banned", until: 1798070400000 },
    ],
    [{ kind: "notSignedIn" }, { kind: "failed" }],
    [{ kind: "offline" }, { kind: "failed" }],
    [{ kind: "unknown", status: 500 }, { kind: "failed" }],
  ] as [ApiError, unknown][])("%o is %o", (error, trouble) => {
    expect(troubleOf(error)).toEqual(trouble);
  });
});

describe("a proposal kept for the next try", () => {
  const kept = {
    owner: "u1",
    name: "Street food",
    icon: "restaurant",
    fileUnder: "food",
    picture: "data:image/webp;base64,AAAA",
    framing: { zoom: 1.5, x: 0.1, y: -0.05 },
  } as const;

  it("comes back as it was kept, and goes when forgotten", () => {
    const store = memoryStore();
    expect(readKeptProposal(store, "u1")).toBeNull();
    keepProposal(store, kept);
    expect(readKeptProposal(store, "u1")).toEqual(kept);
    forgetProposal(store);
    expect(readKeptProposal(store, "u1")).toBeNull();
    expect(store.read(KEPT_PICTURE_KEY)).toBeNull();
  });

  it("comes back only to the account that kept it, not to the next one in the tab", () => {
    const store = memoryStore();
    keepProposal(store, kept);
    expect(readKeptProposal(store, "u2")).toBeNull();
    expect(readKeptProposal(store, null)).toBeNull();
    expect(readKeptProposal(store, "u1")).toEqual(kept);
  });

  it("keeps its words when the picture will not fit, and reads nothing it does not trust", () => {
    // The tab's storage swallows a write over its quota: the picture is simply not there.
    const data = new Map<string, string>();
    const full: KeyValueStore = {
      read: (key) => data.get(key) ?? null,
      write: (key, value) => {
        if (key !== KEPT_PICTURE_KEY) data.set(key, value);
      },
      remove: (key) => void data.delete(key),
    };
    keepProposal(full, kept);
    expect(readKeptProposal(full, "u1")).toEqual({ ...kept, picture: null });

    const store = memoryStore();
    store.write(KEPT_KEY, "{not json");
    expect(readKeptProposal(store, "u1")).toBeNull();
    store.write(KEPT_KEY, JSON.stringify({ name: 3 }));
    expect(readKeptProposal(store, "u1")).toBeNull();
    store.write(
      KEPT_KEY,
      JSON.stringify({ owner: "u1", name: "X", icon: "ramen", fileUnder: "food" }),
    );
    store.write(KEPT_PICTURE_KEY, "javascript:alert(1)");
    expect(readKeptProposal(store, "u1")).toEqual({
      owner: "u1",
      name: "X",
      icon: "category",
      fileUnder: "food",
      picture: null,
      framing: { zoom: 1, x: 0, y: 0 },
    });
    // A framing that is not one is the middle.
    store.write(
      KEPT_KEY,
      JSON.stringify({ owner: "u1", name: "X", fileUnder: "food", framing: { zoom: "2", x: 0 } }),
    );
    expect(readKeptProposal(store, "u1")?.framing).toEqual({ zoom: 1, x: 0, y: 0 });
  });
});

describe("an edit", () => {
  it("starts from the section as stored, or as the site draws one not named yet", () => {
    expect(
      wordsOf(
        stats("street-food", { name: "Street food", names: { uk: " Їжа ", de: "" }, icon: "pets" }),
        {
          name: "x",
          icon: "category",
        },
      ),
    ).toEqual({ name: "Street food", names: { uk: "Їжа" }, icon: "pets" });
    expect(wordsOf(stats("anime"), builtInSection("anime"))).toEqual({
      name: "Anime",
      names: {},
      icon: "animation",
    });
  });

  it("sends only what changed, a translation only when its language changed", () => {
    const start = { name: "Street food", names: { uk: "Їжа" }, icon: "restaurant" } as const;
    expect(changesOf(start, { ...start, name: " Street food " })).toEqual({});
    expect(changesOf(start, { ...start, name: "Street eats", icon: "pets" })).toEqual({
      name: "Street eats",
      icon: "pets",
    });
    // The backend keeps the languages left out (Proxy #141): only the new one goes.
    expect(changesOf(start, { ...start, names: { uk: "Їжа", de: "Streetfood", fr: " " } })).toEqual(
      {
        names: { de: "Streetfood" },
      },
    );
    expect(changesOf(start, { ...start, names: { uk: " Їжа " } })).toEqual({});
  });

  it("sends a language emptied as an empty text, which takes it away", () => {
    const start = {
      name: "Street food",
      names: { uk: "Їжа", de: "Streetfood" },
      icon: "restaurant",
    } as const;
    expect(changesOf(start, { ...start, names: { uk: "", de: "Strassenessen" } })).toEqual({
      names: { uk: "", de: "Strassenessen" },
    });
    expect(changesOf(start, { ...start, names: { de: "Streetfood" } })).toEqual({
      names: { uk: "" },
    });
    expect(translationsOf({ en: "", ja: undefined, ar: " طعام " })).toEqual({ ar: "طعام" });
  });
});

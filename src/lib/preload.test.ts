import { afterEach, describe, expect, it } from "vitest";
import {
  parsePreload,
  PRELOAD_ID,
  preloadedList,
  preloadedNoRanking,
  preloadedRanking,
  preloadedSection,
  readPreload,
  resetPreloadForTests,
  spendPreload,
} from "./preload";

function plant(text: string) {
  const script = document.createElement("script");
  script.id = PRELOAD_ID;
  script.type = "application/json";
  script.textContent = text;
  document.head.appendChild(script);
}

afterEach(() => {
  document.getElementById(PRELOAD_ID)?.remove();
  resetPreloadForTests();
});

describe("preload", () => {
  it("is nothing on a page the function did not render", () => {
    expect(readPreload()).toBeNull();
    expect(preloadedList("abc")).toBeNull();
  });

  it("hands a list to the page it was made for and to nobody else", () => {
    plant(JSON.stringify({ kind: "list", list: { id: "abc", title: "Films" } }));
    expect(preloadedList("abc")).toMatchObject({ title: "Films" });
    expect(preloadedList("def")).toBeNull();
    expect(preloadedRanking("abcdefgh")).toBeNull();
  });

  it("hands a section to its page and its topics', its counts only filled in", () => {
    plant(
      JSON.stringify({
        kind: "section",
        section: { id: "games", name: "Games", following: true },
        topics: [{ id: "t1", name: "Indies" }, null, { name: "no id" }],
        topic: "t1",
        lists: [],
        nextCursor: null,
      }),
    );
    expect(preloadedSection("games")).toMatchObject({
      section: { id: "games", listCount: 0, collage: [], following: false },
      topics: [{ id: "t1" }],
      topic: "t1",
    });
    expect(preloadedSection("anime")).toBeNull();
    expect(preloadedList("games")).toBeNull();
  });

  it("says why a link has nothing to show, to its own page alone", () => {
    plant(JSON.stringify({ kind: "noRanking", code: "abcdefgh", off: true, listId: "l1" }));
    expect(preloadedNoRanking("abcdefgh")).toMatchObject({ off: true, listId: "l1" });
    expect(preloadedNoRanking("zzzzzzzz")).toBeNull();
    expect(preloadedRanking("abcdefgh")).toBeNull();
    // The tab has been elsewhere: the link may have been made anew.
    spendPreload();
    expect(preloadedNoRanking("abcdefgh")).toBeNull();
  });

  it("says a link that never was is not off", () => {
    plant(JSON.stringify({ kind: "noRanking", code: "abcdefgh" }));
    expect(preloadedNoRanking("abcdefgh")).toMatchObject({ off: false, listId: null });
  });

  it("hands a ranking to its page", () => {
    plant(JSON.stringify({ kind: "ranking", ranking: { code: "abcdefgh", rows: [] } }));
    expect(preloadedRanking("abcdefgh")).toMatchObject({ code: "abcdefgh" });
    expect(preloadedList("abcdefgh")).toBeNull();
  });

  it("reads the document once", () => {
    plant(JSON.stringify({ kind: "list", list: { id: "abc" } }));
    expect(readPreload()).not.toBeNull();
    document.getElementById(PRELOAD_ID)?.remove();
    expect(readPreload()).not.toBeNull();
  });

  it("is spent once the tab has been elsewhere: the list may have changed or gone since", () => {
    plant(JSON.stringify({ kind: "list", list: { id: "abc", title: "Films" } }));
    expect(preloadedList("abc")).not.toBeNull();
    spendPreload();
    expect(preloadedList("abc")).toBeNull();
    expect(readPreload()).toBeNull();
  });

  it.each(["{", "null", "[]", JSON.stringify({ kind: "list" }), JSON.stringify({ kind: "x" })])(
    "ignores what it cannot use: %s",
    (text) => {
      expect(parsePreload(text)).toBeNull();
    },
  );
});

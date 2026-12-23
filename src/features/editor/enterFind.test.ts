import { describe, expect, it } from "vitest";
import type { FoundPicture } from "../../api/pictures";
import { enterFind, RATED_ENOUGH } from "./enterFind";

const find = (id: string, more: Partial<FoundPicture> = {}): FoundPicture => ({
  id,
  title: "Hades",
  subtitle: null,
  imageUrl: `https://img.test/${id}.jpg`,
  thumbUrl: null,
  source: "wikidata",
  kind: "thing",
  credit: null,
  attribution: null,
  confidence: "medium",
  ...more,
});

const god = find("wikidata:Q41410");
const game = find("igdb:1", { source: "igdb", kind: "game", popularity: 900 });
const film = find("tmdb:1", { source: "tmdb", kind: "movie" });

describe("the find Enter takes", () => {
  it("is the backend's first in a list with a section, whatever is rated", () => {
    expect(enterFind([film, god, game], "hades", "film_tv")?.id).toBe("tmdb:1");
    // A section of somebody's own, and Other, are sections too.
    expect(enterFind([god, game], "hades", "s_myths")?.id).toBe("wikidata:Q41410");
    expect(enterFind([god, game], "hades", "other")?.id).toBe("wikidata:Q41410");
  });

  it("is the far and wide rated game of that very name in a list without a section", () => {
    expect(enterFind([god, game, film], "hades", null)?.id).toBe("igdb:1");
    expect(enterFind([god, game, film], "Hades", "")?.id).toBe("igdb:1");
    const more = find("igdb:2", { source: "igdb", kind: "game", popularity: 950 });
    expect(enterFind([god, game, more], "hades", null)?.id).toBe("igdb:2");
  });

  it("is the first there when no game of that name is rated enough", () => {
    const few = { ...game, popularity: RATED_ENOUGH - 1 };
    expect(enterFind([film, few], "hades", null)?.id).toBe("tmdb:1");
    const sequel = { ...game, title: "Hades II" };
    expect(enterFind([film, sequel], "hades", null)?.id).toBe("tmdb:1");
  });

  it("is never one the backend only guessed at, nor a web page's picture", () => {
    const guess = find("igdb:9", { title: "Something else", confidence: "low" });
    const web = find("web:1", { source: "web", kind: "web", confidence: "low", doubts: ["web"] });
    expect(enterFind([guess, web], "hades", "games")).toBeNull();
    expect(enterFind([guess, web, god], "hades", "games")).toBe(god);
    expect(enterFind([], "hades", "games")).toBeNull();
  });

  it("may be of another kind than the list holds, when it has the name", () => {
    const dish = find("wikidata:Q1", {
      title: "Borscht",
      matchedName: "Борщ",
      confidence: "low",
      doubts: ["otherKind"],
    });
    expect(enterFind([dish], "борщ", "games")).toBe(dish);
  });

  it("trusts the order of a backend that says nothing of how sure it is", () => {
    const { confidence: _none, ...plain } = find("tmdb:3", { title: "The Matrix" });
    expect(enterFind([plain], "matrix", "film_tv")?.id).toBe("tmdb:3");
  });
});

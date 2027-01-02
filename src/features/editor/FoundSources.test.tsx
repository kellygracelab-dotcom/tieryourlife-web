import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { FoundPicture, PictureSource } from "../../api/pictures";
import { FoundSources } from "./FoundSources";

const from = (...sources: PictureSource[]): FoundPicture[] =>
  sources.map((source, at) => ({
    ...{ id: `${source}:${at}`, title: "Hades", subtitle: null, source, kind: "game" },
    ...{ imageUrl: "https://img.test/a.png", thumbUrl: null, credit: null, attribution: null },
  }));
const GAMES = "Games metadata is powered by IGDB.com";

describe("the line of sources over the answers", () => {
  it("is never empty: a source with no name is another source, until one has a name", () => {
    const { rerender, container } = render(<FoundSources items={from("other")} />);
    expect(container).toHaveTextContent(/^From another source$/);
    rerender(<FoundSources items={from("other", "tmdb")} />);
    expect(container).toHaveTextContent(/^From TMDB$/);
    rerender(<FoundSources items={from("other", "igdb")} />);
    expect(container).toHaveTextContent(new RegExp(`^${GAMES}$`));
  });

  it("says the names whole to whoever they are cut for, and IGDB's line beside them", () => {
    render(<FoundSources items={from("tmdb", "igdb", "wikidata")} />);
    expect(screen.getByText("From TMDB, Wikidata")).toHaveAttribute("title", "From TMDB, Wikidata");
    expect(screen.getByRole("link", { name: GAMES })).toBeInTheDocument();
  });
});

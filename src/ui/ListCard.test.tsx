import { render, screen } from "@testing-library/react";
import { createMemoryRouter, MemoryRouter, RouterProvider } from "react-router";
import { describe, expect, it } from "vitest";
import type { ListSummary } from "../api/types";
import { ListCard, type Yours } from "./ListCard";

const list: ListSummary = {
  id: "abc def",
  title: "Every A24 film, ranked",
  authorUid: "u1",
  authorName: "danylo",
  authorPhotoUrl: null,
  category: "film_tv",
  itemCount: 34,
  coverImageUrl: null,
  previewImages: [],
  tierColors: ["#b03a32"],
  updatedAt: 0,
  takeCount: 2140,
};

const renderCard = (
  overrides: Partial<ListSummary> = {},
  reason: string | null = null,
  yours: Yours | null = null,
) =>
  render(
    <MemoryRouter>
      <ListCard list={{ ...list, ...overrides }} reason={reason} yours={yours} />
    </MemoryRouter>,
  );

const me: Yours = { uid: "u1", name: "Danylo", photoUrl: "https://lh3/me.jpg" };

describe("ListCard", () => {
  it("links to the list, and the author to their page, and says how many cards but not how many ranked it", () => {
    renderCard();
    const link = screen.getByRole("link", { name: /Every A24 film, ranked/ });
    expect(link).toHaveAttribute("href", "/l/abc%20def");
    // Named by its title alone: the tile without pictures says nothing of its own.
    expect(link).toHaveAccessibleName("Every A24 film, ranked");
    expect(screen.queryByRole("img", { name: "No picture" })).toBeNull();
    // The app's card names the author alone, with no "by".
    const author = screen.getByRole("link", { name: "danylo" });
    expect(author).toHaveAttribute("href", "/u/u1");
    expect(screen.queryByText(/by danylo/)).toBeNull();
    // A small count makes the place look empty, a big one is noise: only the cards are counted.
    expect(screen.getByText("34 cards")).toBeInTheDocument();
    expect(screen.queryByText(/rankings|2,140/)).toBeNull();
  });

  it("says Featured on a list of the owner's top, in the link's name too, and New gives way to it", () => {
    render(
      <MemoryRouter>
        <ListCard list={{ ...list, featured: true }} fresh />
      </MemoryRouter>,
    );
    const link = screen.getByRole("link", { name: /Every A24 film, ranked/ });
    expect(link).toHaveAccessibleName("Featured Every A24 film, ranked");
    expect(link.querySelector(".list-card__featured")).toHaveTextContent("Featured");
    expect(screen.queryByText("New")).toBeNull();
  });

  // One mark at most: Featured, then Staff pick, then New (Designer's BRIEF v2, 17.12.2026).
  it("wears one mark, Featured over Staff pick over New", () => {
    const marks = (over: Partial<ListSummary>, fresh: boolean) => {
      const { container, unmount } = render(
        <MemoryRouter>
          <ListCard list={{ ...list, ...over }} fresh={fresh} />
        </MemoryRouter>,
      );
      const shown = [...container.querySelectorAll(".list-chip")].map((chip) => [
        chip.className,
        chip.textContent,
      ]);
      unmount();
      return shown;
    };
    const featured = ["list-chip list-chip--featured list-card__featured", "starFeatured"];
    const pick = ["list-chip list-chip--pick list-card__pick", "Staff pick"];
    const fresh = ["list-chip list-chip--new list-card__new", "New"];
    expect(marks({ featured: true, staffPick: true }, true)).toEqual([featured]);
    expect(marks({ featured: true }, false)).toEqual([featured]);
    expect(marks({ staffPick: true }, true)).toEqual([pick]);
    expect(marks({ staffPick: true }, false)).toEqual([pick]);
    expect(marks({}, true)).toEqual([fresh]);
    expect(marks({ staffPick: false, featured: false }, false)).toEqual([]);
  });

  it("says Staff pick in the link's name, before the title", () => {
    renderCard({ staffPick: true });
    const link = screen.getByRole("link", { name: /Every A24 film, ranked/ });
    expect(link).toHaveAccessibleName("Staff pick Every A24 film, ranked");
  });

  // The list's page says it to the server on its first read (CONTRACT, GET /lists/{id}?from=).
  it("tells the list's page it was opened from New or Featured, and nothing from anywhere else", async () => {
    const opened = async (over: Partial<ListSummary>, fresh: boolean) => {
      const router = createMemoryRouter(
        [
          { path: "/", element: <ListCard list={{ ...list, ...over }} fresh={fresh} /> },
          { path: "/l/:id", element: <p>list</p> },
        ],
        { initialEntries: ["/"] },
      );
      const { unmount } = render(<RouterProvider router={router} />);
      screen.getByRole("link", { name: /Every A24 film, ranked/ }).click();
      await screen.findByText("list");
      const state: unknown = router.state.location.state;
      unmount();
      return state;
    };
    expect(await opened({}, true)).toEqual({ openedFrom: "new" });
    expect(await opened({ staffPick: true }, true)).toEqual({ openedFrom: "new" });
    expect(await opened({ featured: true }, true)).toEqual({ openedFrom: "featured" });
    expect(await opened({ staffPick: true }, false)).toBeNull();
    expect(await opened({}, false)).toBeNull();
  });

  it("says nothing of the top on any other list, absent or false", () => {
    const { container } = renderCard({ featured: false });
    expect(container.querySelector(".list-card__featured")).toBeNull();
    expect(screen.queryByText("Featured")).toBeNull();
  });

  it("stands without an author when the list is editorial", () => {
    const { container } = renderCard({ authorUid: "tyl-editorial", authorName: "Danylo Petrov" });
    expect(screen.getByRole("link", { name: /Every A24 film, ranked/ })).toBeInTheDocument();
    expect(screen.queryByText(/Danylo Petrov/)).toBeNull();
    expect(screen.getAllByRole("link")).toHaveLength(1);
    expect(screen.getByText("34 cards")).toBeInTheDocument();
    // Its title keeps no free second line and the count stands at the start (Designer, 25.11).
    expect(container.querySelector(".list-card")).toHaveClass("list-card--authorless");
  });

  it("leaves a card with an author as it was, its footer row beside the name", () => {
    const { container } = renderCard();
    expect(container.querySelector(".list-card__author")).not.toBeNull();
    expect(container.querySelector(".list-card")).not.toHaveClass("list-card--authorless");
  });

  // His own lists are his, under his name (Danylo, 23.11); the house's are the house's.
  it("names Danylo on his own list, and nobody on a list the backend calls the house's", () => {
    renderCard({ authorUid: "85RRieyLyUPCEqHjdYCdxVlWxHx2", authorName: "Danylo Petrov" });
    expect(screen.getByRole("link", { name: "Danylo Petrov" })).toHaveAttribute(
      "href",
      "/u/85RRieyLyUPCEqHjdYCdxVlWxHx2",
    );
  });

  it("stands without an author when the backend says the list is the house's", () => {
    renderCard({ authorUid: "", authorName: "", anonymous: true });
    expect(screen.getAllByRole("link")).toHaveLength(1);
  });

  it("shows the author's face when there is one", () => {
    const { container } = renderCard({ authorPhotoUrl: "https://lh3/face.jpg" });
    expect(container.querySelector(".list-card__face")).toHaveAttribute(
      "src",
      "https://lh3/face.jpg",
    );
    expect(container.querySelector(".list-card__face--initial")).toBeNull();
  });

  it("uses a question mark when the author has no name", () => {
    renderCard({ authorName: "  " });
    expect(screen.getAllByRole("link")[1]).toHaveTextContent("?");
  });

  // Audit BU12: the backend's "Anonymous" for a name never given is said in
  // the reader's language; somebody really called Anonymous keeps the name.
  it("says Someone for an author who gave no name, and keeps one called Anonymous", () => {
    const { unmount } = renderCard({ authorName: "Anonymous", authorNameMissing: true });
    const author = screen.getAllByRole("link")[1]!;
    expect(author).toHaveTextContent("Someone");
    expect(author).not.toHaveTextContent("Anonymous");
    expect(author).toHaveTextContent("?");
    unmount();
    renderCard({ authorName: "Anonymous" });
    expect(screen.getByRole("link", { name: "Anonymous" })).toHaveAttribute("href", "/u/u1");
  });

  it("draws the tier colours as bands when the list has no picture, never its title", () => {
    const { container } = renderCard({ tierColors: ["#b03a32", "#c06a25"] });
    expect(container.querySelectorAll(".art--stripes > span")).toHaveLength(2);
    expect(container.querySelector(".art__title")).toBeNull();
  });

  it("shows no author at all on somebody else's anonymous list: no name, no empty face", () => {
    const { container } = renderCard({
      anonymous: true,
      authorUid: "",
      authorName: "",
      authorPhotoUrl: null,
    });
    expect(screen.queryByText(/Anonymous/)).toBeNull();
    expect(container.querySelector(".list-card__author, .list-card__face")).toBeNull();
    expect(screen.getAllByRole("link")).toHaveLength(1);
    expect(screen.getByText("34 cards")).toBeInTheDocument();
  });

  it("wears one's own face on one's own lists, and says when one went out anonymously", () => {
    const { container, unmount } = renderCard({ authorPhotoUrl: "https://lh3/old.jpg" }, null, me);
    const yours = screen.getByRole("link", { name: "Your list" });
    expect(yours).toHaveAttribute("href", "/u/u1");
    expect(container.querySelector(".list-card__face")).toHaveAttribute(
      "src",
      "https://lh3/me.jpg",
    );
    expect(screen.queryByText("danylo")).toBeNull();
    unmount();

    // The backend names nobody on an anonymous list, but tells its author it is theirs.
    const anonymous = renderCard(
      { anonymous: true, mine: true, authorUid: "", authorName: "", authorPhotoUrl: null },
      null,
      { ...me, photoUrl: null },
    );
    // A closed eye says it on the card; a screen reader hears it in words.
    expect(screen.getByText("Your list, published anonymously")).toHaveClass("visually-hidden");
    expect(anonymous.container.querySelector(".list-card__hidden")).toHaveTextContent(
      "visibility_off",
    );
    expect(screen.queryByText(/·/)).toBeNull();
    expect(anonymous.container.querySelector(".list-card__face--initial")).toHaveTextContent("D");
    expect(screen.getAllByRole("link")).toHaveLength(1);
  });

  it("says why a list is in a Following feed, above its title", () => {
    renderCard({}, "In Anime");
    expect(screen.getByRole("link", { name: /Every A24 film/ })).toHaveTextContent(
      "In AnimeEvery A24 film, ranked",
    );
  });

  it("shows a published list's collage as one picture, from its summary", () => {
    const { container } = renderCard({
      previewImages: ["https://img/a.jpg", "https://img/b.jpg"],
      collageUrl: "/img/collage/list-0001.webp?v=5",
    });
    const art = container.querySelector(".art--collage img");
    expect(art).toHaveAttribute("src", "/img/collage/list-0001.webp?v=5&render=2");
    expect(container.querySelector(".art--mosaic")).toBeNull();
  });

  it("names a house list in the reader's language when it has one", () => {
    renderCard({ names: { en: "Ramen, everywhere", ru: "Рамен" } });
    expect(screen.getByText("Ramen, everywhere")).toBeInTheDocument();
  });
});

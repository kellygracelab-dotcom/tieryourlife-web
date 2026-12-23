import type { FoundPicture } from "../../api/pictures";
import { plainName } from "./plainName";

/**
 * How many ratings make a game the one people mean by a name, in a list that
 * says nothing of what it holds. IGDB alone sends a number (its count of
 * ratings): "Hades" of 2020 has hundreds, the "Dune" of 1992 some seventy,
 * and must not go before the film the backend put first.
 */
export const RATED_ENOUGH = 200;

/** The find carries the name as typed, its own or another of its names. */
const named = (item: FoundPicture, typed: string): boolean => {
  const name = plainName(typed);
  return (
    name !== "" &&
    (plainName(item.title) === name ||
      (item.matchedName !== undefined && plainName(item.matchedName) === name))
  );
};

/**
 * A find nobody would mean by these words: only a catalogue's search connects
 * it with them, or it is a picture of some web page, titled as the page is.
 * It can be picked, but Enter does not reach for it by itself.
 */
const isGuess = (item: FoundPicture, typed: string): boolean =>
  item.source === "web" || (item.confidence === "low" && !named(item, typed));

/**
 * The find Enter adds, unless the person moves to another; none when nothing
 * found is likely meant, and Enter adds the name.
 *
 * The backend has ranked the answers: in a list with a section, that
 * section's kind first, by how the name matches, films of one name by TMDB's
 * popularity. So its first is taken. A list without a section says nothing of
 * its kind, and there the backend goes by the name alone: of the finds of
 * exactly that name the game rated far and wide goes before the rest.
 */
export function enterFind(
  items: readonly FoundPicture[],
  typed: string,
  category: string | null,
): FoundPicture | null {
  const likely = items.filter((item) => !isGuess(item, typed));
  if (category === null || category === "") {
    const rated = likely
      .filter((item) => (item.popularity ?? 0) >= RATED_ENOUGH && named(item, typed))
      .sort((a, b) => (b.popularity ?? 0) - (a.popularity ?? 0));
    if (rated[0] !== undefined) return rated[0];
  }
  return likely[0] ?? null;
}

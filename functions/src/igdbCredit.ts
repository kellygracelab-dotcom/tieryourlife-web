/*
 * IGDB's partner agreement asks for this line, in these words and with this
 * link, on every page that shows games from it (Coordinator, 01.01.2027). It
 * is never translated. The app draws it with src/ui/IgdbCredit.tsx, and the
 * pages the function sends have it in their HTML.
 */

export const IGDB_CREDIT = {
  before: "Games metadata is powered by ",
  name: "IGDB.com",
  url: "https://www.igdb.com",
} as const;

/** The section every list of which is of games. */
export const GAMES = "games";

const IGDB_PICTURES = "https://images.igdb.com/";
const IGDB_ID = "igdb:";

/**
 * Whether a card came from IGDB: by its picture's source, by the catalogue's
 * id it keeps under a picture of somebody's own (on a board it is the card's
 * uid as well), or by the picture's address on a card nobody has worked out
 * the source of yet.
 */
export function fromIgdb(card: unknown): boolean {
  const { source, uid, imageUrl, attribution } = (card ?? {}) as Record<string, unknown>;
  const { source: of, id } = (attribution ?? {}) as Record<string, unknown>;
  return (
    source === "igdb" ||
    of === "igdb" ||
    [id, uid].some((one) => typeof one === "string" && one.startsWith(IGDB_ID)) ||
    (typeof imageUrl === "string" && imageUrl.startsWith(IGDB_PICTURES))
  );
}

/**
 * Whether a ranking shows a card from IGDB. One kept before its cards said
 * where they are from is told by its list's as they stand now: the same
 * picture, or the same name.
 */
export function showsIgdb(
  items: readonly { title: string; imageUrl: string | null }[],
  listItems: unknown,
): boolean {
  if (items.some(fromIgdb)) return true;
  const known = new Set<unknown>();
  for (const card of Array.isArray(listItems) ? listItems.filter(fromIgdb) : []) {
    const { title, imageUrl } = card as Record<string, unknown>;
    for (const sign of [title, imageUrl])
      if (typeof sign === "string" && sign !== "") known.add(sign);
  }
  return items.some(({ title, imageUrl }) => known.has(title) || known.has(imageUrl));
}

/** The line in a page's HTML, as the app draws it. */
export const igdbCreditPaint = (shown: boolean): string =>
  shown
    ? `<p class="igdb-credit"><a href="${IGDB_CREDIT.url}" target="_blank" rel="noopener" lang="en" dir="ltr">` +
      `${IGDB_CREDIT.before}<span>${IGDB_CREDIT.name}</span></a></p>`
    : "";

import type { CoverFocus } from "./coverFocus";
import type { EditorCredit, PictureAttribution } from "./pictureAttribution";

export const CATEGORIES = [
  "anime",
  "film_tv",
  "games",
  "music",
  "books",
  "food",
  "sport",
  "people",
  "other",
] as const;

/**
 * The nine sections the site draws from its own art and words. A list, a
 * board or the feed names its section by any id a moderator approved since
 * (docs/sections-api.md, 1), so those carry a string: this is only for the
 * nine's own looks and names.
 */
export type Category = (typeof CATEGORIES)[number];

export const isCategory = (value: string): value is Category =>
  (CATEGORIES as readonly string[]).includes(value);

/** The backend's shape of a section id, the nine's underscore included: what a link's `category` is read by. */
export const isSectionId = (value: string): boolean => /^[a-z0-9][a-z0-9_-]{1,39}$/.test(value);

/** Whether the person signed in published the list, named or not. */
export const isOwnList = (
  list: Pick<ListSummary, "mine" | "authorUid">,
  uid: string | null,
): boolean => list.mine === true || (uid !== null && list.authorUid === uid);

/**
 * The author's name as they gave it, or "" when they gave none: the backend's
 * "Anonymous" for a missing name is its stand-in, which every place says in
 * the reader's language instead ("Someone", "Кто-то"). A real name, a chosen
 * "Anonymous" included, comes as it is (audit BU12).
 */
export const givenAuthorName = (author: {
  authorName: string | null;
  authorNameMissing?: boolean;
}): string => (author.authorNameMissing === true ? "" : (author.authorName ?? ""));

export type FeedSort = "recent" | "popular";

/** The list another one was made from, credited the way the backend keeps it. */
export interface BasedOn {
  id: string;
  title: string;
  /** Null, or empty, when the original stands without an author. */
  authorName: string | null;
  /**
   * The original's author, for a link to their page and to know an editorial
   * original by. The backend does not send it yet; without it the name is
   * only words.
   */
  authorUid?: string | null;
}

export interface ListSummary {
  id: string;
  title: string;
  /** The list stands without an author; the backend will say so itself one day. */
  anonymous?: boolean;
  authorUid: string;
  authorName: string;
  /**
   * True, and only ever sent true, when the author gave no name and
   * `authorName` is the backend's English stand-in, "Anonymous" (CONTRACT,
   * Ranking; audit BU12). Absent for a name the person gave, a person really
   * called Anonymous among them.
   */
  authorNameMissing?: boolean;
  authorPhotoUrl: string | null;
  /** Sent only to the one who published it: an anonymous list names nobody to compare with. */
  mine?: boolean;
  /** The section's id: one of the nine, or any approved since. */
  category: string;
  itemCount: number;
  coverImageUrl: string | null;
  /** Which part of the cover shows; absent for the middle (CONTRACT, Cover focus). */
  coverFocus?: CoverFocus;
  previewImages: string[];
  /**
   * Where each preview is cut, by its place in previewImages: the focus of
   * the first card with that picture, or null for the picture's default.
   * Absent when none has one (CONTRACT, previewFocus).
   */
  previewFocus?: (CoverFocus | null)[];
  /**
   * The cover collage as one picture, when the card shows a collage (no
   * cover, two previews or more): `/img/collage/{id}.webp?v=…` on the site,
   * same-origin once read (CONTRACT, collageUrl; cover-collage, 23.11.2026).
   */
  collageUrl?: string;
  tierColors: string[];
  updatedAt: number;
  takeCount: number;
  /**
   * The readers' rankings the list keeps, the number its Rankings sheet lists.
   * takeCount counts every Finish, a guest's too, and is not that number.
   */
  rankingCount?: number;
  /** A house list's title in the app's other languages, by locale. */
  names?: Partial<Record<string, string>>;
  /** The topic the list was published under, when it has one. */
  topicId?: string | null;
  topicName?: string | null;
  /** Absent on lists made from nobody's, and on snapshots older than the credit. */
  basedOn?: BasedOn | null;
  /** Where a house list's cards came from, shown as "Source: {label}"; absent for none (CONTRACT, A house list's source). */
  listSource?: ListSource;
  /**
   * One of the owner's top lists, first on the feed's first page (CONTRACT,
   * Feed top, 11.12.2026): the card says «Featured». Absent on all others.
   */
  featured?: boolean;
  /**
   * Staff's pick of a person's list (CONTRACT, The Community tab, 17.12.2026):
   * the card says «Staff pick» unless it is Featured, and so does its page.
   * Absent on all others.
   */
  staffPick?: boolean;
}

/**
 * Where a reader opened a list from, said once on its first read
 * (`GET /lists/{id}?from=`, CONTRACT, The Community tab): New or Featured.
 */
export type ListOpenedFrom = "new" | "featured";

/** A house list's source: the words after "Source:", and the https page they lead to. */
export interface ListSource {
  label: string;
  url: string;
}

export interface PublishedTier {
  label: string;
  caption: string | null;
  colorLight: string;
  colorDark: string;
}

export interface PublishedItem {
  title: string;
  imageUrl: string | null;
  /** The photographer the picture's license asks to name; absent for none. */
  credit?: string | null;
  /** Where the picture came from and whom it names; absent on cards without one and on older snapshots. */
  attribution?: PictureAttribution;
  /** Which part of the picture its tile shows; absent for the picture's default (CONTRACT, Cover focus). */
  pictureFocus?: CoverFocus;
  // Absent on snapshots published before the author's arrangement travelled.
  tierIndex?: number | null;
}

/** Staff's word on an author's Update they did not let out, and when (ms). */
export interface UpdateRefusal {
  reason: string;
  at: number;
}

export interface PublishedList extends ListSummary {
  tiers: PublishedTier[];
  items: PublishedItem[];
  /** A house list's words by locale, from the text as written to the text in that language. */
  translations?: Partial<Record<string, Partial<Record<string, string>>>>;
  /** The language its author wrote it in, a base tag ("fa"); absent where the backend does not know it. */
  language?: string;
  /**
   * The lists a copy took pictures from. The backend keeps each such picture
   * in this list's folder as `{that list's id}-{name}`, and takes it down
   * with that list.
   */
  picturesFrom?: string[];
  /**
   * Kept, but out of the feed until a moderator looks: then the list answers
   * only its author and moderators, and its link nobody else yet.
   */
  underReview?: boolean;
  /**
   * Out by its link but in no feed until staff approve it (CONTRACT, Approval
   * before the feed, 26.11.2026); absent once it is, and on older backends.
   */
  awaitingApproval?: boolean;
  /**
   * To its author alone: this is their Update, kept but waiting for staff
   * (CONTRACT, Updates held for staff, 29.11.2026); everybody else still
   * reads the list as it was. Absent otherwise.
   */
  updateUnderReview?: boolean;
  /**
   * To its author alone: staff refused their last Update, and why; the list
   * is as everybody sees it. Absent otherwise, and once they publish again.
   */
  updateRefused?: UpdateRefusal;
  /** A house list's editor's credit for its cover (CONTRACT, Editor's credit); absent for none. */
  coverAttribution?: EditorCredit;
  /**
   * The same credit when it is a catalogue's (`{source, link, id?}`): the
   * editor credited the cover to its title's page there. Shown naming the
   * catalogue, as a topic's picture is.
   */
  coverCatalogue?: PictureAttribution;
  /**
   * The list's revision (CONTRACT, List revision): it moves on with every
   * write to what the list shows, whoever makes it, the house's translations
   * and the server's own fixes too. A copy edited to be sent over the list
   * keeps the one it was read at, as its `baseRevision`. Absent from a server
   * that does not say it.
   */
  revision?: number;
  /**
   * The cards whose words the author shows to everybody, by their places in
   * `items`, and the version those words are of (CONTRACT «Показать мои
   * мысли», 02.01.2027). The words themselves are asked for apart
   * (listNotes.ts) and are in no copy of the list. Absent for none.
   */
  notes?: { version: number; cards: number[] };
}

// A type rather than an interface so it can travel as a query object.
export type FeedQuery = {
  /** A section's id: the feed narrows to any. */
  category?: string;
  /** One topic inside the category. */
  topic?: string;
  author?: string;
  q?: string;
  after?: string;
  sort?: FeedSort;
  following?: boolean;
};

export interface FeedPage {
  lists: ListSummary[];
  nextCursor: string | null;
  followingNobody?: boolean;
}

/** One thing the catalogue knows: enough to make a card from. */
export interface CatalogueItem {
  id: string;
  title: string;
  /** The year, or for a person what they are known for: names alone are a guess. */
  subtitle: string | null;
  imageUrl: string | null;
  /** The photographer the picture's license asks to name, where the picture search knows one. */
  credit?: string | null;
  /** Where the picture came from and whom it names, where the picture search says. */
  attribution?: PictureAttribution | null;
  /**
   * How many people have rated it, where the catalogue says (IGDB): of a
   * series' games the one most played. Absent where nothing is known.
   */
  popularity?: number;
}

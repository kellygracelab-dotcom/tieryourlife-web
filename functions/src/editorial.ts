/**
 * The house's account, whose lists stand without an author, the way a
 * template does; a person's list, Danylo's own included, names its author.
 * The page's own code keeps the same set in src/lib/editorial.ts; a test holds
 * the two together. What a chat unfurls and what a ranking keeps must name
 * nobody either, or the name hidden on the page is one link preview away.
 *
 * When the backend says so itself, `anonymous` on the list does the same.
 */
export const EDITORIAL_UIDS: readonly string[] = ["tyl-editorial"];

export const isEditorialList = (
  list: { authorUid?: unknown; anonymous?: unknown } | null | undefined,
): boolean =>
  list != null &&
  (list.anonymous === true ||
    (typeof list.authorUid === "string" && EDITORIAL_UIDS.includes(list.authorUid)));

/**
 * A list of the house's own that anybody may be shown, and nobody else's: an
 * unnamed person's stands without an author as well ([isEditorialList]), but
 * it is theirs, and search engines are not shown it (audit WB30). One hidden
 * after reports, or not approved yet, is nobody's to show either.
 */
export const isHouseList = (list: {
  authorUid?: unknown;
  underReview?: unknown;
  awaitingApproval?: unknown;
}): boolean =>
  typeof list.authorUid === "string" &&
  EDITORIAL_UIDS.includes(list.authorUid) &&
  list.underReview !== true &&
  list.awaitingApproval !== true;

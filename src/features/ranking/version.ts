import type { KeptRanking } from "./kept";

/*
 * One list has two arrangements of the person's on one device: the copy in
 * their lists, and a draft on the list's own page, unsaved. A link shows the
 * one it was made from and follows that one alone: a card moved in an old
 * draft rewrote what had been shared from the copy (27.12.2026; the rule for
 * the site and the app is in CONTRACT-part2.md).
 */

/** A copy is called by its board's uid; a draft by when it was begun, since one begun anew is another. */
export const draftVersion = (begun?: string): string => `draft:${begun ?? ""}`;

/** What stands on the page: its version, and the list's copy in one's lists, if there is one. */
export interface VersionHere {
  version: string;
  copy: string | null;
}

/** The version a link is from; one that does not say so is the copy's, or the draft's from before. */
export const versionOf = (kept: KeptRanking, copy: string | null): string =>
  kept.from ?? copy ?? draftVersion();

export const fromHere = (kept: KeptRanking, { version, copy }: VersionHere): boolean =>
  versionOf(kept, copy) === version;

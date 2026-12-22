import { fill, plural, strings } from "../../strings";
import { isOut, isSavedCopy, poolCount, rankedCount, type Board } from "./model";

/** The board's name, or what an unnamed one is called. */
export const titleOf = (board: Board): string =>
  board.title.trim().length > 0 ? board.title : strings.boards.untitled;

/** The English name a new board is given, kept as it was written whatever the language later. */
const UNTITLED_EN = "Untitled list";

/**
 * A board that still has the name a new one is given, or none: Publish asks
 * for a name before it goes out (audit D1), or Community fills with them.
 */
export const isUntitled = (board: Board): boolean => {
  const title = board.title.trim();
  return title === "" || title === strings.boards.untitled || title === UNTITLED_EN;
};

/** Where a conflict's copy came from, "from Pixel 7"; null for a board that is no such copy. */
export const fromOf = (board: Board): string | null =>
  board.arrivedFrom === null ? null : fill(strings.sync.arrivedFrom, { device: board.arrivedFrom });

/** The name a screen reader hears: a conflict's copy says where it came from, or it would sound like its original. */
export function spokenTitleOf(board: Board): string {
  const from = fromOf(board);
  return from === null ? titleOf(board) : `${titleOf(board)}, ${from}`;
}

/**
 * The label before a list's count in Your lists (artboard 42): Public for one
 * out in Community, From Community for a copy of somebody else's (every such
 * copy is of a list out there: "Saved" read as a backup's word, Codex review
 * 22.12, 3), none for one's own.
 * One being sent in the background says so: Public · updating, or
 * Publishing… for its first time out (BRIEF, 2). An Update a moderator holds
 * says so after Public, and one refused says that until the next one is sent.
 */
export function labelOf(
  board: Board,
  sending: "publishing" | "updating" | null = null,
): string | null {
  if (sending === "publishing" && !isOut(board)) return strings.boards.publishing;
  if (isOut(board)) {
    if (sending !== null) return `${strings.listMenu.publicLabel} · ${strings.listMenu.updating}`;
    if (board.updateUnderReview === true)
      return `${strings.listMenu.publicLabel} · ${strings.boards.updateUnderReviewShort}`;
    if (board.updateRefused !== undefined)
      return `${strings.listMenu.publicLabel} · ${strings.boards.updateRefusedShort}`;
    return strings.listMenu.publicLabel;
  }
  return isSavedCopy(board) ? strings.listMenu.fromCommunity : null;
}

/**
 * How far along it is, as the phone's artboard 9 says it: "25 cards · 12
 * placed", or "1 card · nothing placed yet" (audit E2: no pool, no ranked).
 */
export function metaOf(board: Board): string {
  return metaPartsOf(board).join(" · ");
}

/** The count and how far along, apart: a narrow tile breaks the line between them, not inside them (QA 19.11). */
export function metaPartsOf(board: Board): [string, string] {
  const placed = rankedCount(board);
  const cards = plural(strings.boards.cards, placed + poolCount(board));
  return [
    cards,
    placed === 0 ? strings.boards.nothingRanked : plural(strings.boards.ranked, placed),
  ];
}

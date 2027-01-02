import type { SyncedPlay } from "../../api/boards";
import { coverFocusOf, type Board } from "./model";
import { withoutNotes } from "./notes";

/**
 * What stands for a board's contents when two devices compare notes: the
 * phone's `BoardFingerprint`, byte for byte, so a board the phone wrote and
 * the same board here hash the same. Left out on purpose: anything local to
 * one device (the edit time, the star, where a copy came from) and the
 * published id, which is between one person and the feed.
 *
 * Fields go in with their lengths, so "Sci" + "fi" is not "Scifi" + "";
 * absent is not empty, and its marker cannot be mistaken for a length.
 */
const encode = (fields: readonly (string | null)[]): string =>
  fields.map((field) => (field === null ? "~|" : `${field.length}:${field}|`)).join("");

const whole = (n: number | null): string | null => (n === null ? null : String(Math.trunc(n)));

/** The picture's own id when the card has one, else a web address; a device's file path never travels. */
export const pictureOf = (item: {
  pictureId: string | null;
  imageUrl: string | null;
}): string | null =>
  item.pictureId ??
  (item.imageUrl !== null && item.imageUrl.startsWith("http") ? item.imageUrl : null);

/** The text the digest runs over; apart so a test can read it. */
export function fingerprintText(board: Board): string {
  const byUid = (a: { uid: string }, b: { uid: string }) =>
    a.uid < b.uid ? -1 : a.uid > b.uid ? 1 : 0;
  let text = encode([
    board.uid,
    board.title,
    board.displayMode,
    board.category,
    // An own photo goes by its id, as a card's does (pictureOf): its address is this browser's.
    board.coverPictureId ?? board.coverImageUrl,
    // The phone keeps a collage as lines in one column, and nothing at all for fewer than two.
    board.coverImageUrls.length >= 2 ? board.coverImageUrls.join("\n") : null,
    board.authorName,
    whole(board.deletedAt),
  ]);
  for (const tier of [...board.tiers].sort(byUid)) {
    text += encode([
      tier.uid,
      String(tier.position),
      tier.label,
      tier.caption,
      tier.colorLight,
      tier.colorDark,
      tier.isPool ? "true" : "false",
    ]);
    for (const item of board.items.filter((it) => it.tierUid === tier.uid).sort(byUid)) {
      text += encode([
        item.uid,
        String(item.position),
        item.title,
        pictureOf(item),
        item.source,
        whole(item.deletedAt),
      ]);
      if (item.sourceIndex !== undefined) text += encode(["sourceIndex", whole(item.sourceIndex)]);
    }
  }
  if (board.takenFrom !== null || board.origin || board.rankingChoice) {
    text += encode([
      "origin",
      board.takenFrom,
      whole(board.origin?.version ?? null),
      board.rankingChoice ?? null,
    ]);
  }
  // Said only when true, last, so every board that is not anonymous keeps the
  // fingerprint it had: the app appends the same field the same way.
  if (board.anonymous) text += encode(["anonymous"]);
  // A game in progress last of all, as its canonical JSON (canonicalPlay).
  if (board.play !== null) text += encode([canonicalPlay(board.play)]);
  else if (board.otherPlay !== undefined) text += encode([canonicalOtherPlay(board.otherPlay)]);
  // The cover's focus after everything, and only when it has one, so every
  // board without one keeps its fingerprint; whole numbers, so "1" and "1.0"
  // never part the phone and the site (agreed with Android, 15.11.2026).
  const focus = coverFocusOf(board);
  if (focus !== null) {
    text += encode([
      "coverFocus",
      String(Math.round(focus.x * 10_000)),
      String(Math.round(focus.y * 10_000)),
      String(Math.round(focus.zoom * 100)),
    ]);
  }
  // Each card's focus after that, by uid, the trash's too, only on a card
  // with a picture and a focus: every board without one keeps its fingerprint
  // (CONTRACT, Cover focus; agreed with Android, 15.11.2026).
  for (const item of [...board.items].sort(byUid)) {
    const placed = item.pictureFocus;
    if (placed === undefined || pictureOf(item) === null) continue;
    text += encode([
      "pictureFocus",
      item.uid,
      String(Math.round(placed.x * 10_000)),
      String(Math.round(placed.y * 10_000)),
      String(Math.round(placed.zoom * 100)),
    ]);
  }
  // The person's own words last of all, by card, the trash's too: a board
  // without any keeps its fingerprint. When they were written stays out.
  for (const item of [...board.items].sort(byUid)) {
    if (item.note) text += encode(["note", item.uid, item.note.text]);
  }
  return text;
}

/**
 * A saved game as one line of JSON, the same on the phone: no spaces, the
 * keys in this order, scope only when there is one and keepTier only when
 * true, a skip's winner as null. Smart's tiers stay out, as on the phones
 * already out there, whose list of keys has none: it is fixed when the game
 * starts, with the seed and startedAt that are in. So are into and leaveRest.
 * Quick sort's answers follow the duels, an empty list of them too.
 */
export function canonicalPlay(play: SyncedPlay): string {
  return JSON.stringify({
    kind: play.kind,
    count: play.count,
    seed: play.seed,
    refine: play.refine,
    ids: play.ids,
    history: play.history,
    ...(play.sorted === undefined ? {} : { sorted: play.sorted }),
    round: play.round,
    startedAt: play.startedAt,
    ...(play.scope === undefined || play.scope.length === 0 ? {} : { scope: play.scope }),
    ...(play.keepTier === true ? { keepTier: true } : {}),
  });
}

const PLAY_KEYS = [
  "kind",
  "count",
  "seed",
  "refine",
  "ids",
  "history",
  "sorted",
  "round",
  "startedAt",
];

/**
 * A game this site cannot play, as the phone writes it: the same
 * keys in the same order taken from what came, one absent or null left out,
 * sorted (Quick sort's answers) only as a list, an empty one too, scope only
 * as a list with something in it, keepTier only when true. A value
 * goes as it came, but for a number such as 1.0, which the browser has read
 * as 1 already.
 */
export function canonicalOtherPlay(play: Readonly<Record<string, unknown>>): string {
  const kept: Record<string, unknown> = {};
  for (const key of PLAY_KEYS) {
    if (key === "sorted" && !Array.isArray(play.sorted)) continue;
    if (play[key] !== undefined && play[key] !== null) kept[key] = play[key];
  }
  if (Array.isArray(play.scope) && play.scope.length > 0) kept.scope = play.scope;
  if (play.keepTier === true) kept.keepTier = true;
  return JSON.stringify(kept);
}

const hex = (bytes: ArrayBuffer): string =>
  [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, "0")).join("");

/**
 * The board as a tab of the site from before Quick sort takes its
 * fingerprint, without `sorted`; null when that is the fingerprint it has now.
 */
export function withoutSorted(board: Board): Board | null {
  if (board.play !== null) {
    if (board.play.sorted === undefined) return null;
    const { sorted: _answers, ...play } = board.play;
    return { ...board, play };
  }
  if (!Array.isArray(board.otherPlay?.sorted)) return null;
  const { sorted: _sorted, ...otherPlay } = board.otherPlay;
  return { ...board, otherPlay };
}

export async function fingerprintOf(board: Board): Promise<string> {
  const bytes = new TextEncoder().encode(fingerprintText(board));
  return hex(await crypto.subtle.digest("SHA-256", bytes));
}

/**
 * A board's game and its cards' words set aside: what the rest of it is, to tell
 * a change to those alone. The words are put together card by card (notes.ts).
 */
function withoutGame(board: Board): Board {
  const { otherPlay: _other, ...rest } = withoutNotes(board);
  return { ...rest, play: null };
}

/** Two versions of one board that say the same, their cards' words aside. */
export const sameContent = (here: Board, there: Board): boolean =>
  fingerprintText(withoutNotes(here)) === fingerprintText(withoutNotes(there));

/**
 * Two versions of one board that differ in nothing but the game in progress
 * (Danylo's board, 29.11: a stale tab began a game over the phone's, and the
 * account kept a copy of 219 cards for it). The same rule as the phone's.
 */
export const onlyTheGameDiffers = (here: Board, there: Board): boolean =>
  fingerprintText(withoutGame(here)) === fingerprintText(withoutGame(there));

/** When a game began, read from a game this site cannot play too. */
function startedAtOf(board: Board): number | null {
  if (board.play !== null) return board.play.startedAt;
  const started = board.otherPlay?.startedAt;
  return typeof started === "number" ? started : null;
}

const lengthOf = (value: unknown): number => (Array.isArray(value) ? value.length : 0);

/** Every answer counts, Quick sort's tiers for its cards too (agreed with Android and Backend, 23.12). */
const answeredIn = (board: Board): number => {
  const game = board.play ?? board.otherPlay;
  return lengthOf(game?.history) + lengthOf(game?.sorted);
};

/**
 * Which of two versions' games stays: the one begun later; of one game, the
 * one further on; the account's when nothing tells them apart; a game over
 * none at all. The game's own fields decide, as they travel, so the phone
 * decides the same (agreed with Android, 29.11: its latestGame, PR #456).
 */
export function laterGame(here: Board, there: Board): "here" | "there" {
  const mine = startedAtOf(here);
  const theirs = startedAtOf(there);
  if (theirs === null) return "here";
  if (mine === null) return "there";
  if (mine !== theirs) return theirs > mine ? "there" : "here";
  return answeredIn(here) > answeredIn(there) ? "here" : "there";
}

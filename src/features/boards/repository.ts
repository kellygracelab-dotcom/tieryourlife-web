import { focusOf, type CoverFocus } from "../../lib/coverFocus";
import { ownPictureRef } from "../../lib/privatePictureRef";
import { attributionField, catalogueId, editorCreditOf } from "../../api/pictureAttribution";
import { MAX_PLAY_ANSWERS, placeIntoOf, type CardNote, type SyncedPlay } from "../../api/boards";
import { collageSrcOf, updateRefusalOf } from "../../api/lists";
import { type KeyValueStore, localStorageStore } from "../../lib/storage";
import { cardTitleOf, hasPicture } from "../../lib/cardText";
import { isPlacedKind, keptWhole, placedPartsOf } from "../play/placedSound";
import { quickSortedOf } from "../play/quickSound";
import {
  creditOf,
  BOARD_LIMITS,
  DISPLAY_MODES,
  POOL_COLOURS,
  POOL_LABEL,
  type Board,
  type BoardItem,
  type BoardTier,
  type BoardTopic,
  type CoverCredit,
  type DisplayMode,
} from "./model";
import { noteOf, withoutNotes } from "./notes";

/**
 * Where this device keeps its boards: one key per board, so a board is read
 * and written whole and two boards never share a write. Pages read through
 * the hooks in useBoards.ts; nothing else touches the keys.
 */
export const BOARD_PREFIX = "tyl:board:";

export const boardKey = (uid: string): string => `${BOARD_PREFIX}${uid}`;

/**
 * Boards edited for the house, kept apart from one's own: on this device
 * only, never synced to the account, never in Your lists. A house list
 * belongs to the admin panel, not to whoever edits it (Danylo, 03.11.2026).
 */
export const HOUSE_BOARD_PREFIX = "tyl:houseBoard:";

/**
 * Where the cards' own words are kept (notes.ts): a key of their own beside each
 * board's, `tyl:note:` for `tyl:board:`. A tab of the site from before them
 * writes a board whole with the fields it knows, and the words in it would be
 * gone. A house list has none.
 */
export const notePrefixOf = (boardPrefix: string): string | null =>
  boardPrefix.startsWith("tyl:board") ? `tyl:note${boardPrefix.slice("tyl:board".length)}` : null;

type KeptNotes = Record<string, CardNote | null>;

function notesIn(raw: string | null): KeptNotes {
  if (raw === null) return {};
  try {
    const kept: unknown = JSON.parse(raw);
    if (kept === null || typeof kept !== "object" || Array.isArray(kept)) return {};
    return Object.fromEntries(
      Object.entries(kept).flatMap(([uid, value]) => {
        const note = noteOf(value);
        return note === null && value !== null ? [] : [[uid, note]];
      }),
    );
  } catch {
    return {};
  }
}

const text = (value: unknown): string | null => (typeof value === "string" ? value : null);

/** Staff's refusal of the last Update, as this device kept it; anything else is none. */
const refusalKept = (value: unknown) => {
  const refusal = updateRefusalOf(value);
  return refusal === null ? {} : { updateRefused: refusal };
};

/** A picture's id as the account takes it (CONTRACT, boards): anything else is no id. */
const PICTURE_ID = /^[A-Za-z0-9_-]{1,100}$/;

/**
 * The cover's own photo by id: as kept, or, for a board kept before the id
 * was, the card whose own photo the cover shows.
 */
function coverPictureIdOf(
  value: unknown,
  coverImageUrl: string | null,
  items: readonly BoardItem[],
): string | null {
  if (typeof value === "string" && PICTURE_ID.test(value)) return value;
  if (coverImageUrl === null) return null;
  const card = items.find(
    (item) => item.deletedAt === null && item.pictureId !== null && item.imageUrl === coverImageUrl,
  );
  return card?.pictureId ?? null;
}
const time = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.floor(value) : null;
const hex = (value: unknown, fallback: string): string =>
  typeof value === "string" && /^#[0-9a-fA-F]{6}$/.test(value) ? value : fallback;

function tierOf(raw: unknown, position: number): BoardTier | null {
  if (raw === null || typeof raw !== "object") return null;
  const tier = raw as Record<string, unknown>;
  const uid = text(tier.uid);
  if (uid === null || uid.length === 0) return null;
  const isPool = tier.isPool === true;
  const label = text(tier.label) ?? "";
  return {
    uid,
    position: typeof tier.position === "number" ? tier.position : position,
    // This site once kept its pools nameless, and the account refused them.
    label: isPool && label.trim().length === 0 ? POOL_LABEL : label,
    caption: text(tier.caption),
    colorLight: hex(tier.colorLight, POOL_COLOURS.colorLight),
    colorDark: hex(tier.colorDark, POOL_COLOURS.colorDark),
    isPool,
  };
}

/**
 * The phone's name for the mode, or the default. "RANKED" is what this site
 * wrote for the ranked column before it used the phone's names, which the
 * phone read as rows.
 */
function displayModeOf(raw: unknown): DisplayMode {
  if (raw === "RANKED") return "FLAT_RANKED";
  return DISPLAY_MODES.find((mode) => mode === raw) ?? "WRAP";
}

const KINDS: readonly string[] = ["smart", "swiss", "hill", "bracket", "quick", "place", "edges"];
const isInt = (value: unknown): value is number => Number.isInteger(value);

/**
 * A saved game from the account or this device, or null for anything that
 * is not one: a game that does not hold together is dropped, and the board
 * kept, as the backend does.
 */
export function playOf(raw: unknown): SyncedPlay | null {
  if (raw === null || typeof raw !== "object") return null;
  const play = raw as Record<string, unknown>;
  const { kind, count, seed, refine, ids, history, round, startedAt, tiers, scope, keepTier } =
    play;
  if (typeof kind !== "string" || !KINDS.includes(kind)) return null;
  if (
    !isInt(count) ||
    count < 2 ||
    count > BOARD_LIMITS.items ||
    !isInt(seed) ||
    typeof refine !== "boolean"
  )
    return null;
  if (!isInt(round) || typeof startedAt !== "number") return null;
  // Smart sorts into the tiers fixed at its start: without them it is no game (Proxy #154).
  const smart = kind === "smart";
  if (smart && (!isInt(tiers) || tiers < 1 || tiers > count)) return null;
  if (
    !Array.isArray(ids) ||
    ids.length !== count ||
    new Set(ids).size !== count ||
    !ids.every((id) => typeof id === "string")
  ) {
    return null;
  }
  const inGame = (n: unknown): n is number => isInt(n) && n >= 0 && n < count;
  if (
    !Array.isArray(history) ||
    history.length > MAX_PLAY_ANSWERS ||
    !history.every(
      (answer) =>
        Array.isArray(answer) &&
        answer.length === 3 &&
        inGame(answer[0]) &&
        inGame(answer[1]) &&
        answer[0] !== answer[1] &&
        (answer[2] === null || answer[2] === answer[0] || answer[2] === answer[1]),
    )
  ) {
    return null;
  }
  const rows =
    Array.isArray(scope) && scope.length > 0 && scope.every((uid) => typeof uid === "string")
      ? (scope as string[])
      : null;
  const target = placeIntoOf(play);
  if (target === null) return null;
  const quick = kind === "quick";
  const sorted = quick
    ? quickSortedOf({
        count,
        seed,
        refine,
        history: history as SyncedPlay["history"],
        tiers,
        into: target.into,
        leaveRest: target.leaveRest,
        sorted: play.sorted,
      })
    : [];
  if (sorted === null) return null;
  const placed = isPlacedKind(kind);
  const parts = placed
    ? placedPartsOf({
        ...{ kind, count, refine, tiers, groups: play.groups },
        ...target,
        keepTier: rows?.length === 1 && keepTier === true,
      })
    : { groups: undefined };
  if (parts === null) return null;
  return {
    kind: kind as SyncedPlay["kind"],
    count,
    seed,
    refine,
    ids: ids as string[],
    history: history as SyncedPlay["history"],
    ...(quick ? { sorted } : {}),
    round,
    startedAt,
    ...(smart || quick || placed ? { tiers: tiers as number } : {}),
    ...(parts.groups === undefined ? {} : { groups: parts.groups }),
    ...(rows === null ? {} : { scope: rows }),
    ...(rows !== null && rows.length === 1 && keepTier === true ? { keepTier: true as const } : {}),
    ...target,
  };
}

/**
 * A game this site cannot play, kept whole so the board goes back with it:
 * one of a kind it does not know, a newer app's, or a Quick sort that does
 * not hold together, as the site kept those before it could play it. Null for
 * none, and for any other game of a kind known here.
 */
export function otherPlayOf(raw: unknown): Readonly<Record<string, unknown>> | null {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return null;
  const { kind } = raw as Record<string, unknown>;
  const known = typeof kind !== "string" || (KINDS.includes(kind) && !keptWhole(kind));
  return !known && playOf(raw) === null ? (raw as Readonly<Record<string, unknown>>) : null;
}

/** This device's note of its last write of the board's game, or null for none that holds together. */
function savedHereOf(raw: unknown): { at: number; play: string } | null {
  if (raw === null || typeof raw !== "object") return null;
  const { at, play } = raw as Record<string, unknown>;
  return typeof at === "number" && Number.isFinite(at) && typeof play === "string" && play !== ""
    ? { at, play }
    : null;
}

/** A house board's credit for its cover, as kept: the cover it is for, and the credit or null. */
function coverCreditOf(raw: unknown): CoverCredit | null {
  if (raw === null || typeof raw !== "object") return null;
  const kept = raw as Record<string, unknown>;
  const url = text(kept.url);
  if (url === null || url === "") return null;
  if (kept.credit === null) return { url, credit: null };
  const credit = editorCreditOf(kept.credit);
  return credit === null ? null : { url, credit };
}

function topicOf(raw: unknown): BoardTopic | null {
  if (raw === null || typeof raw !== "object") return null;
  const topic = raw as Record<string, unknown>;
  const id = text(topic.id);
  const name = text(topic.name);
  if (name === null || id === "") return null;
  // No id is a name proposed here and not sent yet: it needs a name to be anything.
  if (id === null) return name.trim() === "" ? null : { id: null, name };
  if (topic.waiting === true) return { id, name, waiting: true };
  return topic.learned === true ? { id, name, learned: true } : { id, name };
}

function localPicture(url: string | null, id: string | null, owner: string | null) {
  if (owner && id && (!url || /^(blob:|content:|file:)/i.test(url)))
    return ownPictureRef(owner, id);
  return url;
}

function itemOf(
  raw: unknown,
  tierUids: Set<string>,
  position: number,
  owner: string | null,
): BoardItem | null {
  if (raw === null || typeof raw !== "object") return null;
  const item = raw as Record<string, unknown>;
  const uid = text(item.uid);
  const tierUid = text(item.tierUid);
  const title = text(item.title);
  if (uid === null || uid.length === 0 || tierUid === null || !tierUids.has(tierUid)) return null;
  if (title === null) return null;
  const source = item.source;
  const imageUrl = localPicture(text(item.imageUrl), text(item.pictureId), owner);
  // An old default name on a card with a picture is none (cardText).
  const named = cardTitleOf(title, hasPicture({ imageUrl, pictureId: text(item.pictureId) }));
  const note = noteOf(item.note);
  const found = catalogueId(item.catalogueId);
  return {
    uid,
    ...(isInt(item.sourceIndex) && item.sourceIndex >= 0 && item.sourceIndex < BOARD_LIMITS.items
      ? { sourceIndex: item.sourceIndex }
      : {}),
    pictureId: text(item.pictureId),
    tierUid,
    position: typeof item.position === "number" ? item.position : position,
    title: named,
    imageUrl,
    credit: creditOf(item.credit),
    // Boards kept before attributions travelled have none, and load as they were.
    ...attributionField(imageUrl, item.attribution),
    ...pictureFocusField(imageUrl, text(item.pictureId), item.pictureFocus),
    ...(note === null ? {} : { note }),
    ...(found === null ? {} : { catalogueId: found }),
    source: source === "TMDB" || source === "GENERATED" ? source : "MANUAL",
    deletedAt: time(item.deletedAt),
  };
}

/**
 * A card's focus, read with care: only on a card with a picture. A photo of
 * the person's own from the account comes by its id alone, its address looked
 * up later: its focus stays, or the next write would send none and take it off
 * the phone too (audit WB09, AVW 3, 03.12).
 */
function pictureFocusField(
  imageUrl: string | null,
  pictureId: string | null,
  raw: unknown,
): { pictureFocus?: CoverFocus } {
  const focus = imageUrl === null && pictureId === null ? null : focusOf(raw);
  return focus === null ? {} : { pictureFocus: focus };
}

/**
 * A board as kept, or by this device's older self or by the account; what
 * does not parse is left out rather than guessed at. A board with no pool is
 * given one, since every move needs somewhere to put a card.
 */
/**
 * What a board knows of its list's versions: as kept here (`publishedTopicId`),
 * or as the account sends it (`topicId`). Only with the list they are for.
 */
function baseOf(
  source: Record<string, unknown>,
): Pick<Board, "publishedRevision" | "publishedTopicId"> {
  if (text(source.publishedId) === null) return {};
  const revision = source.publishedRevision;
  const topic = "publishedTopicId" in source ? source.publishedTopicId : source.topicId;
  return {
    ...(isInt(revision) && revision >= 0 ? { publishedRevision: revision } : {}),
    ...(topic === null ? { publishedTopicId: null } : {}),
    ...(typeof topic === "string" && /^[A-Za-z0-9_-]{1,100}$/.test(topic)
      ? { publishedTopicId: topic }
      : {}),
  };
}

export function parseBoard(raw: unknown, owner: string | null = null): Board | null {
  if (raw === null || typeof raw !== "object") return null;
  const source = raw as Record<string, unknown>;
  const uid = text(source.uid);
  if (uid === null || uid.length === 0 || !Array.isArray(source.tiers)) return null;
  const tiers = source.tiers
    .map((tier, index) => tierOf(tier, index))
    .filter((tier): tier is BoardTier => tier !== null);
  if (tiers.length === 0) return null;
  // The account sends it as play; this device keeps it apart as otherPlay.
  // A tab of the site from before Quick sort's screens keeps that game there too.
  const play = playOf(source.play) ?? playOf(source.otherPlay);
  const otherPlay =
    play === null ? (otherPlayOf(source.play) ?? otherPlayOf(source.otherPlay)) : null;
  const playSavedAt = play === null ? null : savedHereOf(source.playSavedAt);
  if (!tiers.some((tier) => tier.isPool)) {
    tiers.push({
      uid: `${uid}:pool`,
      position: tiers.length,
      label: POOL_LABEL,
      caption: null,
      ...POOL_COLOURS,
      isPool: true,
    });
  }
  const tierUids = new Set(tiers.map((tier) => tier.uid));
  const items = (Array.isArray(source.items) ? source.items : [])
    .map((item, index) => itemOf(item, tierUids, index, owner))
    .filter((item): item is BoardItem => item !== null);
  const rawOrigin = source.origin as Record<string, unknown> | null | undefined;
  const origin =
    rawOrigin &&
    typeof rawOrigin.listId === "string" &&
    /^[A-Za-z0-9_-]{1,64}$/.test(rawOrigin.listId) &&
    isInt(rawOrigin.version) &&
    rawOrigin.version >= 0
      ? { listId: rawOrigin.listId, version: rawOrigin.version }
      : null;
  const choice = source.rankingChoice;
  const category = text(source.category);
  const originalCover = text(source.coverImageUrl);
  const coverPictureId = coverPictureIdOf(source.coverPictureId, originalCover, items);
  const coverImageUrl = localPicture(originalCover, coverPictureId, owner);
  const coverCredit = coverCreditOf(source.coverCredit);
  const coverFocus = focusOf(source.coverFocus);
  const favouriteChangedAt = time(source.favouriteChangedAt);
  const covers = Array.isArray(source.coverImageUrls)
    ? source.coverImageUrls.filter((url): url is string => typeof url === "string")
    : [];
  const storedArt = source.publishedCollage as { key?: unknown; url?: unknown } | null | undefined;
  const publicUrl = collageSrcOf(storedArt?.url);
  return {
    uid,
    title: text(source.title) ?? "",
    displayMode: displayModeOf(source.displayMode),
    // Any section's id stays, one the site does not know yet too: read as
    // none, it would go back to the account as none and unfile the list there.
    category: category === null || category === "" ? null : category,
    coverImageUrl,
    coverImageUrls:
      coverImageUrl && coverImageUrl !== originalCover && covers.length <= 1
        ? [coverImageUrl]
        : covers,
    coverPictureId,
    ...(coverFocus === null ? {} : { coverFocus }),
    authorName: text(source.authorName),
    publishedId: text(source.publishedId),
    ...baseOf(source),
    ...(publicUrl && typeof storedArt?.key === "string"
      ? { publishedCollage: { key: storedArt.key, url: publicUrl } }
      : {}),
    takenFrom: origin?.listId ?? text(source.takenFrom),
    ...(origin === null ? {} : { origin }),
    ...(choice === "offered" || choice === "private" || choice === "ranking"
      ? { rankingChoice: choice }
      : {}),
    rankingOf: text(source.rankingOf),
    deletedAt: time(source.deletedAt),
    tiers,
    items,
    editedAt: time(source.editedAt) ?? 0,
    favouritedAt: time(source.favouritedAt),
    ...(favouriteChangedAt === null ? {} : { favouriteChangedAt }),
    arrivedFrom: text(source.arrivedFrom),
    // A ranking whose time of sending was lost, as a copy moved on another device lost it until
    // 26.12.2026: it offers Update, rather than never again.
    publishedEditedAt:
      time(source.publishedEditedAt) ??
      (text(source.rankingOf) === null ? null : (time(source.editedAt) ?? 0) - 1),
    ...(source.publishedEditedAtGuessed === true ? { publishedEditedAtGuessed: true } : {}),
    topic: topicOf(source.topic),
    ...(source.topicOff === true ? { topicOff: true } : {}),
    ...(source.heldForReview === true ? { heldForReview: true } : {}),
    ...(source.awaitingApproval === true ? { awaitingApproval: true } : {}),
    ...(source.updateUnderReview === true ? { updateUnderReview: true } : {}),
    ...refusalKept(source.updateRefused),
    anonymous: source.anonymous === true,
    play,
    ...(otherPlay === null ? {} : { otherPlay }),
    ...(playSavedAt === null ? {} : { playSavedAt }),
    ...(coverCredit === null ? {} : { coverCredit }),
  };
}

/** The words kept beside a board, on its cards. */
function withKept(board: Board | null, raw: string | null): Board | null {
  if (board === null || raw === null) return board;
  const notes = notesIn(raw);
  return {
    ...board,
    items: board.items.map((item) =>
      item.uid in notes ? { ...item, note: notes[item.uid] ?? null } : item,
    ),
  };
}

export interface BoardsRepository {
  /** Every board kept here, trash included, in no particular order. The same array until something changes. */
  all(): readonly Board[];
  get(uid: string): Board | null;
  /** False when the browser would not keep it: its storage is full or blocked. */
  save(board: Board): boolean;
  saveAll(boards: readonly Board[]): void;
  /** Gone for good; the trash is a time on the board, not this. */
  remove(uid: string): void;
  /**
   * Whether the board as read now is in the browser's storage, not only held
   * for this visit after the browser refused it: a reload would lose it.
   */
  kept(uid: string): boolean;
  /** Read again: its keys were written from outside it. */
  reread(): void;
  subscribe(listener: () => void): () => void;
}

export function boardsRepository(
  store: KeyValueStore,
  prefix: string = BOARD_PREFIX,
  owner: string | null = null,
): BoardsRepository {
  const keyOf = (uid: string): string => `${prefix}${uid}`;
  const listeners = new Set<() => void>();
  let snapshot: readonly Board[] | null = null;
  // Each board as last parsed, by the text it was parsed from: a board that did
  // not change is the same object after another one's save, so the shelf draws
  // again only the tile that changed, and only that one is parsed again.
  let parsed = new Map<string, { raw: string; notes: string | null; board: Board }>();

  const notePrefix = notePrefixOf(prefix);
  const noteKeyOf = (uid: string): string | null =>
    notePrefix === null ? null : `${notePrefix}${uid}`;

  const read = (): readonly Board[] => {
    const every = store.keys?.() ?? [];
    const keys = every.filter((key) => key.startsWith(prefix));
    const noted = new Set(
      notePrefix === null ? [] : every.filter((key) => key.startsWith(notePrefix)),
    );
    const boards: Board[] = [];
    const next = new Map<string, { raw: string; notes: string | null; board: Board }>();
    for (const key of keys) {
      const raw = store.read(key);
      if (raw === null) continue;
      const noteKey = noteKeyOf(key.slice(prefix.length));
      const notes = noteKey !== null && noted.has(noteKey) ? store.read(noteKey) : null;
      const known = parsed.get(key);
      if (known !== undefined && known.raw === raw && known.notes === notes) {
        next.set(key, known);
        boards.push(known.board);
        continue;
      }
      try {
        const board = withKept(parseBoard(JSON.parse(raw), owner), notes);
        if (board !== null) {
          next.set(key, { raw, notes, board });
          boards.push(board);
        }
      } catch {
        // A key that no longer parses is somebody else's; it is left as it is.
      }
    }
    parsed = next;
    return boards;
  };

  /** The board as it goes into its own key, and its cards' words into theirs, first. */
  const write = (board: Board): boolean => {
    const noteKey = noteKeyOf(board.uid);
    const kept = noteKey === null || writeNotes(noteKey, board);
    return store.write(keyOf(board.uid), JSON.stringify(withoutNotes(board))) !== false && kept;
  };

  /**
   * A card that says nothing of its words keeps the ones it had. One whose words
   * were taken off says so for as long as it is on the board: the account has to be told.
   */
  const writeNotes = (noteKey: string, board: Board): boolean => {
    const was = store.read(noteKey);
    const before = notesIn(was);
    const next: KeptNotes = {};
    for (const { uid, note } of board.items) {
      if (note) next[uid] = note;
      else if (uid in before) next[uid] = note === undefined ? (before[uid] ?? null) : null;
    }
    const text = Object.keys(next).length === 0 ? null : JSON.stringify(next);
    if (text === was) return true;
    if (text !== null) return store.write(noteKey, text) !== false;
    store.remove(noteKey);
    return true;
  };

  const changed = () => {
    snapshot = null;
    listeners.forEach((listener) => listener());
  };

  // Another tab of the site may have written a board; the browser says so.
  const onStorage = (event: StorageEvent) => {
    const { key } = event;
    if (key === null || key.startsWith(prefix) || (notePrefix && key.startsWith(notePrefix)))
      changed();
  };

  return {
    all() {
      snapshot ??= read();
      return snapshot;
    },
    get(uid) {
      return this.all().find((board) => board.uid === uid) ?? null;
    },
    save(board) {
      const kept = write(board);
      changed();
      return kept;
    },
    saveAll(boards) {
      for (const board of boards) write(board);
      changed();
    },
    remove(uid) {
      store.remove(keyOf(uid));
      const noteKey = noteKeyOf(uid);
      if (noteKey !== null) store.remove(noteKey);
      changed();
    },
    kept(uid) {
      const noteKey = noteKeyOf(uid);
      const held = (key: string | null) => key !== null && store.heldOnly?.(key) === true;
      return this.get(uid) !== null && !held(keyOf(uid)) && !held(noteKey);
    },
    reread: changed,
    subscribe(listener) {
      listeners.add(listener);
      if (listeners.size === 1) {
        // Nobody listened for the other tabs meanwhile: what was read then may be old now.
        snapshot = null;
        if (typeof window !== "undefined") window.addEventListener("storage", onStorage);
      }
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0) {
          snapshot = null;
          if (typeof window !== "undefined") window.removeEventListener("storage", onStorage);
        }
      };
    },
  };
}

/** The boards this browser edits for the house; nothing syncs them. */
export const houseBoards: BoardsRepository = boardsRepository(
  localStorageStore,
  HOUSE_BOARD_PREFIX,
);

import type { Response } from "express";
import { Timestamp, type Firestore, type QueryDocumentSnapshot } from "firebase-admin/firestore";
import { inDemoEmulator } from "./appCheck";
import { isBanned, type Ban } from "./bans";
import { publicCollageVersion, focusedPreviews } from "./collage";
import { activeFeedTop, readFeedTop, type FeedTopEntry } from "./feedTop";

/*
 * Community's first screen for a browser that has no App Check token yet
 * (Danylo's yes, 27.11.2026): the sections' tiles, people's newest lists and
 * the first page of Popular, read here as the proxy reads them for a guest,
 * so the page can draw them while reCAPTCHA is still at work. Only what any
 * visitor is shown: no follows, nothing of anybody's own. The site asks for
 * the live answers as before, and they take this one's place.
 *
 * Read the way TierYourLifeProxy reads them at c863890 (community.ts
 * readFeed with popularOrderReady and isHomeFeed, freshRowDocs, toSummary
 * with staffPickShown, readSections and readOneSection; feedApproval.ts
 * inFeeds; freshRow.ts; feedMarks.ts popularKey; anonymous.ts fillVisible,
 * shownAuthor; publicMedia.ts publicMediaJson), and the owner's feed top as
 * e786a18 gives it with c863890's offHome rule (feedTop.ts, community.ts
 * feedTopFor). A change to those is a change here: the live answer then
 * replaces this one on screen, and a list in a different place would jump.
 * Popular's order matters past that: the site asks the proxy for the next
 * page after this one's last id, so both must read one order (CONTRACT, The
 * Community tab, Popular).
 */

const PUBLISHED = "publishedLists";
const SECTIONS = "sections";
const BANS = "bans";
const EDITORIAL_UID = "tyl-editorial";

/** The proxy's FEED_PAGE_SIZE and MAX_FILL_ROUNDS. */
export const FEED_PAGE_SIZE = 20;
const MAX_FILL_ROUNDS = 5;

/** freshRow.ts, word for word: New looks 30 days back since 17.12.2026 (14 before). */
export const FRESH_DAYS = 30;
const FRESH_READ = 60;
const FRESH_PAGES = 5;
const FRESH_MAX = 12;
const FRESH_PER_AUTHOR = 3;
const FRESH_MIN_CARDS = 8;
const FRESH_PICTURE_SHARE = 0.8;
const FRESH_MIN_PREVIEWS = 4;

/** How far back the activity that orders sections looks (sections.ts ACTIVITY_WINDOW_MS). */
const ACTIVITY_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;
/** The proxy keeps its section counts this long (SECTION_STATS_TTL_MS). */
const SECTION_COUNTS_MS = 10 * 60 * 1000;
/**
 * editorial.ts PERSONAL_TRANSLATION_LOCALES (search.ts SEARCH_LANGUAGES), since
 * Proxy 97e3279: a person's list may be translated into English too; a house
 * list, written in English, never has an English entry.
 */
const TRANSLATION_LOCALES = ["en", "ru", "uk", "de", "es", "fr", "ja", "pl", "pt-BR", "tr", "ar"];

/**
 * One answer for every visitor for this long, so the CDN's misses, and any
 * number of them, read the lists at most once in that time on an instance.
 * With the edge's fifty seconds on top, a list taken down by moderation
 * reaches nobody new within a minute, as with the pictures (Coordinator,
 * 27.11), whether the CDN's purge goes through or not.
 */
export const HOME_FIRST_MS = 10_000;
/**
 * At the edge: with HOME_FIRST_MS, the takedown's minute. Not kept past it to
 * be given stale while a new one is made: visitors came 19 minutes apart
 * (24.12.2026), so the copy given would be that old, a list taken down since
 * among them. What makes the answer quick is what is kept below (Kept).
 */
export const HOME_FIRST_CACHE = "public, max-age=0, s-maxage=50";

interface StoredList {
  title?: string;
  anonymous?: boolean;
  authorUid?: string;
  authorName?: string;
  /** The proxy's: authorName is its "Anonymous" for a name never given (PX21). */
  authorNameMissing?: boolean;
  authorPhotoUrl?: string | null;
  category?: string;
  itemCount?: number;
  coverImageUrl?: unknown;
  coverFocus?: unknown;
  collageVersion?: unknown;
  collageBytes?: unknown;
  previewImages?: unknown[];
  tierColors?: string[];
  tierCounts?: unknown;
  tiers?: unknown[];
  items?: unknown[];
  topicId?: string | null;
  topicName?: string | null;
  updatedAt?: FirebaseFirestore.Timestamp;
  takeCount?: number;
  rankingCount?: number;
  basedOn?: unknown;
  listSource?: unknown;
  translations?: unknown;
  underReview?: unknown;
  awaitingApproval?: unknown;
  /** Staff's marks (feedMarks.ts, 17.12.2026): «Remove from New», «Keep off the home page», «Staff pick». */
  offNew?: unknown;
  offHome?: unknown;
  staffPick?: unknown;
  /** Popular's order once the daily score has run: sorted descending. */
  popularKey?: unknown;
}

/** feedApproval.ts: not hidden after reports, and not waiting for approval. */
export function inFeeds(list: { underReview?: unknown; awaitingApproval?: unknown }): boolean {
  return list.underReview !== true && list.awaitingApproval !== true;
}

const isWebPicture = (value: unknown): boolean =>
  typeof value === "string" && value.startsWith("https://");

/** community.ts: old lists keep the word "null" as their cover; only a web address goes out. */
const webPicture = (value: unknown): string | null =>
  isWebPicture(value) ? (value as string) : null;

/**
 * freshRow.ts freshEligible: a person's list, named, in the feed, not taken
 * out of New or off the home page by staff, and looking like something.
 */
export function freshEligible(list: StoredList): boolean {
  if (
    list.authorUid === EDITORIAL_UID ||
    list.anonymous === true ||
    list.underReview === true ||
    list.awaitingApproval === true
  )
    return false;
  if (list.offNew === true || list.offHome === true) return false;
  const items = Array.isArray(list.items) ? list.items : [];
  if (items.length < FRESH_MIN_CARDS) return false;
  const pictured = items.filter((item) =>
    isWebPicture((item as { imageUrl?: unknown } | null)?.imageUrl),
  ).length;
  if (pictured < FRESH_PICTURE_SHARE * items.length) return false;
  const previews = (list.previewImages ?? []).filter(isWebPicture).length;
  return isWebPicture(list.coverImageUrl) || previews >= FRESH_MIN_PREVIEWS;
}

/** freshRow.ts freshRow: authors take turns, the most recently publishing first. */
export function freshRow<T extends { authorUid: string }>(newestFirst: readonly T[]): T[] {
  const byAuthor = new Map<string, T[]>();
  for (const list of newestFirst) {
    const own = byAuthor.get(list.authorUid) ?? [];
    if (own.length < FRESH_PER_AUTHOR) own.push(list);
    byAuthor.set(list.authorUid, own);
  }
  const turns: T[] = [];
  for (let turn = 0; turn < FRESH_PER_AUTHOR; turn++) {
    for (const own of byAuthor.values()) if (own[turn] !== undefined) turns.push(own[turn]!);
  }
  return turns.slice(0, FRESH_MAX);
}

/** anonymous.ts fillVisible: pages of the same size until one is full or the rows run out. */
export async function fillVisible<T>(
  fetch: (after: T | null) => Promise<T[]>,
  keep: (row: T) => boolean,
  pageSize: number,
): Promise<{ rows: T[]; next: T | null }> {
  const rows: T[] = [];
  let after: T | null = null;
  for (let round = 0; round < MAX_FILL_ROUNDS; round++) {
    const read = await fetch(after);
    for (const row of read) {
      if (!keep(row)) continue;
      rows.push(row);
      if (rows.length === pageSize) return { rows, next: row };
    }
    if (read.length < pageSize) return { rows, next: null };
    after = read[read.length - 1]!;
  }
  return { rows, next: rows.length > 0 ? rows[rows.length - 1]! : null };
}

/** editorial.ts titleNames: the title in every language it has been translated into. */
export function titleNames(title: unknown, translations: unknown): Record<string, string> {
  const names: Record<string, string> = {};
  if (typeof title !== "string" || !isPlainObject(translations)) return names;
  for (const locale of TRANSLATION_LOCALES) {
    const entries = translations[locale];
    const name =
      isPlainObject(entries) && Object.hasOwn(entries, title) ? entries[title] : undefined;
    if (typeof name === "string" && name.length > 0) names[locale] = name;
  }
  return names;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** publishing.ts tierCountsOf: cards per tier, then the unranked ones. */
function tierCountsOf(tierCount: number, items: readonly { tierIndex?: unknown }[]): number[] {
  const counts = new Array<number>(tierCount + 1).fill(0);
  for (const item of items) {
    const tier = item.tierIndex;
    const placed =
      typeof tier === "number" && Number.isInteger(tier) && tier >= 0 && tier < tierCount;
    counts[placed ? tier : tierCount]! += 1;
  }
  return counts;
}

const COLLAGE_BASE = "https://tieryourlife.com/img/collage/";

/** rankings.ts shownCredit. */
function shownCredit(stored: unknown) {
  if (typeof stored !== "object" || stored === null) return null;
  const credit = stored as Record<string, unknown>;
  if (typeof credit.id !== "string") return null;
  return {
    id: credit.id,
    title: typeof credit.title === "string" ? credit.title : "",
    authorUid: typeof credit.authorUid === "string" ? credit.authorUid : "",
    authorName: typeof credit.authorName === "string" ? credit.authorName : "",
  };
}

/** community.ts staffPickShown: a person's list, not kept off the home page. */
const staffPickShown = (data: StoredList): boolean =>
  data.staffPick === true && data.authorUid !== EDITORIAL_UID && data.offHome !== true;

/** community.ts toSummary for a guest: nothing is theirs, they follow nobody. */
export function guestSummary(id: string, data: StoredList) {
  const anonymous = data.anonymous === true;
  const cover = webPicture(data.coverImageUrl);
  const previews = (data.previewImages ?? []).filter(isWebPicture) as string[];
  const pictures = focusedPreviews(previews, data.items, data.collageBytes);
  const previewFocus = pictures.map((picture) => picture.focus);
  const updatedAt = data.updatedAt?.toMillis() ?? 0;
  return {
    id,
    title: data.title,
    names: titleNames(data.title, data.translations),
    ...(anonymous
      ? { authorUid: "", authorName: "", authorPhotoUrl: null, anonymous: true }
      : {
          authorUid: data.authorUid,
          authorName: data.authorName,
          authorPhotoUrl: data.authorPhotoUrl ?? null,
          anonymous: false,
          // As the proxy's shownAuthor: said only when true, so the site says
          // the reader's own word for no name (audit BU12).
          ...(data.authorNameMissing === true ? { authorNameMissing: true as const } : {}),
        }),
    tierCounts: Array.isArray(data.tierCounts)
      ? data.tierCounts
      : tierCountsOf((data.tiers ?? []).length, (data.items ?? []) as { tierIndex?: unknown }[]),
    category: data.category ?? "other",
    itemCount: data.itemCount,
    coverImageUrl: cover,
    ...(data.coverFocus && cover !== null ? { coverFocus: data.coverFocus } : {}),
    ...(data.listSource ? { listSource: data.listSource } : {}),
    previewImages: previews,
    ...(previewFocus.some((one) => one !== null) ? { previewFocus } : {}),
    ...(cover === null && pictures.length >= 2
      ? {
          collageUrl: `${COLLAGE_BASE}${encodeURIComponent(id)}.webp?v=${publicCollageVersion(pictures, data.collageVersion, updatedAt)}`,
        }
      : {}),
    tierColors: data.tierColors ?? [],
    topicId: data.topicId ?? null,
    topicName: data.topicName ?? null,
    updatedAt,
    takeCount: data.takeCount ?? 0,
    rankingCount: data.rankingCount ?? 0,
    basedOn: shownCredit(data.basedOn),
    // Since 17.12.2026: the chip everybody sees, said only when true.
    ...(staffPickShown(data) ? { staffPick: true as const } : {}),
  };
}

/** One section's or one topic's feed; null is the home page's. */
export type Within = { category: string } | { topicId: string };

/**
 * What an instance keeps of the lists it has read whole. Read anew for every
 * answer, sixty lists and more with all their cards and translations took
 * 2.3 to 2.8 s, and nearly every visitor waited for it (Coordinator,
 * 24.12.2026). Now each answer asks Firestore which lists stand where and when
 * each last changed, a few fields a list, and reads whole only those that
 * changed since. So the answer is as true as before: any change to a list, its
 * takedown and staff's marks included, changes the time its document carries.
 */
interface Kept {
  /** The document's update time this was read at. */
  changed: string;
  /** freshEligible, once it was asked. */
  fresh?: boolean;
  summary?: ReturnType<typeof guestSummary>;
}

const keptLists = new Map<string, Kept>();

/** Any more than an answer names go: the row's 300 newest and Popular's page. */
const KEPT_LISTS_MAX = 600;

/** When the document last changed; null where that is not known, and nothing kept answers for it. */
function changedAt(doc: FirebaseFirestore.DocumentSnapshot): string | null {
  const time = doc.updateTime;
  return time === undefined ? null : `${time.seconds}.${time.nanoseconds}`;
}

/** What is kept of the list as [doc] has it; undefined once it changed. */
function keptOf(doc: FirebaseFirestore.DocumentSnapshot): Kept | undefined {
  const kept = inDemoEmulator() ? undefined : keptLists.get(doc.id);
  return kept !== undefined && kept.changed === changedAt(doc) ? kept : undefined;
}

function keepList(doc: FirebaseFirestore.DocumentSnapshot, what: Omit<Kept, "changed">): void {
  const changed = changedAt(doc);
  if (changed === null) return;
  const before = keptOf(doc);
  // Put last again: the ones read longest ago go first.
  keptLists.delete(doc.id);
  keptLists.set(doc.id, { ...before, ...what, changed });
  for (const id of keptLists.keys()) {
    if (keptLists.size <= KEPT_LISTS_MAX) break;
    keptLists.delete(id);
  }
}

/**
 * The lists' cards by id: kept ones as they are, the rest read whole. One that
 * went or left the feed between the two reads has none.
 */
async function summariesOf(
  db: Firestore,
  docs: readonly FirebaseFirestore.DocumentSnapshot[],
  within: Within | null = null,
): Promise<Map<string, ReturnType<typeof guestSummary>>> {
  const summaries = new Map<string, ReturnType<typeof guestSummary>>();
  const changed: FirebaseFirestore.DocumentReference[] = [];
  for (const doc of docs) {
    const summary = keptOf(doc)?.summary;
    if (summary === undefined) changed.push(db.collection(PUBLISHED).doc(doc.id));
    else summaries.set(doc.id, summary);
  }
  for (const doc of changed.length === 0 ? [] : await db.getAll(...changed)) {
    const data = doc.data() as StoredList | undefined;
    if (data === undefined || !inFeeds(data)) continue;
    // Kept off the home page is still in its section and its topic.
    if (within === null && data.offHome === true) continue;
    const summary = guestSummary(doc.id, data);
    summaries.set(doc.id, summary);
    keepList(doc, { summary });
  }
  return summaries;
}

/** The proxy's publicMedia.ts: pictures go out at the site's own address. */
const BUCKET = "tieryourlife.firebasestorage.app";
const STORAGE = `https://firebasestorage.googleapis.com/v0/b/${BUCKET}/o/`;
const ORIGINAL = "https://tieryourlife.com/img/original/";
const ORIGINALS = [
  ORIGINAL,
  "https://www.tieryourlife.com/img/original/",
  "https://tieryourlife.web.app/img/original/",
  "https://tieryourlife.firebaseapp.com/img/original/",
];
const KINDS = new Set(["published", "avatars", "sections", "topics"]);
const ID = /^[A-Za-z0-9_-]{1,128}$/;
const PICTURE = /^[A-Za-z0-9_-]+$/;
const IMAGE_FIELDS = new Set([
  "imageUrl",
  "coverImageUrl",
  "authorPhotoUrl",
  "photoUrl",
  "pictureUrl",
  "url",
  "previewImages",
  "collage",
]);

function publicPath(parts: string[]): string | null {
  if (parts.length !== 3) return null;
  const [kind, id, picture] = parts as [string, string, string];
  const path = parts.join("/");
  return path.length <= 1024 && KINDS.has(kind) && ID.test(id) && PICTURE.test(picture)
    ? path
    : null;
}

function pathOf(url: string): string | null {
  const site = ORIGINALS.find((prefix) => url.startsWith(prefix));
  if (site !== undefined) return publicPath(url.slice(site.length).split(/[?#]/)[0]!.split("/"));
  if (!url.startsWith(STORAGE)) return null;
  const query = url.indexOf("?", STORAGE.length);
  if (query < 0 || new URLSearchParams(url.slice(query + 1).split("#")[0]).get("alt") !== "media")
    return null;
  return publicPath(url.slice(STORAGE.length, query).split(/%2f/i));
}

export function publicMediaUrl(url: string): string {
  const path = pathOf(url);
  return path === null ? url : ORIGINAL + path;
}

/** Only image fields change on the wire; ids, titles and credits stay as they are. */
export function publicMediaJson(value: unknown, field = ""): unknown {
  if (typeof value === "string") return IMAGE_FIELDS.has(field) ? publicMediaUrl(value) : value;
  if (Array.isArray(value)) return value.map((item) => publicMediaJson(item, field));
  if (value === null || typeof value !== "object") return value;
  const prototype: unknown = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [key, publicMediaJson(item, key)]),
  );
}

/**
 * community.ts feedTopFor: the owner's top lists a feed gives first, in the
 * owner's order: those in force, still in the feed (not under review, not
 * waiting for approval, not gone), never one kept off the home page (in any
 * section, since 17.12.2026), and in a section's feed only that section's.
 * The proxy gives none to an author's, a topic's or a search's feed, nor to
 * the fresh row; this screen asks for none of those.
 */
export async function feedTopFor(
  db: Firestore,
  entries: readonly FeedTopEntry[],
  category: string | null,
  nowMs: number,
): Promise<FirebaseFirestore.DocumentSnapshot[]> {
  const active = activeFeedTop(entries, nowMs);
  if (active.length === 0) return [];
  const docs = await db.getAll(...active.map((entry) => db.collection(PUBLISHED).doc(entry.id)), {
    fieldMask: ["underReview", "awaitingApproval", "offHome", "category"],
  });
  return docs.filter((doc) => {
    if (!doc.exists) return false;
    const data = doc.data() as StoredList;
    return (
      inFeeds(data) && data.offHome !== true && (category === null || data.category === category)
    );
  });
}

/** listStats.ts POPULAR_RUN: the daily score's last run, `{ready: true}` once every list has its key. */
export const POPULAR_RUN = { collection: "config", doc: "popularScore" } as const;
/** community.ts popularOrderReady reads the flag at most this often. */
export const POPULAR_READY_MS = 60_000;

let popularReady: { atMs: number; ready: boolean } | null = null;

/**
 * community.ts popularOrderReady: whether Popular reads the score's order,
 * read at most once a minute, as the proxy does, so the next page it gives
 * after this one's last id goes on in the same order.
 */
export async function popularOrderReady(db: Firestore, nowMs: number): Promise<boolean> {
  if (popularReady !== null && nowMs - popularReady.atMs < POPULAR_READY_MS)
    return popularReady.ready;
  const doc = await db.collection(POPULAR_RUN.collection).doc(POPULAR_RUN.doc).get();
  const ready = doc.get("ready") === true;
  popularReady = { atMs: nowMs, ready };
  return ready;
}

/**
 * community.ts readFeed's order for sort=popular: since 17.12.2026 the daily
 * score's key, once it has run; before that the takes, newest first. With
 * the key Firestore leaves out a list without one, as the proxy's query does.
 */
export function popularOrder(
  db: Firestore,
  byKey: boolean,
  within: Within | null = null,
): FirebaseFirestore.Query {
  const all = db.collection(PUBLISHED);
  const lists =
    within === null
      ? all
      : "category" in within
        ? all.where("category", "==", within.category)
        : all.where("topicId", "==", within.topicId);
  return byKey
    ? lists.orderBy("popularKey", "desc")
    : lists.orderBy("takeCount", "desc").orderBy("updatedAt", "desc");
}

/** Firestore's FAILED_PRECONDITION, which a query answers while its index is still building. */
const INDEX_NOT_READY = 9;

/**
 * Popular's first page, as GET /lists?sort=popular answers a guest on the
 * home page (no section, topic, author or search): the owner's top first,
 * marked `featured`, and none of them again further down; no list kept off
 * the home page. [within] a section or a topic, as that page's feed answers:
 * the section's own top, none for a topic, and lists kept off the home page too.
 */
export async function readPopular(db: Firestore, nowMs: number, within: Within | null = null) {
  const pageOf = (byKey: boolean, last: QueryDocumentSnapshot | null) => {
    const ordered = popularOrder(db, byKey, within).select(
      ...["underReview", "awaitingApproval", "offHome"],
      // What it is ordered by, for the next page to start after.
      ...(byKey ? ["popularKey"] : ["takeCount", "updatedAt"]),
    );
    return (last ? ordered.startAfter(last) : ordered)
      .limit(FEED_PAGE_SIZE)
      .get()
      .then((page) => page.docs);
  };
  // The first page is asked for with the rest, in the order of the last answer.
  const guess = popularReady?.ready ?? true;
  const guessed = pageOf(guess, null);
  guessed.catch(() => undefined);
  const [entries, byKey] = await Promise.all([readFeedTop(db), popularOrderReady(db, nowMs)]);
  const reading =
    within !== null && "topicId" in within
      ? Promise.resolve([])
      : feedTopFor(db, entries, within === null ? null : within.category, nowMs);
  reading.catch(() => undefined);
  const fill = async (keyed: boolean) => {
    const first = keyed === guess ? await guessed : await pageOf(keyed, null);
    const topIds = new Set((await reading).map((doc) => doc.id));
    return fillVisible<QueryDocumentSnapshot>(
      async (last) => (last === null ? first : pageOf(keyed, last)),
      (doc) => {
        const data = doc.data() as StoredList;
        return !topIds.has(doc.id) && inFeeds(data) && !(within === null && data.offHome === true);
      },
      FEED_PAGE_SIZE,
    );
  };
  let page: Awaited<ReturnType<typeof fill>>;
  try {
    page = await fill(byKey);
  } catch (error) {
    if (!byKey || (error as { code?: unknown }).code !== INDEX_NOT_READY) throw error;
    // An index still building: the order before the score, this once, as the proxy reads it then.
    console.warn("Popular read by takes: the score's index is not ready");
    page = await fill(false);
  }
  const top = await reading;
  const summaries = await summariesOf(db, [...top, ...page.rows], within);
  const cards = (docs: readonly FirebaseFirestore.DocumentSnapshot[]) =>
    docs.flatMap((doc) => summaries.get(doc.id) ?? []);
  return {
    lists: [
      ...cards(top).map((card) => ({ ...card, featured: true as const })),
      ...cards(page.rows),
    ],
    nextCursor: page.next?.id ?? null,
  };
}

/** What freshEligible reads of a list, without its translations. */
const ELIGIBLE_FIELDS = [
  "authorUid",
  "anonymous",
  "underReview",
  "awaitingApproval",
  "offNew",
  "offHome",
  "items",
  "coverImageUrl",
  "previewImages",
];

/** The row of people's new lists, as GET /lists?fresh=1 answers a guest. */
async function readFresh(db: Firestore, nowMs: number) {
  const since = Timestamp.fromMillis(nowMs - FRESH_DAYS * 24 * 60 * 60 * 1000);
  const ordered = db
    .collection(PUBLISHED)
    .where("publishedAt", ">=", since)
    .orderBy("publishedAt", "desc");
  const newest = (
    await ordered
      .select("authorUid")
      .limit(FRESH_PAGES * FRESH_READ)
      .get()
  ).docs;
  const fits = new Map<string, boolean>();
  const changed: FirebaseFirestore.DocumentReference[] = [];
  for (const doc of newest) {
    const known = keptOf(doc)?.fresh;
    if (known === undefined) changed.push(db.collection(PUBLISHED).doc(doc.id));
    else fits.set(doc.id, known);
  }
  // A few at a time: the first answer of an instance reads every one of them.
  for (let at = 0; at < changed.length; at += FRESH_READ) {
    const read = await db.getAll(...changed.slice(at, at + FRESH_READ), {
      fieldMask: ELIGIBLE_FIELDS,
    });
    for (const doc of read) {
      const fresh = doc.exists && freshEligible(doc.data() as StoredList);
      fits.set(doc.id, fresh);
      if (doc.exists) keepList(doc, { fresh });
    }
  }
  const eligible = newest.filter((doc) => fits.get(doc.id) === true);
  const authorOf = (doc: QueryDocumentSnapshot) => doc.get("authorUid") as string;
  const authors = [...new Set(eligible.map(authorOf))];
  const bans =
    authors.length === 0
      ? []
      : await db.getAll(...authors.map((uid) => db.collection(BANS).doc(uid)));
  const banned = new Set(
    bans.filter((doc) => doc.exists && isBanned(doc.data() as Ban, nowMs)).map((doc) => doc.id),
  );
  const row = freshRow(
    eligible
      .filter((doc) => !banned.has(authorOf(doc)))
      .map((doc) => ({ authorUid: authorOf(doc), doc })),
  );
  const summaries = await summariesOf(
    db,
    row.map((one) => one.doc),
  );
  return row.flatMap((one) => summaries.get(one.doc.id) ?? []);
}

export interface StoredSection {
  name?: string;
  names?: Record<string, string>;
  icon?: string;
  picture?: { url?: string } | null;
  pictureFocus?: unknown;
  tint?: unknown;
  topicBg?: unknown;
  topicIcon?: unknown;
  status?: string;
  builtIn?: boolean;
  hidden?: boolean;
  rank?: number | null;
  approvedAt?: FirebaseFirestore.Timestamp | null;
}

/**
 * What a section's tile on the first screen needs, as GET /lists/sections
 * gives a guest an approved section that is not hidden: its picture, words
 * and colours, and what orders the tiles. The counts a section's own page
 * shows are not here; that page waits for the live answer.
 */
export function sectionTile(id: string, data: StoredSection, lists30d: number) {
  const pictureUrl = data.picture?.url ?? null;
  return {
    id,
    name: data.name ?? id,
    names: data.names ?? {},
    ...(data.icon !== undefined ? { icon: data.icon } : {}),
    pictureUrl,
    ...(pictureUrl !== null && data.pictureFocus ? { pictureFocus: data.pictureFocus } : {}),
    ...(data.tint !== undefined ? { tint: data.tint } : {}),
    ...(data.topicBg !== undefined ? { topicBg: data.topicBg } : {}),
    ...(data.topicIcon !== undefined ? { topicIcon: data.topicIcon } : {}),
    status: "approved" as const,
    builtIn: data.builtIn === true,
    hidden: false,
    rank: data.rank ?? null,
    approvedAt: data.approvedAt?.toMillis() ?? null,
    lists30d,
    following: false,
  };
}

/** Lists of a section updated in the last thirty days, those hidden after reports left out. */
async function activityOf(db: Firestore, id: string, nowMs: number): Promise<number> {
  const month = Timestamp.fromMillis(nowMs - ACTIVITY_WINDOW_MS);
  const lists = db.collection(PUBLISHED).where("category", "==", id);
  const [active, hidden] = await Promise.all([
    lists.where("updatedAt", ">=", month).count().get(),
    lists.where("underReview", "==", true).where("updatedAt", ">=", month).count().get(),
  ]);
  return Math.max(0, active.data().count - hidden.data().count);
}

/** Each section's count and when it was read; `askedAt` while it is read again. */
const counts = new Map<string, { count: number; at: number; askedAt: number }>();
/** An answer to a count asked for longer ago than this is not coming. */
const COUNT_LOST_MS = 10_000;

/**
 * Counts older than SECTION_COUNTS_MS are asked for again beside the answer
 * and never waited for: two counts a section, all at once, were a good part of
 * every answer after a quiet ten minutes. They only order the tiles by thirty
 * days of lists, and one that comes late is in the next answer.
 */
function refreshCounts(db: Firestore, nowMs: number): void {
  for (const [id, one] of counts) {
    if (nowMs - one.at < SECTION_COUNTS_MS || nowMs - one.askedAt < COUNT_LOST_MS) continue;
    one.askedAt = nowMs;
    activityOf(db, id, nowMs).then(
      (count) => counts.set(id, { count, at: nowMs, askedAt: 0 }),
      () => undefined,
    );
  }
}

async function readSectionTiles(db: Firestore, nowMs: number) {
  // In the emulators the counts are read every time: the smokes compare them with the proxy's.
  if (inDemoEmulator()) counts.clear();
  const reading = db.collection(SECTIONS).where("status", "in", ["approved"]).get();
  refreshCounts(db, nowMs);
  const docs = (await reading).docs
    .map((doc) => ({ id: doc.id, data: doc.data() as StoredSection }))
    .filter((one) => one.data.status === "approved" && one.data.hidden !== true);
  // A section never counted here is waited for.
  await Promise.all(
    docs
      .filter((one) => !counts.has(one.id))
      .map(async (one) => {
        const count = await activityOf(db, one.id, nowMs);
        counts.set(one.id, { count, at: nowMs, askedAt: 0 });
      }),
  );
  return docs.map((one) => sectionTile(one.id, one.data, counts.get(one.id)?.count ?? 0));
}

export interface HomeFirst {
  sections: ReturnType<typeof sectionTile>[];
  fresh: ReturnType<typeof guestSummary>[];
  popular: {
    lists: (ReturnType<typeof guestSummary> & { featured?: true })[];
    nextCursor: string | null;
  };
  at: number;
}

export async function readHomeFirst(db: Firestore, nowMs: number): Promise<HomeFirst> {
  const [fresh, popular, sections] = await Promise.all([
    readFresh(db, nowMs),
    readPopular(db, nowMs),
    readSectionTiles(db, nowMs),
  ]);
  return publicMediaJson({ sections, fresh, popular, at: nowMs }) as HomeFirst;
}

let kept: { at: number; answer: Promise<HomeFirst> } | null = null;

/** One answer per HOME_FIRST_MS for everybody; a failed read is not kept. */
export function homeFirst(
  db: Firestore,
  nowMs: number,
  read: (db: Firestore, nowMs: number) => Promise<HomeFirst> = readHomeFirst,
): Promise<HomeFirst> {
  // The emulators' smokes compare every answer with the proxy's: nothing is kept there.
  if (inDemoEmulator()) return read(db, nowMs);
  if (kept !== null && nowMs - kept.at < HOME_FIRST_MS) return kept.answer;
  const answer = read(db, nowMs);
  const mine = { at: nowMs, answer };
  kept = mine;
  answer.catch(() => {
    if (kept === mine) kept = null;
  });
  return answer;
}

export function forgetHomeFirstForTests(): void {
  kept = null;
  counts.clear();
  keptLists.clear();
  popularReady = null;
}

/** GET /api/home: no token, no account, the same for everybody, kept at the edge fifty seconds. */
export async function sendHomeFirst(
  response: Response,
  db: Firestore,
  nowMs: number,
  read?: (db: Firestore, nowMs: number) => Promise<HomeFirst>,
): Promise<void> {
  const startedAt = performance.now();
  const answer = await homeFirst(db, nowMs, read);
  // How long the reads took, for whoever measures the live site.
  response.setHeader("Server-Timing", `read;dur=${Math.round(performance.now() - startedAt)}`);
  response.setHeader("Cache-Control", HOME_FIRST_CACHE);
  response.status(200).json(answer);
}

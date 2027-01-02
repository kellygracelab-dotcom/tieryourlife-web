import type {
  DocumentReference,
  DocumentSnapshot,
  Firestore,
  Timestamp,
} from "firebase-admin/firestore";
import { inDemoEmulator } from "./appCheck";
import { EDITORIAL_UIDS, isHouseList } from "./editorial";
import { activeFeedTop, readFeedTop } from "./feedTop";
import { guestSummary, publicMediaJson, titleNames, type StoredSection } from "./homeFirst";
import { localesOfList } from "./searchEngines";

/*
 * What search engines may be shown, looked at every half an hour and kept:
 * the sections, the topics and the house's lists. The section pages, the
 * sitemap (searchPages.ts) and a house list's page (listEnd.ts) all take from
 * it, so none of them reads the lists for itself.
 */

/**
 * A topic is shown once it holds so many house lists: with one it only says
 * that list's page again, and the two stand in each other's way in a search.
 */
export const TOPIC_LISTS = 3;

const PUBLISHED = "publishedLists";
const SECTIONS = "sections";
const TOPICS = "topics";

export interface HouseList {
  id: string;
  title: string;
  /** Its title in the languages it is translated into. */
  names: Record<string, string>;
  locales: string[];
  category: string;
  topicId: string | null;
  changedAt: number;
  card: HouseCard;
}

/** A house list's card as the feed gives it, without its translations: [names] above has the title's. */
export type HouseCard = Omit<ReturnType<typeof guestSummary>, "names" | "tierCounts"> & {
  /** One of the owner's top lists when this was read. */
  featured?: true;
};

/** What a card is drawn from, besides what is read of every list (guestSummary). */
const CARD_FIELDS = [
  ...["anonymous", "authorName", "itemCount", "items", "coverImageUrl", "coverFocus"],
  ...["previewImages", "collageVersion", "collageBytes", "tierColors", "tierCounts"],
  ...["takeCount", "rankingCount", "listSource", "offHome"],
] as const;

function cardOf(id: string, data: Parameters<typeof guestSummary>[1]) {
  const { names: _names, tierCounts: _counts, ...card } = guestSummary(id, data);
  return publicMediaJson(card) as HouseCard;
}

export interface StoredTopic {
  name?: string;
  names?: Record<string, string>;
  section?: string | null;
  status?: string;
  listCount?: number;
  followerCount?: number;
  picture?: { url?: string } | null;
  pictureFocus?: unknown;
  pictureAttribution?: unknown;
}

/** What search engines may be shown besides the home page and About. */
export interface Shown {
  sections: { id: string; data: StoredSection }[];
  /** Approved topics, the biggest first, as the proxy lists them; [shown] to search engines or not. */
  topics: { id: string; data: StoredTopic; shown: boolean }[];
  lists: HouseList[];
}

/** Every field of a list this reads: its words and translations, and its card. */
const LIST_FIELDS = [
  ...["authorUid", "underReview", "awaitingApproval", "title", "names", "translations"],
  ...["category", "topicId", "updatedAt"],
  ...CARD_FIELDS,
];

/** So many lists read at once: their translations are long, and only their titles are kept. */
const LISTS_AT_ONCE = 10;

const millis = (time: unknown): number => (time as Timestamp | undefined)?.toMillis?.() ?? 0;

/** When the document last changed; null where that is not known, and nothing kept answers for it. */
const changeOf = ({ updateTime }: DocumentSnapshot): string | null =>
  updateTime === undefined ? null : `${updateTime.seconds}.${updateTime.nanoseconds}`;

/** What is kept of a house list, or null where nobody may be shown it, as of its document's change. */
interface KeptHouse {
  changed: string | null;
  list: HouseList | null;
  /** Staff keep it off the home page: it is not one of the owner's top lists there. */
  offHome: boolean;
}

/**
 * The house's lists as last read. Read whole every half an hour they came to
 * some fifty megabytes at once, and after each time the process kept more of
 * the memory: 162 MiB in the morning were 440 by night (Backend, 02.01.2027).
 * Now Firestore is asked when each list last changed, and the ones that did
 * are read, a few at a time.
 */
let keptHouses: ReadonlyMap<string, KeptHouse> = new Map();

function houseListOf(doc: DocumentSnapshot): HouseList | null {
  const data = doc.data();
  if (data === undefined || !isHouseList(data) || typeof data.title !== "string") return null;
  return {
    id: doc.id,
    title: data.title,
    names: {
      ...titleNames(data.title, data.translations),
      ...(data.names as Record<string, string> | undefined),
    },
    locales: localesOfList(data.title, data.translations, data.names),
    category: typeof data.category === "string" ? data.category : "other",
    topicId: typeof data.topicId === "string" ? data.topicId : null,
    changedAt: millis(data.updatedAt),
    card: cardOf(doc.id, data),
  };
}

async function readHouseLists(db: Firestore, nowMs: number): Promise<HouseList[]> {
  const reading = readFeedTop(db);
  const { docs } = await db
    .collection(PUBLISHED)
    .where("authorUid", "in", [...EDITORIAL_UIDS])
    .select("authorUid")
    .orderBy("__name__")
    .get();
  const houses = new Map<string, KeptHouse>();
  const changed: DocumentReference[] = [];
  for (const doc of docs) {
    const known = inDemoEmulator() ? undefined : keptHouses.get(doc.id);
    if (known !== undefined && known.changed !== null && known.changed === changeOf(doc))
      houses.set(doc.id, known);
    else changed.push(db.collection(PUBLISHED).doc(doc.id));
  }
  for (let at = 0; at < changed.length; at += LISTS_AT_ONCE) {
    const read = await db.getAll(...changed.slice(at, at + LISTS_AT_ONCE), {
      fieldMask: LIST_FIELDS,
    });
    for (const doc of read) {
      const offHome = doc.get("offHome") === true;
      houses.set(doc.id, { changed: changeOf(doc), list: houseListOf(doc), offHome });
    }
  }
  keptHouses = houses;
  const top = new Set(activeFeedTop(await reading, nowMs).map((one) => one.id));
  return docs.flatMap((doc) => {
    const house = houses.get(doc.id);
    if (house === undefined || house.list === null) return [];
    // The owner's choice is not in the list's document: it is put on what is kept.
    if (house.offHome || !top.has(doc.id)) return [house.list];
    return [{ ...house.list, card: { ...house.list.card, featured: true as const } }];
  });
}

export async function readShown(db: Firestore, nowMs = Date.now()): Promise<Shown> {
  const [sections, topics, lists] = await Promise.all([
    db.collection(SECTIONS).where("status", "in", ["approved"]).get(),
    db.collection(TOPICS).where("status", "==", "approved").get(),
    // Last: thrown past by the two above, its refusal would be nobody's to catch.
    readHouseLists(db, nowMs),
  ]);
  const filed = new Set(lists.map((list) => list.category));
  const shownSections = sections.docs
    .map((doc) => ({ id: doc.id, data: doc.data() as StoredSection }))
    .filter((one) => one.data.hidden !== true && filed.has(one.id));
  const open = new Set(shownSections.map((one) => one.id));
  const listsOf = (topic: string) => lists.filter((list) => list.topicId === topic).length;
  return {
    sections: shownSections,
    topics: topics.docs
      .map((doc) => ({
        id: doc.id,
        data: doc.data() as StoredTopic,
        shown: listsOf(doc.id) >= TOPIC_LISTS,
      }))
      .filter((one) => open.has(one.data.section ?? "other"))
      .sort((a, b) => (b.data.listCount ?? 0) - (a.data.listCount ?? 0)),
    // A list of a section nobody sees is still its own page.
    lists,
  };
}

/** What was read is looked at again after this long, beside the answers: some four hundred documents, which change seldom. */
const FRESH_MS = 30 * 60 * 1000;
/** What was read says that a page is NOT to be shown only this long: a topic may have got its lists since. */
export const MISSING_MS = 5 * 60 * 1000;
/** A read asked for longer ago than this may not be coming: another one is started. */
const READ_LOST_MS = 2 * 60 * 1000;

let kept: { at: number; shown: Shown } | null = null;
let reading: { at: number; shown: Promise<Shown> } | null = null;

export const readWithin = (ms: number, nowMs: number): boolean =>
  kept !== null && nowMs - kept.at < ms;

/** Reads what may be shown unless it is known and fresh, or being read already. */
function readBeside(db: Firestore, nowMs: number, freshMs = FRESH_MS): Promise<Shown> | null {
  if (readWithin(freshMs, nowMs)) return null;
  if (reading !== null && nowMs - reading.at <= READ_LOST_MS) return reading.shown;
  const mine = { at: nowMs, shown: readShown(db, nowMs) };
  reading = mine;
  mine.shown.then(
    (shown) => {
      if (kept === null || kept.at < nowMs) kept = { at: nowMs, shown };
      if (reading === mine) reading = null;
    },
    (error: unknown) => {
      console.warn("The pages for search engines not read", error);
      if (reading === mine) reading = null;
    },
  );
  return mine.shown;
}

/** An instance's first request starts the read, so that it is there for the first section asked for. */
export function startShown(db: () => Firestore, nowMs: number): void {
  if (kept !== null || reading !== null || inDemoEmulator()) return;
  void readBeside(db(), nowMs)?.catch(() => undefined);
}

/**
 * What was read, however long ago, and null before the first read has ended:
 * it takes some five seconds, which nobody opening a page waits (Coordinator,
 * 25.12.2026). The emulators' smokes change what is there: read each time.
 */
export async function shownNow(db: Firestore, nowMs: number): Promise<Shown | null> {
  if (inDemoEmulator()) return readShown(db, nowMs);
  readBeside(db, nowMs)?.catch(() => undefined);
  return kept?.shown ?? null;
}

/** The same for who can wait for the first read: a search engine and the sitemap. */
export async function shownPages(db: Firestore, nowMs: number): Promise<Shown> {
  if (inDemoEmulator()) return readShown(db, nowMs);
  const read = readBeside(db, nowMs);
  if (kept === null) return read!;
  read?.catch(() => undefined);
  return kept.shown;
}

/** What was read minutes ago at most: before a search engine is told that a page is not for it. */
export async function shownAnew(db: Firestore, nowMs: number): Promise<Shown> {
  if (inDemoEmulator()) return readShown(db, nowMs);
  return (await readBeside(db, nowMs, MISSING_MS)) ?? kept!.shown;
}

export function forgetShownForTests(): void {
  kept = null;
  reading = null;
  keptHouses = new Map();
}

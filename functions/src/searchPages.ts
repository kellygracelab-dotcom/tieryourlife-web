import type { Firestore, Timestamp } from "firebase-admin/firestore";
import type { Request } from "firebase-functions/https";
import type { Response } from "express";
import { aboutPaint } from "./aboutPaint";
import { inDemoEmulator } from "./appCheck";
import { EDITORIAL_UIDS, isHouseList } from "./editorial";
import { withFirstPaint } from "./firstPaint";
import {
  HOME_FIRST_CACHE,
  publicMediaJson,
  readPopular,
  sectionTile,
  titleNames,
  type StoredSection,
} from "./homeFirst";
import { sectionLabelOf, SITE_NAME, withLanguage, type SectionNames } from "./og";
import { loadShell, pageLanguageOf, send, sendBare, sendUnkept, SITE_HOST } from "./pages";
import { translatorFor } from "./previewWords";
import {
  breadcrumbs,
  everyLocale,
  forSearchEngines,
  isSearchEngine,
  localesOfList,
  sectionWords,
  sitemapXml,
  topicWords,
  type Crumb,
  type SitemapEntry,
} from "./searchEngines";
import { SEARCH_OPEN } from "./searchOpen";
import { searchWordsFor } from "./searchWords";
import { headPaint, withPreload } from "./sectionPaint";

/*
 * The pages besides a list's that search engines may show (audit WB30,
 * Danylo's yes of 25.12.2026): a section's, a topic's and About, drawn by the
 * function so that their words are in the page's language before any script,
 * and the sitemap. Which those are is decided here, from the documents: a
 * section everybody sees that holds a house list, and a topic that holds a few.
 * Any other address goes out as the site's own page, which says noindex.
 */

/**
 * A topic is shown once it holds so many house lists: with one it only says
 * that list's page again, and the two stand in each other's way in a search.
 */
export const TOPIC_LISTS = 3;

const PUBLISHED = "publishedLists";
const SECTIONS = "sections";
const TOPICS = "topics";

interface HouseList {
  id: string;
  title: string;
  /** Its title in the languages it is translated into. */
  names: Record<string, string>;
  locales: string[];
  category: string;
  topicId: string | null;
  changedAt: number;
}

interface StoredTopic {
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

/** So many lists read at once: their translations are long, and only their titles are kept. */
const LISTS_AT_ONCE = 50;

const millis = (time: unknown): number => (time as Timestamp | undefined)?.toMillis?.() ?? 0;

async function readHouseLists(db: Firestore): Promise<HouseList[]> {
  const lists: HouseList[] = [];
  const asked = db
    .collection(PUBLISHED)
    .where("authorUid", "in", [...EDITORIAL_UIDS])
    .select(
      ...["authorUid", "underReview", "awaitingApproval", "title", "names", "translations"],
      ...["category", "topicId", "updatedAt"],
    )
    .orderBy("__name__")
    .limit(LISTS_AT_ONCE);
  for (let page = await asked.get(); ; page = await asked.startAfter(page.docs.at(-1)!).get()) {
    for (const doc of page.docs) {
      const data = doc.data();
      if (!isHouseList(data) || typeof data.title !== "string") continue;
      const locales = localesOfList(data.title, data.translations, data.names);
      lists.push({
        id: doc.id,
        title: data.title,
        names: {
          ...titleNames(data.title, data.translations),
          ...(data.names as Record<string, string> | undefined),
        },
        locales,
        category: typeof data.category === "string" ? data.category : "other",
        topicId: typeof data.topicId === "string" ? data.topicId : null,
        changedAt: millis(data.updatedAt),
      });
    }
    if (page.docs.length < LISTS_AT_ONCE) return lists;
  }
}

export async function readShown(db: Firestore): Promise<Shown> {
  const [sections, topics, lists] = await Promise.all([
    db.collection(SECTIONS).where("status", "in", ["approved"]).get(),
    db.collection(TOPICS).where("status", "==", "approved").get(),
    // Last: thrown past by the two above, its refusal would be nobody's to catch.
    readHouseLists(db),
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

/** What was read is read again after this long, beside the answers: some four hundred documents, which change seldom. */
const FRESH_MS = 30 * 60 * 1000;
/** What was read says that a page is NOT to be shown only this long: a topic may have got its lists since. */
const MISSING_MS = 5 * 60 * 1000;
/** A read asked for longer ago than this may not be coming: another one is started. */
const READ_LOST_MS = 2 * 60 * 1000;

let kept: { at: number; shown: Shown } | null = null;
let reading: { at: number; shown: Promise<Shown> } | null = null;

const readWithin = (ms: number, nowMs: number): boolean => kept !== null && nowMs - kept.at < ms;

/** Reads what may be shown unless it is known and fresh, or being read already. */
function readBeside(db: Firestore, nowMs: number, freshMs = FRESH_MS): Promise<Shown> | null {
  if (readWithin(freshMs, nowMs)) return null;
  if (reading !== null && nowMs - reading.at <= READ_LOST_MS) return reading.shown;
  const mine = { at: nowMs, shown: readShown(db) };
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
async function shownNow(db: Firestore, nowMs: number): Promise<Shown | null> {
  if (inDemoEmulator()) return readShown(db);
  readBeside(db, nowMs)?.catch(() => undefined);
  return kept?.shown ?? null;
}

/** The same for who can wait for the first read: a search engine and the sitemap. */
export async function shownPages(db: Firestore, nowMs: number): Promise<Shown> {
  if (inDemoEmulator()) return readShown(db);
  const read = readBeside(db, nowMs);
  if (kept === null) return read!;
  read?.catch(() => undefined);
  return kept.shown;
}

/** What was read minutes ago at most: before a search engine is told that a page is not for it. */
async function shownAnew(db: Firestore, nowMs: number): Promise<Shown> {
  if (inDemoEmulator()) return readShown(db);
  return (await readBeside(db, nowMs, MISSING_MS)) ?? kept!.shown;
}

export function forgetShownForTests(): void {
  kept = null;
  reading = null;
}

const isShown = (topic: { shown: boolean }): boolean => topic.shown;

/** The section, and the topic in it when one is asked for, or null when search engines may not be shown them. */
function findPage(shown: Shown, sectionId: string, topicId: string | null) {
  const section = shown.sections.find((one) => one.id === sectionId);
  if (section === undefined) return null;
  if (topicId === null) return { section, topic: null };
  const topic = shown.topics.find(
    (one) => one.shown && one.id === topicId && (one.data.section ?? "other") === sectionId,
  );
  return topic === undefined ? null : { section, topic };
}
/** As many as the site asks the proxy for on a section's page (src/pages/SectionPageState.tsx). */
const TOPICS_SHOWN = 50;

const listPath = (id: string): string => `/l/${encodeURIComponent(id)}`;
const sectionPath = (id: string): string => `/s/${encodeURIComponent(id)}`;
const topicPath = (section: string, id: string): string =>
  `${sectionPath(section)}/t/${encodeURIComponent(id)}`;

/** A name in [locale] as a section's or a topic's document has it, else its own, else its id. */
const nameIn = (id: string, names: SectionNames, locale: string): string =>
  sectionLabelOf(id, names, locale) ?? id;

const latest = (lists: readonly HouseList[]): { changedAt?: number } => {
  const at = Math.max(0, ...lists.map((list) => list.changedAt));
  return at === 0 ? {} : { changedAt: at };
};

/** Every page search engines may show; people's lists are in none of what it reads. */
export function sitemapEntries(shown: Shown): SitemapEntry[] {
  const locales = everyLocale();
  return [
    { path: "/", locales, ...latest(shown.lists) },
    { path: "/about", locales },
    ...shown.sections.map((one) => ({
      path: sectionPath(one.id),
      locales,
      ...latest(shown.lists.filter((list) => list.category === one.id)),
    })),
    ...shown.topics.filter(isShown).map((one) => ({
      path: topicPath(one.data.section ?? "other", one.id),
      locales,
      ...latest(shown.lists.filter((list) => list.topicId === one.id)),
    })),
    ...shown.lists.map((list) => ({
      path: listPath(list.id),
      locales: list.locales,
      ...(list.changedAt === 0 ? {} : { changedAt: list.changedAt }),
    })),
  ];
}

/** GET /sitemap.xml, kept at the edge an hour: the lists of a day are few. */
export async function sendSitemap(response: Response, db: Firestore, nowMs: number) {
  const xml = sitemapXml(sitemapEntries(await shownPages(db, nowMs)));
  response.setHeader("Content-Type", "application/xml; charset=utf-8");
  response.setHeader("Cache-Control", "public, max-age=0, s-maxage=3600");
  response.status(200).send(xml);
}

/** As the proxy's toTopic gives it to a guest. */
const topicJson = (id: string, data: StoredTopic) => {
  const pictureUrl = data.picture?.url ?? null;
  return {
    id,
    name: data.name ?? "",
    names: data.names ?? {},
    section: data.section ?? null,
    status: "approved" as const,
    listCount: data.listCount ?? 0,
    followerCount: data.followerCount ?? 0,
    following: false,
    mergedInto: null,
    pictureUrl,
    ...(pictureUrl !== null && data.pictureAttribution
      ? { pictureAttribution: data.pictureAttribution }
      : {}),
    ...(pictureUrl !== null && data.pictureFocus ? { pictureFocus: data.pictureFocus } : {}),
  };
};

/** A page whose lists a takedown may shorten is kept at the edge as the home page's are. */
const EDGE_SECONDS = Number(/s-maxage=(\d+)/.exec(HOME_FIRST_CACHE)?.[1] ?? 50);

/**
 * /s/{id} and /s/{id}/t/{topic}: the site's page with that section's or
 * topic's words, its name drawn, and its first lists and topics as data, which
 * the app draws until the live answers come and keeps when they do not: a
 * search engine's browser is refused by App Check, and the page would say
 * that it could not be read. Until the instance has read what may be shown, a
 * person gets the site's own page at once, as every section went out before.
 */
export async function sectionPage(
  request: Request,
  response: Response,
  sectionId: string,
  topicId: string | null,
  db: () => Firestore,
  nowMs: number,
  open: boolean = SEARCH_OPEN,
): Promise<void> {
  const language = pageLanguageOf(request);
  const { locale } = language;
  const html = withLanguage(await loadShell(SITE_HOST), locale);
  // A search engine waits for the whole page: the plain one says noindex, and
  // it would take the page out of its results.
  const waits = isSearchEngine(request.header("user-agent"));
  let shown: Shown | null;
  let lists: Awaited<ReturnType<typeof readPopular>>;
  let page: ReturnType<typeof findPage>;
  try {
    const popular = () =>
      readPopular(db(), nowMs, topicId === null ? { category: sectionId } : { topicId });
    if (waits) {
      [shown, lists] = await Promise.all([shownPages(db(), nowMs), popular()]);
      page = findPage(shown, sectionId, topicId);
      // An instance nobody asked for hours knows what was there hours ago,
      // while the sitemap another one made names the page already.
      if (page === null) {
        shown = await shownAnew(db(), nowMs);
        page = findPage(shown, sectionId, topicId);
      }
    } else {
      shown = await shownNow(db(), nowMs);
      // Kept nowhere: the next one is the whole page.
      if (shown === null) return sendUnkept(response, html, language);
      page = findPage(shown, sectionId, topicId);
      // Said by an old read: the edge would hand it to a search engine too.
      if (page === null && !readWithin(MISSING_MS, nowMs)) {
        return sendUnkept(response, html, language);
      }
      lists = await popular();
    }
  } catch (error) {
    return sendBare(request, response, html, error, language);
  }
  // Hidden, waiting, moved, without house lists, or none at all: the app says which.
  if (page === null) return send(response, html, language);
  const { section, topic } = page;

  const sectionName = nameIn(section.id, section.data, locale);
  const topics = shown.topics.filter((one) => (one.data.section ?? "other") === section.id);
  const linked = shown.lists.filter((list) =>
    topic === null ? list.category === section.id : list.topicId === topic.id,
  );
  // The page's own order: the first it shows, then the rest of the house's.
  const place = new Map(lists.lists.map((one, at) => [one.id, at]));
  const placeOf = (list: HouseList) => place.get(list.id) ?? Infinity;
  const listLinks = linked
    .sort((a, b) => (placeOf(a) === placeOf(b) ? 0 : placeOf(a) - placeOf(b)))
    .map((list) => ({
      path: listPath(list.id),
      name: translatorFor(null, list.names, locale).title(list.title),
    }));
  const topicName = topic === null ? null : nameIn(topic.id, topic.data, locale);
  const path = topic === null ? sectionPath(section.id) : topicPath(section.id, topic.id);
  const crumbs: Crumb[] = [
    { name: SITE_NAME, path: "/" },
    { name: sectionName, path: sectionPath(section.id) },
    ...(topicName === null ? [] : [{ name: topicName, path }]),
  ];
  const paint = headPaint(
    section.data,
    topicName === null ? null : sectionName,
    topicName ?? sectionName,
    [
      ...(topic === null
        ? topics.filter(isShown).map((one) => ({
            path: topicPath(section.id, one.id),
            name: nameIn(one.id, one.data, locale),
          }))
        : []),
      ...listLinks,
    ],
  );
  const preload = publicMediaJson({
    kind: "section",
    section: sectionTile(section.id, section.data, 0),
    topics: topics.slice(0, TOPICS_SHOWN).map((one) => topicJson(one.id, one.data)),
    topic: topic === null ? null : topic.id,
    lists: lists.lists,
    nextCursor: lists.nextCursor,
  });
  send(
    response,
    forSearchEngines(
      withPreload(withFirstPaint(html, paint), preload),
      {
        path,
        words:
          topic === null || topicName === null
            ? sectionWords(locale, section.id, sectionName)
            : topicWords(locale, topicName, sectionName, topic.data.listCount ?? 0),
        language,
        locales: everyLocale(),
        data: [breadcrumbs(crumbs, locale)],
      },
      open,
    ),
    language,
    EDGE_SECONDS,
  );
}

/** /about: the site's own page, its words in the page itself, in the page's language. */
export async function aboutPage(
  request: Request,
  response: Response,
  open: boolean = SEARCH_OPEN,
): Promise<void> {
  const language = pageLanguageOf(request);
  const html = withLanguage(await loadShell(SITE_HOST), language.locale);
  send(
    response,
    forSearchEngines(
      withFirstPaint(html, aboutPaint(language.locale)),
      {
        path: "/about",
        words: searchWordsFor(language.locale).about,
        language,
        locales: everyLocale(),
        data: [],
      },
      open,
    ),
    language,
  );
}

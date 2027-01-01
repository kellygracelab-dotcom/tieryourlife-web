import type { Firestore } from "firebase-admin/firestore";
import type { Request } from "firebase-functions/https";
import type { Response } from "express";
import { aboutPaint } from "./aboutPaint";
import { withFirstPaint } from "./firstPaint";
import { GAMES } from "./igdbCredit";
import { HOME_FIRST_CACHE, publicMediaJson, readPopular, sectionTile } from "./homeFirst";
import { sectionLabelOf, SITE_NAME, withLanguage, type SectionNames } from "./og";
import { loadShell, pageLanguageOf, send, sendBare, sendUnkept, SITE_HOST } from "./pages";
import { translatorFor } from "./previewWords";
import {
  breadcrumbs,
  everyLocale,
  forSearchEngines,
  isSearchEngine,
  sectionWords,
  sitemapXml,
  topicWords,
  type Crumb,
  type SitemapEntry,
} from "./searchEngines";
import { SEARCH_OPEN } from "./searchOpen";
import { searchWordsFor } from "./searchWords";
import { headPaint, withPreload } from "./sectionPaint";
import {
  MISSING_MS,
  readWithin,
  shownAnew,
  shownNow,
  shownPages,
  type HouseList,
  type Shown,
  type StoredTopic,
} from "./shown";

/*
 * The pages besides a list's that search engines may show (audit WB30,
 * Danylo's yes of 25.12.2026): a section's, a topic's and About, drawn by the
 * function so that their words are in the page's language before any script,
 * and the sitemap. Which those are is decided here, from the documents: a
 * section everybody sees that holds a house list, and a topic that holds a few.
 * Any other address goes out as the site's own page, which says noindex.
 */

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
    section.id === GAMES || lists.lists.some((list) => list.category === GAMES),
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

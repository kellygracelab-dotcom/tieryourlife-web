import type { Firestore, Timestamp } from "firebase-admin/firestore";
import type { Request } from "firebase-functions/https";
import type { Response } from "express";
import { inDemoEmulator } from "./appCheck";
import { EDITORIAL_UIDS, isHouseList } from "./editorial";
import { held, pageFirstPaint, withFirstPaint } from "./firstPaint";
import {
  HOME_FIRST_CACHE,
  publicMediaJson,
  readPopular,
  sectionTile,
  titleNames,
  type StoredSection,
} from "./homeFirst";
import {
  escapeHtml,
  PRELOAD_ID,
  scriptJson,
  sectionLabelOf,
  SITE_NAME,
  withLanguage,
  type SectionNames,
} from "./og";
import { loadShell, pageLanguageOf, send, sendBare, SITE_HOST } from "./pages";
import { translatorFor } from "./previewWords";
import {
  breadcrumbs,
  everyLocale,
  forSearchEngines,
  localesOfList,
  placeWords,
  sitemapXml,
  type Crumb,
  type SitemapEntry,
} from "./searchEngines";
import { SEARCH_OPEN } from "./searchOpen";
import { searchWordsFor, sectionSoughtAs } from "./searchWords";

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
  const [lists, sections, topics] = await Promise.all([
    readHouseLists(db),
    db.collection(SECTIONS).where("status", "in", ["approved"]).get(),
    db.collection(TOPICS).where("status", "==", "approved").get(),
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

/** What was read answers for this long; */
const FRESH_MS = 10 * 60 * 1000;
/** and this long more while it is read again beside the answer, for nobody to wait. */
const STALE_MS = 60 * 60 * 1000;
/** A read asked for longer ago than this is not coming. */
const READ_LOST_MS = 30_000;

let kept: { at: number; shown: Shown } | null = null;
let reading: { at: number; shown: Promise<Shown> } | null = null;

export async function shownPages(db: Firestore, nowMs: number): Promise<Shown> {
  if (inDemoEmulator()) return readShown(db);
  if (kept !== null && nowMs - kept.at < FRESH_MS) return kept.shown;
  if (reading === null || nowMs - reading.at > READ_LOST_MS) {
    const mine = { at: nowMs, shown: readShown(db) };
    reading = mine;
    mine.shown.then(
      (shown) => {
        kept = { at: nowMs, shown };
        if (reading === mine) reading = null;
      },
      () => {
        if (reading === mine) reading = null;
      },
    );
  }
  return kept !== null && nowMs - kept.at < STALE_MS ? kept.shown : reading.shown;
}

export function forgetShownForTests(): void {
  kept = null;
  reading = null;
}

const isShown = (topic: { shown: boolean }): boolean => topic.shown;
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

const COLOUR = /^#[0-9a-f]{6}$/i;
/** The colours of a section without its own (src/features/sections/model.ts, Other's). */
const PLAIN_TINT = { light: "#55566A", dark: "#454656" };

function tintOf(section: StoredSection): { light: string; dark: string } {
  const tint = section.tint as { light?: unknown; dark?: unknown } | undefined;
  const { light, dark } = tint ?? {};
  return typeof light === "string" &&
    typeof dark === "string" &&
    COLOUR.test(light) &&
    COLOUR.test(dark)
    ? { light, dark }
    : PLAIN_TINT;
}

/**
 * The head of a section's or a topic's page as the app draws it, in the
 * section's colours, until the app takes over; and under it, unseen, the
 * links to what the page holds: the app draws them as cards and tiles, and a
 * reader of the page's own words alone finds them here.
 */
function headPaint(
  section: StoredSection,
  over: string | null,
  name: string,
  links: readonly { path: string; name: string }[],
): string {
  const tint = tintOf(section);
  return pageFirstPaint(
    "section",
    `<section class="section-page"><header class="section-head">` +
      `<div class="section-head__art section-head__art--own" style="--tint-light: ${tint.light}; --tint-dark: ${tint.dark}"></div>` +
      `<div class="section-head__text">` +
      (over === null
        ? ""
        : `<span class="section-head__over"><span class="ms"></span>${escapeHtml(over)}</span>`) +
      `<h1 class="section-head__name">` +
      (over === null ? `<span class="ms section-head__icon"></span>` : "") +
      `${escapeHtml(name)}</h1>` +
      held("span", "btn follow follow--profile") +
      `</div></header>` +
      `<ul class="visually-hidden">${links
        .map(
          (link) =>
            `<li><a href="${escapeHtml(link.path)}" dir="auto">${escapeHtml(link.name)}</a></li>`,
        )
        .join("")}</ul></section>`,
  );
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

/** The page's data for the app, as a list's page has its list (og.ts renderPage). */
const withPreload = (html: string, preload: unknown): string =>
  html.replace(
    "</head>",
    () =>
      `    <script id="${PRELOAD_ID}" type="application/json">${scriptJson(preload)}</script>\n  </head>`,
  );

/** A page whose lists a takedown may shorten is kept at the edge as the home page's are. */
const EDGE_SECONDS = Number(/s-maxage=(\d+)/.exec(HOME_FIRST_CACHE)?.[1] ?? 50);

/**
 * /s/{id} and /s/{id}/t/{topic}: the site's page with that section's or
 * topic's words, its name drawn, and its first lists and topics as data, which
 * the app draws until the live answers come and keeps when they do not: a
 * search engine's browser is refused by App Check, and the page would say
 * that it could not be read.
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
  let shown: Shown;
  let lists: Awaited<ReturnType<typeof readPopular>>;
  try {
    [shown, lists] = await Promise.all([
      shownPages(db(), nowMs),
      readPopular(db(), nowMs, topicId === null ? { category: sectionId } : { topicId }),
    ]);
  } catch (error) {
    return sendBare(response, html, error, language);
  }
  const section = shown.sections.find((one) => one.id === sectionId);
  const topic =
    topicId === null
      ? null
      : shown.topics.find(
          (one) => one.shown && one.id === topicId && (one.data.section ?? "other") === sectionId,
        );
  // Hidden, waiting, moved, without house lists, or none at all: the app says which.
  if (section === undefined || topic === undefined) return send(response, html, language);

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
        words: placeWords(
          locale,
          topicName ?? sectionSoughtAs(section.id, locale, sectionName),
          listLinks.map((one) => one.name),
        ),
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

/** /about: the site's own page with its words in the page's language. */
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
      html,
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

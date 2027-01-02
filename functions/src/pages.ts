import { readFile } from "node:fs/promises";
import * as path from "node:path";
import { getFirestore, type Firestore } from "firebase-admin/firestore";
import type { Request } from "firebase-functions/https";
import type { Response } from "express";
import { inDemoEmulator } from "./appCheck";
import { EDITORIAL_UIDS, isEditorialList, isHouseList } from "./editorial";
import {
  breadcrumbs,
  forSearchEngines,
  isSearchEngine,
  itemList,
  listWords,
  localesOfList,
} from "./searchEngines";
import {
  describeList,
  describeRanking,
  escapeHtml,
  renderPage,
  sectionLabelOf,
  SITE_NAME,
  withLanguage,
  type PageMeta,
  type SectionNames,
} from "./og";
import {
  PICTURES_ORIGIN,
  publishedSrcSet,
  srcSetOnPicturesSite,
  storedPublicMedia,
} from "./publicMedia";
import {
  AS_WRITTEN,
  authorsLanguage,
  directionOf,
  pageLanguage,
  PREVIEW_LOCALES,
  translatorFor,
  wordsFor,
  wordsLocale,
  type AskedLanguage,
  type PageLanguage,
} from "./previewWords";
import { igdbCreditPaint, showsIgdb } from "./igdbCredit";
import { listEnd, type ListEnd } from "./listEnd";
import { listEndPaint } from "./listEndPaint";
import { shownNow, shownPages } from "./shown";
import { varyOn } from "./compress";
import { cardsOf, isTurnedOff, shownRanking } from "./ownLink";
import {
  fromStoredRows,
  isCode,
  languageField,
  placedCount,
  shownSnapshot,
  type Snapshot,
  type StoredRanking,
} from "./ranking";
import {
  SHARE_HEIGHT,
  SHARE_LOOK,
  SHARE_WIDTH,
  shareImagePath,
  shareImageUrl,
  shareLookOf,
  type ShareCard,
  type ShareItem,
  type ShareTier,
} from "./share";
import { focusOf } from "./collage";
import { withPreload } from "./sectionPaint";
import { sendShareImage, shareImageFor } from "./shareImage";
import {
  boardOrder,
  listFirstPaint,
  PRELOAD_SIZES,
  PRELOADED_CARDS,
  pageFirstPaint,
  withFirstPaint,
} from "./firstPaint";

export { PRELOAD_SIZES, PRELOADED_CARDS };

const PUBLISHED = "publishedLists";
const RANKINGS = "rankings";
/** The proxy's log of what moderators did; read here, never written. */
const AUDIT_LOG = "auditLog";

/** The site's one address (Danylo, 20.11.2026): every page's links and pictures name it. */
export const SITE_HOST = "tieryourlife.com";

/**
 * Firebase's own hosts for the same site, and the domain's www: a page asked
 * there moves for good to the same address on the site's own (the shell's
 * script does it for the pages hosting serves itself). Pictures and the API
 * answer on every host, as links already sent and older apps still ask there.
 */
export const MOVED_HOSTS = new Set([
  "tieryourlife.web.app",
  "tieryourlife.firebaseapp.com",
  "www.tieryourlife.com",
]);

const forwardedHost = (request: Request): string =>
  request.header("x-forwarded-host")?.split(",")[0]?.trim().toLowerCase() ?? "";

/** A hosting answer slower than this would hold the page toward the function's own timeout. */
export const SHELL_TIMEOUT_MS = 5_000;
const LIST_ID = /^[A-Za-z0-9_-]{8,64}$/;

interface CachedShell {
  host: string;
  html: string;
  etag: string | null;
}

let shell: CachedShell | null = null;

/**
 * Where a page asked on one of Firebase's hosts has moved, path and query
 * kept: "https://tieryourlife.com/l/abc?hl=de". Null on the site's own
 * address, in the emulators and anywhere else.
 */
export function movedPage(request: Request): string | null {
  if (!MOVED_HOSTS.has(forwardedHost(request))) return null;
  const asked = request.originalUrl ?? request.url ?? "/";
  return `https://${SITE_HOST}${asked.startsWith("/") ? asked : "/" + asked}`;
}

/**
 * For good, so a chat or a search engine keeps the new address. Kept by no
 * cache at the edge: the edge must never hand this to the site's own host.
 */
export function sendMoved(response: Response, to: string): void {
  response.setHeader("Location", to);
  response.setHeader("Cache-Control", "no-store");
  response.status(301).send("");
}

/**
 * The site's app.html, the page the build makes for every address but the
 * home page's (config/search-pages.ts), asked after on every page. A deploy renames the
 * script inside it, and a shell kept for a minute named a script that was
 * gone: the page stayed white, and the edge kept it that way for two more
 * minutes. Hosting answers "not modified" to the tag it gave, so asking is
 * a short round trip, not the whole file. When hosting cannot be reached,
 * the shell already kept is better than no page.
 */
export async function loadShell(
  host: string,
  fetchImpl: typeof fetch = fetch,
  env: Record<string, string | undefined> = process.env,
  readLocal: () => Promise<string> = readEmulatorShell,
): Promise<string> {
  // In the emulators the real site's shell would load the real bundle and the
  // real Firebase project into a test's browser: the local build is used, and
  // without one the page is unavailable rather than borrowed from production.
  if (inDemoEmulator(env)) return readLocal();
  const kept = shell !== null && shell.host === host ? shell : null;
  try {
    const response = await fetchImpl(`https://${host}/app.html`, {
      headers: {
        Accept: "text/html",
        ...(kept?.etag ? { "If-None-Match": kept.etag } : {}),
      },
      signal: AbortSignal.timeout(SHELL_TIMEOUT_MS),
    });
    if (response.status === 304 && kept !== null) return kept.html;
    if (!response.ok) throw new Error(`app.html answered ${response.status}`);
    const html = await response.text();
    shell = { host, html, etag: response.headers.get("etag") };
    return html;
  } catch (error) {
    if (kept === null) throw error;
    console.warn("app.html not checked; the kept one goes out", error);
    return kept.html;
  }
}

/**
 * The site as `vite build --mode emulator` leaves it beside these functions
 * (playwright.proxy.config.ts), never `dist`: that one is built for production.
 */
export const EMULATOR_SHELL = path.join(__dirname, "..", "..", "dist-emulator", "app.html");

/** Read on every page, as hosting is asked on every page: a rebuild shows at once. */
const readEmulatorShell = (): Promise<string> => readFile(EMULATOR_SHELL, "utf8");

export function resetShellForTests(): void {
  shell = null;
}

/** As firebase.json says for the app's other pages: no other site may frame it, no plugin or <base>. */
export const PAGE_POLICY = "frame-ancestors 'self'; object-src 'none'; base-uri 'self'";

/**
 * The scripts a page may run, as firebase.json says for every address: the
 * site's own, its one inline script (the theme, by hash: the shell this
 * function sends is index.html, and the preload it adds is JSON, which never
 * runs), Google sign-in and App Check's reCAPTCHA. Reported only, until a
 * live check shows nothing it would block.
 */
export const PAGE_SCRIPT_POLICY =
  "script-src 'self' 'sha256-qY47l79qOWFRjRdzOrmvFnYMVtpJ+Cl4LeDVxzAMv3k=' 'sha256-rSuw0Fpr9WkBmI3iqxdZRaKh7i09S36l6YIOKNYxzZs=' 'sha256-+kCeN/AEG4YvC/FOI4+Jljhnm0kzKulQ4DK+woXX+1c=' " +
  "https://apis.google.com https://www.google.com/recaptcha/ https://www.gstatic.com/recaptcha/; " +
  // Where a browser says what this policy would have blocked (QA S27).
  "report-uri /api/csp-report";

/**
 * As firebase.json says for every address: a window another site opened
 * cannot reach into the page, while the Google sign-in popup the app opens
 * keeps its link back. Never "same-origin": that cuts the popup off too.
 */
export const PAGE_OPENER_POLICY = "same-origin-allow-popups";

/** Every page this function answers with, the bare and the unavailable ones too. */
function guardFrames(response: Response): void {
  response.setHeader("Content-Security-Policy", PAGE_POLICY);
  response.setHeader("Content-Security-Policy-Report-Only", PAGE_SCRIPT_POLICY);
  response.setHeader("X-Frame-Options", "SAMEORIGIN");
  response.setHeader("Cross-Origin-Opener-Policy", PAGE_OPENER_POLICY);
}

/**
 * A page in a language the reader's languages chose says so to the caches
 * between, so each language is kept apart; one whose address named it (`?hl=`)
 * is the same for every reader, and the address alone keeps it apart.
 */
function sayLanguage(response: Response, language: PageLanguage): void {
  if (!language.named) varyOn(response, "Accept-Language");
}

export function send(
  response: Response,
  html: string,
  language?: PageLanguage,
  edgeSeconds = 120,
): void {
  if (language !== undefined) sayLanguage(response, language);
  response.setHeader("Content-Type", "text/html; charset=utf-8");
  // Short at the edge, never in the browser: a Finish must not read yesterday's list.
  response.setHeader("Cache-Control", `public, max-age=0, s-maxage=${edgeSeconds}`);
  guardFrames(response);
  response.status(200).send(html);
}

/** A page nobody keeps, neither the edge nor the browser: the next answer is another. */
export function sendUnkept(
  response: Response,
  html: string,
  language: PageLanguage,
  status = 200,
): void {
  sayLanguage(response, language);
  response.setHeader("Content-Type", "text/html; charset=utf-8");
  response.setHeader("Cache-Control", "no-store");
  guardFrames(response);
  response.status(status).send(html);
}

/** In seconds: when a search engine may ask again for a page that could not be read. */
const ASK_AGAIN = "120";

/**
 * The bare shell when Firestore would not answer: the site still loads and
 * asks the proxy for the list itself. Kept nowhere, so the edge does not
 * hand out an outage's page for two minutes after it. A search engine is told
 * to come again instead: the shell says noindex, and an outage would take the
 * page out of its results.
 */
export function sendBare(
  request: Request,
  response: Response,
  html: string,
  error: unknown,
  language: PageLanguage,
): void {
  console.warn("Firestore not read; the bare shell goes out", error);
  if (isSearchEngine(request.header("user-agent"))) {
    response.setHeader("Retry-After", ASK_AGAIN);
    return sendUnkept(response, html, language, 503);
  }
  sendUnkept(response, html, language);
}

/** Any other address handed to this function as a page: the site's own page, which says it is not found. */
export async function shellPage(request: Request, response: Response): Promise<void> {
  const language = pageLanguageOf(request);
  send(response, withLanguage(await loadShell(SITE_HOST), language.locale), language);
}

/**
 * What a person following a link gets when even the shell could not be had:
 * a page with a way to try again, not the API's JSON, in the language the
 * page would have spoken.
 */
export function unavailablePage(
  response: Response,
  language: PageLanguage = { locale: AS_WRITTEN, named: true },
): void {
  sayLanguage(response, language);
  response.setHeader("Content-Type", "text/html; charset=utf-8");
  response.setHeader("Cache-Control", "no-store");
  response.setHeader("Retry-After", "30");
  guardFrames(response);
  response.status(503).send(unavailableHtml(language.locale));
}

/** The unavailable page in [locale]; English for a language the site does not speak. */
export function unavailableHtml(locale: string): string {
  const shown = PREVIEW_LOCALES.includes(locale) ? locale : AS_WRITTEN;
  const words = wordsFor(shown).unavailable;
  return `<!doctype html>
<html lang="${shown}" dir="${directionOf(shown)}">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="robots" content="noindex" />
    <title>TierYourLife</title>
  </head>
  <body style="max-width: 32rem; margin: 15vh auto; padding: 0 16px; font: 16px/1.5 system-ui, sans-serif">
    <h1 style="font-size: 1.4rem">${escapeHtml(words.heading)}</h1>
    <p>${escapeHtml(words.later)}</p>
    <p><a href="">${escapeHtml(words.retry)}</a> · <a href="/">${escapeHtml(words.home)}</a></p>
  </body>
</html>
`;
}

/** The English one, as it always was. */
export const UNAVAILABLE_HTML = unavailableHtml(AS_WRITTEN);

interface StoredList {
  title?: string;
  /** Set by the backend once it keeps lists without an author itself. */
  anonymous?: boolean;
  authorUid?: string;
  authorName?: string;
  /** The proxy's: authorName is its "Anonymous" for a name never given (PX21). */
  authorNameMissing?: boolean;
  authorPhotoUrl?: string | null;
  category?: string;
  itemCount?: number;
  coverImageUrl?: string | null;
  previewImages?: string[];
  tierColors?: string[];
  updatedAt?: FirebaseFirestore.Timestamp;
  takeCount?: number;
  /** The readers' rankings kept with the list, as the proxy counts them. */
  rankingCount?: number;
  underReview?: boolean;
  awaitingApproval?: boolean;
  tiers?: unknown[];
  items?: unknown[];
  /** A house list's words in other languages, as the proxy keeps them. */
  translations?: Record<string, Record<string, string>>;
  /** A house list's title by language, where it has one. */
  names?: Record<string, string>;
  /** The language the author wrote it in, a base tag ("fa"), where the proxy knows it. */
  language?: unknown;
  basedOn?: unknown;
  /** Where a house list's cards came from, `{label, url}`, as the proxy keeps it. */
  listSource?: unknown;
  /** Staff's «Staff pick» and «Keep off the home page» (the proxy's feedMarks.ts, 17.12.2026). */
  staffPick?: unknown;
  offHome?: unknown;
  /** Which cards show their author's words, and never the words (the proxy's CONTRACT, 02.01.2027). */
  cardNotes?: unknown;
}

/**
 * The cards whose words the author shows, by their place, as the proxy's GET
 * gives them. The words are asked for apart, by the page: this answer is kept
 * by the CDN and read by search engines. What the author chose stays unsaid.
 */
function notesOf(stored: unknown): { notes?: { version: number; cards: number[] } } {
  if (typeof stored !== "object" || stored === null) return {};
  const { version, cards } = stored as Record<string, unknown>;
  if (typeof version !== "number" || !Array.isArray(cards)) return {};
  const places = cards.filter((at): at is number => Number.isInteger(at) && at >= 0);
  return places.length === 0 ? {} : { notes: { version, cards: places } };
}

/** A house list's source as the proxy gives it out: words and an https page, or none. */
function sourceOf(stored: unknown): { listSource?: { label: string; url: string } } {
  if (typeof stored !== "object" || stored === null) return {};
  const { label, url } = stored as Record<string, unknown>;
  if (typeof label !== "string" || typeof url !== "string" || !url.startsWith("https://")) {
    return {};
  }
  return { listSource: { label, url } };
}

/** A copy's credit to the list it came from, as the proxy's shownCredit gives it out. */
function creditOf(stored: unknown) {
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

/**
 * The same shape the proxy answers with. The author's uid is as public there
 * as it is here, and the page needs it: it is the address of the author's
 * page, and how an author is told from a visitor. An empty one broke both on
 * every list opened by its link.
 *
 * A list published without its author's name is drawn for everybody, so it
 * says nobody, as the proxy's answer to anybody but the author does: the page
 * asks the proxy itself when someone signed in may be that author.
 */
export function listPayload(id: string, data: StoredList) {
  const anonymous = data.anonymous === true;
  return {
    id,
    title: data.title ?? "",
    authorUid: !anonymous && typeof data.authorUid === "string" ? data.authorUid : "",
    authorName: anonymous ? "" : (data.authorName ?? ""),
    authorPhotoUrl: anonymous ? null : (data.authorPhotoUrl ?? null),
    // As the proxy's GET: said only when true, so the page says the reader's
    // own word for no name, not "Anonymous" (audit BU12).
    ...(!anonymous && data.authorNameMissing === true ? { authorNameMissing: true as const } : {}),
    anonymous,
    category: data.category ?? "other",
    itemCount: data.itemCount ?? data.items?.length ?? 0,
    coverImageUrl: data.coverImageUrl ?? null,
    previewImages: data.previewImages ?? [],
    tierColors: data.tierColors ?? [],
    updatedAt: data.updatedAt?.toMillis() ?? 0,
    takeCount: data.takeCount ?? 0,
    // The menu's "Rankings · N": without it a list opened by its link said 0.
    rankingCount: data.rankingCount ?? 0,
    tiers: data.tiers ?? [],
    items: data.items ?? [],
    // Without them a reader in another language got a house list as written,
    // and a copy lost its 'Based on' on every visit by its link.
    translations: data.translations ?? {},
    // In it the author's own words are read by those who speak it (lib/translated.ts).
    ...languageField(data.language),
    basedOn: creditOf(data.basedOn),
    // "Source: …" on a house list opened by its link, as the proxy answers it.
    ...sourceOf(data.listSource),
    // The chip under the title, as the proxy's staffPickShown says it: a
    // person's list not kept off the home page, and only when true.
    ...(data.staffPick === true &&
    !EDITORIAL_UIDS.includes(String(data.authorUid)) &&
    data.offHome !== true
      ? { staffPick: true as const }
      : {}),
    ...notesOf(data.cardNotes),
  };
}

/** What a reader's request says of the language its page should speak. */
export type Asked = AskedLanguage;

const askedOf = (request: Request): Asked => {
  const query = request.query as Record<string, unknown> | undefined;
  return {
    hl: query?.hl,
    lang: query?.lang,
    acceptLanguage: request.header("accept-language") ?? undefined,
  };
};

/**
 * The one language a page by a link speaks, picked once for the whole answer
 * (audit WB29): its `<html>`, title, description, OpenGraph tags, first paint
 * and picture, and the unavailable page (previewWords.ts pageLanguage).
 */
export const pageLanguageOf = (request: Request): PageLanguage => pageLanguage(askedOf(request));

/**
 * A page's own address as its preview gives it: with the language when the
 * address named one, so a chat that keeps previews by address keeps one per
 * language.
 */
export const pageUrl = (host: string, path: string, language?: PageLanguage): string =>
  `https://${host}${path}` +
  (language?.named === true ? `?hl=${encodeURIComponent(language.locale)}` : "");

const SECTIONS = "sections";
/** A section's name changes seldom: read again after this long. */
const SECTION_TTL_MS = 10 * 60 * 1000;
const sectionsRead = new Map<string, { at: number; names: SectionNames | null }>();

/**
 * A section's names as its document keeps them, read a while ago at most;
 * null when it could not be read, and then the first nine are known anyway.
 */
async function sectionNames(category: unknown): Promise<SectionNames | null> {
  if (typeof category !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(category)) return null;
  const kept = sectionsRead.get(category);
  if (kept !== undefined && Date.now() - kept.at < SECTION_TTL_MS) return kept.names;
  try {
    const doc = await getFirestore().collection(SECTIONS).doc(category).get();
    const names = doc.exists ? { name: doc.get("name"), names: doc.get("names") } : null;
    sectionsRead.set(category, { at: Date.now(), names });
    return names;
  } catch (error) {
    console.warn(`Section ${category} not read`, error);
    return null;
  }
}

/**
 * The name a page or a card gives a list's author: none for a list published
 * without one, or whose author never gave one (the proxy's "Anonymous", which
 * the page says in its own language as nobody in particular).
 */
const shownAuthor = (list: { authorName: string; authorNameMissing?: true }): string =>
  list.authorNameMissing === true ? "" : list.authorName;

/**
 * The words a chat shows for a list's link, in [locale], the page's language:
 * a house list's title translated where it has one, a person's as written.
 * [section] as its document names it, [wordsIn] as wordsLocale gives it.
 */
export function listMeta(
  host: string,
  id: string,
  data: StoredList,
  locale: string,
  section: SectionNames | null,
  named = false,
  wordsIn = locale,
): PageMeta {
  const list = listPayload(id, data);
  const words = translatorFor(data.translations, data.names, wordsIn);
  const title = words.title(list.title);
  return {
    title,
    description: describeList({
      ...list,
      authorName: shownAuthor(list),
      editorial: isEditorialList(data),
      section: sectionLabelOf(list.category, section, locale),
      locale,
    }),
    image: shareImageUrl(
      host,
      "l",
      id,
      list.updatedAt,
      locale,
      shareLookOf(listCard(data, locale, section)),
    ),
    imageSize: { width: SHARE_WIDTH, height: SHARE_HEIGHT },
    url: pageUrl(host, `/l/${id}`, { locale, named }),
    locale: wordsFor(locale).ogLocale,
    language: locale,
  };
}

/**
 * How long each step of a page took, as a Server-Timing header: a slow first
 * answer can be read from the browser without the server's logs.
 */
export function stepTimes(now: () => number = () => performance.now()) {
  const started = now();
  const steps: string[] = [];
  return {
    step<T>(name: string, work: Promise<T>): Promise<T> {
      const done = () => steps.push(`${name};dur=${Math.round(now() - started)}`);
      work.then(done, done);
      return work;
    },
    tell(response: Response): void {
      steps.push(`total;dur=${Math.round(now() - started)}`);
      response.setHeader("Server-Timing", steps.join(", "));
    },
  };
}

export async function listPage(
  request: Request,
  response: Response,
  id: string,
  db: () => Firestore = getFirestore,
): Promise<void> {
  const host = SITE_HOST;
  // The shell and the list are asked for together, not one after the other:
  // a region's first reader after a quiet while waited 3 s for this page
  // (Coordinator, 29.11). How long each took goes out with the page.
  const timing = stepTimes();
  const shellAsked = timing.step("shell", loadShell(host));
  const listAsked = LIST_ID.test(id)
    ? // Asked inside a promise: Firestore that throws at once is a failed read too.
      timing.step("list", (async () => db().collection(PUBLISHED).doc(id).get())())
    : Promise.resolve(null);
  // Read below; a shell that fails first must not leave it unheard.
  listAsked.catch(() => undefined);
  const html = await shellAsked;
  const language = pageLanguageOf(request);
  let data: StoredList | null;
  try {
    const doc = await listAsked;
    data = doc?.exists ? (doc.data() as StoredList) : null;
  } catch (error) {
    timing.tell(response);
    return sendBare(request, response, withLanguage(html, language.locale), error, language);
  }
  // A hidden or missing list gets the bare shell: the page will say so itself,
  // and a chat gets nothing to unfurl.
  if (data === null || data.underReview === true) {
    timing.tell(response);
    return send(response, withLanguage(html, language.locale), language);
  }

  const house = isHouseList(data);
  const [names, end] = await Promise.all([
    timing.step("section", sectionNames(data.category ?? "other")),
    house ? endOf(db, id, language.locale, isSearchEngine(request.header("user-agent"))) : null,
  ]);
  timing.tell(response);
  const page = listPageHtml(html, id, data, askedOf(request), names, PICTURES_ORIGIN, end);
  // The edge knows no search engine from a person: a page kept there without
  // its links would be given to one that would have waited for them.
  if (house && end === null) return sendUnkept(response, page, language);
  send(response, page, language);
}

/**
 * What stands under a house list's board. A person never waits for it: until
 * the instance has read the lists the page goes without, and the app asks for
 * it. A search engine reads the links here or nowhere, so it waits.
 */
async function endOf(
  db: () => Firestore,
  id: string,
  locale: string,
  waits: boolean,
): Promise<ListEnd | null> {
  try {
    const shown = await (waits ? shownPages(db(), Date.now()) : shownNow(db(), Date.now()));
    return shown === null ? null : listEnd(shown, id, locale);
  } catch (error) {
    console.warn("Similar lists not read", error);
    return null;
  }
}

/**
 * A published list's page: the shell with the words a chat shows for it, the
 * list as JSON for the board, its first cards' pictures asked at once, and
 * its title and first cards drawn in #root until the app takes over (audit
 * WB27): in the list's words, as its preview speaks them, in one language
 * from `<html lang>` to the picture (audit WB29).
 */
export function listPageHtml(
  shell: string,
  id: string,
  data: StoredList,
  asked: Asked,
  section: SectionNames | null,
  origin: string = PICTURES_ORIGIN,
  end: ListEnd | null = null,
): string {
  const list = listPayload(id, data);
  const language = pageLanguage(asked);
  const { locale, named } = language;
  const wordsIn = wordsLocale(language, data.language);
  const meta = listMeta(SITE_HOST, id, data, locale, section, named, wordsIn);
  const words = translatorFor(data.translations, data.names, wordsIn);
  const page = withFirstPaint(
    shell,
    listFirstPaint(
      list,
      { ...words, language: authorsLanguage(wordsIn, data.language) },
      isEditorialList(data),
      origin,
      listEndPaint(end, locale === AS_WRITTEN ? "" : `?hl=${encodeURIComponent(locale)}`),
    ),
  );
  const html = renderPage(
    page,
    meta,
    { kind: "list", list, ...(end === null ? {} : { end }) },
    cardPreloads(list.items, origin, list.tiers.length),
  );
  // The house's lists alone are for search engines; a person's says noindex
  // whatever the switch says, an unnamed one's too (audit WB30).
  if (!isHouseList(data)) return html;
  const path = `/l/${id}`;
  const sectionId = data.category ?? "other";
  const sectionName = sectionLabelOf(sectionId, section, locale);
  const cards = boardOrder(list.items, list.tiers.length)
    .map((at) => (list.items[at] as { title?: unknown } | null)?.title)
    .filter((one): one is string => typeof one === "string" && one.trim() !== "")
    .map(words.word);
  return forSearchEngines(html, {
    path,
    words: listWords(locale, { id, title: meta.title, count: list.itemCount, cards }),
    language: { locale, named },
    locales: localesOfList(data.title, data.translations, data.names),
    data: [
      breadcrumbs(
        [
          { name: SITE_NAME, path: "/" },
          ...(sectionName === null
            ? []
            : [{ name: sectionName, path: `/s/${encodeURIComponent(sectionId)}` }]),
          { name: meta.title, path },
        ],
        locale,
      ),
      itemList(meta.title, cards),
    ],
  });
}

/**
 * The first cards' pictures, asked for as the page arrives instead of after
 * its scripts (Danylo, 28.11: as fast as it can be). A new reader's page opens
 * with the cards in the list's order, its own board still empty; on a live
 * check the first picture waited 0.25 s on a computer and 0.5 s on a phone for
 * the scripts. Only the list's own copies: their srcset is the tile's, word
 * for word, at the pictures' own site as the page asks there (publicMedia.ts).
 * No href, so a browser that reads no imagesrcset asks for nothing. Given the
 * list's tier count, in the order a new reader's board shows them, the
 * author's rows first, which are the ones the page draws first (audit WB27).
 */
export function cardPreloads(
  items: readonly unknown[],
  origin = PICTURES_ORIGIN,
  tierCount?: number,
): string[] {
  const shown =
    tierCount === undefined ? items : boardOrder(items, tierCount).map((at) => items[at]);
  const stored = shown
    .map((item) => {
      const url = (item as { imageUrl?: unknown } | null)?.imageUrl;
      return typeof url === "string" ? storedPublicMedia(url) : null;
    })
    .filter((path): path is string => path !== null && path.startsWith("published/"));
  return [...new Set(stored)]
    .slice(0, PRELOADED_CARDS)
    .map(
      (path) =>
        `<link rel="preload" as="image" imagesrcset="${escapeHtml(srcSetOnPicturesSite(publishedSrcSet(path), origin))}" imagesizes="${PRELOAD_SIZES}" crossorigin="anonymous" />`,
    );
}

const SHARE_SIZE = { width: SHARE_WIDTH, height: SHARE_HEIGHT };

/** Whatever the stored tiers and items look like, the card gets what it can draw. */
function shareTiersOf(raw: unknown[] | undefined, word: (text: string) => string): ShareTier[] {
  return (raw ?? []).map((tier) => {
    const t = (tier ?? {}) as {
      label?: unknown;
      caption?: unknown;
      colorLight?: unknown;
      colorDark?: unknown;
    };
    return {
      label: typeof t.label === "string" ? word(t.label) : "",
      caption: typeof t.caption === "string" ? word(t.caption) : null,
      colorLight: typeof t.colorLight === "string" ? t.colorLight : "#5d5c66",
      ...(typeof t.colorDark === "string" ? { colorDark: t.colorDark } : {}),
    };
  });
}

function shareItemsOf(raw: unknown[] | undefined, word: (text: string) => string): ShareItem[] {
  return (raw ?? []).map((item) => {
    const i = (item ?? {}) as {
      title?: unknown;
      imageUrl?: unknown;
      tierIndex?: unknown;
      pictureFocus?: unknown;
    };
    return {
      title: typeof i.title === "string" ? word(i.title) : "",
      imageUrl:
        typeof i.imageUrl === "string" && i.imageUrl.startsWith("https://") ? i.imageUrl : null,
      // The author's arrangement, as the list page reads it (src/features/tierboard/arrange.ts).
      tierIndex:
        Number.isInteger(i.tierIndex) && (i.tierIndex as number) >= 0
          ? (i.tierIndex as number)
          : null,
      focus: focusOf(i.pictureFocus),
    };
  });
}

/** The version a card is drawn for: the list's last change, or nothing yet. */
const listVersion = (data: StoredList): number => data.updatedAt?.toMillis() ?? 0;

/** A card kept per language as well: a list's in Russian is not its English one. */
const inLanguage = (version: number | string, locale: string): number | string =>
  locale === AS_WRITTEN ? version : `${version}-${locale}`;

/**
 * Every language's copy of one version of a card: keeping one must not throw
 * the others away, or two readers in two languages would draw the card again
 * by turns. [lookIn] is the look of the card in each language (shareLookOf).
 */
export const languageCopies = (
  kind: "l" | "r",
  id: string,
  version: number | string,
  lookIn: (locale: string) => number = () => SHARE_LOOK,
): string[] =>
  PREVIEW_LOCALES.map((locale) =>
    shareImagePath(kind, id, inLanguage(version, locale), lookIn(locale)),
  );

/** A list's card in [locale], its section as its document names it. */
export function listCard(
  data: StoredList,
  locale: string,
  section: SectionNames | null,
): ShareCard {
  const { title, word } = translatorFor(data.translations, data.names, locale);
  return {
    kind: "list",
    title: title(data.title ?? ""),
    editorial: isEditorialList(data),
    // As the page names the author: nobody for a list published without a name.
    authorName: shownAuthor(listPayload("", data)),
    category: data.category ?? "other",
    section: sectionLabelOf(data.category ?? "other", section, locale),
    locale,
    itemCount: data.itemCount ?? data.items?.length ?? 0,
    tiers: shareTiersOf(data.tiers, word),
    items: shareItemsOf(data.items, word),
  };
}

export async function listShareImage(response: Response, id: string, hl?: unknown): Promise<void> {
  const doc = LIST_ID.test(id) ? await getFirestore().collection(PUBLISHED).doc(id).get() : null;
  const data = doc?.exists ? (doc.data() as StoredList) : null;
  if (data === null || data.underReview === true) return sendShareImage(response, null);
  // The picture is asked for in the language its page chose, by its address
  // alone, and in no other: the edge keeps one per address.
  const { locale } = pageLanguage({ hl });
  const section = await sectionNames(data.category ?? "other");
  const card = listCard(data, locale, section);
  sendShareImage(
    response,
    await shareImageFor(
      "l",
      id,
      inLanguage(listVersion(data), locale),
      async () => card,
      undefined,
      languageCopies("l", id, listVersion(data), (other) =>
        shareLookOf(listCard(data, other, section)),
      ),
      shareLookOf(card),
    ),
  );
}

/** What the list says of itself today, for telling an editorial one; nothing when it is gone. */
export const standingOf = (
  list: FirebaseFirestore.DocumentSnapshot,
): { authorUid?: unknown; anonymous?: unknown; language?: unknown } | null =>
  list.exists
    ? {
        authorUid: list.get("authorUid"),
        anonymous: list.get("anonymous"),
        language: list.get("language"),
      }
    : null;

/**
 * The audit lines that keep a deleted list's rankings hidden for good: a
 * moderator took it down (`report.takedown`), or its author withdrew it while
 * reports were hiding it (`list.withdrawn_hidden`), which must not bring its
 * words back just because the list is gone before staff decided.
 */
const HIDDEN_FOR_GOOD: ReadonlySet<string> = new Set(["report.takedown", "list.withdrawn_hidden"]);

/** Whether an audit line's `what` keeps a deleted list's rankings hidden. */
export const hiddenForGood = (what: unknown): boolean =>
  typeof what === "string" && HIDDEN_FOR_GOOD.has(what);

/**
 * Whether moderation still holds the list that is gone. The proxy deletes a
 * list taken down, or withdrawn while hidden, just as it deletes one its author
 * unpublished, so the only trace left is a line in its audit log on
 * `publishedLists/{id}` (see [HIDDEN_FOR_GOOD]). The log is asked by its target
 * alone, the query the proxy itself makes, and the `what` is read here, so no
 * composite or `in` index is needed; a list has a handful of lines at most.
 */
export async function heldByModeration(db: Firestore, listId: string): Promise<boolean> {
  const lines = await db
    .collection(AUDIT_LOG)
    .where("target", "==", `${PUBLISHED}/${listId}`)
    .select("what")
    .get();
  return lines.docs.some((line) => hiddenForGood(line.get("what")));
}

/**
 * Whether a ranking of this list must not be shown. A ranking outlives a list
 * its author unpublished, but not one moderation took away: its title, tiers
 * and card names would go on being served under the ranking's address while
 * the list's own page keeps them hidden. A list under review comes back to
 * its rankings when a moderator leaves it up; one taken down, or withdrawn by
 * its author while under review, never does.
 */
export async function withdrawnByModeration(
  db: Firestore,
  listId: string,
  list: FirebaseFirestore.DocumentSnapshot,
): Promise<boolean> {
  if (list.exists) return list.get("underReview") === true;
  return heldByModeration(db, listId);
}

/**
 * A ranking's card changes when its owner edits it, and when its list does:
 * a list made anonymous takes its author's name off every ranking of it, so
 * the card kept with the name must not be the one a chat is sent again.
 */
export const rankingVersion = (stored: StoredRanking, listChangedAt: number): number =>
  Math.max(stored.updatedAt?.toMillis() ?? stored.createdAt?.toMillis() ?? 0, listChangedAt);

/**
 * The version a ranking's card is kept and fetched under. A list that is gone
 * takes its author's name off every ranking of it without a newer date to
 * show for that, so the card says so in its version; otherwise the copy kept
 * with the name would be the one sent again. [listChangedAt] is null then.
 */
export const rankingCardVersion = (stored: StoredRanking, listChangedAt: number | null): string =>
  (listChangedAt === null
    ? `${rankingVersion(stored, 0)}-gone`
    : `${rankingVersion(stored, listChangedAt)}`) +
  // One's own cards change, and go, without the ranking changing.
  (stored.cardsVersion === undefined ? "" : `-own-${stored.cardsVersion}`);

/** When a list last changed, or null when it is gone. */
const changedAt = (list: FirebaseFirestore.DocumentSnapshot): number | null =>
  list.exists ? ((list.get("updatedAt") as StoredList["updatedAt"])?.toMillis() ?? 0) : null;

/** A ranking's card in [locale]; [shown] is the snapshot as it is shown today. */
export function rankingCard(stored: StoredRanking, shown: Snapshot, locale: string): ShareCard {
  const { title, word } = translatorFor(
    stored.snapshot.translations,
    stored.snapshot.names,
    locale,
  );
  return {
    kind: "ranking",
    title: title(stored.snapshot.title),
    editorial: shown.editorial === true,
    authorName: shown.authorName,
    category: stored.snapshot.category,
    locale,
    tiers: shareTiersOf(stored.snapshot.tiers, word),
    items: shareItemsOf(stored.snapshot.items, word),
    rows: fromStoredRows(stored.rows),
  };
}

export async function rankingShareImage(
  response: Response,
  code: string,
  hl?: unknown,
  database: () => Firestore = getFirestore,
): Promise<void> {
  const db = database();
  const doc = isCode(code) ? await db.collection(RANKINGS).doc(code).get() : null;
  if (doc === null || !doc.exists || isTurnedOff(doc.data())) return sendShareImage(response, null);
  const kept = doc.data() as StoredRanking;
  const [list, cards] = await Promise.all([
    db.collection(PUBLISHED).doc(kept.listId).get(),
    cardsOf(db, kept),
  ]);
  const stored = shownRanking(kept, cards);
  // The card would draw the hidden list's cards for any chat that asks.
  if (await withdrawnByModeration(db, stored.listId, list)) return sendShareImage(response, null);
  const snapshot =
    stored.snapshot.editorial === true
      ? stored.snapshot
      : shownSnapshot(stored.snapshot, standingOf(list));
  const { locale } = pageLanguage({ hl });
  const version = rankingCardVersion(stored, changedAt(list));
  const card = rankingCard(stored, snapshot, locale);
  sendShareImage(
    response,
    await shareImageFor(
      "r",
      code,
      inLanguage(version, locale),
      async () => card,
      undefined,
      languageCopies("r", code, version, (other) =>
        shareLookOf(rankingCard(stored, snapshot, other)),
      ),
      shareLookOf(card),
    ),
  );
}

/** The words a chat shows for a ranking's link, in [locale]. */
export function rankingMeta(
  host: string,
  code: string,
  stored: StoredRanking,
  shown: Snapshot,
  listChangedAt: number | null,
  locale: string,
  section: SectionNames | null,
  named = false,
  wordsIn = locale,
): PageMeta {
  const words = translatorFor(stored.snapshot.translations, stored.snapshot.names, wordsIn);
  return {
    title: words.title(stored.snapshot.title),
    description: describeRanking({
      placed: placedCount(fromStoredRows(stored.rows)),
      itemCount: stored.snapshot.items.length,
      authorName: shown.authorName,
      category: stored.snapshot.category,
      editorial: shown.editorial === true,
      section: sectionLabelOf(stored.snapshot.category, section, locale),
      locale,
    }),
    image: shareImageUrl(
      host,
      "r",
      code,
      rankingCardVersion(stored, listChangedAt),
      locale,
      shareLookOf(rankingCard(stored, shown, locale)),
    ),
    imageSize: SHARE_SIZE,
    url: pageUrl(host, `/r/${code}`, { locale, named }),
    locale: wordsFor(locale).ogLocale,
    language: locale,
  };
}

export async function rankingPage(
  request: Request,
  response: Response,
  code: string,
  database: () => Firestore = getFirestore,
): Promise<void> {
  const host = SITE_HOST;
  const language = pageLanguageOf(request);
  const html = withLanguage(await loadShell(host), language.locale);
  let found: { stored: StoredRanking; list: FirebaseFirestore.DocumentSnapshot } | null;
  let off: { listId: string | null } | null = null;
  try {
    const db = database();
    const doc = isCode(code) ? await db.collection(RANKINGS).doc(code).get() : null;
    if (doc?.exists && isTurnedOff(doc.data())) {
      const listId = doc.get("listId") as string;
      const list = await db.collection(PUBLISHED).doc(listId).get();
      off = { listId: list.exists && list.get("underReview") !== true ? listId : null };
    }
    const kept = doc?.exists && !isTurnedOff(doc.data()) ? (doc.data() as StoredRanking) : null;
    const [list, cards] =
      kept === null
        ? [null, null]
        : await Promise.all([db.collection(PUBLISHED).doc(kept.listId).get(), cardsOf(db, kept)]);
    const stored = kept === null ? null : shownRanking(kept, cards);
    // A ranking of a list moderation took away has a page without its words,
    // as the list's own page does: the site says it is not there.
    found =
      stored === null || list === null || (await withdrawnByModeration(db, stored.listId, list))
        ? null
        : { stored, list };
  } catch (error) {
    return sendBare(request, response, html, error, language);
  }
  // Said in the page itself: asking the API takes a check that a browser with
  // an ad blocker fails, and its reader was told of the check, not of the link
  // (Coordinator, 26.12.2026).
  if (found === null) {
    const nothing =
      off === null ? { kind: "noRanking", code } : { kind: "noRanking", code, off: true, ...off };
    return send(response, withPreload(html, nothing), language);
  }

  const { stored, list } = found;
  const snapshot = shownSnapshot(stored.snapshot, standingOf(list));
  const igdb = showsIgdb(snapshot.items, list.get("items"));
  const ranking = {
    code,
    listId: stored.listId,
    listAvailable: list.exists && list.get("underReview") !== true,
    snapshot,
    rows: fromStoredRows(stored.rows),
    ...(stored.poolOrder === undefined ? {} : { poolOrder: stored.poolOrder }),
    ...(stored.ownCards ? { ownCards: stored.ownCards } : {}),
    ...(igdb ? { igdb } : {}),
    createdAt: stored.createdAt?.toMillis() ?? 0,
  };
  const { locale, named } = language;
  const section = await sectionNames(stored.snapshot.category);
  const wordsIn = wordsLocale(language, snapshot.language);
  const meta = rankingMeta(
    host,
    code,
    stored,
    snapshot,
    changedAt(list),
    locale,
    section,
    named,
    wordsIn,
  );
  // The board is the app's to draw; IGDB's line is in the page itself as well.
  const page = igdb
    ? withFirstPaint(
        html,
        pageFirstPaint(
          "ranking",
          `<article class="list-page board-frame">${igdbCreditPaint(igdb)}</article>`,
        ),
      )
    : html;
  send(response, renderPage(page, meta, { kind: "ranking", ranking }), language);
}

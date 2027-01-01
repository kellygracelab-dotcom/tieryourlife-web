import { randomBytes, randomInt } from "node:crypto";
import { FieldValue, getFirestore, Timestamp, type Firestore } from "firebase-admin/firestore";
import type { Request } from "firebase-functions/https";
import { onRequest } from "firebase-functions/v2/https";
import { publishedKept, purgeNow, type PurgeAnswer } from "./cdnPurge";
import type { Response } from "express";
import { requireAppCheck } from "./appCheck";
import { payloadOf, reportLimiter, violationsOf, type Violation } from "./cspReport";
import { bannedAnswer, isBanned, readBan, type Ban } from "./bans";
import { compressReplies } from "./compress";
import { optionalAccount, requireAccount, requireUser, type Identity } from "./auth";
import { getStorage } from "firebase-admin/storage";
import {
  listPage,
  listShareImage,
  movedPage,
  pageLanguageOf,
  rankingPage,
  sendMoved,
  rankingShareImage,
  shellPage,
  standingOf,
  unavailablePage,
  withdrawnByModeration,
} from "./pages";
import {
  cardsNow,
  cardsOf,
  decideArrangement,
  decideKnown,
  decideOwnTiers,
  isTurnedOff,
  OWN_CARDS_GONE,
  ownCardsGone,
  SHARED_CARDS,
  sharedCardsIdOf,
  shownNumbers,
  shownRanking,
  withOwnTiers,
  type OwnCards,
  type SharedRef,
} from "./ownLink";
import { sendPicture, storagePictures, storedCopies, type PictureDeps } from "./pictures";
import { collageScaleOf, collageSizeOf, sendCollage, type CollageDeps } from "./collage";
import { sendHomeFirst, type HomeFirst } from "./homeFirst";
import { showsIgdb } from "./igdbCredit";
import { noteMemory } from "./memory";
import { sendListEnd } from "./listEnd";
import { PREVIEW_LOCALES } from "./previewWords";
import { aboutPage, sectionPage, sendSitemap } from "./searchPages";
import { startShown } from "./shown";
import { discardOlderCopies, fetchPictureBytes } from "./shareImage";
import {
  APP_CHECK_TOKEN_KEPT_MS,
  appCheckKeyOf,
  ceilingFor,
  claimHashOf,
  dayKey,
  decideClaim,
  decideClaimToken,
  decideEdit,
  decideEditor,
  decideRemover,
  decideTierLabels,
  decideVersion,
  fromStoredRows,
  GUEST_RANKINGS_PER_APP_CHECK_TOKEN,
  isCode,
  isKeptBy,
  listAuthorOf,
  makeCode,
  MAX_BODY_BYTES,
  rankingFits,
  refuse,
  MY_RANKINGS_CAP,
  newestFirst,
  shownSnapshot,
  snapshotOf,
  summaryOf,
  tooSoon,
  toStoredRows,
  withTierLabels,
  type Refusal,
  type Snapshot,
  type StoredRow,
} from "./ranking";

const RANKINGS = "rankings";
const QUOTA = "rankQuota";
const USAGE = "rankUsage";
/** Guest rankings per App Check token, under the token's hash. */
const TOKEN_USE = "rankTokens";
const PUBLISHED = "publishedLists";

const CODE_ATTEMPTS = 3;

interface RankingDocument {
  listId: string;
  snapshot: Snapshot;
  rows: StoredRow[];
  poolOrder?: number[];
  /** Numbers of the snapshot's cards the person took away, and the cards of their own (ownLink.ts). */
  removed?: number[];
  sharedCards?: SharedRef;
  /** How many of their own a reader is shown; counted at the reading, never stored. */
  ownCards?: number;
  ownerUid: string | null;
  ownerAnonymous: boolean;
  claimHash: string;
  /** The author the snapshot names, until their account is erased; absent when it names nobody. */
  listAuthorUid?: string;
  createdAt?: FirebaseFirestore.Timestamp;
  claimedAt?: FirebaseFirestore.Timestamp;
  updatedAt?: FirebaseFirestore.Timestamp;
}

const RANK_TOO_LARGE = {
  ok: false,
  status: 413,
  code: "TOO_LARGE",
  error: "Ranking exceeds the document size limit",
} as const;

const notFound = (response: Response, error: string): void =>
  void response.status(404).json({ error, code: "NOT_FOUND" });

const methodNotAllowed = (response: Response): void =>
  void response
    .status(405)
    .json({ error: "Use GET, POST, PATCH, PUT or DELETE", code: "METHOD_NOT_ALLOWED" });

/** What a request needs from outside: the database and the two token checks. Tests hand in fakes. */
export interface WebDeps {
  db: () => Firestore;
  appCheck: (request: Request, response: Response) => Promise<boolean>;
  /** Where a browser's report of a script the page's policy would block goes (QA S27). */
  reportViolation?: (violation: Violation) => void;
  now?: () => number;
  user: (request: Request, response: Response) => Promise<Identity | null>;
  account: (request: Request, response: Response) => Promise<Identity | null>;
  viewer: (request: Request) => Promise<Identity | null>;
  /** An integer in [0, max): where a new ranking's code comes from. */
  random: (max: number) => number;
  /** Takes a ranking's share pictures off the shelf once the ranking is gone. */
  forgetPictures: (code: string) => Promise<unknown>;
  /** Section and topic pictures from the bucket, shrunk; the bucket's own when left out. */
  pictures?: PictureDeps;
  /** Community's first screen; read from Firestore when left out. */
  homeFirst?: (db: Firestore, nowMs: number) => Promise<HomeFirst>;
  /** A published list's collage pictures: fetched safely, or read from the bucket's published/. */
  collage?: CollageDeps;
  /** Carries out the takedowns' CDN purges waiting in Firestore (cdnPurge.ts). */
  purge?: (db: Firestore) => Promise<PurgeAnswer>;
  /** Whether a published picture may be kept long on the CDN (cdnPurge.ts); config/webCdn when left out. */
  publishedKept?: () => Promise<boolean>;
}

const bucketPictures: PictureDeps = {
  ...storagePictures(() => getStorage().bucket()),
  copies: storedCopies(() => getStorage().bucket()),
};

// The same guarded fetch the link previews use: public addresses only, every
// redirect checked, sizes capped; the list's own uploads straight from the bucket.
const collagePictures: CollageDeps = {
  load: async (url, scale) =>
    (
      await fetchPictureBytes(url, undefined, undefined, bucketPictures.read, (one) =>
        collageSizeOf(one, scale),
      )
    )?.bytes ?? null,
  // Drawn once, then read: a bucket read is a tenth of a drawing.
  shelf: {
    read: async (path) => {
      try {
        const [bytes] = await getStorage().bucket().file(path).download();
        return bytes;
      } catch {
        return null;
      }
    },
    keep: async (path, folder, webp, otherScale) => {
      const bucket = getStorage().bucket();
      await bucket.file(path).save(webp, {
        contentType: "image/webp",
        resumable: false,
        metadata: { cacheControl: "public, max-age=31536000, immutable" },
      });
      // Only after the new one is in: a failed save must not leave the list without one.
      const [files] = await bucket.getFiles({ prefix: folder });
      await Promise.all(
        files
          .filter((file) => file.name !== path && file.name !== otherScale)
          .map((file) => file.delete()),
      );
    },
  },
};

const production: WebDeps = {
  db: () => getFirestore(),
  appCheck: requireAppCheck,
  user: requireUser,
  account: requireAccount,
  viewer: optionalAccount,
  random: (max) => randomInt(max),
  forgetPictures: (code) => discardOlderCopies(getStorage().bucket(), "r", code, ""),
  pictures: bucketPictures,
  collage: collagePictures,
};

export const web = onRequest(
  {
    region: "europe-west1",
    // A takedown's CDN purge (POST /api/cdn-purge) takes 10-20 s, a minute
    // when Hosting has to be asked again; every other answer is far shorter.
    timeoutSeconds: 120,
    // Drawing a share card holds the fonts, the layout engine and its pictures, each
    // made as small as its tile first (shareImage.ts): drawn whole they passed this.
    memory: "512MiB",
    // A whole processor, so one instance answers many requests at once: with
    // a third of one it took one at a time, and a page of collages asked for
    // together waited four seconds each (Danylo, 23.11: covers came slower).
    // Drawing is limited inside (collage.ts), so memory holds.
    cpu: 1,
    // 16, not more: one processor reading many copies from Storage at once
    // answers each slower than more instances do. Live, 117 copies of one
    // list past the CDN, the last one in: at 16 cold 4.6 s, warm 1.1 s; at 80
    // (#313, 29.11, copies already kept, no sharp) cold 5.0 s, warm 1.8 s. At
    // 40 (28.11) 40 copies came slower than at 16 as well. Drawing a collage
    // and shrinking a picture are limited inside (collage.ts, pictures.ts).
    concurrency: 16,
    // One kept warm: a cold start made the first Finish after a quiet hour
    // wait seconds, or fail with "no available instance". Danylo chose the
    // few dollars a month over that (30.10.2026).
    minInstances: 1,
    maxInstances: 10,
  },
  (request, response) => {
    noteMemory(Date.now());
    const answer = route(request, response);
    // After the request's own reads have been asked for.
    startShown(production.db, Date.now());
    return answer;
  },
);

/** The addresses Hosting hands to this function as pages (firebase.json). */
const PAGES: ReadonlySet<string> = new Set(["l", "r", "s", "about"]);

const reportRoom = reportLimiter();

const logViolation = (violation: Violation): void => console.warn("CSP violation", violation);

export async function route(
  request: Request,
  response: Response,
  deps: WebDeps = production,
): Promise<void> {
  // Pages and JSON go out compressed when the reader takes it; Hosting
  // compresses only its own files (compress.ts, audit WB26).
  compressReplies(request, response);
  const segments = request.path
    .replace(/^\/+|\/+$/g, "")
    .split("/")
    .filter((part) => part.length > 0);

  // Link checkers and some chats ask with HEAD before they ask with GET.
  const reading = request.method === "GET" || request.method === "HEAD";
  // A page somebody follows a link to, not the API.
  const page = PAGES.has(segments[0] ?? "");
  try {
    // A page on one of Firebase's hosts moves to the site's own address.
    const moved = reading && page ? movedPage(request) : null;
    if (moved !== null) return sendMoved(response, moved);
    // The picture a chat shows for a page: /og/l/{id}.png and /og/r/{code}.png.
    if (reading && segments.length === 3 && segments[0] === "og") {
      const id = (segments[2] ?? "").replace(/\.png$/, "");
      // A house list's card in the language its page asked for (?hl=).
      const hl = (request.query as Record<string, unknown> | undefined)?.hl;
      if (segments[1] === "l") return await listShareImage(response, id, hl);
      if (segments[1] === "r") return await rankingShareImage(response, id, hl, deps.db);
      return notFound(response, "No such address");
    }
    // A published list's cover collage as one picture: /img/collage/{listId}.webp.
    if (reading && segments.length === 3 && segments[0] === "img" && segments[1] === "collage") {
      return await sendCollage(
        response,
        segments[2] ?? "",
        request.method === "HEAD",
        deps.db,
        deps.collage ?? collagePictures,
        collageScaleOf((request.query as Record<string, unknown> | undefined)?.s),
        deps.publishedKept ?? (() => publishedKept(deps.db)),
        request.query?.v,
      );
    }
    // A section's or topic's picture at a page's width: /img/{width}/{kind}/{id}/{picture}.
    if (reading && segments[0] === "img") {
      return await sendPicture(
        response,
        segments.slice(1),
        deps.pictures ?? bucketPictures,
        deps.publishedKept ?? (() => publishedKept(deps.db)),
      );
    }
    // Pages: /l/{id} and /r/{code} are the site's own shell with the words a
    // chat needs and the data the board needs.
    if (reading && segments.length === 2 && segments[0] === "l") {
      return await listPage(request, response, segments[1] ?? "", deps.db);
    }
    if (reading && segments.length === 2 && segments[0] === "r") {
      return await rankingPage(request, response, segments[1] ?? "", deps.db);
    }
    // A section's, a topic's and About: the same, with the words a search
    // engine reads; and the sitemap that names every page it may show.
    const now = (deps.now ?? Date.now)();
    if (reading && segments[0] === "s" && segments.length === 2) {
      return await sectionPage(request, response, segments[1] ?? "", null, deps.db, now);
    }
    if (reading && segments[0] === "s" && segments.length === 4 && segments[2] === "t") {
      return await sectionPage(
        request,
        response,
        segments[1] ?? "",
        segments[3] ?? "",
        deps.db,
        now,
      );
    }
    if (reading && segments[0] === "about" && segments.length === 1) {
      return await aboutPage(request, response);
    }
    if (reading && segments[0] === "sitemap.xml" && segments.length === 1) {
      return await sendSitemap(response, deps.db(), now);
    }
    // Hosting sends all of these addresses here: any other under them is
    // the site's to call not found, on its own page.
    if (reading && page) return await shellPage(request, response);

    // The API: /api/rank, /api/rank/{code} (read, claim, edit, delete) and /api/me/rankings.
    const api = segments[0] === "api" ? segments.slice(1) : null;
    // No answer of the API is kept on the way, its errors included: a 404
    // without a word of its own was kept ten minutes (max-age=600), and a
    // ranking back from moderation would have stayed missing that long.
    if (api !== null) response.setHeader("Cache-Control", "no-store");
    if (api === null || api.length > 2) return notFound(response, "No such address");
    const [resource, rest] = api;

    // Reports of what the report-only policy would block: no token, no
    // account, as a browser sends them on its own. A few a minute reach the
    // log; nothing else is kept, and the answer is always the same (QA S27).
    if (resource === "csp-report" && rest === undefined) {
      if (request.method !== "POST") return methodNotAllowed(response);
      const at = (deps.now ?? Date.now)();
      const write = deps.reportViolation ?? logViolation;
      for (const violation of violationsOf(payloadOf(request.rawBody, request.body))) {
        const { write: room, heldBefore } = reportRoom(at);
        if (heldBefore > 0) console.warn("CSP reports held back last minute", heldBefore);
        if (room) write(violation);
      }
      return void response.status(204).end();
    }

    // A takedown's CDN purge, asked by the Proxy after it writes the request
    // (cdnPurge.ts): only requests it wrote are carried out.
    if (resource === "cdn-purge" && rest === undefined) {
      if (request.method !== "POST") return methodNotAllowed(response);
      const answer = await (deps.purge ?? purgeNow)(deps.db());
      return void response.status(200).json(answer);
    }

    // Community's first screen, before a browser has its App Check token: what
    // any visitor is shown, the same for everybody (src/homeFirst.ts).
    if (resource === "home" && rest === undefined) {
      if (!reading) return methodNotAllowed(response);
      // One address, one copy at the edge: an address made up to pass it is refused.
      if (Object.keys((request.query as Record<string, unknown> | undefined) ?? {}).length > 0) {
        return void response.status(400).json({ error: "No parameters here", code: "BAD_REQUEST" });
      }
      return await sendHomeFirst(response, deps.db(), (deps.now ?? Date.now)(), deps.homeFirst);
    }

    // What stands under a house list's board (listEnd.ts), in a language of the site's.
    if (resource === "similar" && rest !== undefined) {
      if (!reading) return methodNotAllowed(response);
      const { hl = "en", ...more } = (request.query as Record<string, unknown> | undefined) ?? {};
      const known = typeof hl === "string" && (hl === "en" || PREVIEW_LOCALES.includes(hl));
      if (!known || Object.keys(more).length > 0) {
        return void response.status(400).json({ error: "Only hl here", code: "BAD_REQUEST" });
      }
      return await sendListEnd(response, deps.db(), (deps.now ?? Date.now)(), rest, hl);
    }

    if (resource === "me") {
      if (rest !== "rankings") return notFound(response, "No such address");
      if (request.method !== "GET") return methodNotAllowed(response);
      if (!(await deps.appCheck(request, response))) return;
      const identity = await deps.account(request, response);
      if (!identity) return;
      return await listMyRankings(deps.db(), identity, response);
    }
    if (resource !== "rank") return notFound(response, "No such address");

    const code = rest;
    if (request.method === "GET" && code !== undefined) {
      if (!(await deps.appCheck(request, response))) return;
      return await readRanking(deps.db(), response, code, await deps.viewer(request));
    }
    if (request.method === "POST" && code === undefined) {
      // The token the page has already, as publishing takes it: a one-use one
      // asked Google for a new score at each link, and a guest it then doubted
      // could not share at all (27.12.2026). Guests' links are counted by it.
      if (!(await deps.appCheck(request, response))) return;
      const identity = await deps.user(request, response);
      if (!identity) return;
      const appCheckToken = request.header("X-Firebase-AppCheck") ?? null;
      return await saveRanking(
        deps.db(),
        request.body,
        identity,
        response,
        deps.random,
        appCheckToken,
      );
    }
    if (request.method === "PATCH" && code !== undefined) {
      if (!(await deps.appCheck(request, response))) return;
      const identity = await deps.account(request, response);
      if (!identity) return;
      return await claimRanking(deps.db(), request.body, identity, response, code);
    }
    if (request.method === "PUT" && code !== undefined) {
      if (!(await deps.appCheck(request, response))) return;
      // A guest may change the ranking they made; editRanking checks it is theirs.
      const identity = await deps.user(request, response);
      if (!identity) return;
      return await editRanking(deps.db(), request.body, identity, response, code);
    }
    if (request.method === "DELETE" && code !== undefined) {
      if (!(await deps.appCheck(request, response))) return;
      // A guest may turn off the link they made; deleteRanking checks it is theirs.
      const identity = await deps.user(request, response);
      if (!identity) return;
      return await deleteRanking(
        deps.db(),
        request.body,
        identity,
        response,
        code,
        deps.forgetPictures,
      );
    }
    methodNotAllowed(response);
  } catch (error) {
    console.error(`Request failed: ${request.method} ${request.path}`, error);
    // In the language the page would have spoken (audit WB29).
    if (reading && page) return unavailablePage(response, pageLanguageOf(request));
    if (segments[0] === "api") response.setHeader("Cache-Control", "no-store");
    response.status(503).json({ error: "Unavailable", code: "UNAVAILABLE" });
  }
}

/** A guest is never banned, as at the proxy: a ban is on an account. */
const banOn = (db: Firestore, identity: Identity): Promise<Ban | null> =>
  identity.isAnonymous ? Promise.resolve(null) : readBan(db, identity);

async function readRanking(
  db: Firestore,
  response: Response,
  code: string,
  viewer: Identity | null,
): Promise<void> {
  if (!isCode(code)) return notFound(response, "No such ranking");
  const doc = await db.collection(RANKINGS).doc(code).get();
  if (!doc.exists) return notFound(response, "No such ranking");
  const ranking = doc.data() as RankingDocument;
  // A ranking outlives a list its author took away; the page only needs to
  // know whether the list is still there to link back to.
  const [list, cards] = await Promise.all([
    db.collection(PUBLISHED).doc(ranking.listId).get(),
    isTurnedOff(doc.data()) ? null : cardsOf(db, ranking),
  ]);
  const listAvailable = list.exists && list.get("underReview") !== true;
  if (isTurnedOff(doc.data())) {
    return linkOff(response, listAvailable ? ranking.listId : undefined);
  }
  // A list that stands without an author gives no name to its rankings either.
  const standing = standingOf(list);
  // A ranking kept before its list's author was stored beside it learns them
  // on a read while the list stands, so that author's account deletion finds
  // it too. A failed write only waits for the next read.
  if (ranking.listAuthorUid === undefined && list.exists && ranking.snapshot.authorName !== "") {
    const author = listAuthorOf(list.data() ?? {});
    if (author !== null) {
      await db
        .collection(RANKINGS)
        .doc(code)
        .update({ listAuthorUid: author })
        .catch(() => undefined);
    }
  }

  // What moderation hid or took down is not read here either; the
  // ranking comes back if its list is left up.
  if (await withdrawnByModeration(db, ranking.listId, list)) {
    return notFound(response, "No such ranking");
  }

  const shown = shownRanking(ranking, cards);
  response.setHeader("Cache-Control", "no-store");
  response.status(200).json({
    code,
    listId: ranking.listId,
    listAvailable,
    snapshot: shownSnapshot(shown.snapshot, standing),
    rows: fromStoredRows(shown.rows),
    ...(shown.poolOrder === undefined ? {} : { poolOrder: shown.poolOrder }),
    // So that the page can offer to report them.
    ...(shown.ownCards ? { ownCards: shown.ownCards } : {}),
    // The page names IGDB under its games.
    ...(showsIgdb(shown.snapshot.items, list.get("items")) ? { igdb: true } : {}),
    createdAt: ranking.createdAt?.toMillis() ?? 0,
    yours: isKeptBy(ranking, viewer?.uid ?? null),
  });
}

async function saveRanking(
  db: Firestore,
  body: unknown,
  identity: Identity,
  response: Response,
  random: (max: number) => number,
  appCheckToken: string | null,
): Promise<void> {
  if (Buffer.byteLength(JSON.stringify(body ?? null), "utf8") > MAX_BODY_BYTES) {
    return void response.status(413).json({ error: "Too large", code: "TOO_LARGE" });
  }
  const listId = (body as { listId?: unknown } | null)?.listId;
  const quota = db.collection(QUOTA).doc(identity.uid);
  // The list, the caller's last write and any ban on the caller are read
  // together: one round trip to the database before the answer can start.
  const [list, lastQuota, ban] =
    typeof listId === "string" && /^[A-Za-z0-9_-]{8,64}$/.test(listId)
      ? await Promise.all([
          db.collection(PUBLISHED).doc(listId).get(),
          quota.get(),
          banOn(db, identity),
        ])
      : [null, null, null];
  // As the app is refused by the proxy, and before it is told whether the
  // list is there: a banned account ranks nothing.
  if (isBanned(ban, Date.now())) return void response.status(403).json(bannedAnswer(ban));
  if (list === null || !list.exists || list.get("underReview") === true) {
    return notFound(response, "No such list");
  }
  const stale = decideVersion(
    body,
    (list.get("updatedAt") as FirebaseFirestore.Timestamp | undefined)?.toMillis() ?? 0,
  );
  if (stale !== null) {
    return void response.status(stale.status).json({ error: stale.error, code: stale.code });
  }
  const decision = decideWhole(body, list);
  if (!decision.ok) return refused(response, decision);
  const { own } = decision;
  const cards =
    own === undefined
      ? null
      : db.collection(SHARED_CARDS).doc(sharedCardsIdOf(list.id, identity.uid));
  if (own !== undefined && cards !== null) {
    if (identity.isAnonymous) return refused(response, OWN_NEEDS_ACCOUNT);
    // Before the day's count is taken; asked again as the link is written.
    if (!cardsAreKept((await cards.get()).data(), identity.uid, own))
      return refused(response, OWN_CARDS_GONE);
  }

  const now = Date.now();
  const lastWrite = lastQuota?.get("lastWriteAt") as number | undefined;
  if (tooSoon(lastWrite ?? null, now)) {
    response.setHeader("Retry-After", "2");
    return void response.status(429).json({ error: "One at a time", code: "BUSY" });
  }

  const claimToken = randomBytes(24).toString("base64url");
  const author = listAuthorOf(list.data() ?? {});
  const document: RankingDocument = {
    listId: list.id,
    ...decision.kept,
    ...(own === undefined || cards === null ? {} : { sharedCards: { id: cards.id, ...own } }),
    ownerUid: identity.uid,
    ownerAnonymous: identity.isAnonymous,
    claimHash: claimHashOf(claimToken),
    // So the author's name can be taken out of it when their account goes.
    ...(author === null ? {} : { listAuthorUid: author }),
  };

  // Reserve the timestamp fields before charging any quota or creating a link.
  if (!rankingFits({ ...document, createdAt: now, claimedAt: now, updatedAt: now })) {
    return void response
      .status(RANK_TOO_LARGE.status)
      .json({ code: RANK_TOO_LARGE.code, error: RANK_TOO_LARGE.error });
  }

  // Counted before the write, like the backend's generation ceiling: the
  // number that bounds the bill when something nobody predicted happens.
  // Guests stop short of it, and each App Check token keeps only so many
  // guest rankings, so fresh guests cannot spend the day for everybody.
  const usage = db.collection(USAGE).doc(dayKey(now));
  const tokenUse =
    identity.isAnonymous && appCheckToken !== null
      ? db.collection(TOKEN_USE).doc(appCheckKeyOf(appCheckToken))
      : null;
  const verdict = await db.runTransaction(async (transaction) => {
    const [mark, day, used] = await Promise.all([
      transaction.get(quota),
      transaction.get(usage),
      tokenUse === null ? null : transaction.get(tokenUse),
    ]);
    // Asked again inside the transaction, and the mark written with the count:
    // saves sent at once all read the mark before any wrote it, and every one
    // got through (QA S32). Now the first takes the mark and the rest wait.
    if (tooSoon((mark.get("lastWriteAt") as number | undefined) ?? null, now)) return "busy";
    const next = ((day.get("count") as number | undefined) ?? 0) + 1;
    if (next > ceilingFor(identity.isAnonymous)) return "ceiling";
    const uses = ((used?.get("count") as number | undefined) ?? 0) + 1;
    if (tokenUse !== null && uses > GUEST_RANKINGS_PER_APP_CHECK_TOKEN) return "token";
    transaction.set(usage, { count: next }, { merge: true });
    if (tokenUse !== null) {
      // expireAt is there for a Firestore TTL policy to clear the spent ones.
      transaction.set(tokenUse, {
        count: uses,
        expireAt: Timestamp.fromMillis(now + APP_CHECK_TOKEN_KEPT_MS),
      });
    }
    transaction.set(quota, { lastWriteAt: now }, { merge: true });
    return "counted";
  });
  if (verdict === "busy") {
    response.setHeader("Retry-After", "2");
    return void response.status(429).json({ error: "One at a time", code: "BUSY" });
  }
  if (verdict === "ceiling") {
    response.setHeader("Retry-After", "3600");
    return void response.status(503).json({ error: "Daily limit reached", code: "DAILY_CEILING" });
  }
  if (verdict === "token") {
    // The browser's next token may be days away: tomorrow is soon enough to ask.
    response.setHeader("Retry-After", "86400");
    return void response.status(429).json({ error: "Too many rankings", code: "TOO_MANY" });
  }

  for (let attempt = 0; attempt < CODE_ATTEMPTS; attempt++) {
    const code = makeCode(random);
    try {
      // The ranking and the caller's last write go in one commit: one round
      // trip, and never a ranking without its quota mark.
      if (own !== undefined && cards !== null) {
        const made = await db.runTransaction(async (transaction) => {
          if (!cardsAreKept((await transaction.get(cards)).data(), identity.uid, own)) return false;
          transaction.create(db.collection(RANKINGS).doc(code), {
            ...document,
            createdAt: FieldValue.serverTimestamp(),
          });
          return true;
        });
        if (!made) return refused(response, OWN_CARDS_GONE);
        return void response.status(201).json({ code, claimToken });
      }
      const batch = db.batch();
      batch.create(db.collection(RANKINGS).doc(code), {
        ...document,
        createdAt: FieldValue.serverTimestamp(),
      });
      batch.set(quota, { lastWriteAt: now }, { merge: true });
      await batch.commit();
      return void response.status(201).json({ code, claimToken });
    } catch (error) {
      if ((error as { code?: number }).code !== 6 /* ALREADY_EXISTS */) throw error;
    }
  }
  // Nothing was saved: the mark taken for this save goes, so the person is not told to wait.
  await quota.delete().catch(() => undefined);
  response.status(503).json({ error: "Could not find a free code", code: "UNAVAILABLE" });
}

async function claimRanking(
  db: Firestore,
  body: unknown,
  identity: Identity,
  response: Response,
  code: string,
): Promise<void> {
  if (!isCode(code)) return notFound(response, "No such ranking");
  const claimToken = decideClaimToken(body);
  if (claimToken === null) {
    return void response.status(400).json({ error: "Which ranking?", code: "INVALID" });
  }

  const ref = db.collection(RANKINGS).doc(code);
  // Decided and written in one transaction, so two accounts racing for the
  // same token cannot both be told the ranking is theirs.
  const decision = await db.runTransaction(async (transaction) => {
    const doc = await transaction.get(ref);
    if (!doc.exists) return null;
    if (isTurnedOff(doc.data())) return LINK_OFF;
    const verdict = decideClaim(doc.data() as RankingDocument, identity.uid, claimToken);
    if (verdict.ok && verdict.write) {
      if (
        !rankingFits({
          ...doc.data(),
          ownerUid: identity.uid,
          ownerAnonymous: false,
          claimedAt: Date.now(),
        })
      )
        return RANK_TOO_LARGE;
      transaction.update(ref, {
        ownerUid: identity.uid,
        ownerAnonymous: false,
        claimedAt: FieldValue.serverTimestamp(),
      });
    }
    return verdict;
  });
  if (decision === null) return notFound(response, "No such ranking");
  if (!decision.ok) {
    return void response
      .status(decision.status)
      .json({ error: decision.error, code: decision.code });
  }

  response.setHeader("Cache-Control", "no-store");
  response.status(200).json({ code });
}

const BUSY = { ok: false, status: 429, error: "One at a time", code: "BUSY" } as const;
const LINK_OFF = refuse(410, "LINK_OFF", "This link is turned off");
const LIST_GONE = refuse(409, "LIST_GONE", "The list is not here any more");
const OWN_NEEDS_ACCOUNT = refuse(403, "NOT_SIGNED_IN", "Sign in to share your own cards");

type Refused = Refusal & { ownCards?: OwnCards };

const refused = (response: Response, { status, error, code, ownCards }: Refused): void =>
  void response.status(status).json({ error, code, ...(ownCards ? { ownCards } : {}) });

/** Said on the link's page with the way to the list, while everybody may open it. */
function linkOff(response: Response, listId?: string): void {
  response.setHeader("Cache-Control", "no-store");
  response
    .status(LINK_OFF.status)
    .json({ error: LINK_OFF.error, code: LINK_OFF.code, ...(listId ? { listId } : {}) });
}

/** The Proxy's document as the client said it kept it: these cards, and theirs. */
const cardsAreKept = (
  data: Record<string, unknown> | undefined,
  uid: string,
  own: OwnCards,
): boolean => data !== undefined && data.uid === uid && data.revision === own.revision;

/** The whole arrangement of a list as it stands now: what a new link keeps, and a changed one instead. */
function decideWhole(body: unknown, list: FirebaseFirestore.DocumentSnapshot) {
  const fresh = snapshotOf(list.data() ?? {});
  const tiers = decideOwnTiers(body);
  if (!tiers.ok) return tiers;
  const snapshot = withOwnTiers(fresh, tiers.tiers);
  const placed = decideArrangement(body, snapshot.tiers.length, snapshot.items.length);
  if (!placed.ok) return placed;
  const words = decideTierLabels(tiers.tiers === null ? body : null, snapshot.tiers.length);
  if (!words.ok) return words;
  const { rows, own, ...rest } = placed.arrangement;
  return {
    ok: true as const,
    own,
    kept: {
      snapshot: withTierLabels(snapshot, words.labels),
      rows: toStoredRows(rows),
      ...rest,
    },
  };
}

/**
 * The document of one's own cards a link stops naming, when it should go with
 * it: no other link names it, and it is still the one this link was kept with,
 * a newer one being kept for another link. The Proxy's trigger takes its pictures.
 */
async function cardsToForget(
  db: Firestore,
  transaction: FirebaseFirestore.Transaction,
  code: string,
  was: SharedRef | undefined,
): Promise<FirebaseFirestore.DocumentReference | null> {
  if (was === undefined) return null;
  const ref = db.collection(SHARED_CARDS).doc(was.id);
  const [doc, links] = await Promise.all([
    transaction.get(ref),
    transaction.get(db.collection(RANKINGS).where("sharedCards.id", "==", was.id).limit(2)),
  ]);
  const others = links.docs.some((link) => link.id !== code);
  return doc.exists && doc.get("revision") === was.revision && !others ? ref : null;
}

async function editRanking(
  db: Firestore,
  body: unknown,
  identity: Identity,
  response: Response,
  code: string,
): Promise<void> {
  if (!isCode(code)) return notFound(response, "No such ranking");
  if (Buffer.byteLength(JSON.stringify(body ?? null), "utf8") > MAX_BODY_BYTES) {
    return void response.status(413).json({ error: "Too large", code: "TOO_LARGE" });
  }
  // A banned account changes no ranking either, as the proxy's PUT refuses a replacement.
  const ban = await banOn(db, identity);
  if (isBanned(ban, Date.now())) return void response.status(403).json(bannedAnswer(ban));
  const ref = db.collection(RANKINGS).doc(code);
  const quota = db.collection(QUOTA).doc(identity.uid);
  const now = Date.now();
  const replaceWhole = async (
    ranking: RankingDocument,
    transaction: FirebaseFirestore.Transaction,
    mark: FirebaseFirestore.DocumentSnapshot,
  ): Promise<{ ok: true } | Refused> => {
    const list = await transaction.get(db.collection(PUBLISHED).doc(ranking.listId));
    if (!list.exists || list.get("underReview") === true) return LIST_GONE;
    const stale = decideVersion(
      body,
      (list.get("updatedAt") as FirebaseFirestore.Timestamp | undefined)?.toMillis() ?? 0,
    );
    if (stale !== null) return stale;
    const whole = decideWhole(body, list);
    if (!whole.ok) return whole;
    if (whole.own !== undefined && identity.isAnonymous) return OWN_NEEDS_ACCOUNT;
    const said = decideKnown(body);
    if (!said.ok) return said;
    let shared: SharedRef | undefined;
    const has = ranking.sharedCards;
    // Changed without a press by a device that does not know what the link has now.
    const unknown = said.known !== undefined && has !== undefined && has.revision !== said.known;
    if (whole.own !== undefined || unknown) {
      const cards = db.collection(SHARED_CARDS).doc(sharedCardsIdOf(ranking.listId, identity.uid));
      const kept = (await transaction.get(cards)).data();
      if (whole.own !== undefined && !cardsAreKept(kept, identity.uid, whole.own))
        return ownCardsGone(kept, identity.uid);
      if (unknown && kept?.uid === identity.uid && kept.revision !== said.known)
        return ownCardsGone(kept, identity.uid);
      if (whole.own !== undefined) shared = { id: cards.id, ...whole.own };
    }
    if (tooSoon((mark.get("lastWriteAt") as number | undefined) ?? null, now)) return BUSY;
    const forgotten =
      shared === undefined ? await cardsToForget(db, transaction, code, ranking.sharedCards) : null;
    const author = listAuthorOf(list.data() ?? {});
    const {
      snapshot: _s,
      rows: _r,
      poolOrder: _p,
      removed: _c,
      sharedCards: _o,
      ...rest
    } = ranking;
    const next = {
      ...rest,
      ...whole.kept,
      ...(shared === undefined ? {} : { sharedCards: shared }),
    };
    if (!rankingFits({ ...next, updatedAt: now })) return RANK_TOO_LARGE;
    transaction.update(ref, {
      ...whole.kept,
      poolOrder: whole.kept.poolOrder ?? FieldValue.delete(),
      removed: whole.kept.removed ?? FieldValue.delete(),
      sharedCards: shared ?? FieldValue.delete(),
      listAuthorUid: author ?? FieldValue.delete(),
      updatedAt: FieldValue.serverTimestamp(),
    });
    transaction.set(quota, { lastWriteAt: now }, { merge: true });
    if (forgotten !== null) transaction.delete(forgotten);
    return { ok: true };
  };
  const decision = await db.runTransaction(
    async (transaction): Promise<{ ok: true } | Refused | null> => {
      const [doc, mark] = await Promise.all([transaction.get(ref), transaction.get(quota)]);
      if (!doc.exists) return null;
      if (isTurnedOff(doc.data())) return LINK_OFF;
      const ranking = doc.data() as RankingDocument;
      const owner = decideEditor(ranking, identity);
      if (!owner.ok) return owner;
      // With the list's version it is the whole arrangement, in place of the one kept.
      if (typeof (body as { version?: unknown } | null)?.version === "number")
        return await replaceWhole(ranking, transaction, mark);
      // Without it, the cards are numbered as the ranking's own page shows them.
      const cards =
        ranking.sharedCards === undefined
          ? null
          : cardsNow(
              (
                await transaction.get(db.collection(SHARED_CARDS).doc(ranking.sharedCards.id))
              ).data(),
              ranking.ownerUid,
            );
      const numbers = shownNumbers(ranking, cards);
      const placed = decideEdit(body, ranking.snapshot.tiers.length, numbers.length);
      if (!placed.ok) return placed;
      const keptNumbers = (shown: number[]) => shown.map((card) => numbers[card]!);
      const edit = {
        ok: true as const,
        rows: placed.rows.map(keptNumbers),
        ...(placed.poolOrder === undefined ? {} : { poolOrder: keptNumbers(placed.poolOrder) }),
      };
      // A Finish again from the list page may bring a reader's tier words; the /r/ page's Edit brings none.
      const words = decideTierLabels(body, ranking.snapshot.tiers.length);
      if (!words.ok) return words;
      // One save at a time per person, as for a new ranking: a change takes the
      // same mark, so a burst of them goes through one by one (QA S32).
      if (tooSoon((mark.get("lastWriteAt") as number | undefined) ?? null, now)) return BUSY;
      const snapshot = withTierLabels(ranking.snapshot, words.labels);
      const rows = toStoredRows(edit.rows);
      const pool = edit.poolOrder === undefined ? {} : { poolOrder: edit.poolOrder };
      if (!rankingFits({ ...ranking, ...pool, snapshot, rows, updatedAt: now }))
        return RANK_TOO_LARGE;
      transaction.update(ref, {
        rows,
        ...pool,
        ...(snapshot === ranking.snapshot ? {} : { snapshot }),
        updatedAt: FieldValue.serverTimestamp(),
      });
      transaction.set(quota, { lastWriteAt: now }, { merge: true });
      return edit;
    },
  );
  if (decision === null) return notFound(response, "No such ranking");
  if (decision === BUSY) response.setHeader("Retry-After", "2");
  if (!decision.ok) return refused(response, decision);
  response.setHeader("Cache-Control", "no-store");
  response.status(200).json({ code });
}

/**
 * Turns a link off for good. Whose it is may; its list is not touched. What
 * stays under the address says only that it is off and which list it was of,
 * so that a friend is not left with "not found".
 */
async function deleteRanking(
  db: Firestore,
  body: unknown,
  identity: Identity,
  response: Response,
  code: string,
  forgetPictures: WebDeps["forgetPictures"],
): Promise<void> {
  if (!isCode(code)) return notFound(response, "No such ranking");
  const ref = db.collection(RANKINGS).doc(code);
  const decision = await db.runTransaction(async (transaction) => {
    const doc = await transaction.get(ref);
    if (!doc.exists) return null;
    if (isTurnedOff(doc.data())) return LINK_OFF;
    const ranking = doc.data() as RankingDocument;
    const owner = decideRemover(ranking, identity, decideClaimToken(body));
    if (!owner.ok) return owner;
    const forgotten = await cardsToForget(db, transaction, code, ranking.sharedCards);
    transaction.set(ref, {
      listId: ranking.listId,
      turnedOffAt: FieldValue.serverTimestamp(),
    });
    if (forgotten !== null) transaction.delete(forgotten);
    return owner;
  });
  if (decision === null) return notFound(response, "No such ranking");
  if (!decision.ok) {
    return void response
      .status(decision.status)
      .json({ error: decision.error, code: decision.code });
  }
  // The picture would go on being served from the shelf; a failure here
  // leaves a file nobody links to, not a ranking that came back.
  await forgetPictures(code).catch((error: unknown) =>
    console.warn(`Share pictures of ${code} not removed`, error),
  );
  response.setHeader("Cache-Control", "no-store");
  response.status(204).end();
}

async function listMyRankings(
  db: Firestore,
  identity: Identity,
  response: Response,
): Promise<void> {
  // No orderBy: a where and an orderBy on different fields need a composite
  // index, and this repository deploys no indexes; the sort happens here. So
  // every one of the person's rankings is read before the newest are kept: a
  // limit on the query would keep whichever came first by their random codes,
  // and the newest could be among those left out.
  const found = await db.collection(RANKINGS).where("ownerUid", "==", identity.uid).get();
  const when = (code: string, ranking: RankingDocument): number =>
    summaryOf(code, ranking, null).createdAt;
  const all = found.docs
    .map((doc) => ({ code: doc.id, ranking: doc.data() as RankingDocument }))
    .sort((a, b) => when(b.code, b.ranking) - when(a.code, a.ranking));
  const kept = all.slice(0, MY_RANKINGS_CAP);
  // Each list read once, and only what says whether it still names its
  // author: a list made anonymous, or gone, names nobody on these cards,
  // as it names nobody on the ranking's own page.
  const listIds = [...new Set(kept.map(({ ranking }) => ranking.listId))];
  const lists =
    listIds.length === 0
      ? []
      : await db.getAll(...listIds.map((id) => db.collection(PUBLISHED).doc(id)), {
          fieldMask: ["authorUid", "anonymous"],
        });
  const standing = new Map(lists.map((list) => [list.id, standingOf(list)]));
  const rankings = newestFirst(
    kept.map(({ code, ranking }) => summaryOf(code, ranking, standing.get(ranking.listId) ?? null)),
  );

  response.setHeader("Cache-Control", "no-store");
  response.status(200).json({ rankings, more: all.length > MY_RANKINGS_CAP });
}

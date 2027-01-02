import type { Page, Request, Route } from "@playwright/test";
import { mockBackend } from "./fixtures";

/*
 * A signed-in person, entirely on this machine: Firebase Auth's identity and
 * token endpoints answered by fixtures, the person stored in the browser the
 * way the SDK stores one after a Google sign-in, and the proxy and Storage
 * answered from a small in-memory account. Nothing leaves the machine and no
 * real account, project or rule is touched.
 */

export const ME = { uid: "me", name: "Danylo", email: "danylo@example.test" };

const base64url = (value: unknown): string =>
  Buffer.from(JSON.stringify(value)).toString("base64url");

// What the SDK reads from a Google user's token; the page only reads claims.
const now = Math.floor(Date.now() / 1000);
const tokenFor = (person: typeof ME) =>
  [
    base64url({ alg: "RS256", typ: "JWT" }),
    base64url({
      iss: "https://securetoken.google.com/tieryourlife",
      aud: "tieryourlife",
      auth_time: now,
      user_id: person.uid,
      sub: person.uid,
      iat: now,
      exp: now + 3600,
      name: person.name,
      email: person.email,
      email_verified: true,
      firebase: { identities: { "google.com": ["g-me"] }, sign_in_provider: "google.com" },
    }),
    "signature",
  ].join(".");

const SIGNED_TOKEN = tokenFor(ME);

/** A one-pixel PNG: what a face looks like when nobody needs to see it. */
export const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

export const FACE_URL = "https://faces.example.test/me.jpg";

interface KeptEntry {
  uid: string;
  revision: number;
  title: string;
  deleted: boolean;
  body: Record<string, unknown>;
}

/** The words an account shows on a published list's cards, as the proxy keeps them beside it. */
export interface KeptNotes {
  version: number;
  show: boolean | null;
  hidden: string[];
  notes: { at: number; card: string; text: string }[];
  waiting: null;
}

/** The account as the proxy would hold it, and the failures a test asks for. */
export interface Account {
  boards: Map<string, KeptEntry>;
  /** Begun lists kept with the account (`/boards/started`), and their tombstones. */
  started: Map<string, Record<string, unknown>>;
  published: Map<string, Record<string, unknown>>;
  followed: { uid: string; name: string; photoUrl: string | null }[];
  followedLists: Record<string, unknown>[];
  /** Requests the proxy received, by method and path. */
  calls: string[];
  /** Bodies of the publish and republish requests, in order. */
  publishes: unknown[];
  /** Each published list's revision, as the proxy answers it. */
  revisions: Map<string, number>;
  /** Who sees the words on each published list's cards (`/lists/{id}/notes`). */
  notes: Map<string, KeptNotes>;
  /** Usage statistics batches the site sent (POST /lists/stats). */
  usageBatches: unknown[];
  /** The next calls to these, by "METHOD /path", answer with this status instead. */
  failNext: Map<string, number>;
  photoUrl: string | null;
}

const isApi = (request: Request): boolean =>
  request.resourceType() === "fetch" || request.resourceType() === "xhr";

const json = (route: Route, status: number, body?: unknown) =>
  body === undefined
    ? route.fulfill({ status })
    : route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });

const summaryOf = (id: string, body: Record<string, unknown>) => ({
  id,
  title: body.title,
  authorUid: ME.uid,
  authorName: ME.name,
  authorPhotoUrl: null,
  category: body.category,
  itemCount: Array.isArray(body.items) ? body.items.length : 0,
  coverImageUrl: null,
  previewImages: [],
  tierColors: [],
  updatedAt: 1_700_000_000_000,
  takeCount: 0,
});

let startedClock = 1_800_000_000_000;

/**
 * `/boards/started` as the contract has it (shared Continue, 18.11.2026): a
 * version by the server's clock with every write, the later change winning,
 * a tombstone for a list taken out of Continue, 409 with what the server has.
 */
async function startedRoute(route: Route, account: Account, method: string, listId?: string) {
  const request = route.request();
  const url = new URL(request.url());
  const was = listId === undefined ? undefined : account.started.get(listId);
  const conflict = () => json(route, 409, { code: "CONFLICT", started: was });
  if (method === "GET" && listId === undefined) {
    const since = Number(url.searchParams.get("since") ?? -1);
    const fresh = [...account.started.values()].filter((r) => Number(r.updatedAt) > since);
    return json(route, 200, {
      started: fresh.filter((r) => r.removed === undefined),
      removed: fresh.filter((r) => r.removed !== undefined),
      now: startedClock,
    });
  }
  if (listId === undefined) return json(route, 405, { code: "METHOD_NOT_ALLOWED" });
  if (method === "PUT") {
    const { basedOn, ...content } = request.postDataJSON() as Record<string, unknown>;
    if (
      was !== undefined &&
      basedOn !== was.updatedAt &&
      !(Number(content.changedAt) > Number(was.changedAt))
    ) {
      return conflict();
    }
    const updatedAt = ++startedClock;
    const placed = (content.rows as number[][]).flat().length;
    account.started.set(listId, { ...content, listId, updatedAt, placed });
    return json(route, 200, { listId, updatedAt, placed });
  }
  if (method === "DELETE") {
    const reason = url.searchParams.get("reason");
    const changedAt = Number(url.searchParams.get("changedAt"));
    const basedOn = url.searchParams.get("basedOn");
    if (
      was !== undefined &&
      was.removed === undefined &&
      Number(basedOn) !== was.updatedAt &&
      Number(was.changedAt) > changedAt
    ) {
      return conflict();
    }
    const updatedAt = ++startedClock;
    account.started.set(listId, { listId, updatedAt, changedAt, removed: reason });
    return json(route, 200, { listId, updatedAt, removed: reason });
  }
  return json(route, 405, { code: "METHOD_NOT_ALLOWED" });
}

/** The words that came with a publish or an Update, kept beside the list; what its answer says of them. */
function keepNotes(account: Account, listId: string, sent: unknown) {
  const was = account.notes.get(listId);
  if (sent !== undefined) {
    const { show, cards, hide } = sent as {
      show?: boolean;
      cards: KeptNotes["notes"];
      hide?: string[];
    };
    const hidden = [...new Set([...(was?.hidden ?? []), ...(hide ?? [])])];
    const shown = was?.show ?? show ?? null;
    account.notes.set(listId, {
      version: (was?.version ?? 0) + 1,
      show: shown,
      hidden,
      notes: shown === true ? cards.filter((note) => !hidden.includes(note.card)) : [],
      waiting: null,
    });
  }
  const now = account.notes.get(listId);
  if (now === undefined || now.show === null) return {};
  const { version, show, hidden, notes } = now;
  return { notes: { version, show, hidden, cards: notes.map((note) => note.at) } };
}

/** `/lists/{id}/notes` for the author (CONTRACT «Показать мои мысли», 02.01.2027). */
function notesRoute(route: Route, account: Account, method: string, listId: string) {
  const was = account.notes.get(listId) ?? {
    version: 0,
    show: null,
    hidden: [],
    notes: [],
    waiting: null,
  };
  if (method === "GET") return json(route, 200, was);
  const change = route.request().postDataJSON() as {
    show?: boolean;
    version?: number;
    hide?: string[];
    unhide?: string[];
  };
  const { version, show, hidden } = was;
  if (change.version !== undefined && change.version !== version) {
    return json(route, 409, { code: "NOTES_CHANGED", version, show, hidden });
  }
  const now = {
    version: version + 1,
    show: change.show ?? show,
    hidden: [...new Set([...hidden, ...(change.hide ?? [])])].filter(
      (card) => !(change.unhide ?? []).includes(card),
    ),
  };
  account.notes.set(listId, {
    ...now,
    notes: now.show === true ? was.notes.filter(({ card }) => !now.hidden.includes(card)) : [],
    waiting: null,
  });
  return json(route, 200, now);
}

/** The proxy's `/lists…` and `/boards…` for this account. */
async function mockAccount(page: Page, account: Account): Promise<void> {
  await page.route(
    (url) => /\/(lists|boards)(\/|$)/.test(url.pathname),
    async (route) => {
      const request = route.request();
      if (!isApi(request)) return route.fallback();
      const url = new URL(request.url());
      const path = url.pathname.slice(url.pathname.search(/\/(lists|boards)(\/|$)/));
      const method = request.method();
      const key = `${method} ${path}`;
      account.calls.push(key);
      // A key ending in "*" stands for every path that starts with it.
      const failing = [...account.failNext.keys()].find((k) =>
        k.endsWith("*") ? key.startsWith(k.slice(0, -1)) : k === key,
      );
      if (failing !== undefined) {
        const status = account.failNext.get(failing) ?? 503;
        account.failNext.delete(failing);
        return json(route, status, { error: "refused by the test", code: "TEST" });
      }
      const body = (): Record<string, unknown> => request.postDataJSON() as Record<string, unknown>;
      const [, root, id, verb] = path.split("/");

      if (root === "boards" && id === "started") return startedRoute(route, account, method, verb);
      if (root === "boards") {
        if (method === "GET" && id === undefined) {
          return json(route, 200, {
            boards: [...account.boards.values()].map((entry) => ({
              uid: entry.uid,
              revision: entry.revision,
              updatedAt: 1,
              deviceName: "Pixel 7",
              deleted: entry.deleted,
              fingerprint: null,
              title: entry.title,
              itemCount: 0,
            })),
            next: null,
          });
        }
        const entry = id === undefined ? undefined : account.boards.get(id);
        if (method === "GET" && entry !== undefined) {
          return json(route, 200, {
            ...entry.body,
            uid: entry.uid,
            revision: entry.revision,
            updatedAt: 1,
            deviceName: "Pixel 7",
            deleted: entry.deleted,
            fingerprint: null,
          });
        }
        if (method === "PUT" && id !== undefined) {
          const sent = body();
          const revision = (entry?.revision ?? 0) + 1;
          account.boards.set(id, {
            uid: id,
            revision,
            title: String(sent.title),
            deleted: false,
            body: sent,
          });
          return json(route, 200, { uid: id, revision });
        }
        if (method === "DELETE" && id !== undefined) {
          if (entry !== undefined) {
            account.boards.set(id, { ...entry, deleted: true, revision: entry.revision + 1 });
          }
          return json(route, 204);
        }
        return json(route, 404, { error: "no such board", code: "NOT_FOUND" });
      }

      // /lists…
      if (id === "reports" && method === "GET") {
        return json(route, 403, { error: "Not a moderator", code: "NOT_YOURS" });
      }
      if (id === "mine" && method === "GET") {
        return json(route, 200, {
          lists: [...account.published].map(([listId, sent]) => summaryOf(listId, sent)),
        });
      }
      if (id === "following" && method === "GET") {
        return json(route, 200, { authors: account.followed, topics: [] });
      }
      if (id === "follow" && verb !== undefined && method === "DELETE") {
        account.followed = account.followed.filter((person) => person.uid !== verb);
        return json(route, 200, { following: false });
      }
      if (id === "face" && verb !== undefined && method === "POST") {
        return json(route, 200, { url: FACE_URL });
      }
      if (id === undefined && method === "GET") {
        // The site sends "1", the phone "true": either asks for the people followed.
        const flag = url.searchParams.get("following");
        const following = flag !== null && flag !== "" && flag !== "false";
        return json(route, 200, {
          lists: following ? account.followedLists : [],
          nextCursor: null,
          followingNobody: following ? account.followed.length === 0 : undefined,
        });
      }
      if (id === "stats" && verb === undefined && method === "POST") {
        account.usageBatches.push(body());
        return json(route, 204);
      }
      if (id === undefined && method === "PATCH") return json(route, 200, { updated: 0 });
      if (id === undefined && method === "POST") {
        const listId = `L${account.published.size + 1}`;
        account.publishes.push(body());
        account.published.set(listId, body());
        account.revisions.set(listId, 1);
        const words = keepNotes(account, listId, body().notes);
        return json(route, 200, { id: listId, revision: 1, ...words });
      }
      if (id !== undefined && verb === undefined && method === "POST") {
        account.publishes.push(body());
        account.published.set(id, body());
        // Each write moves the list's revision on, as the proxy's (CONTRACT, List revision).
        const revision = (account.revisions.get(id) ?? 1) + 1;
        account.revisions.set(id, revision);
        return json(route, 200, { id, revision, ...keepNotes(account, id, body().notes) });
      }
      if (id !== undefined && verb === "notes" && account.published.has(id)) {
        return notesRoute(route, account, method, id);
      }
      if (id !== undefined && verb === undefined && method === "DELETE") {
        account.published.delete(id);
        account.notes.delete(id);
        return json(route, 204);
      }
      return route.fallback();
    },
  );
}

/** Firebase Storage for the person's own folder: an upload is kept, its address handed back. */
async function mockStorage(page: Page): Promise<void> {
  await page.route("**/firebasestorage.googleapis.com/**", (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.searchParams.get("alt") === "media") {
      return route.fulfill({ contentType: "image/png", body: PIXEL });
    }
    const name =
      request.method() === "POST"
        ? (url.searchParams.get("name") ?? "upload")
        : decodeURIComponent(url.pathname.split("/o/")[1] ?? "upload");
    return json(route, 200, {
      name,
      bucket: "test-bucket",
      generation: "1",
      metageneration: "1",
      contentType: "image/jpeg",
      size: String(PIXEL.length),
      timeCreated: "2026-01-01T00:00:00.000Z",
      updated: "2026-01-01T00:00:00.000Z",
      downloadTokens: "test-token",
    });
  });
  await page.route("https://faces.example.test/**", (route) =>
    route.fulfill({ contentType: "image/png", body: PIXEL }),
  );
}

/** Firebase Auth for a Google user: who they are, their token, and a profile change. */
async function mockIdentity(page: Page, account: Account): Promise<void> {
  const user = () => ({
    localId: ME.uid,
    email: ME.email,
    emailVerified: true,
    displayName: ME.name,
    photoUrl: account.photoUrl ?? undefined,
    providerUserInfo: [
      {
        providerId: "google.com",
        rawId: "g-me",
        federatedId: "g-me",
        email: ME.email,
        displayName: ME.name,
        photoUrl: account.photoUrl ?? undefined,
      },
    ],
    createdAt: "0",
    lastLoginAt: "0",
  });
  await page.route("**/identitytoolkit.googleapis.com/**", (route) => {
    const url = route.request().url();
    if (url.includes("accounts:lookup")) {
      return json(route, 200, { kind: "identitytoolkit#GetAccountInfoResponse", users: [user()] });
    }
    if (url.includes("accounts:update")) {
      const sent = route.request().postDataJSON() as { photoUrl?: string; displayName?: string };
      if (sent.photoUrl !== undefined)
        account.photoUrl = sent.photoUrl === "" ? null : sent.photoUrl;
      return json(route, 200, {
        kind: "identitytoolkit#SetAccountInfoResponse",
        ...user(),
        idToken: SIGNED_TOKEN,
        refreshToken: "refresh-me",
        expiresIn: "3600",
      });
    }
    return route.fallback();
  });
  // The refresh answer as Google's secure token service gives it: the SDK reads access_token.
  await page.route("**/securetoken.googleapis.com/**", (route) =>
    json(route, 200, {
      access_token: SIGNED_TOKEN,
      id_token: SIGNED_TOKEN,
      token_type: "Bearer",
      refresh_token: "refresh-me",
      expires_in: "3600",
      user_id: ME.uid,
    }),
  );
}

/** The key the SDK keeps its user under, once the page has made one. */
const storedUserKey = (page: Page) =>
  page.evaluate(async () => {
    const known = await indexedDB.databases();
    if (!known.some((db) => db.name === "firebaseLocalStorageDb")) return null;
    return new Promise<string | null>((resolve) => {
      const open = indexedDB.open("firebaseLocalStorageDb");
      open.onsuccess = () => {
        const db = open.result;
        if (!db.objectStoreNames.contains("firebaseLocalStorage")) {
          db.close();
          resolve(null);
          return;
        }
        const read = db
          .transaction("firebaseLocalStorage", "readonly")
          .objectStore("firebaseLocalStorage")
          .getAllKeys();
        read.onsuccess = () => {
          db.close();
          const key = read.result.map(String).find((k) => k.startsWith("firebase:authUser:"));
          resolve(key ?? null);
        };
      };
      open.onerror = () => resolve(null);
    });
  });

type Seed = Partial<Pick<Account, "boards" | "started" | "followed" | "followedLists">>;

const accountWith = (seed: Seed): Account => ({
  boards: seed.boards ?? new Map(),
  started: seed.started ?? new Map(),
  published: new Map(),
  followed: seed.followed ?? [],
  followedLists: seed.followedLists ?? [],
  calls: [],
  publishes: [],
  revisions: new Map(),
  notes: new Map(),
  usageBatches: [],
  failNext: new Map(),
  photoUrl: null,
});

/**
 * Opens the site as a person signed in with Google: first as the guest the
 * site makes of everybody, then with that stored user replaced by this one,
 * as a Google sign-in leaves it, and a reload.
 */
export async function signIn(page: Page, seed: Seed = {}): Promise<Account> {
  const account = accountWith(seed);
  await mockBackend(page);
  await mockAccount(page, account);
  await mockStorage(page);

  // A page that asks the proxy for something, so the site makes its guest.
  await page.goto("/l/abc");
  let key: string | null = null;
  for (let attempt = 0; attempt < 50 && key === null; attempt++) {
    key = await storedUserKey(page);
    if (key === null) await page.waitForTimeout(100);
  }
  if (key === null) throw new Error("the page never stored a user");

  await mockIdentity(page, account);
  await writeSignedUser(page, ME, key);
  return account;
}

/**
 * Another tab of the same browser, signed in as the same person: the same
 * account answers it (page routes are each page's own).
 */
export async function sameAccountIn(page: Page, account: Account): Promise<void> {
  await mockBackend(page);
  await mockAccount(page, account);
  await mockStorage(page);
  await mockIdentity(page, account);
}

/** The sign-in arriving over the page a guest has open, which stays open. */
export async function signInOver(page: Page, seed: Seed = {}): Promise<Account> {
  const account = accountWith(seed);
  await sameAccountIn(page, account);
  await writeSignedUser(page, ME);
  return account;
}

/** Write another fixture sign-in from a second tab and let Firebase notify the first. */
export async function writeSignedUser(page: Page, person: typeof ME, key?: string) {
  const storageKey = key ?? (await storedUserKey(page));
  if (storageKey === null) throw new Error("no stored fixture session");
  await page.evaluate(
    async ({ key: stored, token, me }) => {
      await new Promise<void>((resolve, reject) => {
        const open = indexedDB.open("firebaseLocalStorageDb");
        open.onsuccess = () => {
          const db = open.result;
          const store = db
            .transaction("firebaseLocalStorage", "readwrite")
            .objectStore("firebaseLocalStorage");
          const read = store.get(stored);
          read.onsuccess = () => {
            const guest = (read.result as { value: Record<string, unknown> }).value;
            const value = {
              ...guest,
              uid: me.uid,
              email: me.email,
              emailVerified: true,
              displayName: me.name,
              isAnonymous: false,
              photoURL: null,
              providerData: [
                {
                  providerId: "google.com",
                  uid: "g-me",
                  displayName: me.name,
                  email: me.email,
                  phoneNumber: null,
                  photoURL: null,
                },
              ],
              stsTokenManager: {
                refreshToken: "refresh-me",
                accessToken: token,
                expirationTime: Date.now() + 3_600_000,
              },
            };
            const write = store.put({ fbase_key: stored, value });
            write.onsuccess = () => {
              db.close();
              resolve();
            };
            write.onerror = () => reject(write.error);
          };
          read.onerror = () => reject(read.error);
        };
        open.onerror = () => reject(open.error);
      });
    },
    { key: storageKey, token: tokenFor(person), me: person },
  );
}

/** A picture for the pull request, only when a folder for them is named. */
export async function shot(page: Page, name: string): Promise<void> {
  const folder = process.env.E2E_SHOTS_DIR;
  if (folder === undefined || folder === "") return;
  await page.screenshot({ path: `${folder}/${name}.png`, fullPage: false });
}

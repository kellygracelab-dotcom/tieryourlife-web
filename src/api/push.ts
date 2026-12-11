import type { ApiClient } from "./client";
import { ApiFailure } from "./errors";

/*
 * Pushes to Android phones (CONTRACT, Feed top, the admin's counter and pushes,
 * 11.12.2026): the owner's own sendings from the admin, the searches people
 * wait for, and a reader's "Notify me when it's made". The website sends no
 * push to a browser; it only asks for them and shows what was made.
 */

/** Whom an owner's push goes to: the owner's own phones, one person's, or every Android phone. */
export type PushTo = "me" | "person" | "everyone";

/** What tapping the push opens; the admin only from a push to "Me". */
export type PushOpens = "home" | "community" | "list" | "admin";

/** Somebody the owner may send to, with how many phones take news from TierYourLife. */
export interface PushPerson {
  uid: string;
  name: string;
  photoUrl: string | null;
  phones: number;
}

/** "Find a person": by two letters of a name or more, or by the uid of a profile link. */
export async function findPushPeople(
  client: ApiClient,
  ask: { q: string } | { uid: string },
): Promise<PushPerson[]> {
  const answer = await client.request<{ people?: PushPerson[] }>(
    "GET",
    "/lists/admin/push/people",
    { query: "uid" in ask ? { uid: ask.uid } : { q: ask.q } },
  );
  return (answer.people ?? []).map((person) => ({
    uid: person.uid,
    name: person.name ?? "",
    photoUrl: person.photoUrl ?? null,
    phones: typeof person.phones === "number" ? person.phones : 0,
  }));
}

export type PushAudience =
  { to: "me" } | { to: "person"; uid: string } | { to: "everyone"; lang: string | null };

/** "Goes to about {n} phones", and for everybody the count's id, good for one sending. */
export interface PushPreview {
  to: PushTo;
  uid?: string;
  lang: string | null;
  devices: number;
  /** The earliest the next push to them may go: now or later. */
  nextAllowedAtMs: number;
  limits: { titleMax: number; bodyMax: number; maxDevices: number };
  /** For everybody only: sent back with the push, within ten minutes. */
  previewId?: string;
  expiresAtMs?: number;
}

export function previewPush(client: ApiClient, audience: PushAudience): Promise<PushPreview> {
  const query =
    audience.to === "person"
      ? { to: "person", uid: audience.uid }
      : audience.to === "everyone"
        ? { to: "everyone", lang: audience.lang ?? undefined }
        : { to: "me" };
  return client.request<PushPreview>("GET", "/lists/admin/push/preview", { query });
}

/** One sending as the owner wrote it. */
export interface PushMessage {
  title: string;
  body: string;
  opens: PushOpens;
  /** The list it opens, for `opens: "list"`. */
  listId?: string;
}

export interface PushSent {
  id: string;
  type: string;
  to: PushTo;
  devices: number;
  sent: number;
  failed: number;
  removed: number;
}

/**
 * Sends a push. "Me" goes as it is; one person and everybody carry the
 * owner's `confirm: true`, and everybody the preview's id as well.
 */
export function sendPush(
  client: ApiClient,
  audience: PushAudience,
  message: PushMessage,
  previewId: string | null = null,
): Promise<PushSent> {
  const body: Record<string, unknown> = {
    to: audience.to,
    title: message.title,
    body: message.body,
    opens: message.opens,
  };
  if (message.opens === "list" && message.listId !== undefined) body.listId = message.listId;
  if (audience.to === "person") body.uid = audience.uid;
  if (audience.to === "everyone") {
    if (audience.lang !== null) body.lang = audience.lang;
    if (previewId !== null) body.previewId = previewId;
  }
  if (audience.to !== "me") body.confirm = true;
  return client.request<PushSent>("POST", "/lists/admin/push", { body });
}

/** A sending kept in the history: "searchers" are those told a search of theirs was made. */
export interface PushSend {
  id: string;
  atMs: number;
  type: string;
  to: PushTo | "searchers";
  toUid?: string;
  /** The person's name now; null when Auth has none. */
  toName?: string | null;
  lang?: string;
  /** Null when the phones wrote their own words (a search made, left as it was). */
  title: string | null;
  people?: number;
  devices: number;
  sent: number;
}

/** The last twenty sendings, the newest first. */
export async function loadPushHistory(client: ApiClient): Promise<PushSend[]> {
  const answer = await client.request<{ sends?: PushSend[] }>("GET", "/lists/admin/push/history");
  return answer.sends ?? [];
}

/** Searches the account waits for, and those made that the site has not shown yet. */
export interface SearchWaits {
  waiting: { q: string; createdAtMs: number; expiresAtMs: number }[];
  ready: SearchMade[];
}

/** A search somebody waited for, made into a list. */
export interface SearchMade {
  id: string;
  q: string;
  listId: string;
  listTitle: string;
  notifiedAtMs: number;
}

export async function loadSearchWaits(client: ApiClient): Promise<SearchWaits> {
  const answer = await client.request<Partial<SearchWaits>>("GET", "/lists/search/notify");
  return { waiting: answer.waiting ?? [], ready: answer.ready ?? [] };
}

/**
 * "Notify me when it's made": `q` as typed (the backend folds it). A guest on
 * the website is refused with 403 SIGN_IN_FIRST; asking again renews the wait.
 */
export function waitForSearch(
  client: ApiClient,
  q: string,
  lang: string,
): Promise<{ q: string; expiresAtMs: number }> {
  return client.request("POST", "/lists/search/notify", { body: { q, lang } });
}

/** Cancel: none there (404) is as good as cancelled. */
export async function cancelSearchWait(client: ApiClient, q: string): Promise<void> {
  try {
    await client.request<void>("DELETE", "/lists/search/notify", { body: { q } });
  } catch (reason) {
    if (reason instanceof ApiFailure && reason.error.kind === "notFound") return;
    throw reason;
  }
}

/** The banner was shown: the made search goes. */
export function seenSearchMade(client: ApiClient, id: string): Promise<void> {
  return client.request<void>("POST", `/lists/search/notify/${encodeURIComponent(id)}/seen`);
}

/** How many people wait for these searches, and their phones that take it. */
export function previewSearchNotice(
  client: ApiClient,
  searches: readonly string[],
): Promise<{ people: number; devices: number }> {
  // The backend reads `q` once per search: ?q=a&q=b.
  const query = new URLSearchParams();
  for (const q of searches) query.append("q", q);
  return client.request("GET", `/lists/admin/search-waits/preview?${query.toString()}`);
}

export interface SearchNotice {
  /** 1–10 searches, as the backend listed them. */
  searches: readonly string[];
  listId: string;
  /** The owner's own words, or null for each phone to say it in its own language. */
  title: string | null;
  body: string | null;
}

/** Tells everybody waiting for these searches that the list is made; their waits close. */
export function sendSearchNotice(
  client: ApiClient,
  notice: SearchNotice,
): Promise<{ id: string; people: number; devices: number; sent: number }> {
  return client.request("POST", "/lists/admin/search-waits", {
    body: {
      q: [...notice.searches],
      listId: notice.listId,
      ...(notice.title === null ? {} : { title: notice.title }),
      ...(notice.body === null ? {} : { body: notice.body }),
      confirm: true,
    },
  });
}

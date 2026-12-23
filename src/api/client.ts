import { ApiFailure, parseApiError } from "./errors";

export interface TokenProviders {
  appCheckToken(): Promise<string | null>;
  /** A token good for one request, which the server spends as it checks it (QA S25). */
  limitedAppCheckToken?(): Promise<string | null>;
  /**
   * The account's token. With `existingOnly`, only an account already here:
   * none is made for the request, a guest's sign-in included.
   */
  idToken(options?: { forceRefresh?: boolean; existingOnly?: boolean }): Promise<string | null>;
}

export type Query = Record<string, string | number | boolean | undefined>;

export interface AccountAction {
  readonly uid: string;
  isCurrent(): boolean;
  idToken(forceRefresh: boolean): Promise<string>;
}

export interface RequestOptions {
  action?: AccountAction;
  query?: Query;
  body?: unknown;
  /** Time allowed for a response once authentication is ready. */
  timeoutMs?: number;
  /**
   * "reader" for what the proxy lets anybody read with App Check alone (Proxy,
   * 28.11.2026): the account's token when one is here, and none when there is
   * nobody yet, so a new visitor's first page does not wait on a guest's
   * sign-in. Turned away anyway (an older proxy), it is asked again as "user".
   */
  auth?: "user" | "appCheckOnly" | "reader";
  /** "limited" for a request the server lets through once per token: a new ranking. */
  appCheck?: "session" | "limited";
  /**
   * How long the App Check token may be waited for, in ms. Past it the request
   * goes without one and the server says so at once (APP_UNVERIFIED): a
   * browser whose check hangs, behind a blocker, waited 10 to 20 s for an
   * error before (audit A1).
   */
  appCheckWaitMs?: number;
  /**
   * Lets the request outlive the page (`fetch` keepalive): the usage
   * statistics sent as a tab goes out of sight or closes.
   */
  keepalive?: boolean;
  /** Headers of this request's own, over those every request carries. */
  headers?: Readonly<Record<string, string>>;
  /** The caller no longer wants the answer: the request is given up (a search typed past). */
  signal?: AbortSignal;
}

/** Given up when either is: the caller's signal or the request's own time. */
function eitherOf(given: AbortSignal | undefined, timeout: AbortSignal): AbortSignal {
  if (given === undefined) return timeout;
  if (typeof AbortSignal.any === "function") return AbortSignal.any([given, timeout]);
  const both = new AbortController();
  for (const one of [given, timeout]) {
    if (one.aborted) both.abort(one.reason);
    else one.addEventListener("abort", () => both.abort(one.reason), { once: true });
  }
  return both.signal;
}

/** The token, or null once `ms` have gone by; the check goes on in the background and is kept. */
const within = <T>(token: Promise<T | null>, ms: number | undefined): Promise<T | null> =>
  ms === undefined
    ? token
    : Promise.race([
        token,
        new Promise<null>((resolve) => {
          setTimeout(() => resolve(null), ms);
        }),
      ]);

export type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export interface ApiClient {
  request<T>(method: Method, path: string, options?: RequestOptions): Promise<T>;
}

export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

/**
 * How long one request may hang before it reads as offline. A connection that
 * stalls rather than drops would otherwise leave a page loading for good, with
 * no Try again to press.
 */
export const REQUEST_TIMEOUT_MS = 20_000;

interface ClientOptions extends TokenProviders {
  fetch?: FetchLike;
  timeoutMs?: number;
  /** Headers every request carries, read as it goes: the site's version and language for the statistics. */
  clientHeaders?: () => Record<string, string>;
}

function urlOf(path: string, query: Query | undefined): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value === undefined || value === false) continue;
    params.set(key, value === true ? "1" : String(value));
  }
  const search = params.toString();
  return search ? `${path}?${search}` : path;
}

export function createApiClient({
  fetch = (input, init) => globalThis.fetch(input, init),
  appCheckToken,
  limitedAppCheckToken,
  idToken,
  timeoutMs = REQUEST_TIMEOUT_MS,
  clientHeaders = () => ({}),
}: ClientOptions): ApiClient {
  async function headersFor(
    options: RequestOptions,
    forceRefresh: boolean,
  ): Promise<Record<string, string>> {
    const headers: Record<string, string> = {
      ...clientHeaders(),
      ...options.headers,
      Accept: "application/json",
    };
    if (options.body !== undefined) headers["Content-Type"] = "application/json";
    // Both tokens at once: on a first request each can cost a round trip or
    // more (reCAPTCHA and the App Check exchange; a guest's sign-in), and
    // one after the other they kept "Saving your ranking…" up for both. App
    // Check is asked first, so it is set up before a guest's sign-in goes out.
    // A missing token still lets the request go: the server names the refusal.
    // A one-use token is fetched afresh for each send, a retry included.
    const [appCheck, token] = await Promise.all([
      within(
        options.appCheck === "limited" && limitedAppCheckToken !== undefined
          ? limitedAppCheckToken()
          : appCheckToken(),
        options.appCheckWaitMs,
      ),
      options.action
        ? options.action.idToken(forceRefresh)
        : options.auth === "appCheckOnly"
          ? null
          : idToken(
              options.auth === "reader" && !forceRefresh
                ? { existingOnly: true }
                : { forceRefresh },
            ),
    ]);
    if (appCheck) headers["X-Firebase-AppCheck"] = appCheck;
    if (token) headers.Authorization = `Bearer ${token}`;
    return headers;
  }

  async function send(
    method: Method,
    path: string,
    options: RequestOptions,
    forceRefresh: boolean,
  ): Promise<Response> {
    const checkAccount = () => {
      if (options.action && !options.action.isCurrent())
        throw new ApiFailure({ kind: "notSignedIn" });
    };
    checkAccount();
    const init: RequestInit = {
      method,
      headers: await headersFor(options, forceRefresh),
      signal: eitherOf(options.signal, AbortSignal.timeout(options.timeoutMs ?? timeoutMs)),
    };
    if (options.keepalive === true) init.keepalive = true;
    if (options.body !== undefined) init.body = JSON.stringify(options.body);
    checkAccount();
    try {
      return await fetch(urlOf(path, options.query), init);
    } catch {
      throw new ApiFailure({ kind: "offline" });
    }
  }

  return {
    async request<T>(method: Method, path: string, options: RequestOptions = {}): Promise<T> {
      let response = await send(method, path, options, false);
      if (!response.ok) {
        const error = parseApiError(
          response.status,
          await response.text(),
          response.headers.get("Retry-After"),
        );
        if (error.kind !== "unauthenticated" || options.auth === "appCheckOnly") {
          throw new ApiFailure(error);
        }
        response = await send(method, path, options, true);
        if (!response.ok) {
          throw new ApiFailure(
            parseApiError(
              response.status,
              await response.text(),
              response.headers.get("Retry-After"),
            ),
          );
        }
      }
      if (response.status === 204) return undefined as T;
      return (await response.json()) as T;
    },
  };
}

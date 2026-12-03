import type { AccountAction, ApiClient } from "./client";

/**
 * Puts the name and face from the ID token onto every list the account
 * published; the token has to be fresh, so the caller refreshes it first.
 */
export function refreshPublishedAuthor(client: ApiClient): Promise<{ updated: number }> {
  return client.request<{ updated: number }>("PATCH", "/lists");
}

/**
 * Everything the backend holds about the account, and the account itself,
 * gone: boards, published lists and their pictures, follows, the Auth user.
 * Only the account that confirmed it: the request and its retry carry that
 * sign-in's token, and neither goes once somebody else is signed in here
 * (audit WB01, W01, 03.12).
 */
export function eraseMyAccount(client: ApiClient, action: AccountAction): Promise<void> {
  return client.request<void>("DELETE", "/boards/account", { action });
}

export interface AdoptedGuest {
  credits: number | null;
  moved: boolean;
}

/** Carries what a guest had over to the account that was just signed into instead. */
export function carryGuest(client: ApiClient, guestToken: string): Promise<AdoptedGuest> {
  return client.request<AdoptedGuest>("POST", "/adoptGuestCredits", { body: { guestToken } });
}

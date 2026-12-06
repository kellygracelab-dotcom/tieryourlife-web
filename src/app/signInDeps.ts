import { claimKeptRankings } from "../features/ranking/claim";
import { carryGuest } from "../lib/api";
import { isInAppBrowser } from "../lib/inAppBrowser";
import { sessionStash, type SignInDeps } from "../lib/signIn";
import { localStorageStore } from "../lib/storage";

export const signInDeps: SignInDeps = {
  carry: carryGuest,
  keep: (uid) => claimKeptRankings(localStorageStore, uid),
  stash: sessionStash,
  inApp: () => isInAppBrowser(navigator.userAgent),
};

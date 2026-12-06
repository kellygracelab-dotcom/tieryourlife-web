import { getApps, initializeApp, type FirebaseApp } from "firebase/app";
import {
  getLimitedUseToken,
  getToken,
  initializeAppCheck,
  ReCaptchaEnterpriseProvider,
  type AppCheck,
} from "firebase/app-check";
import {
  browserLocalPersistence,
  browserPopupRedirectResolver,
  connectAuthEmulator,
  indexedDBLocalPersistence,
  initializeAuth,
  signInAnonymously,
  signOut,
  type Auth,
  type User,
} from "firebase/auth";
import type { FirebaseStorage } from "firebase/storage";
import type { TokenProviders } from "../api/client";
import {
  authEmulatorPort,
  EMULATOR_HOST,
  EMULATOR_PROJECT,
  storageEmulatorPort,
} from "./emulators";
import { readEnv, type Env } from "./env";
import { needsRedirectResolver } from "./redirectPage";
import { authDomainFor, firebaseConfig } from "./firebaseConfig";

let app: FirebaseApp | undefined;
let auth: Auth | undefined;
let appCheck: AppCheck | null | undefined;
let storageOnEmulator = false;

// The smokes give a key Google refuses, so a request no fixture answers fails
// instead of making a real guest in the live project.
const projectConfig = {
  ...firebaseConfig,
  ...(import.meta.env.VITE_FIREBASE_API_KEY
    ? { apiKey: import.meta.env.VITE_FIREBASE_API_KEY }
    : {}),
  authDomain: authDomainFor(typeof location === "undefined" ? "" : location.hostname),
};

export function getFirebaseApp(): FirebaseApp {
  app ??=
    getApps()[0] ??
    initializeApp(
      import.meta.env.VITE_EMULATORS === "1"
        ? {
            ...projectConfig,
            projectId: EMULATOR_PROJECT,
            authDomain: `${EMULATOR_PROJECT}.firebaseapp.com`,
            storageBucket: `${EMULATOR_PROJECT}.appspot.com`,
          }
        : projectConfig,
    );
  return app;
}

// The same persistence getAuth() would set up, without its popup-and-redirect
// resolver: with the resolver in place the SDK fetched apis.google.com/js/api.js
// on every page a phone opened, to look for a redirect that had not happened.
// A deliberate redirect initializes its resolver on that page to persist a linked guest.
export function getFirebaseAuth(): Auth {
  if (auth === undefined) {
    appCheckFor(readEnv());
    auth = initializeAuth(getFirebaseApp(), {
      persistence: [indexedDBLocalPersistence, browserLocalPersistence],
      ...(needsRedirectResolver() ? { popupRedirectResolver: browserPopupRedirectResolver } : {}),
    });
    if (import.meta.env.VITE_EMULATORS === "1") {
      connectAuthEmulator(auth, `http://${EMULATOR_HOST}:${authEmulatorPort()}`, {
        disableWarnings: true,
      });
    }
  }
  return auth;
}

/**
 * How long an upload keeps retrying before it fails. The SDK's own is ten
 * minutes, all of them with the new face already in the header and nothing
 * said; a minute is long enough for a picture over a slow line.
 */
export const UPLOAD_RETRY_MS = 60_000;

/**
 * The bucket for that app. Its SDK is fetched with the first picture that
 * needs it, not with the page: most visits never upload or look one up.
 */
export async function getFirebaseStorage(): Promise<FirebaseStorage> {
  appCheckFor(readEnv());
  const sdk = await import("firebase/storage");
  const storage = sdk.getStorage(getFirebaseApp());
  if (import.meta.env.VITE_EMULATORS === "1" && !storageOnEmulator) {
    sdk.connectStorageEmulator(storage, EMULATOR_HOST, storageEmulatorPort());
    storageOnEmulator = true;
  }
  storage.maxUploadRetryTime = UPLOAD_RETRY_MS;
  return storage;
}

function appCheckFor(env: Env): AppCheck | null {
  if (appCheck !== undefined) return appCheck;
  // Localhost is not on the reCAPTCHA key's domains, so in development App
  // Check runs only through a registered debug token.
  const missingDebugToken = env.isDev && env.appCheckDebugToken === null;
  if (env.recaptchaSiteKey === null || missingDebugToken) {
    appCheck = null;
    return appCheck;
  }
  if (env.isDev && env.appCheckDebugToken !== null) {
    (self as { FIREBASE_APPCHECK_DEBUG_TOKEN?: string }).FIREBASE_APPCHECK_DEBUG_TOKEN =
      env.appCheckDebugToken;
  }
  appCheck = initializeAppCheck(getFirebaseApp(), {
    provider: new ReCaptchaEnterpriseProvider(env.recaptchaSiteKey),
    isTokenAutoRefreshEnabled: true,
  });
  return appCheck;
}

/*
 * The first token waits on reCAPTCHA Enterprise: its script, then its check,
 * about two seconds in a browser new to the site (Coordinator, 27.11). Asked
 * for as soon as this module is here, it runs while the app's own code still
 * loads, and the first request finds it ready or nearly. The check itself is
 * the same; a refusal is left for that request to meet.
 */
export function warmAppCheck(env: Env = readEnv()): void {
  const check = appCheckFor(env);
  if (check !== null) void getToken(check).catch(() => undefined);
}

export async function getAppCheckToken(env: Env = readEnv()): Promise<string | null> {
  const check = appCheckFor(env);
  if (check === null) return null;
  try {
    return (await getToken(check)).token;
  } catch {
    return null;
  }
}

/** A token the server may accept once, for a request that costs something (QA S25). */
export async function getLimitedAppCheckToken(env: Env = readEnv()): Promise<string | null> {
  const check = appCheckFor(env);
  if (check === null) return null;
  try {
    return (await getLimitedUseToken(check)).token;
  } catch {
    return null;
  }
}

// A guest's sign-in on its way: the first visit's requests start together,
// and each signing in on its own made one guest each (two per visitor).
let guestSignIn: Promise<User> | undefined;

// Persisted sign-ins arrive a moment after the page loads; asking before that
// would mint a fresh guest on every visit. With `existingOnly` (a read the
// proxy answers anybody) only an account already here: the guest is made all
// the same, as it always was on a first visit, but the read does not wait for it.
async function currentUser(on: Auth, existingOnly = false): Promise<User | null> {
  await on.authStateReady();
  if (on.currentUser !== null) return on.currentUser;
  guestSignIn ??= signInAnonymously(on)
    .then((credential) => credential.user)
    .finally(() => {
      guestSignIn = undefined;
    });
  if (existingOnly) {
    guestSignIn.catch(() => undefined);
    return null;
  }
  return guestSignIn;
}

export async function getIdToken(
  options: { forceRefresh?: boolean; existingOnly?: boolean } = {},
): Promise<string | null> {
  try {
    const user = await currentUser(getFirebaseAuth(), options.existingOnly === true);
    if (user === null) return null;
    return await user.getIdToken(options.forceRefresh ?? false);
  } catch {
    return null;
  }
}

export async function signOutToGuest(): Promise<void> {
  const signedIn = getFirebaseAuth();
  await signOut(signedIn);
  await signInAnonymously(signedIn);
}

export const tokenProviders: TokenProviders = {
  appCheckToken: () => getAppCheckToken(),
  limitedAppCheckToken: () => getLimitedAppCheckToken(),
  idToken: (options) => getIdToken(options),
};

export function resetFirebaseForTests(): void {
  app = undefined;
  appCheck = undefined;
  auth = undefined;
  guestSignIn = undefined;
  storageOnEmulator = false;
}

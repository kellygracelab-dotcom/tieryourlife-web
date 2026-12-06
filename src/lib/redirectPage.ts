import type { SignInOutcome } from "./signIn";

export const SIGN_IN_TAB_PATH = "/signin/desktop";
const intent = "tyl:signin:in-place";

function phase(): string | null {
  try {
    return sessionStorage.getItem(intent);
  } catch {
    return null;
  }
}

// Firebase must have its redirect resolver at initialization to persist a
// linked guest. Loading it only for a requested redirect keeps ordinary
// mobile visits free of Google's extra iframe.
export const needsRedirectResolver = () =>
  location.pathname === SIGN_IN_TAB_PATH || phase() !== null;

export async function redirectInPlace(): Promise<SignInOutcome> {
  try {
    sessionStorage.setItem(intent, "start");
    window.location.reload();
    return { kind: "redirecting" };
  } catch {
    return { kind: "failed", code: "auth/web-storage-unsupported" };
  }
}

let pending: Promise<SignInOutcome | null> | undefined;
export function onRedirectBoot(
  redirect: () => Promise<SignInOutcome>,
  complete: () => Promise<SignInOutcome | null>,
): Promise<SignInOutcome | null> {
  if (pending) return pending;
  const state = phase();
  if (state === null) return complete();
  pending = (async () => {
    try {
      if (state === "start") {
        sessionStorage.setItem(intent, "return");
        const outcome = await redirect();
        if (outcome.kind !== "redirecting") sessionStorage.removeItem(intent);
        return outcome;
      }
      sessionStorage.removeItem(intent);
      return await complete();
    } catch {
      return { kind: "failed", code: "auth/web-storage-unsupported" } as const;
    }
  })().finally(() => {
    pending = undefined;
  });
  return pending;
}

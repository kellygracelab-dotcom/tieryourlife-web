import { SIGN_IN_TAB_PATH } from "./redirectPage";
import type { Account } from "./account";
import type { SignInOutcome } from "./signIn";

export interface TabChoices {
  here(): void;
  cancel(): void;
}

export const isDesktopSignIn = () =>
  typeof window.matchMedia === "function" &&
  window.matchMedia("(hover: hover) and (pointer: fine)").matches;

const channelName = (id: string) => "tyl:signin-tab:" + id;
let active: Promise<SignInOutcome> | null = null;

// Only an attempt id and fixed status words cross tabs. Firebase's own
// persistence supplies the identity to both pages, including same-uid links.
export function signInInTab(
  show: (choices: TabChoices | null) => void,
  redirect: () => Promise<SignInOutcome>,
  account: () => Account,
): Promise<SignInOutcome> {
  if (active) return active;
  let id: string;
  let channel: BroadcastChannel;
  try {
    id = crypto.randomUUID();
    channel = new BroadcastChannel(channelName(id));
  } catch {
    return redirect();
  }
  active = new Promise<SignInOutcome>((resolve) => {
    let timer: number | undefined;
    const finish = (outcome: SignInOutcome | Promise<SignInOutcome>) => {
      window.clearTimeout(timer);
      window.removeEventListener("pagehide", cancel);
      channel.close();
      show(null);
      resolve(outcome);
    };
    const cancel = () => finish({ kind: "cancelled" });
    const confirmSession = (switched: boolean, until: number) => {
      if (account().kind === "signedIn") finish({ kind: "signedIn", switched });
      else if (Date.now() >= until) finish({ kind: "failed", code: "auth/network-request-failed" });
      else timer = window.setTimeout(() => confirmSession(switched, until), 200);
    };
    channel.onmessage = ({ data }) => {
      if (data === "ready") channel.postMessage("continue");
      else if (data === "linked" || data === "switched") {
        window.clearTimeout(timer);
        confirmSession(data === "switched", Date.now() + 15000);
      } else if (data === "cancelled") cancel();
      else if (data === "failed") finish({ kind: "failed", code: "auth/internal-error" });
    };
    window.addEventListener("pagehide", cancel);
    show({ here: () => finish(redirect()), cancel });
    try {
      // No popup features or opener. A null return is normal with noopener,
      // even when the tab opened. The board therefore always offers a way back.
      window.open(SIGN_IN_TAB_PATH + "#" + id, "_blank", "noopener,noreferrer");
    } catch {
      finish(redirect());
    }
  }).finally(() => {
    active = null;
  });
  return active;
}

// The board must still be waiting, both before leaving for Google and on
// return. A bookmark, cancelled attempt or old copy of the URL cannot start it.
export async function runSignInTab(
  id: string,
  redirect: () => Promise<SignInOutcome>,
  complete: () => Promise<SignInOutcome | null>,
): Promise<void> {
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) return;
  const channel = new BroadcastChannel(channelName(id));
  const stage = channelName(id);
  try {
    const wanted = await new Promise<boolean>((resolve) => {
      const timeout = window.setTimeout(() => resolve(false), 10000);
      channel.onmessage = ({ data }) => {
        if (data === "continue") {
          window.clearTimeout(timeout);
          resolve(true);
        }
      };
      channel.postMessage("ready");
    });
    if (!wanted) return;
    const returning = sessionStorage.getItem(stage) === "return";
    sessionStorage.setItem(stage, "return");
    const outcome = returning ? await complete() : await redirect();
    if (outcome?.kind === "redirecting") return;
    sessionStorage.removeItem(stage);
    if (outcome?.kind === "signedIn") channel.postMessage(outcome.switched ? "switched" : "linked");
    else channel.postMessage(outcome?.kind === "failed" ? "failed" : "cancelled");
  } catch {
    channel.postMessage("failed");
  } finally {
    channel.close();
  }
}

import type { AccountAction } from "../api/client";
import { ApiFailure, errorOf } from "../api/errors";
import { rulesAccepted, type RulesState } from "../api/rules";
import { type KeyValueStore, localStorageStore } from "./storage";

/**
 * The rules for public content before anything of one's own reaches other
 * people (audit WB10, Play 2.1; CONTRACT, Rules for public content). Once
 * the server requires them, the first public contribution from the site (a list, its Update, a ranking,
 * the name and face on one's lists, a topic or section proposed) shows the rules in
 * force, and goes only once the person accepts them; the account keeps the
 * version, the phone's acceptance included. A refusal for them, once the
 * server asks, shows them too and sends the request again. Reading,
 * private boards and everything else never wait for them.
 */

/**
 * Accepts, for the account, the version the person was shown last; a
 * failure is thrown, and a newer version in force (RULES_CHANGED) becomes
 * the one shown, to be accepted with the next press.
 */
export type AcceptShown = () => Promise<void>;

/**
 * Shows the rules and answers true once the person accepted them and the
 * account keeps them (through `accept`), false when they chose not to.
 */
export type AskRules = (rules: RulesState, accept: AcceptShown) => Promise<boolean>;

export interface RulesDeps {
  load: (action?: AccountAction) => Promise<RulesState | null>;
  accept: (version: string, action?: AccountAction) => Promise<RulesState | null>;
  /** The signed-in account here now, for a call made without an action; null for a guest. */
  currentUid: () => string | null;
  store?: KeyValueStore;
}

/** The version each account was last known here to have accepted. */
const acceptedKey = (uid: string) => `tyl:rules@${uid}`;

let asker: AskRules | null = null;

/** The page's dialog for the rules; the one mounted last asks. */
export function setRulesAsker(ask: AskRules | null): void {
  asker = ask;
}

const refused = (rules: RulesState | null) => new ApiFailure({ kind: "rulesNotAccepted", rules });

/** Shown, accepted and kept: true once the account has the rules in force. */
async function askAndAccept(
  rules: RulesState,
  uid: string,
  deps: RulesDeps,
  action: AccountAction | undefined,
): Promise<boolean> {
  if (asker === null) return false;
  let shown = rules;
  const accept: AcceptShown = async () => {
    try {
      const kept = await deps.accept(shown.version, action);
      (deps.store ?? localStorageStore).write(acceptedKey(uid), kept?.version ?? shown.version);
    } catch (reason: unknown) {
      const error = errorOf(reason);
      // Another version came into force while these were read: that one is accepted next.
      if (error.kind === "rulesChanged" && error.rules !== null) shown = error.rules;
      throw reason;
    }
  };
  return asker(rules, accept);
}

/** Accounts the server did not yet ask for the rules, for this page's life. */
const notRequired = new WeakMap<KeyValueStore, Set<string>>();
const notAskedYet = (store: KeyValueStore): Set<string> => {
  let accounts = notRequired.get(store);
  if (accounts === undefined) notRequired.set(store, (accounts = new Set()));
  return accounts;
};

/** The account has accepted the rules in force, asking the person when it has not. */
async function ensureRules(
  uid: string,
  deps: RulesDeps,
  action: AccountAction | undefined,
): Promise<void> {
  const store = deps.store ?? localStorageStore;
  if (store.read(acceptedKey(uid)) !== null || notAskedYet(store).has(uid)) return;
  // Unread (a server that does not say them yet, or a failure): the
  // contribution goes, and the server's refusal shows them if it needs them.
  const rules = await deps.load(action).catch(() => null);
  if (rules === null) return;
  if (rulesAccepted(rules)) {
    store.write(acceptedKey(uid), rules.version);
    return;
  }
  // Not required yet: nobody is stopped before the server asks for them;
  // its refusal, once it does, shows them (withRules).
  if (!rules.required) {
    notAskedYet(store).add(uid);
    return;
  }
  if (!(await askAndAccept(rules, uid, deps, action))) throw refused(rules);
}

/**
 * A public contribution: sent once the account has accepted the rules, and
 * sent again, once, after the person accepts them on the server's refusal.
 * A guest's goes as it is; the server turns guests away on its own.
 */
export async function withRules<T>(
  send: () => Promise<T>,
  deps: RulesDeps,
  action?: AccountAction,
  /**
   * False for what goes on its own after something else (the name and face
   * put on one's lists after a rename): the rules show only if the server
   * asks for them, never in the middle of an unrelated change.
   */
  askFirst = true,
): Promise<T> {
  const uid = action?.uid ?? deps.currentUid();
  if (uid === null) return send();
  if (askFirst) await ensureRules(uid, deps, action);
  try {
    return await send();
  } catch (reason: unknown) {
    const error = errorOf(reason);
    if (error.kind !== "rulesNotAccepted" || error.rules === null) throw reason;
    // A newer version came into force, or this device was wrong about it.
    (deps.store ?? localStorageStore).remove(acceptedKey(uid));
    if (!(await askAndAccept(error.rules, uid, deps, action))) throw reason;
    return send();
  }
}

/** An account deleted, or a version that is no longer the one known: asked afresh next time. */
export function forgetRulesOf(uid: string, store: KeyValueStore = localStorageStore): void {
  store.remove(acceptedKey(uid));
}

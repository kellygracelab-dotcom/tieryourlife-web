import { useEffect, useState } from "react";
import { errorOf } from "../../api/errors";
import type { SearchWaits } from "../../api/push";
import { useSession } from "../../app/session";
import { cancelSearchWait, loadSearchWaits, waitForSearch } from "../../lib/api";
import { strings } from "../../strings";
import { Button } from "../../ui/Button";
import "./asked.css";

export interface NotifyMeDeps {
  /** The account's own waits: whether it waits for this search already. */
  load: () => Promise<SearchWaits>;
  wait: (q: string) => Promise<unknown>;
  cancel: (q: string) => Promise<void>;
}

const notifyMeDeps: NotifyMeDeps = {
  load: loadSearchWaits,
  wait: waitForSearch,
  cancel: cancelSearchWait,
};

/** A search as the backend keeps it, near enough to know it again: lower case, words by single spaces. */
export const foldedSearch = (q: string): string =>
  q
    .normalize("NFC")
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .join(" ");

type State = "idle" | "busy" | "waiting";

/**
 * "Notify me when it’s made" under an empty search (Designer's brief of 11.12,
 * evening, П4): kept only when pressed, for a signed-in account, whose Android
 * phones are told and whose next visit here shows a banner. A guest is offered
 * the sign-in first; the backend's SIGN_IN_FIRST says the same.
 */
export function NotifyMe({ q, deps = notifyMeDeps }: { q: string; deps?: NotifyMeDeps }) {
  const { account, signIn } = useSession();
  const uid = account?.kind === "signedIn" ? account.uid : null;
  const [state, setState] = useState<State>("idle");
  const [trouble, setTrouble] = useState<string | null>(null);
  const [signInFirst, setSignInFirst] = useState(false);

  // Asked already, on another visit or another device: said so at once.
  const { load } = deps;
  useEffect(() => {
    if (uid === null) return;
    let current = true;
    load().then(
      (waits) => {
        const asked = foldedSearch(q);
        if (current && waits.waiting.some((one) => foldedSearch(one.q) === asked)) {
          setState((now) => (now === "idle" ? "waiting" : now));
        }
      },
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [uid, q, load]);

  if (account === null) return null;

  const ask = () => {
    setState("busy");
    setTrouble(null);
    deps.wait(q).then(
      () => setState("waiting"),
      (reason: unknown) => {
        setState("idle");
        const error = errorOf(reason);
        if (error.kind === "notSignedIn" || error.kind === "unauthenticated") {
          setSignInFirst(true);
        } else if (error.kind === "tooManyRequests") {
          setTrouble(strings.push.tooManyWaits);
        } else if (error.kind === "invalid") {
          setTrouble(strings.push.notKept);
        } else {
          setTrouble(strings.push.notifyFailed);
        }
      },
    );
  };

  const cancel = () => {
    setState("busy");
    setTrouble(null);
    deps.cancel(q).then(
      () => setState("idle"),
      () => {
        setState("waiting");
        setTrouble(strings.push.notifyFailed);
      },
    );
  };

  // The sign-in is the reason: once it went through, the wait is asked for at once.
  const signInThenAsk = () => {
    setState("busy");
    signIn().then(
      (outcome) => {
        if (outcome.kind === "signedIn") {
          setSignInFirst(false);
          ask();
        } else {
          setState("idle");
        }
      },
      () => setState("idle"),
    );
  };

  const guest = uid === null || signInFirst;
  return (
    <div className="asked" role="group" aria-label={strings.push.notifyMe}>
      <p className="asked__note">{strings.push.emptyNote}</p>
      {guest ? (
        <Button variant="text" icon="mail" onClick={signInThenAsk} disabled={state === "busy"}>
          {strings.push.signInToBeNotified}
        </Button>
      ) : state === "waiting" ? (
        <p className="asked__waiting" role="status">
          <span>{strings.push.willLetYouKnow}</span>
          <span aria-hidden="true"> · </span>
          <button type="button" className="asked__cancel" onClick={cancel}>
            {strings.push.cancel}
          </button>
        </p>
      ) : (
        <Button variant="tonal" icon="mail" onClick={ask} disabled={state === "busy"}>
          {strings.push.notifyMe}
        </Button>
      )}
      {trouble !== null && (
        <p className="asked__trouble" role="alert">
          {trouble}
        </p>
      )}
    </div>
  );
}

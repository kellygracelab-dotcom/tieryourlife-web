import { useEffect, useState, useSyncExternalStore } from "react";
import { useSession } from "../../app/session";
import { useBoardSync } from "./boardSync";

/**
 * How long a board not here is waited for at most. Every request of the run
 * gives up on its own after 20 s, but a run also waits for its turn behind
 * another tab's (oneTab.ts); a board that comes later still opens.
 */
export const BOARD_WAIT_MS = 60_000;

const onConnection = (changed: () => void) => {
  window.addEventListener("online", changed);
  window.addEventListener("offline", changed);
  return () => {
    window.removeEventListener("online", changed);
    window.removeEventListener("offline", changed);
  };
};
const isOnline = () => navigator.onLine;

/**
 * Whether a board this browser does not hold may still come: nobody has said
 * who is here yet, or the account's boards have not been read on this visit.
 * It said "List not found" meanwhile, for seconds on a phone, of a list that
 * was there (CI, 23.12). Not offline, nor for good.
 */
export function useBoardOnItsWay(missing: boolean): boolean {
  const { account } = useSession();
  const sync = useBoardSync();
  const online = useSyncExternalStore(onConnection, isOnline);
  const waiting =
    missing && online && (account === null || (sync.signedIn && sync.backUp && !sync.settled));
  const [givenUp, setGivenUp] = useState(false);
  useEffect(() => {
    if (!waiting) return;
    const timer = setTimeout(() => setGivenUp(true), BOARD_WAIT_MS);
    return () => clearTimeout(timer);
  }, [waiting]);
  return waiting && !givenUp;
}

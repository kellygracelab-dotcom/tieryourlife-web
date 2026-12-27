import { errorOf } from "../../api/errors";
import type { PublishedList } from "../../api/types";

/** What the server said of a list: it is there and whose, or it is gone. */
type Told = { authorUid: string } | "gone";

/**
 * What was told of the begun lists, for the visit: Your lists opened again asks
 * nothing twice, and draws no row only to take it away once more.
 */
let told: ReadonlyMap<string, Told> = new Map();
const asked = new Set<string>();
const listeners = new Set<() => void>();
export const subscribeTold = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
export const toldNow = () => told;

/** The list is read as nobody's opening of it. No answer says nothing, and the next visit to the page asks again. */
export function askWhetherThere(
  listId: string,
  load: (id: string) => Promise<PublishedList>,
): void {
  if (asked.has(listId)) return;
  asked.add(listId);
  const tell = (what: Told) => {
    told = new Map(told).set(listId, what);
    listeners.forEach((listener) => listener());
  };
  load(listId).then(
    ({ authorUid }) => tell({ authorUid }),
    (reason: unknown) => {
      if (errorOf(reason).kind === "notFound") tell("gone");
      else asked.delete(listId);
    },
  );
}

/** A test is a visit. */
export function forgetToldForTests(): void {
  told = new Map();
  asked.clear();
}

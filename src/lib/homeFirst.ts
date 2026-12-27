import { useSyncExternalStore } from "react";

/*
 * Community's first screen before App Check (Danylo's yes, 27.11.2026): the
 * site's function reads the sections' tiles, people's newest lists and
 * Popular's first page as the proxy gives them to a guest, and Hosting asks
 * for them with the page itself (firebase.json, Link: preload). The front
 * page draws them at once; the live answers take their place as before.
 *
 * Small on purpose: this is in the first script, so nothing here waits on
 * the app's code. What it holds is checked where it is drawn.
 */

export const HOME_FIRST_URL = "/api/home";
/** Older than this it is not drawn: the live feed has long been asked for by then. */
export const HOME_FIRST_FOR_MS = 2 * 60 * 1000;

/** As long as a failed read waits for it: a trouble said sooner was swapped for lists a moment later (28.12.2026). */
export const HOME_FIRST_WAIT_MS = 8 * 1000;

export interface HomeFirstAnswer {
  sections: unknown;
  fresh: unknown;
  popular: unknown;
}

let answer: HomeFirstAnswer | null = null;
let askedAt: number | null = null;
let spent = false;
/** Asked for, and neither come nor given up on. */
let pending = false;
const listeners = new Set<() => void>();

/**
 * Asks once, on the front page only: the same request the page's Link header
 * started, so the browser hands over what it already has.
 */
export function askHomeFirst(
  fetchImpl: typeof fetch = fetch,
  now: () => number = Date.now,
): Promise<void> {
  if (askedAt !== null) return Promise.resolve();
  askedAt = now();
  pending = true;
  const giveUp = setTimeout(() => settle(null), HOME_FIRST_WAIT_MS);
  // One that comes after it was given up on is drawn all the same.
  const settle = (came: HomeFirstAnswer | null) => {
    clearTimeout(giveUp);
    if (spent || (came === null && !pending)) return;
    pending = false;
    answer = came;
    listeners.forEach((listener) => listener());
  };
  return fetchImpl(HOME_FIRST_URL)
    .then((response) => (response.ok ? (response.json() as Promise<unknown>) : null))
    .then(
      (body) => {
        if (body === null || typeof body !== "object") return settle(null);
        const { sections, fresh, popular } = body as Partial<HomeFirstAnswer>;
        settle({ sections, fresh, popular });
      },
      () => settle(null),
    );
}

/** What came, while it may still be drawn. */
export function homeFirst(now: number = Date.now()): HomeFirstAnswer | null {
  if (spent || answer === null || askedAt === null) return null;
  return now - askedAt < HOME_FIRST_FOR_MS ? answer : null;
}

/** A list changed from here, or the visit moved on: nothing of it is drawn again. */
export function spendHomeFirst(): void {
  if (spent) return;
  spent = true;
  pending = false;
  answer = null;
  listeners.forEach((listener) => listener());
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export function useHomeFirst(): HomeFirstAnswer | null {
  return useSyncExternalStore(
    subscribe,
    () => homeFirst(),
    () => null,
  );
}

/** Whether it may still come soon: what failed meanwhile is not said yet. */
export function useHomeFirstPending(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => pending,
    () => false,
  );
}

export function resetHomeFirstForTests(): void {
  answer = null;
  askedAt = null;
  spent = false;
  pending = false;
  listeners.clear();
}

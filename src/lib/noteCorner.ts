import { useSyncExternalStore } from "react";
import { cornerChoiceOf, type CornerChoice } from "../api/settings";
import { localStorageStore, type KeyValueStore } from "./storage";

/**
 * Whether a card with the person's own words wears its folded corner: on
 * until turned off (TASK of 02.01.2027). The account keeps the choice, the
 * same on the phone. The page's root wears it as `data-note-corner="off"`,
 * so a board drawn anywhere follows without being told (as cardNames.ts).
 */
export const CORNER_KEY = "tyl:note-corner";

let store: KeyValueStore = localStorageStore;
const listeners = new Set<() => void>();
const chosenListeners = new Set<(choice: CornerChoice) => void>();

/** The choice this device keeps, or null when none was ever made. */
export function readCorner(): CornerChoice | null {
  try {
    const kept = store.read(CORNER_KEY);
    return kept === null ? null : cornerChoiceOf(JSON.parse(kept));
  } catch {
    return null;
  }
}

function mark(on: boolean): void {
  if (typeof document === "undefined") return;
  if (on) delete document.documentElement.dataset.noteCorner;
  else document.documentElement.dataset.noteCorner = "off";
}

let shown = readCorner()?.shown ?? true;
mark(shown);

/** Keeps a choice on this device, draws it and tells whoever shows it. */
export function keepCorner(choice: CornerChoice): void {
  store.write(CORNER_KEY, JSON.stringify(choice));
  shown = choice.shown;
  mark(shown);
  listeners.forEach((listener) => listener());
}

/** The person turns it: kept, drawn at once, and said to the account. */
export function chooseCorner(on: boolean, now: number = Date.now()): void {
  const choice: CornerChoice = { shown: on, changedAt: now };
  keepCorner(choice);
  chosenListeners.forEach((listener) => listener(choice));
}

/** Hears each choice the person makes here, for the account to keep it. */
export function subscribeToCornerChoices(listener: (choice: CornerChoice) => void): () => void {
  chosenListeners.add(listener);
  return () => void chosenListeners.delete(listener);
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export function useNoteCorner(): [boolean, (on: boolean) => void] {
  const on = useSyncExternalStore(
    subscribe,
    () => shown,
    () => shown,
  );
  return [on, chooseCorner];
}

/** Tests keep the choice in a store of their own; null puts the browser's back. */
export function useCornerStoreForTests(test: KeyValueStore | null): void {
  store = test ?? localStorageStore;
  shown = readCorner()?.shown ?? true;
  mark(shown);
}

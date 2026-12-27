import { useEffect, useState } from "react";
import { summaryOf } from "../api/lists";
import type { ListSummary } from "../api/types";
import { currentLocale } from "../strings";
import { preloadedListEnd } from "./preload";

/*
 * What stands under a house list's board: a few words about it, and lists
 * like it. The page brings both (functions/src/listEnd.ts); a list opened from
 * another page, one in a language the page did not come in, or a page sent
 * before the lists were read asks the site's function for them, once its
 * reader is a screen from the board's end. No answer is no block: nothing of
 * the list waits for it or says so.
 */
export interface ListEnd {
  text: string | null;
  lists: ListSummary[];
}

/** What was sent, checked; null for anything that is not in [locale]. */
export function listEndOf(sent: unknown, locale: string): ListEnd | null {
  if (sent === null || typeof sent !== "object") return null;
  const { locale: spoken, text, lists } = sent as Record<string, unknown>;
  if (spoken !== locale || !Array.isArray(lists)) return null;
  return {
    text: typeof text === "string" && text.trim() !== "" ? text : null,
    lists: lists
      .filter(
        (one): one is ListSummary =>
          one !== null &&
          typeof one === "object" &&
          typeof (one as ListSummary).id === "string" &&
          typeof (one as ListSummary).title === "string",
      )
      .map((one) => summaryOf({ ...one, previewImages: one.previewImages ?? [] })),
  };
}

/** Come once, kept for the visit: Back draws the page as tall as it was left. */
const come = new Map<string, ListEnd>();
const keyOf = (id: string, locale: string): string => `${locale}/${id}`;

function atHand(id: string, locale: string): ListEnd | null {
  const kept = come.get(keyOf(id, locale));
  if (kept !== undefined) return kept;
  const brought = listEndOf(preloadedListEnd(id), locale);
  if (brought !== null) come.set(keyOf(id, locale), brought);
  return brought;
}

async function ask(id: string, locale: string): Promise<ListEnd | null> {
  const response = await fetch(
    `/api/similar/${encodeURIComponent(id)}?hl=${encodeURIComponent(locale)}`,
  );
  const end = response.ok ? listEndOf(await response.json(), locale) : null;
  if (end !== null) come.set(keyOf(id, locale), end);
  return end;
}

/** What stands under the board of the house list [id], in the reader's language; null until it is there, and asked for only when [near]. */
export function useListEnd(id: string, near: boolean): ListEnd | null {
  const locale = currentLocale();
  const [, setCome] = useState(0);
  const end = atHand(id, locale);
  const missing = end === null;
  useEffect(() => {
    if (!missing || !near) return;
    let current = true;
    ask(id, locale).then(
      (answer) => {
        if (current && answer !== null) setCome((count) => count + 1);
      },
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [id, locale, missing, near]);
  return end;
}

export function forgetListEndsForTests(): void {
  come.clear();
}

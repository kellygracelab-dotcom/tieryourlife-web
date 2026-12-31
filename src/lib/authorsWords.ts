import { createContext, useContext } from "react";
import { saidIn } from "./translated";

/**
 * The language a page's list is read in when that is its author's and not the
 * site's (translated.ts authorsLanguage); undefined on every other page. The
 * board, its pictures and the games on it are far from the list, so it goes to
 * them by context.
 */
export const AuthorsLanguageContext = createContext<string | undefined>(undefined);

/** What a tier's or a card's words are marked with: their language and direction, or a direction of their own alone. */
export function useSaid(): (text: string) => { lang?: string; dir: "auto" | "rtl" } {
  const language = useContext(AuthorsLanguageContext);
  return (text) => saidIn(language, text);
}

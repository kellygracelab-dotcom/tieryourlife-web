import { storedPublicMedia } from "../../functions/src/publicMedia";

/**
 * What tells a card's picture from another's. One picture of ours comes under
 * two addresses: the page's own data names Storage's, the backend's answers
 * the site's /img/original/ (Proxy #179), and a board keeps whichever it was
 * begun from. Compared as they are, no card of a board begun from the page was
 * the list's (Coordinator, 26.12.2026: no link to one's own ranking). Any
 * other address is itself.
 */
export function pictureKey(url: string | null): string | null {
  return url === null ? null : (storedPublicMedia(url) ?? url);
}

export const samePictureAddress = (a: string | null, b: string | null): boolean =>
  a === b || pictureKey(a) === pictureKey(b);

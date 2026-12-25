/**
 * Marks the page in Samsung's own browser, for the outlines tokens.css draws
 * there in another grey. Its dark mode repaints the page and says nothing of
 * it: the scheme it reports stays light, so the browser's name is all there
 * is to go by (asked on Danylo's phone, 25.12.2026).
 */
export function markSamsung(root: HTMLElement, userAgent: string): void {
  if (/SamsungBrowser\//.test(userAgent)) root.dataset.browser = "samsung";
}

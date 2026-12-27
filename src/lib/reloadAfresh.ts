import { inTabLanguage, reloadPage } from "./linkLanguage";

/** How long the files may take before the page is loaded again all the same. */
const PATIENCE_MS = 3_000;

const ask = async (href: string): Promise<void> => {
  try {
    // What came is in the browser's cache and costs nothing; what did not is asked for anew.
    const answer = await fetch(href);
    // Hosting answers for a file it has not got with the site's page, and lets that be kept.
    const came = answer.ok && answer.headers.get("content-type")?.includes("javascript") === true;
    if (!came) await fetch(href, { cache: "reload" });
  } catch {
    // Still not there: the page about to load finds that out for itself.
  }
};

/**
 * Loads the page again for a file that did not come, or goes on to `to`.
 *
 * Safari remembers that a `modulepreload` failed and hands the same failure
 * to the page after the reload, without asking the site: the one quiet
 * reload could never help there, and the site said it could not start with
 * the file long back (27.12.2026). A plain request for the file makes it forget.
 */
export async function reloadAfresh(to: string | null = null): Promise<void> {
  const links = document.querySelectorAll<HTMLLinkElement>("link[rel='modulepreload'][href]");
  await Promise.race([
    Promise.all([...links].map((link) => ask(link.href))),
    new Promise((later) => setTimeout(later, PATIENCE_MS)),
  ]);
  if (to === null) reloadPage();
  else window.location.assign(inTabLanguage(to));
}

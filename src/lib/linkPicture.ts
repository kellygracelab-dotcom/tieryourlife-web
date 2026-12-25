/*
 * The picture a chat shows for a link is drawn the first time somebody asks
 * for it, which takes a few seconds, and kept. The one asking first is the
 * chat the link has just been sent to, and it may not wait. So the page that
 * hands a link over asks first, while the person picks whom to send it to.
 */

/** Asked for again only after this: an Update in between has a new picture. */
const AGAIN_MS = 60_000;

const askedAt = new Map<string, number>();

const OG_IMAGE = /<meta\s+property="og:image"\s+content="([^"]+)"/;

/**
 * Has the picture of a list's or a ranking's page drawn; quiet whatever comes
 * of it. `address` is the page's, with or without a host: the site asks itself.
 */
export async function drawLinkPicture(
  address: string,
  ask: typeof fetch = (...request) => fetch(...request),
  now: () => number = Date.now,
): Promise<void> {
  try {
    const { pathname } = new URL(address, window.location.origin);
    const before = askedAt.get(pathname);
    if (before !== undefined && now() - before < AGAIN_MS) return;
    askedAt.set(pathname, now());
    // English, as a chat that names no language gets it.
    const page = await ask(pathname, {
      headers: { Accept: "text/html", "Accept-Language": "en" },
      credentials: "omit",
      priority: "low",
    });
    if (!page.ok) return;
    const named = OG_IMAGE.exec(await page.text())?.[1]?.replaceAll("&amp;", "&");
    if (named === undefined) return;
    const picture = new URL(named, window.location.origin);
    if (!picture.pathname.startsWith("/og/")) return;
    await ask(picture.pathname + picture.search, { credentials: "omit", priority: "low" });
  } catch {
    // The chat asks for itself, as it did before.
  }
}

/** Tests play several visits in one module. */
export const forgetLinkPicturesForTests = (): void => askedAt.clear();

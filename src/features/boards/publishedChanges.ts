import { useEffect, useRef, useState } from "react";
import type { PublishedList } from "../../api/types";
import { sameFocus } from "../../lib/coverFocus";
import { liveItems, rankedTiers, type Board } from "./model";
import { publishRequestOf } from "./publish";

/**
 * How many cards differ between the board and the list its link shows: added
 * here, moved to another tier, or gone (the Designer, 23.11: "27 changes not
 * published"). Cards are matched by name; each counts once.
 */
export function changesAgainst(board: Board, list: PublishedList): number {
  const keyOf = (title: string) => title.trim().toLocaleLowerCase();
  const out = new Map<string, (number | null)[]>();
  for (const item of list.items) {
    const key = keyOf(item.title);
    out.set(key, [...(out.get(key) ?? []), item.tierIndex ?? null]);
  }
  const tiers = rankedTiers(board).map((tier) => tier.uid);
  let changed = 0;
  for (const item of liveItems(board)) {
    const at = tiers.indexOf(item.tierUid);
    const tier = at === -1 ? null : at;
    const waiting = out.get(keyOf(item.title));
    if (waiting === undefined || waiting.length === 0) {
      changed++;
      continue;
    }
    const same = waiting.indexOf(tier);
    if (same !== -1) waiting.splice(same, 1);
    else {
      waiting.shift();
      changed++;
    }
  }
  for (const left of out.values()) changed += left.length;
  return changed;
}

/** The name the backend keeps a picture from outside under: `w-` and its address's digest (Proxy, outsideName). */
const COPY = /w-[0-9a-f]{32}/;

/**
 * A picture address's host and path, its path decoded (Storage's `o/` part
 * comes encoded); a path of the site's own for an address without a host.
 * Read without the URL parser: a list of 2000 cards has 4000 of them.
 */
function partsOf(url: string): { host: string; path: string } {
  const [, host = "", raw = ""] = /^(?:[a-z][a-z0-9+.-]*:\/\/([^/?#]*))?([^?#]*)/i.exec(url) ?? [];
  let path = raw;
  try {
    path = decodeURIComponent(raw);
  } catch {
    // An address with a stray % is read as it is.
  }
  return {
    host: host
      .replace(/^[^@]*@/, "")
      .replace(/:\d+$/, "")
      .toLowerCase(),
    path,
  };
}

/** A picture address as a path to read names in. */
const pathOf = (url: string): string => partsOf(url).path;

/** The backend's name for a copy of the picture at this address. */
async function copyNameOf(url: string): Promise<string | null> {
  const named = COPY.exec(pathOf(url));
  if (named !== null) return named[0];
  if (!url.startsWith("https://") || globalThis.crypto?.subtle === undefined) return null;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(url));
  const hex = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0"));
  return `w-${hex.join("").slice(0, 32)}`;
}

/** What each publication put after the file's name: `_p_` and its UUID, once more for a copy of a copy. */
const PUBLICATIONS = /(?:_p_(?:[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}|[0-9a-z]+))+$/i;

/** A list's id as the backend makes them, before the `-` of a copy taken from it. */
const FROM_LIST = /^([A-Za-z0-9]{12,})-(.+)$/;

/**
 * The names a picture is known by whatever address serves it (Danylo 14.12:
 * the same picture under another address is no change): the address itself;
 * a list's copy by its file's name, in whichever list or size folder it sits,
 * a copy of a copy by the original's name too; a catalogue's picture by the
 * catalogue's own file, at any of its sizes; and the catalogue addresses the
 * card says it was copied from or showed before. Two pictures with a name in
 * common are the same picture.
 */
export function pictureNames(
  url: string | null,
  attribution?: { originalUrl?: string; formerUrls?: readonly string[] } | null,
): Set<string> {
  const names = new Set<string>();
  const add = (address: string | null | undefined) => {
    if (!address) return;
    names.add(`url:${address}`);
    const { host, path } = partsOf(address);
    const copy = COPY.exec(path)?.[0];
    if (copy !== undefined) names.add(`copy:${copy}`);
    // A list's own copy, at Storage, through the site's pictures or at a smaller size.
    const published = /(?:^|\/)published\/[^/]+\/(?:w\d+\/)?([^/]+)$/.exec(path)?.[1];
    if (published !== undefined) {
      const file = published.replace(PUBLICATIONS, "").replace(/\.[a-z0-9]+$/i, "");
      names.add(`file:${file}`);
      const taken = FROM_LIST.exec(file)?.[2];
      if (taken !== undefined) names.add(`file:${taken}`);
    }
    const tmdb = host === "image.tmdb.org" ? /^\/t\/p\/[^/]+\/([^/]+)$/.exec(path)?.[1] : undefined;
    if (tmdb !== undefined) names.add(`tmdb:${tmdb}`);
    const igdb =
      host === "images.igdb.com"
        ? /^\/igdb\/image\/upload\/t_[^/]+\/([^/.]+)/.exec(path)?.[1]
        : undefined;
    if (igdb !== undefined) names.add(`igdb:${igdb}`);
    const commons =
      host === "upload.wikimedia.org" || host === "thumb.wikimedia.org"
        ? /^\/wikipedia\/commons\/(?:thumb\/)?[0-9a-f]\/[0-9a-f]{2}\/([^/]+)/.exec(path)?.[1]
        : host === "commons.wikimedia.org"
          ? /\/Special:FilePath\/([^/]+)$/.exec(path)?.[1]
          : undefined;
    if (commons !== undefined) names.add(`commons:${commons.replace(/ /g, "_")}`);
    const inat =
      host === "inaturalist-open-data.s3.amazonaws.com" || host === "static.inaturalist.org"
        ? /^\/photos\/(\d+)\//.exec(path)?.[1]
        : undefined;
    if (inat !== undefined) names.add(`inat:${inat}`);
    const anilist =
      host === "s4.anilist.co" ? /\/cover\/[^/]+\/([^/]+)$/.exec(path)?.[1] : undefined;
    if (anilist !== undefined) names.add(`anilist:${anilist}`);
    const openLibrary =
      host === "covers.openlibrary.org"
        ? /^\/b\/(id|isbn|olid)\/([^/-]+)-[SML]\.jpg$/i.exec(path)
        : null;
    if (openLibrary) names.add(`openlibrary:${openLibrary[1]}:${openLibrary[2]}`);
  };
  add(url);
  add(attribution?.originalUrl);
  for (const former of attribution?.formerUrls ?? []) add(former);
  return names;
}

const meet = (a: ReadonlySet<string>, b: ReadonlySet<string>): boolean => {
  for (const name of a) if (b.has(name)) return true;
  return false;
};

interface SentPicture {
  imageUrl: string | null;
  pictureId: string | null;
  attribution?: { originalUrl?: string; formerUrls?: readonly string[] } | null;
}

/** A picture of the board's, its names worked out once (`samePrepared`). */
export interface PreparedSent {
  imageUrl: string | null;
  pictureId: string | null;
  names: ReadonlySet<string>;
}

/** A picture of the list's, its names and path worked out once (`samePrepared`). */
export interface PreparedShown {
  url: string | null;
  names: ReadonlySet<string>;
  path: string;
}

export const prepareSent = (sent: SentPicture): PreparedSent => ({
  imageUrl: sent.imageUrl,
  pictureId: sent.pictureId,
  names:
    sent.pictureId !== null || sent.imageUrl === null
      ? new Set<string>()
      : pictureNames(sent.imageUrl, sent.attribution),
});

export const prepareShown = (
  url: string | null,
  attribution?: SentPicture["attribution"],
): PreparedShown => ({
  url,
  names: url === null ? new Set<string>() : pictureNames(url, attribution),
  path: url === null ? "" : pathOf(url),
});

/**
 * The same picture by what the addresses say, without reading anything:
 * true, false, or null when only the digest of the board's address can tell.
 * Of pictures prepared once, so a list of thousands is compared in one pass.
 */
export function samePrepared(sent: PreparedSent, shown: PreparedShown): boolean | null {
  if (shown.url === null) return sent.imageUrl === null && sent.pictureId === null;
  if (sent.imageUrl === null && sent.pictureId === null) return false;
  if (sent.imageUrl === shown.url) return true;
  // One's own photo: the list's copy is named by its id.
  if (sent.pictureId !== null) {
    return shown.names.has(`file:${sent.pictureId}`) || shown.path.includes(sent.pictureId);
  }
  if (meet(sent.names, shown.names)) return true;
  // The list's copy named for the board's address: only its digest tells.
  return [...shown.names].some((name) => name.startsWith("copy:")) && sent.imageUrl !== null
    ? null
    : false;
}

const samePictureNow = (
  sent: SentPicture,
  shown: string | null,
  shownAttribution?: SentPicture["attribution"],
): boolean | null => {
  // The common case without working out any name.
  if (shown !== null && sent.imageUrl === shown) return true;
  return samePrepared(prepareSent(sent), prepareShown(shown, shownAttribution));
};

/** A card as Update sends it, enough to tell it among a list's. */
export interface SentCard extends SentPicture {
  title: string;
}

/**
 * Whether the list's card is the one the board would send, wherever it sits
 * (Danylo 14.12: Update conflicts), the one rule `sameAsPublished` and the
 * comparison window both go by: the same name, and the same picture by any
 * address it is known by (`pictureNames`). True, false, or null when only the
 * digest of the board's address could tell, which the comparison takes as changed.
 */
export function sameCardNow(
  sent: SentCard,
  shown: { title: string; imageUrl: string | null; attribution?: SentPicture["attribution"] },
): boolean | null {
  if (sent.title !== shown.title) return false;
  return samePictureNow(sent, shown.imageUrl, shown.attribution);
}

/**
 * Whether the list's picture is the one the board would send (QA, 23.11): the
 * same address; one's own photo, its copy named by its id; the list's copy
 * named for the address the board has, a catalogue's copy by the name it
 * already carries; or the same picture by any name it is known by
 * (`pictureNames`). A picture whose source cannot be told counts as changed:
 * a dot too many is better than a change that never goes out.
 */
export async function samePicture(
  sent: SentPicture,
  shown: string | null,
  shownAttribution?: { originalUrl?: string; formerUrls?: readonly string[] } | null,
): Promise<boolean> {
  const now = samePictureNow(sent, shown, shownAttribution);
  if (now !== null) return now;
  const copies = [...pictureNames(shown, shownAttribution)].filter((name) =>
    name.startsWith("copy:"),
  );
  const own = sent.imageUrl === null ? null : await copyNameOf(sent.imageUrl);
  const original = sent.attribution?.originalUrl;
  const copied = original === undefined ? null : await copyNameOf(original);
  return copies.some((name) => name === `copy:${own}` || name === `copy:${copied}`);
}

/**
 * Whether Update would send what the list already shows: its name, section,
 * topic, tiers with their captions and colours, its cover, and every card in
 * its place with its picture, credit and focus, a picture by its source, since
 * the list holds copies under other addresses.
 */
export async function sameAsPublished(board: Board, list: PublishedList): Promise<boolean> {
  const request = publishRequestOf(board);
  // An answer short of any of these is no list to compare with.
  if (
    request === null ||
    typeof list.title !== "string" ||
    !Array.isArray(list.tiers) ||
    !Array.isArray(list.items)
  ) {
    return false;
  }
  const tier = (one: {
    label: string;
    caption: string | null;
    colorLight: string;
    colorDark: string;
  }) =>
    [one.label, one.caption ?? "", one.colorLight.toLowerCase(), one.colorDark.toLowerCase()].join(
      " ",
    );
  const item = (title: string, tierIndex: number | null | undefined) =>
    [title, tierIndex ?? "pool"].join(" ");
  const same = (a: readonly string[], b: readonly string[]) =>
    a.length === b.length && a.every((one, at) => one === b[at]);
  if (
    request.title !== list.title.trim() ||
    request.category !== list.category ||
    !same(request.tiers.map(tier), list.tiers.map(tier)) ||
    !same(
      request.items.map((one) => item(one.title, one.tierIndex)),
      list.items.map((one) => item(one.title, one.tierIndex)),
    )
  ) {
    return false;
  }
  // Where each picture is cut, the cover's and every card's, as a publish sends it.
  if (!sameFocus(request.coverFocus, list.coverFocus)) return false;
  if (
    !request.items.every(
      (one, at) =>
        (one.imageUrl === null && one.pictureId === null) ||
        sameFocus(one.pictureFocus, list.items[at]?.pictureFocus),
    )
  ) {
    return false;
  }
  // A credit the board names, as the list shows it; the list may carry one the
  // backend took from the picture's source when the board has none.
  if (
    !request.items.every(
      (one, at) => one.credit === undefined || one.credit === (list.items[at]?.credit ?? null),
    )
  ) {
    return false;
  }
  // A topic chosen here that the list has not taken: a new name, another id, or taken off.
  if (request.newTopic !== undefined) return false;
  if (request.topicId !== undefined && request.topicId !== (list.topicId ?? null)) return false;
  if (request.noTopic === true && (list.topicId ?? null) !== null) return false;
  // A cover of several pictures is not told apart from its list's: changed.
  if ((request.coverImageUrls?.length ?? 0) > 1) return false;
  const cover = await samePicture(
    { imageUrl: request.coverImageUrl ?? null, pictureId: request.coverPictureId ?? null },
    list.coverImageUrl ?? null,
  );
  if (!cover) return false;
  // Told from the addresses where they can, at once for a list of 2000 cards;
  // only a copy named for the board's address waits for its digest.
  const undecided: (() => Promise<boolean>)[] = [];
  for (const [at, one] of request.items.entries()) {
    const shown = list.items[at];
    const now = shown === undefined ? false : sameCardNow(one, shown);
    if (now === false) return false;
    if (now === null) {
      undecided.push(() => samePicture(one, shown?.imageUrl ?? null, shown?.attribution));
    }
  }
  const pictures = await Promise.all(undecided.map((check) => check()));
  return pictures.every(Boolean);
}

export interface PublishedChanges {
  /** How many cards differ; null until the list is read, or when it could not be. */
  count: number | null;
  /**
   * The edit time of the board the list was found to show as it is: nothing
   * for Update to send then. Null when it differs, or is not known yet.
   */
  sameAt: number | null;
}

/**
 * The count of changes the board has over its list while it is behind, read
 * once per edit, and whether there is any change at all.
 */
export function usePublishedChanges(
  board: Board | null,
  behind: boolean,
  load: (id: string) => Promise<PublishedList>,
): PublishedChanges {
  const id = behind && board !== null ? board.publishedId : null;
  // Read again after each Update: the list is then another one.
  const key = id === null ? null : `${id}@${board?.publishedEditedAt ?? ""}`;
  const [known, setKnown] = useState<{ key: string; list: PublishedList } | null>(null);
  const [equal, setEqual] = useState<Board | null>(null);
  // A board seen at its confirmed publication can be compared even offline. This
  // also preserves a manually selected collage whose sources the public list omits.
  const clean = useRef<{ uid: string; id: string; at: number; request: string } | null>(null);
  useEffect(() => {
    if (!board?.publishedId || board.publishedEditedAtGuessed) {
      clean.current = null;
    } else if (board.editedAt === board.publishedEditedAt) {
      const request = publishRequestOf(board);
      clean.current =
        request === null
          ? null
          : {
              uid: board.uid,
              id: board.publishedId,
              at: board.publishedEditedAt,
              request: JSON.stringify(request),
            };
    }
  }, [board]);
  useEffect(() => {
    if (key === null || id === null) return;
    let current = true;
    load(id)
      .then((list) => {
        if (current) setKnown({ key, list });
      })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [key, id, load]);
  const list = known?.key === key ? known.list : null;
  useEffect(() => {
    if (board === null || key === null) return;
    const base = clean.current;
    if (
      base &&
      base.uid === board.uid &&
      base.id === board.publishedId &&
      base.at === board.publishedEditedAt
    ) {
      if (base.request === JSON.stringify(publishRequestOf(board))) setEqual(board);
      return;
    }
    if (list === null) return;
    let current = true;
    void sameAsPublished(board, list)
      .then((same) => {
        if (current && same) setEqual(board);
      })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [board, key, list]);
  return {
    count: board && list ? changesAgainst(board, list) : null,
    sameAt: key !== null && board !== null && board === equal ? board.editedAt : null,
  };
}

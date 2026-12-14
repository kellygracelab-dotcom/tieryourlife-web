import type { PublishRequest } from "../../api/lists";
import { revisionOf } from "../../api/lists";
import type { PublishedList } from "../../api/types";
import type { PictureAttribution } from "../../api/pictureAttribution";
import type { CoverFocus } from "../../api/coverFocus";
import { firebaseConfig } from "../../lib/firebaseConfig";
import type { Board } from "./model";
import { publishRequestOf } from "./publish";

export interface PublicationBase {
  account: string;
  boardUid: string;
  listId: string;
  lineage: string;
  revision?: number;
  refresh?: true;
  /** The private backup did not name a topic. Proxy preserves it for a same-section update with no topic instruction. */
  implicitTopicCategory?: string;
  digest?: string;
}

export function readPublicationBase(
  raw: unknown,
  uid: string,
  listId: string | null,
): { publicationBase?: PublicationBase } {
  if (typeof raw !== "object" || !raw || !listId) return {};
  const b = raw as Partial<PublicationBase>;
  if (
    b.boardUid !== uid ||
    b.listId !== listId ||
    typeof b.account !== "string" ||
    typeof b.lineage !== "string"
  )
    return {};
  return {
    publicationBase: {
      account: b.account,
      boardUid: uid,
      listId,
      lineage: b.lineage,
      revision: revisionOf(b.revision),
      ...(typeof b.implicitTopicCategory === "string"
        ? { implicitTopicCategory: b.implicitTopicCategory }
        : {}),
      ...(b.refresh === true ? { refresh: true } : {}),
      ...(typeof b.digest === "string" && /^[a-f0-9]{64}$/.test(b.digest)
        ? { digest: b.digest }
        : {}),
    },
  };
}

export function baseOf(board: Board, account: string) {
  const base = board.publicationBase;
  return base &&
    base.account === account &&
    base.boardUid === board.uid &&
    base.listId === board.publishedId
    ? base
    : undefined;
}

async function sha256(value: string): Promise<string> {
  const bytes = new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)),
  );
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function storedPicture(url: string) {
  const prefix = `https://firebasestorage.googleapis.com/v0/b/${firebaseConfig.storageBucket}/o/`;
  if (!url.startsWith(prefix)) return null;
  try {
    const path = decodeURIComponent(url.slice(prefix.length).split(/[?#]/, 1)[0]!);
    const match = /^published\/([^/]+)\/([^/]+)$/.exec(path);
    return match ? { owner: match[1]!, name: match[2]! } : null;
  } catch {
    return null;
  }
}

const crop = (f?: CoverFocus | null) => (f ? [f.x, f.y, f.zoom] : null);
const attribution = (a?: PictureAttribution, url?: string | null) =>
  a
    ? [
        a.source,
        a.author,
        a.license,
        a.licenseUrl,
        a.link,
        a.id,
        a.manual,
        a.originalUrl ?? url,
        a.formerUrls ?? [],
      ]
    : null;

/** Canonical writable fields. A digest is scoped to a list, never a substitute
 * for its owner's CAS revision. Request and owner response use the same order. */
async function publicationDigest(
  data: PublishRequest | PublishedList,
  id: string,
  compareTopic: boolean,
) {
  const remote = "previewImages" in data;
  if (remote && (!Array.isArray(data.previewImages) || !data.id)) return undefined;
  if (!remote && data.newTopic) return undefined; // the ID is assigned by the server
  const cache = new Map<string, Promise<string>>();
  const hashName = (url: string) => {
    let key = cache.get(url);
    if (!key) {
      key = sha256(url).then((hex) => "w-" + hex.slice(0, 32));
      cache.set(url, key);
    }
    return key;
  };
  const sources = new Map(
    data.items.flatMap((card) =>
      card.imageUrl && card.attribution?.originalUrl
        ? [[card.imageUrl, card.attribution.originalUrl] as const]
        : [],
    ),
  );
  const art = async (url: string | null, own?: string | null, original?: string) => {
    if (own) return "private:" + own;
    if (!url) return null;
    const file = storedPicture(url);
    if (!file) return "url:" + (await hashName(url));
    if (file.owner !== id && file.owner !== "catalogue") return "address:" + url;
    const name =
      file.owner === id
        ? file.name.replace(/_p_[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i, "")
        : file.name;
    const catalogue = /^(?:catalogue-)?(w-[0-9a-f]{32})$/.exec(name);
    if (catalogue) {
      const source = original ?? sources.get(url);
      if (
        source &&
        (await hashName(source)) === catalogue[1] &&
        (file.owner === id || file.name === catalogue[1])
      )
        return "url:" + catalogue[1];
      // A direct outside URL can be recognised against its own list's plain
      // w-H copy without a catalogue attribution. Other aliases need provenance.
      if (file.owner === id && !source && name === catalogue[1]) return "url:" + name;
      return "address:" + url;
    }
    return file.owner === id ? "private:" + name : "address:" + url;
  };
  const items = await Promise.all(
    data.items.map(async (card) => ({
      title: card.title,
      tier: card.tierIndex ?? null,
      art: await art(
        card.imageUrl,
        "pictureId" in card ? card.pictureId : null,
        card.attribution?.originalUrl,
      ),
      credit: card.credit ?? null,
      crop: crop(card.pictureFocus),
      attribution: attribution(card.attribution, card.imageUrl),
    })),
  );
  const chosen = remote ? data.previewImages : data.coverImageUrls;
  const previews =
    remote || chosen?.length
      ? await Promise.all((chosen ?? []).map((url) => art(url)))
      : [...new Set(items.flatMap((i) => (i.art ? [i.art] : [])))].slice(0, 6);
  const tiers = data.tiers.map((t) => [
    t.label,
    t.caption ?? "",
    t.colorLight.toLowerCase(),
    t.colorDark.toLowerCase(),
  ]);
  return sha256(
    JSON.stringify([
      data.title,
      data.category,
      compareTopic ? (data.topicId ?? null) : null,
      remote ? (data.basedOn?.id ?? null) : (data.takenFrom ?? null),
      tiers,
      items,
      await art(data.coverImageUrl, remote ? null : data.coverPictureId),
      crop(data.coverFocus),
      previews,
    ]),
  );
}

export const draftDigest = (request: PublishRequest, id: string) =>
  publicationDigest(request, id, true);

export const ownerDigest = (list: PublishedList, compareTopic: boolean) =>
  publicationDigest(list, list.id, compareTopic);

export const comparesTopic = (r: PublishRequest) =>
  r.topicId !== undefined || r.noTopic === true || r.newTopic !== undefined;

export async function matchesPublication(request: PublishRequest, list: PublishedList) {
  if (
    request.title !== list.title ||
    request.category !== list.category ||
    request.items.length !== list.items.length ||
    request.tiers.length !== list.tiers.length
  )
    return false;
  const mode = comparesTopic(request);
  const [a, b] = await Promise.all([
    publicationDigest(request, list.id, mode),
    ownerDigest(list, mode),
  ]);
  return a !== undefined && a === b;
}

const hashing = new Map<string, Promise<string | undefined>>();
export function captureBase(
  request: PublishRequest,
  account: string,
  boardUid: string,
  listId: string,
  revision?: number,
) {
  const lineage = crypto.randomUUID();
  const base: PublicationBase = {
    account,
    boardUid,
    listId,
    lineage,
    revision,
    ...(!comparesTopic(request) ? { implicitTopicCategory: request.category } : {}),
  };
  const done = publicationDigest(request, listId, true).catch(() => undefined);
  hashing.set(lineage, done);
  return { base, done: done.finally(() => hashing.delete(lineage)) };
}

export const baseDigest = (base?: PublicationBase) =>
  base?.digest ?? (base ? hashing.get(base.lineage) : undefined);

/** Save only a compact lineage and hash, even for a 2,000-card board. A
 * delayed digest can only attach to the draft which still carries that lineage. */
export function observePublication(
  board: Board,
  account: string,
  latest: () => Board | null,
  save: (next: Board) => unknown,
) {
  if (!board.publishedId || baseOf(board, account)) return;
  const request = publishRequestOf(board);
  if (!request || latest() !== board) return;
  const snapshot =
    board.topic?.learned && board.topic.id ? { ...request, topicId: board.topic.id } : request;
  const { base, done } = captureBase(snapshot, account, board.uid, board.publishedId);
  save({ ...board, publicationBase: base });
  void done.then((digest) => {
    const current = latest();
    const held = current && baseOf(current, account);
    if (digest && current && held?.lineage === base.lineage)
      save({ ...current, publicationBase: { ...held, digest } });
  });
}

/**
 * The pixels behind a share card: fonts from disk, pictures from the web,
 * satori for the layout, resvg for the raster, and one copy per version kept
 * in the bucket so a card is drawn once, not once per chat.
 */

import type { LookupAddress } from "node:dns";
import { limiter } from "./limit";
import { CARD_WIDTHS, storedPublicMedia } from "./publicMedia";
import {
  rasterType,
  smallestRead,
  storagePictures,
  type CardRead,
  type PictureDeps,
} from "./pictures";
import { lookup } from "node:dns/promises";
import { readFile, stat } from "node:fs/promises";
import { Agent, request as httpsRequest } from "node:https";
import { isIP, type LookupFunction } from "node:net";
import * as path from "node:path";
import { Readable } from "node:stream";
import { getStorage } from "firebase-admin/storage";
import type { Response } from "express";
import {
  isLinkCard,
  linkPlan,
  PICTURES_AT_ONCE,
  picturesWanted,
  rankingPictures,
  rankingTiles,
  shareCardOf,
  shareImageFolder,
  shareImagePath,
  SHARE_HEIGHT,
  SHARE_LOOK,
  SHARE_WIDTH,
  TOP_TILE,
  tileSizeOf,
  type Pictures,
  type ShapedPicture,
  type ShareCard,
  type ShareList,
  type ShareRanking,
} from "./share";
import {
  cutFor,
  logoPlate,
  lookAt,
  PICTURE_PIXEL_LIMIT,
  sizeOf,
  type Looked,
  type Tile,
} from "./linkPicture";
import { readCapped } from "./capped";
import { turnMarkHeights } from "./fontMarks";
import { BUNDLED_FONTS, missingAssets } from "./shareFonts";

/** A picture that takes longer than this is drawn as a tile with its name. */
export const PICTURE_TIMEOUT_MS = 3000;
/** Bigger than this and it is not a poster. */
export const PICTURE_MAX_BYTES = 2 * 1024 * 1024;

type Satori = (element: unknown, options: unknown) => Promise<string>;

/** What resvg makes in its own memory, which only `free` gives back at once. */
interface Drawing {
  render(): {
    asPng(): Uint8Array;
    readonly pixels: Uint8Array;
    readonly width: number;
    readonly height: number;
    free(): void;
  };
  free(): void;
}

interface Renderer {
  satori: Satori;
  fonts: { name: string; data: Buffer; weight: number; style: "normal" }[];
  Resvg: new (svg: string, options?: unknown) => Drawing;
}

let renderer: Promise<Renderer> | null = null;

/** Beside lib/ when deployed, beside lib-test/test/ under test: the first that is there. */
async function fontsDirectory(): Promise<string> {
  const candidates = [
    path.join(__dirname, "..", "assets", "fonts"),
    path.join(__dirname, "..", "..", "assets", "fonts"),
    path.join(process.cwd(), "assets", "fonts"),
  ];
  for (const candidate of candidates) {
    if (
      await stat(candidate).then(
        (s) => s.isDirectory(),
        () => false,
      )
    )
      return candidate;
  }
  throw new Error("fonts not found");
}

/**
 * The fonts and the wasm are read once per instance, on the first card. A
 * failure is not kept: the next card tries again instead of every card on
 * this instance failing until it is recycled.
 */
function loadRenderer(): Promise<Renderer> {
  if (renderer !== null) return renderer;
  const loading = (async (): Promise<Renderer> => {
    const fontsDir = await fontsDirectory();
    const fonts = await Promise.all(
      BUNDLED_FONTS.map(async ({ file, name, weight }) => ({
        name,
        data: turnMarkHeights(await readFile(path.join(fontsDir, file))),
        weight,
        style: "normal" as const,
      })),
    );
    const satoriModule = (await import("satori")) as { default: Satori };
    const resvg = (await import("@resvg/resvg-wasm")) as {
      initWasm: (wasm: Buffer) => Promise<void>;
      Resvg: Renderer["Resvg"];
    };
    await resvg.initWasm(await readFile(require.resolve("@resvg/resvg-wasm/index_bg.wasm")));
    return {
      satori: satoriModule.default,
      Resvg: resvg.Resvg,
      // Roboto first: a letter it has is drawn with it, as before.
      fonts,
    };
  })();
  renderer = loading;
  loading.catch(() => {
    if (renderer === loading) renderer = null;
  });
  return loading;
}

export type Fetcher = (url: string, init?: RequestInit) => Promise<globalThis.Response>;

/** Every address a name stands for. */
export type Resolver = (host: string) => Promise<string[]>;

const resolveHost: Resolver = async (host) =>
  (await lookup(host, { all: true })).map((found) => found.address);

/** A catalogue's picture moves at most this often before it is a tile with its name. */
export const PICTURE_REDIRECTS = 3;

/**
 * Where the catalogues keep their pictures, and the bucket the app's own
 * photographs go to. These are not looked up; anything else is, since a web
 * search hands out pictures from any site.
 */
const KNOWN_PICTURE_HOSTS = [
  "image.tmdb.org",
  "images.igdb.com",
  "steamstatic.com",
  "anilist.co",
  "dzcdn.net",
  "openlibrary.org",
  "archive.org",
  "inaturalist.org",
  "inaturalist-open-data.s3.amazonaws.com",
  "wikimedia.org",
  "firebasestorage.googleapis.com",
];

const isKnownHost = (host: string): boolean =>
  KNOWN_PICTURE_HOSTS.some((known) => host === known || host.endsWith(`.${known}`));

/** The four parts of an IPv4 address, or nothing. */
function ipv4Parts(address: string): number[] | null {
  if (isIP(address) !== 4) return null;
  return address.split(".").map(Number);
}

/** Whether a public IPv4 address: none of the private, shared, reserved or documentation ranges. */
function isPublicV4([a = 0, b = 0, c = 0]: number[]): boolean {
  return !(
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    // 192.0.0.0/24 (protocol assignments) and 192.0.2.0/24 (documentation):
    // the rest of 192.0/16 is the public internet (a picture CDN lives there).
    (a === 192 && b === 0 && (c === 0 || c === 2)) ||
    (a === 198 && (b === 18 || b === 19)) ||
    (a === 198 && b === 51 && c === 100) ||
    (a === 203 && b === 0 && c === 113) ||
    a >= 224
  );
}

/** The eight 16-bit groups of an IPv6 address, a dotted IPv4 tail included; nothing for anything else. */
function ipv6Groups(address: string): number[] | null {
  if (isIP(address) !== 6) return null;
  let text = address;
  const tail = /^(.*:)(\d+\.\d+\.\d+\.\d+)$/.exec(text);
  if (tail !== null) {
    const [a = 0, b = 0, c = 0, d = 0] = ipv4Parts(tail[2] ?? "") ?? [];
    text = `${tail[1]}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }
  const [head = "", rest] = text.split("::");
  const part = (side: string) => (side === "" ? [] : side.split(":"));
  const left = part(head);
  const right = rest === undefined ? [] : part(rest);
  const zeros =
    rest === undefined ? [] : new Array<string>(8 - left.length - right.length).fill("0");
  const groups = [...left, ...zeros, ...right].map((group) => parseInt(group, 16));
  return groups.length === 8 && groups.every((group) => group >= 0 && group <= 0xffff)
    ? groups
    : null;
}

/**
 * An address anybody on the internet could reach. The server must not be
 * pointed at its own network, the metadata server or a neighbour's port by
 * a picture an author typed in. The proxy's own list (pictureSearch.ts)
 * should say the same; it lives in another repository.
 */
export function isPublicAddress(address: string): boolean {
  const lower = address.toLowerCase();
  const v4 = ipv4Parts(lower);
  if (v4 !== null) return isPublicV4(v4);
  const g = ipv6Groups(lower);
  if (g === null) return false;
  const [g0 = 0, g1 = 0, g2 = 0, g3 = 0, g4 = 0, g5 = 0] = g;
  const zeroTo = (end: number) => g.slice(0, end).every((group) => group === 0);
  return !(
    // ::/96: unspecified, loopback and IPv4-compatible (::a.b.c.d).
    zeroTo(6) ||
    // ::ffff:0:0/96, an IPv4 address in IPv6 dress: never taken as one.
    (zeroTo(5) && g5 === 0xffff) ||
    // NAT64, 64:ff9b::/96 and the local 64:ff9b:1::/48: a private IPv4 behind it.
    (g0 === 0x64 &&
      g1 === 0xff9b &&
      (g2 === 1 || (g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0))) ||
    // 100::/64, the discard range.
    (g0 === 0x100 && g1 === 0 && g2 === 0 && g3 === 0) ||
    // Teredo 2001::/32 hides its IPv4 address; documentation 2001:db8::/32.
    (g0 === 0x2001 && (g1 === 0 || g1 === 0xdb8)) ||
    // 6to4 2002::/16 carries an IPv4 address that must be public itself.
    (g0 === 0x2002 && !isPublicV4([g1 >> 8, g1 & 0xff, g2 >> 8, g2 & 0xff])) ||
    // Unique local fc00::/7, link-local fe80::/10, site-local fec0::/10, multicast ff00::/8.
    (g0 & 0xfe00) === 0xfc00 ||
    (g0 & 0xffc0) === 0xfe80 ||
    (g0 & 0xffc0) === 0xfec0 ||
    (g0 & 0xff00) === 0xff00
  );
}

/** Whether a picture may be asked for at [url]: https on its usual port, at a public address. */
export async function mayFetchPicture(url: URL, resolve: Resolver): Promise<boolean> {
  if (url.protocol !== "https:" || url.port !== "" || url.username !== "" || url.password !== "") {
    return false;
  }
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (isIP(host) !== 0) return isPublicAddress(host);
  if (isKnownHost(host)) return true;
  const addresses = await resolve(host).catch((): string[] => []);
  return addresses.length > 0 && addresses.every(isPublicAddress);
}

/** Every address a name stands for, with its family, as a connection needs them. */
export type AddressResolver = (host: string) => Promise<LookupAddress[]>;

const resolveAddresses: AddressResolver = (host) => lookup(host, { all: true });

/**
 * The name lookup a picture's connection makes. mayFetchPicture looks the
 * name up first, but a second lookup by the connection could answer
 * differently (DNS rebinding) and reach the server's own network. Here the
 * connection gets only addresses that pass the same test, from the very
 * lookup it connects with; any private one among them refuses them all.
 */
export function publicOnlyLookup(resolve: AddressResolver = resolveAddresses): LookupFunction {
  return (hostname, options, callback) => {
    resolve(hostname).then(
      (found) => {
        const first = found[0];
        if (first === undefined || !found.every((one) => isPublicAddress(one.address))) {
          const refused = Object.assign(new Error(`${hostname} is not a public address`), {
            code: "ENOTPUBLIC",
          });
          callback(refused, "", 0);
        } else if (options.all === true) {
          callback(null, found);
        } else {
          callback(null, first.address, first.family);
        }
      },
      (error: NodeJS.ErrnoException) => callback(error, "", 0),
    );
  };
}

/** Its own pool: every socket in it was opened through the checked lookup. */
const pictureAgent = new Agent({ keepAlive: true });

/**
 * fetch's shape over node's https, whose connection takes a lookup of its
 * own (global fetch's does not without a package this repository lacks).
 * GET only, redirects handed back, never followed, as fetchPicture asks; the
 * headers are fetch's own, so the catalogues answer as they did.
 */
export function pinnedFetch(lookupImpl: LookupFunction = publicOnlyLookup()): Fetcher {
  return (url, init) =>
    new Promise((resolve, reject) => {
      const request = httpsRequest(
        url,
        {
          method: "GET",
          agent: pictureAgent,
          lookup: lookupImpl,
          signal: init?.signal ?? undefined,
          headers: { accept: "*/*", "user-agent": "node" },
        },
        (incoming) => {
          const headers = new Headers();
          for (const [name, value] of Object.entries(incoming.headers)) {
            for (const one of Array.isArray(value) ? value : value === undefined ? [] : [value]) {
              headers.append(name, one);
            }
          }
          const status = incoming.statusCode ?? 502;
          const empty = [204, 205, 304].includes(status);
          if (empty) incoming.resume();
          const body = empty
            ? null
            : (Readable.toWeb(incoming) as unknown as ReadableStream<Uint8Array>);
          resolve(new Response(body, { status, headers }));
        },
      );
      request.on("error", reject);
      request.end();
    });
}

const pictureFetch = pinnedFetch();

/** A picture's bytes and what they are, as fetched or read. */
export interface FetchedPicture {
  type: string;
  bytes: Buffer;
  /** Its width / height as it is looked at, once it has been opened. */
  shape?: number;
  /** What a logo stands on, shown whole. */
  plate?: string;
}

/**
 * One picture's bytes, or nothing. Every hop of a redirect is checked like
 * the first address, a declared size over the limit is not read at all, and
 * an undeclared one stops at the limit. [sized] picks the catalogue's size to
 * ask for: a card's tile by default. [late] is told when the picture may well
 * come another time: too slow, or its server or the bucket failed. One that is
 * not there, or is no picture, is nothing for good.
 */
export async function fetchPictureBytes(
  url: string,
  fetchImpl: Fetcher = pictureFetch,
  resolve: Resolver = resolveHost,
  readPublic?: PictureDeps["read"],
  sized: (url: string) => string = tileSizeOf,
  late: () => void = () => undefined,
): Promise<FetchedPicture | null> {
  const clock = new AbortController();
  const { signal } = clock;
  const attempt = async (): Promise<FetchedPicture | null> => {
    const path = storedPublicMedia(url);
    if (path !== null && readPublic) {
      const bytes = await readPublic(path, PICTURE_MAX_BYTES);
      const type = bytes && rasterType(bytes);
      return bytes && type ? { type, bytes } : null;
    }
    let address = new URL(sized(url));
    for (let hop = 0; ; hop++) {
      if (!(await mayFetchPicture(address, resolve))) return null;
      const response = await fetchImpl(address.href, { signal, redirect: "manual" });
      const next = response.headers.get("location");
      if (response.status >= 300 && response.status < 400 && next !== null) {
        await response.body?.cancel().catch(() => undefined);
        if (hop >= PICTURE_REDIRECTS) return null;
        address = new URL(next, address);
        continue;
      }
      if (!response.ok) {
        if (response.status >= 500 || response.status === 429) late();
        return null;
      }
      const type = response.headers.get("content-type") ?? "";
      if (!type.startsWith("image/")) return null;
      const bytes = await readCapped(response, PICTURE_MAX_BYTES);
      if (bytes === null || bytes.length === 0) return null;
      return { type: type.split(";")[0] ?? type, bytes };
    }
  };
  // The name lookup takes no signal: the clock covers it as well as the fetch.
  let timer: NodeJS.Timeout | undefined;
  const tooLate = new Promise<null>((done) => {
    timer = setTimeout(() => {
      clock.abort();
      late();
      done(null);
    }, PICTURE_TIMEOUT_MS);
  });
  try {
    const failed = () => {
      late();
      return null;
    };
    return await Promise.race([attempt().catch(failed), tooLate]);
  } finally {
    // A clock left running held the picture's bytes for its whole three seconds.
    clearTimeout(timer);
  }
}

const shrinking = limiter(2);

/**
 * A picture just big enough to fill [tile], or nothing when it cannot be
 * read. The card used to be drawn from the pictures as they came: resvg
 * decodes each whole in memory it never gives back, 24 pictures of 1200×800
 * took 100 MB and 24 of 3000×2000 over 600 MB, where the function has 512
 * (it ran out on 17.12), and satori keeps the last 500 pictures it was given.
 * An SVG goes as it is: satori draws it. [logos] are made to stand whole in
 * the tile, on a plate.
 */
export async function pictureForTile(
  picture: FetchedPicture,
  tile: Tile,
  logos = false,
): Promise<FetchedPicture | null> {
  if (rasterType(picture.bytes) === null) return picture;
  return shrinking(async () => {
    // Loaded here, not with the module: the other pages never wait for it.
    const { default: sharp } = await import("sharp");
    try {
      const whole = sharp(picture.bytes, {
        autoOrient: true,
        limitInputPixels: PICTURE_PIXEL_LIMIT,
      });
      const { hasAlpha, autoOrient } = await whole.metadata();
      const plate = logos && hasAlpha ? await logoPlate(picture.bytes) : null;
      const small = whole.resize({
        width: tile.width,
        height: tile.height,
        fit: plate === null ? "outside" : "inside",
        withoutEnlargement: true,
      });
      const shape = autoOrient.width / autoOrient.height;
      return hasAlpha
        ? {
            type: "image/png",
            shape,
            ...(plate === null ? {} : { plate }),
            bytes: await small.png().toBuffer(),
          }
        : {
            type: "image/jpeg",
            shape,
            bytes: await small.jpeg({ quality: 92, chromaSubsampling: "4:4:4" }).toBuffer(),
          };
    } catch {
      return null;
    }
  });
}

const dataUri = ({ type, bytes }: FetchedPicture): string =>
  `data:${type};base64,${bytes.toString("base64")}`;

/**
 * Pictures on their way at once in this instance, each up to PICTURE_MAX_BYTES
 * until it is made small: a card with more waits for its first ones, and
 * several cards for one another.
 */
const fetching = limiter(PICTURES_AT_ONCE);

/** The width a picture of this [shape] (width / height) fills [tile] with. */
const widthToFill = (tile: Tile, shape: number): number =>
  Math.ceil(Math.max(tile.width, tile.height * shape));

/** Whether this is a kept copy too small for its [tile], its picture having more to give. */
const isSmallCopy = (url: string, { width, height }: Tile, tile: Tile): boolean =>
  storedPublicMedia(url) !== null &&
  CARD_WIDTHS.includes(width) &&
  width < widthToFill(tile, width / height);

/** Reads copies this wide or more. */
const atLeast = (read: CardRead | undefined, width: number): PictureDeps["read"] | undefined =>
  read && ((path, limit) => read(path, limit, width));

/** Asked for first: it says a picture's shape, and is enough for most places in a link's grid. */
const LINK_COPY = 400;

/**
 * One picture made small for [tile]. A copy wide enough for a 16:9 picture is
 * read; a longer one asks for a larger copy.
 */
async function pictureFor(
  url: string,
  tile: Tile,
  fetchImpl: Fetcher,
  resolve: Resolver,
  readPublic?: CardRead,
  sized?: (url: string) => string,
  late?: () => void,
  logos = false,
): Promise<FetchedPicture | null> {
  const bring = (width: number) =>
    fetchPictureBytes(url, fetchImpl, resolve, atLeast(readPublic, width), sized, late);
  const found = await bring(widthToFill(tile, 16 / 9));
  if (found === null) return null;
  const size = storedPublicMedia(url) === null ? null : await sizeOf(found.bytes);
  const larger =
    size !== null && isSmallCopy(url, size, tile)
      ? await bring(widthToFill(tile, size.width / size.height))
      : null;
  return pictureForTile(larger ?? found, tile, logos);
}

/**
 * A link's card's pictures: the grid goes by the shapes of those that came,
 * and each is then cut for its own place in it. The pictures as they came are
 * let go one by one as they are cut.
 */
async function fetchLinkPictures(
  card: ShareList,
  fetchImpl: Fetcher,
  resolve: Resolver,
  readPublic?: CardRead,
  late?: () => void,
): Promise<Pictures> {
  const asIs = (url: string) => url;
  const bring = (url: string, width: number) =>
    fetchPictureBytes(url, fetchImpl, resolve, atLeast(readPublic, width), asIs, late);
  const wanted = picturesWanted(card);
  const came = await Promise.all(
    wanted.map((url) =>
      fetching(async () => {
        const found = await bring(url, LINK_COPY);
        if (found === null) return null;
        // An SVG goes as it is: satori draws it, and says nothing of its shape.
        if (rasterType(found.bytes) === null) return { found, looked: null };
        const looked = await shrinking(() => lookAt(found.bytes)).catch(() => null);
        return looked === null ? null : { found, looked };
      }),
    ),
  );
  const pictures = new Map<string, string | ShapedPicture>();
  const uncut = new Map<string, { bytes: Buffer; looked: Looked }>();
  wanted.forEach((url, index) => {
    const one = came[index];
    if (one === null || one === undefined) return;
    if (one.looked === null) return void pictures.set(url, dataUri(one.found));
    pictures.set(url, { src: "", shape: one.looked.width / one.looked.height });
    uncut.set(url, { bytes: one.found.bytes, looked: one.looked });
  });
  came.length = 0;
  const { shown, tile } = linkPlan(card, pictures);
  const drawn = new Set(shown.map((item) => item.imageUrl));
  for (const url of uncut.keys()) if (!drawn.has(url)) uncut.delete(url);
  await Promise.all(
    shown.map(async (item) => {
      const url = item.imageUrl ?? "";
      const one = uncut.get(url);
      if (one === undefined) return;
      uncut.delete(url);
      const { looked } = one;
      const shape = looked.width / looked.height;
      const larger = isSmallCopy(url, looked, tile)
        ? await fetching(() => bring(url, widthToFill(tile, shape)))
        : null;
      await shrinking(async () => {
        try {
          const size = larger === null ? null : await sizeOf(larger.bytes);
          const [from, as] =
            larger === null || size === null
              ? [one.bytes, looked]
              : [larger.bytes, { ...size, plate: looked.plate }];
          const bytes = await cutFor(from, as, tile, item.focus ?? null);
          pictures.set(url, { src: dataUri({ type: "image/jpeg", bytes }), shape });
        } catch {
          // Its place keeps the card's name; the grid stays as it was measured.
        }
      });
    }),
  );
  return pictures;
}

/**
 * A visitor's ranking's pictures, each made small as it comes. Those asked for
 * first say the shape of the tiles; what is then drawn besides is asked for,
 * and what is not keeps its shape alone.
 */
async function fetchRankingPictures(
  card: ShareRanking,
  fetchImpl: Fetcher,
  resolve: Resolver,
  readPublic?: CardRead,
  late?: () => void,
): Promise<Pictures> {
  const tiles = new Map<string, Tile>();
  for (const [tier, tile] of rankingTiles(card)) {
    for (const position of card.rows[tier] ?? []) {
      const url = card.items[position]?.imageUrl ?? "";
      // One picture on several cards is made for the largest of them.
      if (tile.height > (tiles.get(url)?.height ?? 0)) tiles.set(url, tile);
    }
  }
  // The catalogue's smaller size is 185 px wide: one or two tiers' tiles are larger.
  const sized = (tile: Tile) => (tile.width > 185 ? (url: string) => url : tileSizeOf);
  const pictures = new Map<string, string | ShapedPicture>();
  const bring = (urls: readonly string[]) =>
    Promise.all(
      urls.map((url) =>
        fetching(async () => {
          const tile = tiles.get(url) ?? TOP_TILE;
          const small = await pictureFor(
            url,
            tile,
            fetchImpl,
            resolve,
            readPublic,
            sized(tile),
            late,
            true,
          );
          if (small === null) return;
          const src = dataUri(small);
          const { shape, plate } = small;
          pictures.set(url, shape === undefined ? src : { src, shape, plate });
        }),
      ),
    );
  const first = picturesWanted(card);
  await bring(first);
  const drawn = rankingPictures(card, pictures);
  for (const [url, one] of pictures) {
    if (!drawn.has(url) && typeof one === "object") pictures.set(url, { ...one, src: "" });
  }
  await bring([...drawn].filter((url) => !first.includes(url)));
  return pictures;
}

export async function fetchPictures(
  card: ShareCard,
  fetchImpl: Fetcher = pictureFetch,
  resolve: Resolver = resolveHost,
  readPublic?: CardRead,
  late?: () => void,
): Promise<Pictures> {
  if (card.kind === "ranking")
    return fetchRankingPictures(card, fetchImpl, resolve, readPublic, late);
  if (isLinkCard(card)) return fetchLinkPictures(card, fetchImpl, resolve, readPublic, late);
  const wanted = picturesWanted(card);
  const found = await Promise.all(
    wanted.map((url) =>
      fetching(() =>
        pictureFor(url, TOP_TILE, fetchImpl, resolve, readPublic, tileSizeOf, late, true),
      ),
    ),
  );
  const pictures = new Map<string, string | ShapedPicture>();
  wanted.forEach((url, index) => {
    const small = found[index];
    if (small === null || small === undefined) return;
    const src = dataUri(small);
    const { shape, plate } = small;
    pictures.set(url, shape === undefined ? src : { src, shape, plate });
  });
  return pictures;
}

/**
 * The card as satori lays it out, with the fonts for any letters the bundled
 * ones lack fetched on the way. [asText] leaves each run of letters as text
 * where satori put it, not as outlines: for a test to read which word went
 * where.
 */
export async function renderShareSvg(
  card: ShareCard,
  pictures: Pictures,
  fetchImpl: Fetcher = fetch,
  asText = false,
): Promise<string> {
  const { satori, fonts } = await loadRenderer();
  return satori(shareCardOf(card, pictures), {
    width: SHARE_WIDTH,
    height: SHARE_HEIGHT,
    fonts,
    loadAdditionalAsset: missingAssets(fetchImpl),
    ...(asText ? { embedFont: false } : {}),
  });
}

/**
 * The card's file: a PNG, or a JPEG for the two cards full of photographs, a
 * link's and a visitor's ranking. The first weighed 870 KB as a PNG, and
 * WhatsApp shows no picture over 600 KB by its own word, over 300 KB by many
 * reports; as a JPEG it is some 210.
 */
export async function renderShareImage(
  card: ShareCard,
  pictures: Pictures,
  fetchImpl: Fetcher = fetch,
): Promise<Buffer> {
  const { Resvg } = await loadRenderer();
  const svg = await renderShareSvg(card, pictures, fetchImpl);
  // Given back at once: left to the garbage collector, which sees none of
  // resvg's memory, each card's pixels pushed that memory up for good.
  const drawing = new Resvg(svg, { fitTo: { mode: "width", value: SHARE_WIDTH } });
  try {
    const image = drawing.render();
    try {
      if (card.kind === "list" && !isLinkCard(card)) return Buffer.from(image.asPng());
      const { default: sharp } = await import("sharp");
      const { width, height } = image;
      return await sharp(image.pixels, { raw: { width, height, channels: 4 } })
        .flatten({ background: "#000000" })
        .jpeg({ quality: 90, chromaSubsampling: "4:4:4" })
        .toBuffer();
    } finally {
      image.free();
    }
  } finally {
    drawing.free();
  }
}

interface KeptCopy {
  name: string;
  delete(): Promise<unknown>;
}

/**
 * As much of a bucket as the tidying needs, so a test can stand in for one.
 * The real answer carries paging and the raw response after the files.
 */
export interface CopyShelf {
  getFiles(query: { prefix: string }): Promise<readonly [KeptCopy[], ...unknown[]]>;
}

/**
 * A card is kept per version of a list and per look of the card, and nothing
 * ever asked for the earlier ones again: each edit and each change of the
 * drawing left an orphan behind. Once a new copy is safely kept, the others
 * in its folder go, but for [alsoKeep]: the same version's copies in the
 * other languages. They are a cache; anything removed here can be drawn again.
 */
export async function discardOlderCopies(
  shelf: CopyShelf,
  kind: "l" | "r",
  id: string,
  keep: string,
  alsoKeep: readonly string[] = [],
): Promise<number> {
  const [files] = await shelf.getFiles({ prefix: shareImageFolder(kind, id) });
  const old = files.filter((file) => file.name !== keep && !alsoKeep.includes(file.name));
  await Promise.all(old.map((file) => file.delete()));
  return old.length;
}

const sharing = limiter(2);

/** A card's file, and whether every picture that could be on it is there. */
export interface ShareImage {
  bytes: Buffer;
  whole: boolean;
}

/** As much of a bucket as a card needs, so a test can stand in for one. */
export interface ShareShelf extends CopyShelf {
  file(path: string): {
    exists(): Promise<readonly [boolean, ...unknown[]]>;
    download(options?: object): Promise<[Buffer]>;
    save(bytes: Buffer, options: object): Promise<unknown>;
  };
}

/**
 * The picture for one version of a list or a ranking: from the bucket when it
 * has been drawn before, drawn and kept otherwise. A copy that will not save
 * still goes out; the next chat draws it again. So does one that some of its
 * pictures were too late for: kept, it had names in their places for good.
 * [siblings] are the copies
 * kept beside it, the same version in other languages; [look] is the card's
 * (shareLookOf).
 */
export async function shareImageFor(
  kind: "l" | "r",
  id: string,
  version: number | string,
  card: () => Promise<ShareCard | null>,
  fetchImpl: Fetcher = fetch,
  siblings: readonly string[] = [],
  look: number = SHARE_LOOK,
  bucket: ShareShelf = getStorage().bucket(),
): Promise<ShareImage | null> {
  const kept = shareImagePath(kind, id, version, look);
  const file = bucket.file(kept);
  const [exists] = await file.exists().catch(() => [false] as [boolean]);
  if (exists) {
    const [bytes] = await file.download();
    return { bytes, whole: true };
  }
  const data = await card();
  if (data === null) return null;
  const started = Date.now();
  // An instance's first drawing loads the fonts and the libraries: while the
  // pictures are on their way, not after them. A failure is told by the drawing.
  loadRenderer().catch(() => undefined);
  // The pictures come from anywhere an author pointed, the fonts from one known host.
  let whole = true;
  const pictures = await fetchPictures(
    data,
    fetchImpl === fetch ? pictureFetch : fetchImpl,
    resolveHost,
    smallestRead(
      storagePictures(() => bucket).read,
      async (path) => (await bucket.file(path).exists())[0],
    ),
    () => (whole = false),
  );
  const brought = Date.now();
  // Fonts, layout and a few posters at once: two cards drawn at a time in one instance.
  const bytes = await sharing(() => renderShareImage(data, pictures, fetchImpl));
  // What a chat waited for: the log alone says how long it is on the live processor.
  console.log(
    JSON.stringify({
      message: "Share image drawn",
      kind,
      pictures: pictures.size,
      picturesMs: brought - started,
      drawingMs: Date.now() - brought,
    }),
  );
  if (!whole) {
    console.warn(`Share image ${kind}/${id} drawn without a late picture, not kept`);
    return { bytes, whole };
  }
  await file
    .save(bytes, {
      contentType: rasterType(bytes) ?? "image/png",
      resumable: false,
      metadata: { cacheControl: "public, max-age=31536000, immutable" },
    })
    .then(
      // Only after the new copy is in: a failed save must not leave the folder
      // empty. The chat does not wait for it, and what a stopped instance
      // leaves behind goes with the next version's tidying.
      () =>
        void discardOlderCopies(bucket, kind, id, kept, siblings).catch((error: unknown) =>
          console.warn("Older share images not removed", error),
        ),
      (error: unknown) => console.warn("Share image not kept", error),
    );
  return { bytes, whole };
}

export const SHARE_IMAGE_CACHE = "public, max-age=86400, s-maxage=86400";
/** A card some pictures were late for: the next one to ask a minute later has it whole. */
export const PARTIAL_IMAGE_CACHE = "public, max-age=60, s-maxage=60";

export function sendShareImage(response: Response, image: ShareImage | null): void {
  if (image === null) {
    response.status(404).json({ error: "No such picture", code: "NOT_FOUND" });
    return;
  }
  // Its address ends in .png either way; what it is, is said here.
  response.setHeader("Content-Type", rasterType(image.bytes) ?? "image/png");
  // The address carries the version, but a list taken down or erased keeps
  // its old address: the edge may hold a card for a day, not for a month.
  response.setHeader("Cache-Control", image.whole ? SHARE_IMAGE_CACHE : PARTIAL_IMAGE_CACHE);
  response.status(200).send(image.bytes);
}

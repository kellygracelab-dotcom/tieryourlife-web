import { brotliCompressSync, constants, gzipSync } from "node:zlib";
import type { Request } from "firebase-functions/https";
import type { Response } from "express";

/*
 * Hosting compresses the site's own files, never what this function answers:
 * a 178-card list's page went out as 112 897 bytes where Brotli makes 14 226,
 * and /api/home as 44 823 instead of 10 189 (audit WB26, 01.12 and 10.12.2026).
 * So every text answer is compressed here, as the reader's Accept-Encoding allows.
 */

/** Below this a compressed answer saves less than its own headers and a round of work. */
export const COMPRESS_FROM_BYTES = 1024;

/**
 * Brotli's quality: 5 is about 1.3 ms for the 113 KB page above and within 1%
 * of 6, which takes a third longer; 11 saves 11% more at a hundred times the time.
 */
export const BROTLI_QUALITY = 5;

export const GZIP_LEVEL = 6;

export type Coding = "br" | "gzip" | "identity";

/** HTML, JSON, scripts, XML and SVG: words that shrink. Pictures and fonts are left as they are. */
const TEXT =
  /^\s*(?:text\/[\w.+-]+|application\/(?:json|javascript|ecmascript|xml|[\w.-]+\+(?:json|xml))|image\/svg\+xml)\s*(?:;|$)/i;

/** Accepted but least wanted when the reader names it nowhere, as RFC 9110 §12.5.3 has it. */
const IMPLICIT_IDENTITY = 0.0001;

/**
 * The coding a reader's Accept-Encoding asks for most, Brotli before gzip on
 * a tie, nothing when it asks for neither. No header, or an empty one, is
 * nothing too: a client that says nothing may not undo a coding.
 */
export function codingFor(accept: string | undefined): Coding {
  if (accept === undefined || accept.trim() === "") return "identity";
  const weights = new Map<string, number>();
  for (const part of accept.split(",")) {
    const [name = "", ...params] = part.split(";").map((piece) => piece.trim().toLowerCase());
    if (name === "") continue;
    let weight = 1;
    let valid = true;
    for (const param of params) {
      if (!/^q\s*=/.test(param)) continue;
      const q = /^q\s*=\s*(0(?:\.\d{0,3})?|1(?:\.0{0,3})?)$/.exec(param);
      if (q === null) valid = false;
      else weight = Number(q[1]);
    }
    // A weight that is no weight leaves the coding out, as if it were not named.
    if (!valid) continue;
    weights.set(name, Math.max(weights.get(name) ?? 0, weight));
  }
  const star = weights.get("*");
  const weightOf = (coding: string, alias?: string): number =>
    weights.get(coding) ?? (alias === undefined ? undefined : weights.get(alias)) ?? star ?? 0;
  const br = weightOf("br");
  const gzip = weightOf("gzip", "x-gzip");
  const identity = weights.get("identity") ?? star ?? IMPLICIT_IDENTITY;
  const best = Math.max(br, gzip);
  // Identity only when the reader wants it more than either; refused or not,
  // it is still what goes out when nothing else is accepted.
  if (best === 0 || identity > best) return "identity";
  return br >= gzip ? "br" : "gzip";
}

/** Whether a Content-Type is text that compression pays for. */
export const isText = (type: unknown): boolean => typeof type === "string" && TEXT.test(type);

/** Adds a field to Vary, keeping whatever an answer varies by already (Accept-Language, say). */
export function varyOn(response: Response, field: string): void {
  const now = response.getHeader("Vary");
  const listed = (Array.isArray(now) ? now.join(",") : now === undefined ? "" : String(now))
    .split(",")
    .map((one) => one.trim())
    .filter((one) => one.length > 0);
  if (listed.includes("*") || listed.some((one) => one.toLowerCase() === field.toLowerCase())) {
    return;
  }
  response.setHeader("Vary", [...listed, field].join(", "));
}

/** As Express does for a string it sends: the words go out as UTF-8 and say so. */
const withCharset = (type: string): string =>
  /;\s*charset\s*=/i.test(type) ? type : `${type}; charset=utf-8`;

export function compress(bytes: Buffer, coding: Exclude<Coding, "identity">): Buffer {
  if (coding === "gzip") return gzipSync(bytes, { level: GZIP_LEVEL });
  return brotliCompressSync(bytes, {
    params: {
      [constants.BROTLI_PARAM_QUALITY]: BROTLI_QUALITY,
      [constants.BROTLI_PARAM_MODE]: constants.BROTLI_MODE_TEXT,
      [constants.BROTLI_PARAM_SIZE_HINT]: bytes.length,
    },
  });
}

/**
 * The body Express is about to send, compressed when it is text, big enough
 * and the reader takes a coding. Headers follow: Content-Encoding, Vary on
 * every text answer, compressed or not, so a cache between keeps one copy per
 * coding; Content-Length and the ETag Express then works out from the bytes
 * that really go, so each coding has its own. HEAD gets the same headers as GET.
 */
export function bodyFor(request: Request, response: Response, body: unknown): unknown {
  if (typeof body !== "string" && !Buffer.isBuffer(body)) return body;
  // Already coded by whoever wrote it, or nothing to code: left alone.
  if (response.getHeader("Content-Encoding") !== undefined) return body;
  if (response.statusCode === 204 || response.statusCode === 304) return body;
  // A string with no type set goes out as HTML (Express's own default).
  const type = response.getHeader("Content-Type") ?? (typeof body === "string" ? "text/html" : "");
  if (!isText(type)) return body;
  varyOn(response, "Accept-Encoding");
  const bytes = typeof body === "string" ? Buffer.from(body, "utf8") : body;
  if (bytes.length < COMPRESS_FROM_BYTES) return body;
  const coding = codingFor(request.header("accept-encoding"));
  if (coding === "identity") return body;
  if (typeof body === "string") response.setHeader("Content-Type", withCharset(String(type)));
  response.setHeader("Content-Encoding", coding);
  return compress(bytes, coding);
}

/**
 * Every answer the function sends from here on goes through bodyFor: pages,
 * JSON (Express's json() sends through send()) and whatever route comes next.
 * Pictures pass unchanged; a response streamed with write()/end() is not touched.
 */
export function compressReplies(request: Request, response: Response): void {
  const send = response.send;
  if (typeof send !== "function") return;
  response.send = function (this: Response, body?: unknown) {
    return send.call(this, bodyFor(request, response, body));
  } as Response["send"];
}

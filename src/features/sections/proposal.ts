import type { SectionChanges } from "../../api/admin";
import type { ApiError } from "../../api/errors";
import type { SectionStats } from "../../api/sections";
import { CATEGORIES, isCategory } from "../../api/types";
import { CENTRED, type Framing } from "../../lib/framing";
import type { KeyValueStore } from "../../lib/storage";
import { isSectionIcon, OTHER, type Section, type SectionIcon } from "./model";

/**
 * A section's tile is 16:10, on the phone and here: the frame a picture is
 * placed in. The picture itself may be any shape (Proxy #268).
 */
export const SECTION_ASPECT = 16 / 10;
/** The backend's bounds for a name, counted in characters. */
export const SECTION_NAME_MIN = 1;
export const SECTION_NAME_MAX = 24;
/** One account cannot fill the queue while its first proposal is still being read. */
export const PENDING_MAX = 3;
/** Nor propose more than this in a rolling day, withdrawn ones counted (429 TOO_MANY_PROPOSALS). */
export const PROPOSALS_PER_DAY = 10;
/**
 * A send not finished by then, the picture's upload included, is given up on
 * and said, with Try again: a request has 20 s of its own, a token or an
 * upload none.
 */
export const SEND_WITHIN_MS = 30_000;
/** The name is asked about once typing has stopped this long. */
export const NAME_CHECK_MS = 400;

/** Spaces collapsed and trimmed, as the backend keeps a name. */
export const tidySectionName = (name: string): string => name.replace(/\s+/g, " ").trim();

const graphemes = new Intl.Segmenter("und", { granularity: "grapheme" });

/** Characters as a person counts them: 👍🏽 is one, as the backend counts it. */
export function graphemeCount(text: string): number {
  let count = 0;
  for (const _ of graphemes.segment(text)) count++;
  return count;
}

/**
 * One to twenty-four characters with a letter or a digit in them, for a
 * name and each translation alike: the backend's own rule (Proxy #150,
 * 15.11.2026), which takes 車 or S.
 */
export function isSectionName(name: string): boolean {
  const tidy = tidySectionName(name);
  const length = graphemeCount(tidy);
  return length >= SECTION_NAME_MIN && length <= SECTION_NAME_MAX && /[\p{L}\p{N}]/u.test(tidy);
}

/** The person's own proposals still waiting for a moderator. */
export const myWaiting = (sections: readonly Section[], uid: string | null): Section[] =>
  sections.filter(
    (one) => one.status === "pending" && (one.proposerUid === null || one.proposerUid === uid),
  );

/**
 * The sections lists can be filed under while a proposal waits: the approved
 * ones in the order the owner gave them, Other last.
 */
export function fileUnderChoices(sections: readonly Section[]): Section[] {
  const builtInAt = (id: string) => (isCategory(id) ? CATEGORIES.indexOf(id) : CATEGORIES.length);
  return sections
    .filter((one) => one.status === "approved")
    .sort(
      (a, b) =>
        Number(a.id === OTHER) - Number(b.id === OTHER) ||
        (a.rank ?? Infinity) - (b.rank ?? Infinity) ||
        a.approvedAt - b.approvedAt ||
        builtInAt(a.id) - builtInAt(b.id),
    );
}

/** What a refusal means to the form, by where it is shown. */
export type Trouble =
  | { kind: "nameTaken"; id: string | null }
  // `field`, where the backend names it: "name", "names" or "names.ja".
  | { kind: "badName"; field?: string }
  | { kind: "tooSmall" }
  | { kind: "notImage" }
  | { kind: "tooMany" }
  | { kind: "tooManyToday" }
  | { kind: "banned"; until: number | null }
  // The section to file under, or the icon, is one the backend no longer takes:
  // another try fails the same way until it is changed, as the app says.
  | { kind: "badFileUnder" }
  | { kind: "badIcon" }
  // Where the picture was placed is out of the backend's range (Proxy #269):
  // the picture stays, to be moved and sent again.
  | { kind: "badFocus" }
  | { kind: "failed" };

/**
 * The proxy's codes (docs/sections-api.md, 3) placed where Claude Design's
 * table puts them; anything it does not name is the failure bar's, a
 * picture that went missing on the way included, since another try sends it
 * again.
 */
export function troubleOf(error: ApiError): Trouble {
  if (error.kind === "banned") return { kind: "banned", until: error.until };
  if (error.kind === "tooManyRequests") return { kind: "tooManyToday" };
  if (error.kind !== "invalid") return { kind: "failed" };
  switch (error.code) {
    case "NAME_TAKEN":
      return { kind: "nameTaken", id: error.id ?? null };
    case "BAD_NAME":
      return error.field === undefined
        ? { kind: "badName" }
        : { kind: "badName", field: error.field };
    case "TOO_MANY_PENDING":
      return { kind: "tooMany" };
    case "BAD_FILE_UNDER":
      return { kind: "badFileUnder" };
    case "BAD_ICON":
      return { kind: "badIcon" };
    case "INVALID":
      return error.field === "pictureFocus" ? { kind: "badFocus" } : { kind: "failed" };
    case "BAD_PICTURE":
      if (error.why === "too_small") return { kind: "tooSmall" };
      if (error.why === "not_image") return { kind: "notImage" };
      return { kind: "failed" };
    default:
      return { kind: "failed" };
  }
}

/** A proposal that could not go, kept for the next time the form opens in this tab. */
export interface KeptProposal {
  /** Whose it is: another account signed in to the same tab is not handed it. */
  owner: string | null;
  name: string;
  icon: SectionIcon;
  fileUnder: string;
  /** The picture as it was sent, whole, as a data: address; null when it would not fit. */
  picture: string | null;
  /** Where it was placed in the frame, to be placed there again. */
  framing: Framing;
}

export const KEPT_KEY = "tyl:sectionProposal";
/** Apart from the words, so a picture too big for the tab's storage loses only itself. */
export const KEPT_PICTURE_KEY = "tyl:sectionProposal:picture";

export function keepProposal(store: KeyValueStore, kept: KeptProposal): void {
  const { picture, ...words } = kept;
  store.write(KEPT_KEY, JSON.stringify(words));
  if (picture === null) store.remove(KEPT_PICTURE_KEY);
  else store.write(KEPT_PICTURE_KEY, picture);
}

/** The proposal kept in this tab by `owner`, or null: one kept by anybody else is not theirs to see. */
export function readKeptProposal(store: KeyValueStore, owner: string | null): KeptProposal | null {
  const text = store.read(KEPT_KEY);
  if (text === null) return null;
  let words: unknown;
  try {
    words = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof words !== "object" || words === null) return null;
  const { owner: keptBy, name, icon, fileUnder, framing } = words as Record<string, unknown>;
  if (typeof name !== "string" || typeof fileUnder !== "string") return null;
  if ((typeof keptBy === "string" ? keptBy : null) !== owner) return null;
  const picture = store.read(KEPT_PICTURE_KEY);
  return {
    owner,
    name,
    icon: isSectionIcon(icon) ? icon : "category",
    fileUnder,
    picture: picture !== null && picture.startsWith("data:image/") ? picture : null,
    framing: framingOf(framing),
  };
}

/** A kept framing, or the middle when it is missing (kept before 17.12.2026) or not one. */
function framingOf(value: unknown): Framing {
  if (typeof value !== "object" || value === null) return CENTRED;
  const { zoom, x, y } = value as Record<string, unknown>;
  const finite = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);
  return finite(zoom) && finite(x) && finite(y) ? { zoom, x, y } : CENTRED;
}

export function forgetProposal(store: KeyValueStore): void {
  store.remove(KEPT_KEY);
  store.remove(KEPT_PICTURE_KEY);
}

/** Translations as typed, by language: an empty one is left out, and the name as typed shows. */
export function translationsOf(
  names: Readonly<Partial<Record<string, string>>>,
): Record<string, string> {
  return Object.fromEntries(
    Object.entries(names)
      .map(([locale, text]) => [locale, tidySectionName(text ?? "")] as const)
      .filter(([, text]) => text !== ""),
  );
}

/** The words and icon of a section as the form edits them. */
export interface SectionWords {
  name: string;
  names: Record<string, string>;
  icon: SectionIcon;
}

/**
 * A section's words as stored, for an edit to start from; one the backend
 * has not named yet starts from how the site draws it.
 */
export function wordsOf(stored: SectionStats, drawn: Pick<Section, "name" | "icon">): SectionWords {
  return {
    name: stored.name ?? drawn.name,
    names: translationsOf(stored.names ?? {}),
    icon: isSectionIcon(stored.icon)
      ? stored.icon
      : isSectionIcon(drawn.icon)
        ? drawn.icon
        : "category",
  };
}

/**
 * The translations an edit sends: only the languages that differ from where
 * it started, a language emptied as "", which takes it away. The backend lays
 * them over the ones it keeps, so a language left out stays as it is.
 */
export function changedTranslations(
  start: Readonly<Partial<Record<string, string>>>,
  now: Readonly<Partial<Record<string, string>>>,
): Record<string, string> | null {
  const was = translationsOf(start);
  const is = translationsOf(now);
  const changed = [...new Set([...Object.keys(was), ...Object.keys(is)])].filter(
    (locale) => (was[locale] ?? "") !== (is[locale] ?? ""),
  );
  return changed.length === 0
    ? null
    : Object.fromEntries(changed.map((locale) => [locale, is[locale] ?? ""]));
}

/** What an edit sends: only the fields that differ from where it started, the picture apart. */
export function changesOf(start: SectionWords, now: SectionWords): SectionChanges {
  const changes: SectionChanges = {};
  const name = tidySectionName(now.name);
  if (name !== tidySectionName(start.name)) changes.name = name;
  const names = changedTranslations(start.names, now.names);
  if (names !== null) changes.names = names;
  if (now.icon !== start.icon) changes.icon = now.icon;
  return changes;
}

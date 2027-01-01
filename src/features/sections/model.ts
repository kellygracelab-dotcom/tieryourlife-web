import type { CSSProperties } from "react";
import {
  mediaSrc,
  onPicturesSite,
  plainAddress,
  storedPublicMedia,
} from "../../../functions/src/publicMedia";
import type { SectionStats, SectionStatus, ThemePair } from "../../api/sections";
import { focusOf, type CoverFocus } from "../../lib/coverFocus";
import { CATEGORIES, isCategory, type Category } from "../../api/types";
import { BUILT_IN_NAMES } from "./builtInNames";
import type { WidthClass } from "../../lib/useWidthClass";
import { currentLocale, strings } from "../../strings";
import { ICONS, type IconName } from "../../ui/icons";

/** How a section looks: its tint, the colours of its topics, and its icon. */
export interface SectionLook {
  icon: IconName;
  tint: ThemePair;
  topicBg: ThemePair;
  topicIcon: ThemePair;
}

/**
 * The nine the app draws itself, colour for colour (the app's SectionLook.kt,
 * Claude Design's Community §12). A section the backend describes brings its
 * own; one it does not yet describe wears Other's.
 */
export const BUILT_IN_LOOKS: Record<Category, SectionLook> = {
  anime: look("animation", ["#7E4E74", "#64405E"], ["#DFD0DF", "#322533"], ["#7E4E74", "#E7B0DA"]),
  film_tv: look("movie", ["#3E4A6C", "#343D58"], ["#CECFDD", "#1F2431"], ["#3E4A6C", "#B4C3EC"]),
  games: look(
    "sports_esports",
    ["#3D6B58", "#345649"],
    ["#CFD8D8", "#202D2B"],
    ["#3D6B58", "#A0D1BB"],
  ),
  music: look("music_note", ["#62508A", "#4F426F"], ["#D7D1E5", "#292539"], ["#62508A", "#CAB8FA"]),
  books: look("menu_book", ["#7A5B3F", "#614A37"], ["#DED4D2", "#302925"], ["#7A5B3F", "#E0BD9E"]),
  food: look("restaurant", ["#9A5638", "#794732"], ["#E7D3D1", "#3A2824"], ["#9A5638", "#FBAF8F"]),
  sport: look(
    "sports_soccer",
    ["#2F6A76", "#2A5560"],
    ["#CDD7DF", "#1D2D34"],
    ["#2F6A76", "#94D0DD"],
  ),
  people: look("person", ["#76586A", "#5E4857"], ["#DDD3DC", "#2F2830"], ["#76586A", "#DBB9CD"]),
  other: look("category", ["#55566A", "#454656"], ["#D4D2DC", "#262730"], ["#55566A", "#C0C2D9"]),
};

function look(
  icon: IconName,
  tint: [string, string],
  topicBg: [string, string],
  topicIcon: [string, string],
): SectionLook {
  const pair = ([light, dark]: [string, string]) => ({ light, dark });
  return { icon, tint: pair(tint), topicBg: pair(topicBg), topicIcon: pair(topicIcon) };
}

/**
 * The icons a section may wear, in the order the picker shows them (Claude
 * Design, 2.3): the nine's own first. The backend takes no other.
 */
export const SECTION_ICONS = [
  "category",
  "movie",
  "animation",
  "sports_esports",
  "music_note",
  "menu_book",
  "restaurant",
  "sports_soccer",
  "person",
  "pets",
  "flight",
  "directions_car",
  "palette",
  "checkroom",
  "science",
  "computer",
  "local_cafe",
  "park",
  "theater_comedy",
  "mic",
  "photo_camera",
  "sports_basketball",
  "celebration",
  "star",
] as const satisfies readonly IconName[];

export type SectionIcon = (typeof SECTION_ICONS)[number];

export const isSectionIcon = (value: unknown): value is SectionIcon =>
  typeof value === "string" && (SECTION_ICONS as readonly string[]).includes(value);

/** The section every list falls back to, and the one that always comes last. */
export const OTHER = "other";

/** A section as the site draws it: its look, its name in this language, and its numbers. */
export interface Section extends SectionLook {
  id: string;
  name: string;
  /** A picture of somebody's own; the nine have none and draw their hatch. */
  picture: string | null;
  /** Which part of the picture shows; null for the middle or no picture. */
  pictureFocus: CoverFocus | null;
  status: SectionStatus;
  builtIn: boolean;
  rank: number | null;
  approvedAt: number;
  /**
   * Whether the counts are the backend's word, now or as last read on this
   * device. One of the nine standing in before the sections have answered, or
   * when they could not be read, holds zeros only to be drawn: an unknown
   * count, never a real "0 lists" (audit WU02).
   */
  counted: boolean;
  listCount: number;
  lists30d: number;
  newThisWeek: number;
  followerCount: number;
  following: boolean;
  collage: string[];
  /** Where a waiting section's lists sit until it is approved. */
  fileUnder: string | null;
  /** Who proposed a waiting one, when the backend says. */
  proposerUid: string | null;
  /** Every name it goes by, in every language: what a search matches. Its own name when left out. */
  names?: readonly string[];
}

const isIcon = (value: unknown): value is IconName =>
  typeof value === "string" && (ICONS as readonly string[]).includes(value);

/** One of the nine, as it is before anything is counted. */
export function builtInSection(id: Category): Section {
  return {
    id,
    name: strings.category[id],
    names: BUILT_IN_NAMES[id],
    ...BUILT_IN_LOOKS[id],
    picture: null,
    pictureFocus: null,
    status: "approved",
    builtIn: true,
    rank: null,
    approvedAt: 0,
    counted: false,
    listCount: 0,
    lists30d: 0,
    newThisWeek: 0,
    followerCount: 0,
    following: false,
    collage: [],
    fileUnder: null,
    proposerUid: null,
  };
}

/**
 * A section from what the backend says of it. Its name is the translation for
 * this language, then its own; the nine keep the site's words until the
 * backend has its own for them.
 */
export function sectionOf(stats: SectionStats, locale: string = currentLocale()): Section {
  const base = isCategory(stats.id) ? builtInSection(stats.id) : builtInSection(OTHER);
  const named = stats.names?.[locale] ?? stats.name;
  return {
    ...base,
    id: stats.id,
    names: [
      ...(isCategory(stats.id) ? BUILT_IN_NAMES[stats.id] : []),
      ...(stats.name === undefined ? [] : [stats.name]),
      ...Object.values(stats.names ?? {}).filter((one): one is string => one !== undefined),
    ],
    name:
      named !== undefined && named.trim() !== ""
        ? named
        : isCategory(stats.id)
          ? base.name
          : stats.id,
    icon: isIcon(stats.icon) ? stats.icon : base.icon,
    tint: stats.tint ?? base.tint,
    topicBg: stats.topicBg ?? base.topicBg,
    topicIcon: stats.topicIcon ?? base.topicIcon,
    picture:
      typeof stats.pictureUrl === "string" && stats.pictureUrl.startsWith("https://")
        ? stats.pictureUrl
        : null,
    pictureFocus: pictureFocusOf(stats),
    status: stats.status ?? "approved",
    builtIn: stats.builtIn ?? isCategory(stats.id),
    rank: stats.rank ?? null,
    approvedAt: stats.approvedAt ?? 0,
    counted: true,
    listCount: stats.listCount,
    lists30d: stats.lists30d ?? 0,
    newThisWeek: stats.newThisWeek,
    followerCount: stats.followerCount,
    following: stats.following,
    // Left out by an older or newer backend: no pictures, rather than no site.
    collage: (Array.isArray(stats.collage) ? stats.collage : []).filter(
      (url) => typeof url === "string" && url.startsWith("https://"),
    ),
    fileUnder: stats.fileUnder ?? null,
    proposerUid: stats.proposerUid ?? null,
  };
}

/**
 * Every section worth showing to this person: what the backend sent, or the
 * nine when it has not answered. Hidden, merged and declined ones are left
 * out, and so is a waiting one somebody else proposed: a moderator is sent
 * them all, but sees them in the admin page, not among the tiles.
 */
export function sectionsFrom(
  answer: readonly SectionStats[] | null,
  who: string | null = null,
): Section[] {
  if (answer === null) return CATEGORIES.map(builtInSection);
  return answer
    .filter(
      (stats) =>
        stats.hidden !== true &&
        stats.status !== "merged" &&
        stats.status !== "declined" &&
        (stats.status !== "pending" || (who !== null && stats.proposerUid === who)),
    )
    .map((stats) => sectionOf(stats));
}

/** What became of one's own proposal that was not approved, until it is dismissed. */
export interface ProposalNotice {
  id: string;
  name: string;
  status: "declined" | "merged";
  /** Where its lists are: the section it went into, or the one they waited in. */
  into: string;
  /** The moderator's word on a declined one, if any. */
  note: string | null;
}

const textOr = (value: unknown): string => (typeof value === "string" ? value : "");

/**
 * One's own proposals a moderator declined or merged, which the backend sends
 * their proposer until the notice is dismissed, as the app shows them: a
 * proposal never silently disappears.
 */
export function proposalNoticesFrom(
  answer: readonly SectionStats[],
  who: string | null,
): ProposalNotice[] {
  if (who === null) return [];
  return answer.flatMap((stats): ProposalNotice[] => {
    if (stats.proposerUid !== who) return [];
    if (stats.status !== "declined" && stats.status !== "merged") return [];
    // Read as text or nothing: a word that came as anything else, from the
    // backend or kept on this device, failed every page at its first draw.
    const note = textOr(stats.declineNote).trim();
    const into = textOr(stats.status === "merged" ? stats.mergedInto : stats.fileUnder);
    return [
      {
        id: stats.id,
        name: textOr(stats.name).trim() || stats.id,
        status: stats.status,
        into: into === "" ? OTHER : into,
        note: stats.status === "declined" && note !== "" ? note : null,
      },
    ];
  });
}

/** How many proposals' homes are kept past the answers that named them. */
const MAX_HOMES = 50;

/**
 * Where one's own proposals keep their lists: a waiting or declined one in
 * the section it files under, a merged one in the section it went into.
 * Kept past the last answer that named them: a withdrawn or dismissed
 * proposal leaves the answer, while a board still names it and its list
 * stays where it was filed.
 */
export function proposalHomesFrom(
  answer: readonly SectionStats[],
  who: string,
  before: Readonly<Record<string, string>>,
): Record<string, string> {
  const now: Record<string, string> = {};
  answer.forEach((stats) => {
    if (stats.proposerUid !== who || stats.status === "approved") return;
    now[stats.id] = (stats.status === "merged" ? stats.mergedInto : stats.fileUnder) ?? OTHER;
  });
  // The newest last, so the oldest go first once there are too many.
  const kept = Object.entries(before).filter(([id]) => !(id in now));
  return Object.fromEntries([...kept, ...Object.entries(now)].slice(-MAX_HOMES));
}

/** The sections everybody sees: approved ones, without anybody's waiting proposal. */
export const approvedOnly = (sections: readonly Section[]): Section[] =>
  sections.filter((section) => section.status === "approved");

/**
 * The name of the section a list or a board is filed under: the one the
 * backend sent, in this language, or one of the nine by the site's own words.
 * Null for an id nobody here knows yet: a list opened by its link in a new
 * browser said "Other" of a list in Animals (27.12.2026).
 */
export function knownSectionName(id: string, sections: readonly Section[]): string | null {
  const known = sections.find((section) => section.id === id);
  if (known !== undefined) return known.name;
  return isCategory(id) ? strings.category[id] : null;
}

/** The same where some name must stand: an unknown one as Other, as the app draws it (docs/sections-api.md, 6). */
export const sectionName = (id: string, sections: readonly Section[]): string =>
  knownSectionName(id, sections) ?? knownSectionName(OTHER, sections) ?? "";

/**
 * The order the app draws sections in, so a follow made here moves its tile
 * at once: followed first, then the ones pinned by a moderator, then the
 * busiest of the last thirty days, then the earlier approved, the nine
 * keeping their own order among themselves. Other always comes last.
 */
export function orderSections(sections: readonly Section[]): Section[] {
  return sections
    .map((section, index) => ({ section, index }))
    .sort((a, b) => compareSections(a.section, b.section) || a.index - b.index)
    .map(({ section }) => section);
}

function compareSections(a: Section, b: Section): number {
  if ((a.id === OTHER) !== (b.id === OTHER)) return a.id === OTHER ? 1 : -1;
  if (a.following !== b.following) return a.following ? -1 : 1;
  if ((a.rank === null) !== (b.rank === null)) return a.rank === null ? 1 : -1;
  if (a.rank !== null && b.rank !== null && a.rank !== b.rank) return a.rank - b.rank;
  if (a.lists30d !== b.lists30d) return b.lists30d - a.lists30d;
  return a.approvedAt - b.approvedAt;
}

/** How many sections the front page shows before the way to all of them, as the app does. */
export const HOME_TOP = 20;

export interface HomeSlots {
  /** The tiles of the grid, in order. */
  tiles: Section[];
  /** On a phone, the full-width row under the grid: a section, or the way to all of them. */
  row: Section | "all" | null;
  /** Elsewhere, the last tile leads to all of them. */
  allTile: boolean;
}

/**
 * What the front page shows of the sections: the first twenty, and past them
 * the way to the page with every section. A phone lays tiles two by two, so an
 * odd one out takes the full-width row, and so does the way to all of them.
 */
export function homeSlots(ordered: readonly Section[], width: WidthClass): HomeSlots {
  if (ordered.length > HOME_TOP) {
    const tiles = ordered.slice(0, HOME_TOP);
    return width === "compact"
      ? { tiles, row: "all", allTile: false }
      : { tiles, row: null, allTile: true };
  }
  if (width === "compact" && ordered.length % 2 === 1) {
    return {
      tiles: ordered.slice(0, -1),
      row: ordered[ordered.length - 1] ?? null,
      allTile: false,
    };
  }
  return { tiles: [...ordered], row: null, allTile: false };
}

/**
 * How many tiles a row so that `count` fill the fewest rows a grid of at most
 * `most` across needs, the rows as even as they go: eleven at five across are
 * 4 + 4 + 3, not 5 + 5 + 1 with "Other" alone (Danylo's walk, 25.11).
 */
export function evenColumns(count: number, most: number): number {
  if (count <= 0) return most;
  const rows = Math.ceil(count / most);
  return Math.ceil(count / rows);
}

/** The same for a grid of `count` tiles, at each of its widths' most: `--cols-5`, `--cols-6`, `--cols-12`. */
export const evenRows = (count: number): Record<string, number> => ({
  "--cols-5": evenColumns(count, 5),
  "--cols-6": evenColumns(count, 6),
  "--cols-12": evenColumns(count, 12),
});

export const sectionPath = (id: string): string => `/s/${encodeURIComponent(id)}`;

export const topicPath = (section: string, topic: string): string =>
  `${sectionPath(section)}/t/${encodeURIComponent(topic)}`;

export const ALL_SECTIONS_PATH = "/s";

/** All sections with one's own waiting proposal opened, as its tile opens it. */
export const waitingPath = (id: string): string =>
  `${ALL_SECTIONS_PATH}?waiting=${encodeURIComponent(id)}`;

/** The widths the site's own address makes a picture at: a tile, and a section's header. */
export type PictureWidth = 480 | 1600;

const RESIZABLE = /^(sections|topics)\/[A-Za-z0-9_-]{1,64}\/[A-Za-z0-9_-]{1,64}$/;

/**
 * A section's or topic's stored picture through the site's own address, which
 * Hosting's CDN keeps near the visitor at the width the page draws it
 * (functions/src/pictures.ts): Storage itself took up to a second for each and
 * was never kept. Any other address is drawn as it is.
 */
export function servedPicture(url: string, width: PictureWidth = 480): string {
  const stored = storedPublicMedia(url);
  return stored !== null && RESIZABLE.test(stored)
    ? onPicturesSite(`/img/${width}/${stored}`)
    : // A background of CSS asks plainly; an image asks for it readable by itself (MediaImage.tsx).
      plainAddress(mediaSrc(url));
}

/**
 * The tile's own colours, light and dark, and its picture when it has one, at
 * the width drawn; without it while the picture waits its turn (pictureTurn.ts).
 */
export function sectionStyle(
  section: Section,
  width: PictureWidth = 480,
  withPicture = true,
): CSSProperties {
  // A picture with a focus is drawn by SectionBackdrop instead: a background cannot be cut by the frame.
  const picture =
    !withPicture || section.picture === null || section.pictureFocus !== null
      ? null
      : servedPicture(section.picture, width);
  return {
    "--tint-light": section.tint.light,
    "--tint-dark": section.tint.dark,
    ...(picture === null ? {} : { "--section-picture": `url("${picture.replace(/"/g, "%22")}")` }),
  } as CSSProperties;
}

/**
 * A topic's own picture, when it has one the page may draw: an https address,
 * as a section's picture must be. Without one it wears its section's colours.
 */
export const topicPicture = (topic: { pictureUrl?: string | null }): string | null =>
  typeof topic.pictureUrl === "string" && topic.pictureUrl.startsWith("https://")
    ? topic.pictureUrl
    : null;

/**
 * Which part of a topic's or a section's picture shows (CONTRACT, Cover
 * focus): only with a picture, read with care.
 */
export function pictureFocusOf(owner: {
  pictureUrl?: string | null;
  pictureFocus?: unknown;
}): CoverFocus | null {
  if (topicPicture(owner) === null) return null;
  return focusOf(owner.pictureFocus);
}

/**
 * A topic's name for a reader: its translation for this language when the
 * backend has one, else the name as written (English).
 */
export function topicNameOf(
  topic: { name: string; names?: Partial<Record<string, string>> | undefined },
  locale: string = currentLocale(),
): string {
  const named = topic.names?.[locale];
  return typeof named === "string" && named.trim() !== "" ? named : topic.name;
}

/** A topic wears its section's topic colours. */
export function topicStyle(section: Section | undefined): CSSProperties | undefined {
  return section === undefined
    ? undefined
    : ({
        "--topic-bg-light": section.topicBg.light,
        "--topic-bg-dark": section.topicBg.dark,
        "--topic-icon-light": section.topicIcon.light,
        "--topic-icon-dark": section.topicIcon.dark,
      } as CSSProperties);
}

export const FOLLOWING_PATH = "/following";

export const MANAGE_PATH = "/following/manage";

/** Between words: anything that is not a letter or a digit. */
const BETWEEN_WORDS = /[^\p{L}\p{N}]+/u;

/**
 * Text as a search compares it, the way the backend folds it (proxy #56):
 * lower case, no accents, ё as е.
 */
export const fold = (text: string): string =>
  text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

const wordsOf = (text: string): string[] => fold(text).split(BETWEEN_WORDS).filter(Boolean);

/** Whether every word typed starts a word of the name, in any order: "wars" finds Star Wars. */
export function namedLike(query: string, name: string): boolean {
  const asked = wordsOf(query);
  const words = wordsOf(name);
  return asked.length > 0 && asked.every((one) => words.some((word) => word.startsWith(one)));
}

/** The approved sections a search names, by any of their names in any language. */
export const sectionsNamed = (sections: readonly Section[], query: string): Section[] =>
  approvedOnly(sections).filter((section) =>
    (section.names ?? [section.name]).concat(section.name).some((name) => namedLike(query, name)),
  );

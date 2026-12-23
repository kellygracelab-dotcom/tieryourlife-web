import { currentLocale, fill, plural, strings } from "../../strings";
import { quickMinutes } from "./engine";
import {
  bracketRound,
  estimate,
  gameProgress,
  type Game,
  type GameProgress,
  type TileKind,
} from "./game";
import { newCards } from "./placedGame";
import type { QuickOffer } from "./quickGame";

/** A game's name on its tile. */
export const gameName = (kind: TileKind): string => strings.play[kind];

/** A game's name, as its header and its saved line say it: "Place the 8 new cards" by its own number. */
export function nameOf({ spec }: Pick<Game, "spec">): string {
  if (spec.kind === "place") return plural(strings.play.placeNew, newCards(spec));
  return spec.kind === "edges" ? strings.play.checkEdges : gameName(spec.kind);
}

/** "4 min": the time a game over `count` cards takes; Quick sort's by the tiers it sorts into, too. */
export const minutesText = (
  kind: TileKind,
  count: number,
  quick: QuickOffer | null = null,
): string =>
  plural(
    strings.play.minutes,
    kind === "quick" ? quickMinutes(count, quick?.tiers ?? 1) : estimate(kind, count).minutes,
  );

/** As many tiers as are named one by one. */
const TIERS_NAMED = 3;

/**
 * A tier's name inside a sentence. Arabic runs the other way: a Latin letter
 * would pull the "·" and the number after it to its own side, so it is kept
 * apart from them.
 */
export const tierInText = (name: string): string =>
  currentLocale() === "ar" ? `\u2068${name}\u2069` : name;

/** Where the cards go, for the lines that say it: "S, A and B", and "S–D" for more, as the app has it. */
export function tierNames(labels: readonly string[]): string {
  if (labels.length > TIERS_NAMED) return tierInText(`${labels[0]}–${labels.at(-1)}`);
  const locale = currentLocale();
  // American English puts a comma before "and"; the texts here have none.
  return new Intl.ListFormat(locale === "en" ? "en-GB" : locale).format(labels.map(tierInText));
}

/**
 * A game's line on its tile (design brief of 22.12): what it fills and how
 * precisely, with smart's exact count. Smart filling only some of the tiers
 * names them, `into` (tierNames). Quick sort names the first of its tiers,
 * the one its duels are inside.
 */
export function tileLine(
  kind: TileKind,
  count: number,
  into: string | null = null,
  quick: QuickOffer | null = null,
): string {
  if (kind === "quick") {
    return fill(strings.play.quickLine, { tier: tierInText(quick?.first ?? "") });
  }
  if (kind === "swiss") return strings.play.swissLine;
  if (kind === "hill") return strings.play.hillLine;
  if (kind === "bracket") return strings.play.bracketLine;
  const { duels } = estimate(kind, count);
  return into === null
    ? plural(strings.play.smartLine, duels)
    : fill(plural(strings.play.smartLineInto, duels), { tier: into });
}

/** Where a game stands, for its header: the duel (or Quick sort's card) being asked, of how many, and whether it is the last. */
export function duelNow({ overall }: GameProgress): { n: number; total: number; last: boolean } {
  const total = Math.max(overall.total, 1);
  const n = Math.min(overall.asked + 1, total);
  return { n, total, last: n >= total };
}

/**
 * The header's title: "Duel 31 of 63", the number the Play window said, which
 * never grows; "Last duel" at the end of it, a bracket's "Final".
 */
export function duelTitle(game: Game): string {
  const { n, total, last } = duelNow(gameProgress(game));
  if (!last) return fill(strings.play.duelOf, { n, total });
  return game.spec.kind === "bracket" && game.refineFixed === undefined
    ? strings.play.final
    : strings.play.lastDuel;
}

/** "Round 3 of 8", for losers stay while it runs. */
export const roundText = (progress: GameProgress): string | null =>
  progress.round === null
    ? null
    : fill(strings.play.roundOf, { n: progress.round.n, total: progress.round.of });

/**
 * The line under it: the game's name, with losers stay's round; on the last
 * duel the count its title no longer says, "Smart · duel 63 of 63". Quick
 * sort's duels say where they are, "Quick sort · Duels inside S", the last too.
 */
export function secondLine(game: Game, top: string | null = null): string {
  const name = nameOf(game);
  if (game.spec.kind === "quick") {
    return `${name} · ${fill(strings.play.stageDuels, { tier: top ?? "" })}`;
  }
  const progress = gameProgress(game);
  const { n, total, last } = duelNow(progress);
  if (last) return fill(strings.play.duelOfGame, { game: name, n, total });
  const round = roundText(progress);
  return round === null ? name : `${name} · ${round}`;
}

/** A saved game in one line: "Smart · 12 of 63", "Bracket · round 2 of 3 · 5 of 12". */
export function savedLine(game: Game): string {
  const name = nameOf(game);
  const round = bracketRound(game);
  if (round !== null) {
    return fill(strings.play.savedRound, {
      game: name,
      round: round.n,
      rounds: round.of,
      asked: round.asked,
      total: round.total,
    });
  }
  const { overall } = gameProgress(game);
  return fill(strings.play.savedLine, { game: name, asked: overall.asked, total: overall.total });
}

const DAY = 24 * 60 * 60 * 1000;

/** The calendar day a moment falls on, where the reader is. */
const dayOf = (time: number): number => {
  const date = new Date(time);
  return Math.round(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / DAY);
};

/** By the reader's calendar, not by 24-hour spans. */
const daysSince = (time: number, now: number): number => dayOf(now) - dayOf(time);

/** "Your game · saved 2 days ago"; when its last answer has no date here, when it was started. */
export function savedNote(savedAt: number | null, startedAt: number, now: number): string {
  if (savedAt === null) {
    return fill(strings.play.yourGame, { started: startedText(startedAt, now) });
  }
  const days = daysSince(savedAt, now);
  if (days <= 0) return strings.play.savedToday;
  if (days === 1) return strings.play.savedYesterday;
  return plural(strings.play.savedDaysAgo, days);
}

/** "started yesterday", after "Your game · ". */
export function startedText(startedAt: number, now: number): string {
  const days = daysSince(startedAt, now);
  if (days <= 0) return strings.play.startedToday;
  if (days === 1) return strings.play.startedYesterday;
  return plural(strings.play.startedDaysAgo, days);
}

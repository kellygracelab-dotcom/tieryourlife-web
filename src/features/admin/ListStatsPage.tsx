import { useEffect, useState } from "react";
import type { OneListStats, StatsDay } from "../../api/communityAdmin";
import { errorOf } from "../../api/errors";
import { useWidthClass } from "../../lib/useWidthClass";
import { fill, formatCount, strings } from "../../strings";
import { Button } from "../../ui/Button";
import { Icon } from "../../ui/Icon";
import { shortDate } from "./feedTop";
import type { ListActions } from "./listActions";
import { listHref, ListMenu } from "./ListMenu";
import {
  listLine,
  MarkChips,
  periodName,
  RowCover,
  shareText,
  Tile,
  useSections,
  windowOf,
  type ListStatsDeps,
  type PeriodChoice,
} from "./ListStatsTab";
import { PaneLoading } from "./PaneLoading";

const words = () => strings.admin.community;

/** The chart's height in its own units; its width is a unit a day. */
const HIGH = 100;

/** A round top for the chart's scale: 12 for 11, 6 for 5, 1 at least. */
export const scaleTop = (most: number): number => {
  if (most <= 6) return Math.max(1, most % 2 === 0 ? most : most + 1);
  const step = most <= 30 ? 2 : most <= 120 ? 10 : 50;
  return Math.ceil(most / step) * step;
};

/** Runs of days with a band on: where the list was in New, or Featured. */
export function bandsOf(days: readonly StatsDay[], on: (day: StatsDay) => boolean) {
  const bands: { from: number; to: number }[] = [];
  days.forEach((day, at) => {
    if (!on(day)) return;
    const last = bands[bands.length - 1];
    if (last !== undefined && last.to === at - 1) last.to = at;
    else bands.push({ from: at, to: at });
  });
  return bands;
}

const dayLabel = (day: string): string => shortDate(Date.parse(`${day}T12:00:00Z`));

/**
 * Every day of the last 90 (BRIEF v2, section 4, after-4): Opened in blue,
 * Took it in green over it, and behind them light bands while the list was
 * in New and yellow ones while it was Featured. An SVG of its own, as the
 * Statistics charts are.
 */
export function DayChart({ title, days }: { title: string; days: readonly StatsDay[] }) {
  const most = Math.max(0, ...days.map((day) => day.opened));
  const top = scaleTop(most);
  const count = Math.max(1, days.length);
  const opened = days.reduce((sum, day) => sum + day.opened, 0);
  const took = days.reduce((sum, day) => sum + day.took, 0);
  const ticks = [0, Math.round(count / 3), Math.round((2 * count) / 3), count - 1];
  return (
    <figure className="community-chart">
      <div className="community-chart__head">
        <figcaption className="community-chart__title">{words().everyDay}</figcaption>
        <span className="stats-chart__legend community-chart__legend">
          <span className="community-key community-key--opened">{words().colOpened}</span>
          <span className="community-key community-key--took">{words().colTook}</span>
          <span className="community-key community-key--new">{words().inNew}</span>
          <span className="community-key community-key--featured">{words().inFeatured}</span>
        </span>
      </div>
      <div className="community-chart__body">
        <span className="community-chart__scale" aria-hidden="true">
          <span>{top}</span>
          <span>{top / 2}</span>
          <span>0</span>
        </span>
        <svg
          className="community-chart__bars"
          viewBox={`0 0 ${count} ${HIGH}`}
          preserveAspectRatio="none"
          role="img"
          aria-label={fill(words().chartOf, {
            name: title,
            opened: formatCount(opened),
            took: formatCount(took),
          })}
        >
          {bandsOf(days, (day) => day.inNew).map((band) => (
            <rect
              key={`new-${band.from}`}
              className="community-chart__band--new"
              x={band.from}
              width={band.to - band.from + 1}
              y={0}
              height={HIGH}
            />
          ))}
          {bandsOf(days, (day) => day.featured).map((band) => (
            <rect
              key={`featured-${band.from}`}
              className="community-chart__band--featured"
              x={band.from}
              width={band.to - band.from + 1}
              y={0}
              height={HIGH}
            />
          ))}
          <line className="community-chart__grid" x1={0} x2={count} y1={HIGH / 2} y2={HIGH / 2} />
          {days.map((day, at) => {
            const high = (day.opened / top) * HIGH;
            const tookHigh = (Math.min(day.took, day.opened || day.took) / top) * HIGH;
            return (
              <g key={day.day}>
                <title>{`${dayLabel(day.day)}: ${day.opened} · ${day.took}`}</title>
                {day.opened > 0 && (
                  <rect
                    className="community-chart__opened"
                    x={at + 0.15}
                    width={0.7}
                    y={HIGH - high}
                    height={high}
                  />
                )}
                {day.took > 0 && (
                  <rect
                    className="community-chart__took"
                    x={at + 0.15}
                    width={0.7}
                    y={HIGH - tookHigh}
                    height={tookHigh}
                  />
                )}
              </g>
            );
          })}
        </svg>
      </div>
      <div className="community-chart__axis" aria-hidden="true">
        {days.length > 0 &&
          ticks.map((at) => (
            <span key={at}>{dayLabel(days[Math.min(at, days.length - 1)]!.day)}</span>
          ))}
      </div>
    </figure>
  );
}

/**
 * One list's page in List stats (BRIEF v2, section 4; after-4, after-6): four
 * numbers for the period, its last 90 days, Open the list and the list menu.
 */
export function ListStatsPage({
  id,
  owner,
  actions,
  choice,
  deps,
  onBack,
}: {
  id: string;
  owner: boolean;
  actions: ListActions;
  choice: PeriodChoice;
  deps: ListStatsDeps;
  onBack: () => void;
}) {
  const compact = useWidthClass() === "compact";
  type Read =
    | { status: "loading" }
    | { status: "failed"; gone: boolean }
    | { status: "ready"; stats: OneListStats };
  // What came, with what it was asked for: anything else asked shows as loading.
  const [came, setCame] = useState<{ asked: string; read: Read } | null>(null);
  const [round, setRound] = useState(0);
  const sections = useSections(deps.sections);
  const byId = new Map(sections.map((one) => [one.id, one]));
  const span = windowOf(choice) ?? { period: "30" as const };
  const key = JSON.stringify(span);

  const asked = `${id} ${key} ${round}`;
  useEffect(() => {
    let current = true;
    const [askedId = "", askedKey = "{}"] = asked.split(" ");
    deps.one(askedId, JSON.parse(askedKey) as typeof span).then(
      (stats) => current && setCame({ asked, read: { status: "ready", stats } }),
      (reason: unknown) =>
        current &&
        setCame({
          asked,
          read: { status: "failed", gone: errorOf(reason).kind === "notFound" },
        }),
    );
    return () => {
      current = false;
    };
  }, [deps, asked]);
  const state: Read = came !== null && came.asked === asked ? came.read : { status: "loading" };

  const back = (
    <button type="button" className="community-back" onClick={onBack}>
      <Icon name="arrow_back" />
      <span>{words().back}</span>
    </button>
  );

  if (state.status === "loading") {
    return (
      <div className="community-list">
        {back}
        <PaneLoading />
      </div>
    );
  }
  if (state.status === "failed") {
    return (
      <div className="community-list">
        {back}
        <div className="admin__trouble" role="alert">
          <p>{state.gone ? words().listGone : words().statsFailed}</p>
          {!state.gone && (
            <Button variant="tonal" icon="refresh" onClick={() => setRound((n) => n + 1)}>
              {strings.feed.tryAgain}
            </Button>
          )}
        </div>
      </div>
    );
  }

  const stats = state.stats;
  const marks = actions.marksOf(stats.id, stats);
  const placeNow = actions.placeOf(stats.id, stats.popularPlace);
  const today = stats.days[stats.days.length - 1];
  const before = stats.previous;
  const diff = (now: number, then: number | undefined) =>
    then === undefined
      ? null
      : {
          by: now - then,
          direction:
            now > then ? ("up" as const) : now < then ? ("down" as const) : ("same" as const),
        };
  const opened = diff(stats.opened, before?.opened);
  const took = diff(stats.took, before?.took);
  const placeBefore = before?.place ?? null;
  const menu =
    stats.list === null ? null : (
      <ListMenu
        list={{ id: stats.id, title: stats.title, house: stats.house }}
        marks={marks}
        actions={actions}
        owner={owner}
        button={
          compact ? undefined : (
            <>
              <Icon name="more_vert" />
              <span>{words().actions}</span>
            </>
          )
        }
      />
    );

  return (
    <div className="community-list">
      {back}
      <header className="community-list__head">
        <RowCover row={stats} />
        <div className="community-list__text">
          <h2 id="admin-community" className="community-list__title">
            <bdi>{stats.title}</bdi>
          </h2>
          <p className="community-list__line">{listLine(stats, byId, true)}</p>
          <p className="community-list__chips">
            <MarkChips
              inNew={today?.inNew === true}
              featured={today?.featured === true}
              marks={marks}
            />
          </p>
        </div>
        <div className="community-list__actions">
          {stats.list !== null && !compact && (
            <Button variant="outlined" href={listHref(stats.id)} external icon="open_in_new">
              {words().openList}
            </Button>
          )}
          {menu}
        </div>
      </header>
      <ul className="stats-tiles community-list__tiles">
        <Tile
          label={`${words().colOpened} · ${periodName(choice)}`}
          value={formatCount(stats.opened)}
          under={opened === null ? null : formatCount(Math.abs(opened.by))}
          direction={opened?.direction ?? null}
        />
        <Tile
          label={words().colTook}
          value={formatCount(stats.took)}
          under={took === null ? null : formatCount(Math.abs(took.by))}
          direction={took?.direction ?? null}
        />
        <Tile label={words().colShare} value={shareText(stats.share)} />
        <Tile
          label={words().colScore}
          value={
            stats.popularScore === null
              ? "—"
              : `${formatCount(stats.popularScore)}${placeNow === null ? "" : ` · #${placeNow}`}`
          }
          under={placeBefore === null ? null : fill(words().fromPlace, { n: placeBefore })}
          direction={
            placeBefore === null || placeNow === null
              ? null
              : placeBefore >= placeNow
                ? "up"
                : "down"
          }
        />
      </ul>
      <DayChart title={stats.title} days={stats.days} />
    </div>
  );
}

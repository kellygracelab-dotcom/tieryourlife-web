import "./statistics.css";
import { useCallback, useEffect, useId, useState } from "react";
import type {
  ListStats,
  ListStatsQuery,
  OneListStats,
  StatsMark,
  StatsPeriod,
  StatsRow,
  StatsSort,
  StatsSummary,
  StatsWindow,
  StatsWho,
} from "../../api/communityAdmin";
import { STATS_MARKS } from "../../api/communityAdmin";
import type { SectionStats } from "../../api/sections";
import { loadAdminSections, loadListStats, loadOneListStats } from "../../lib/api";
import { useWidthClass } from "../../lib/useWidthClass";
import { fill, formatCount, plural, strings } from "../../strings";
import { Button } from "../../ui/Button";
import { Chip } from "../../ui/Chip";
import { Icon } from "../../ui/Icon";
import { ListChip } from "../../ui/ListChip";
import { ListArt } from "../../ui/ListArt";
import { Menu } from "../../ui/Menu";
import { sectionOf, topicNameOf, type Section } from "../sections/model";
import { shortDate } from "./feedTop";
import type { ListActions } from "./listActions";
import { ListMenu } from "./ListMenu";
import { PaneLoading } from "./PaneLoading";

const words = () => strings.admin.community;

export interface ListStatsDeps {
  stats: (query: ListStatsQuery) => Promise<ListStats>;
  one: (id: string, window: StatsWindow) => Promise<OneListStats>;
  sections: () => Promise<{ sections: SectionStats[] }>;
}

export const listStatsDeps: ListStatsDeps = {
  stats: loadListStats,
  one: loadOneListStats,
  sections: loadAdminSections,
};

/** The period chosen: one of the server's, or two dates typed. */
export interface PeriodChoice {
  period: StatsPeriod;
  from: string;
  to: string;
}

export const DEFAULT_PERIOD: PeriodChoice = { period: "30", from: "", to: "" };

const isDay = (value: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(value);

/** What is asked for: null while Pick dates has not two dates yet. */
export function windowOf(choice: PeriodChoice): StatsWindow | null {
  if (choice.period !== "custom") return { period: choice.period };
  if (!isDay(choice.from) || !isDay(choice.to)) return null;
  return choice.from <= choice.to
    ? { from: choice.from, to: choice.to }
    : { from: choice.to, to: choice.from };
}

export const periodLabel = (period: StatsPeriod): string =>
  ({
    "7": words().days7,
    "30": words().days30,
    "90": words().days90,
    all: words().allTime,
    custom: words().pickDates,
  })[period];

/** "30 days", "All time", or the two dates picked. */
export function periodName(choice: PeriodChoice): string {
  if (choice.period !== "custom") return periodLabel(choice.period);
  const span = windowOf(choice);
  return span !== null && "from" in span
    ? `${shortDate(Date.parse(`${span.from}T12:00:00Z`))} – ${shortDate(Date.parse(`${span.to}T12:00:00Z`))}`
    : periodLabel("custom");
}

/** A count: a zero is a grey 0, a figure not counted a dash (BRIEF v2, Нули). */
export function Count({ value }: { value: number | null }) {
  if (value === null) return <span className="community-num community-num--none">—</span>;
  return (
    <span className={value === 0 ? "community-num community-num--zero" : "community-num"}>
      {formatCount(value)}
    </span>
  );
}

/** Took / opened: a dash under 20 openings, the server's null. */
export const shareText = (share: number | null): string =>
  share === null ? "—" : wholePercent(share);

/** A share in whole percents, as the Designer asked for List stats (17.12): 23%, not 23.3%. */
export const wholePercent = (share: number): string => `${Math.round(share * 100)}%`;

/** People's and the House's shares of the openings, in whole percents that add up to 100. */
export const splitText = (share: number): string => {
  const people = Math.round(share * 100);
  return `${people}% · ${100 - people}%`;
};

/** ▲ 4 in green, ▼ 2 in red, «new», or a dash. */
export function PlaceChange({ change }: { change: number | "new" | null }) {
  if (change === null) return <span className="community-num community-num--none">—</span>;
  if (change === "new") return <span className="community-change">{words().newPlace}</span>;
  if (change === 0) return <span className="community-num community-num--zero">0</span>;
  const up = change > 0;
  return (
    <span
      className={
        up ? "community-change community-change--up" : "community-change community-change--down"
      }
    >
      <span aria-hidden="true">{up ? "▲" : "▼"}</span>
      <span className="visually-hidden">
        {fill(up ? words().upBy : words().downBy, { n: Math.abs(change) })}
      </span>
      <span aria-hidden="true"> {Math.abs(change)}</span>
    </span>
  );
}

/** The chips of a list: one for each mark it has now. */
export function MarkChips({
  inNew,
  featured,
  marks,
}: {
  inNew: boolean;
  featured: boolean;
  marks: { staffPick: boolean; offHome: boolean; offNew: boolean };
}) {
  return (
    <>
      {/* The site's own chips (ListChip, #387); staff see every mark a list has, not only the first. */}
      {featured && <ListChip kind="featured" />}
      {marks.staffPick && <ListChip kind="staffPick" />}
      {inNew && !featured && <ListChip kind="new" />}
      {marks.offHome ? (
        <span className="community-chip community-chip--look">{words().chipOffHome}</span>
      ) : (
        marks.offNew && (
          <span className="community-chip community-chip--quiet">{words().chipOffNew}</span>
        )
      )}
    </>
  );
}

/** "Mia K. · Animals · Birds · 14 Dec · 15 cards", or "House · shelf 2 · …". */
export function listLine(
  row: StatsRow | OneListStats,
  sections: ReadonlyMap<string, Section>,
  published = false,
): string {
  const list = row.list;
  if (list === null) return words().withdrawn;
  const whose = row.house
    ? [
        words().house,
        ...(row.houseShelf === null ? [] : [fill(words().shelf, { n: row.houseShelf })]),
      ]
    : [list.authorName];
  const section = sections.get(list.category)?.name ?? list.category;
  const topic = list.topicName ? [topicNameOf({ name: list.topicName })] : [];
  const when =
    row.publishedAt === null
      ? []
      : [
          published
            ? fill(words().published, { date: shortDate(row.publishedAt) })
            : shortDate(row.publishedAt),
        ];
  return [...whose, section, ...topic, ...when, plural(words().cards, list.itemCount)]
    .filter((part) => part !== "")
    .join(" · ");
}

/** The list's little cover in a row. */
export function RowCover({ row }: { row: { list: StatsRow["list"] } }) {
  const list = row.list;
  return (
    <span className="community-row__cover" aria-hidden="true">
      {list !== null && (
        <ListArt
          cover={list.coverImageUrl}
          focus={list.coverFocus}
          previews={list.previewImages}
          previewFocus={list.previewFocus}
          collage={list.collageUrl ?? null}
          tierColors={list.tierColors}
          decorative
        />
      )}
    </span>
  );
}

/** One of the figures on top: its name, its value and what it moved. */
export function Tile({
  label,
  value,
  under,
  direction,
}: {
  label: string;
  value: string;
  under?: string | null;
  direction?: "up" | "down" | "same" | null;
}) {
  return (
    <li className="stats-tile">
      <span className="stats-tile__label">{label}</span>
      <span className="stats-tile__value">{value}</span>
      {under !== undefined && under !== null && (
        <span
          className={
            direction === "up" || direction === "down"
              ? `stats-tile__change stats-tile__change--${direction}`
              : "stats-tile__change"
          }
        >
          {direction === "up" ? "▲ " : direction === "down" ? "▼ " : ""}
          {under}
        </span>
      )}
    </li>
  );
}

const directionOf = (by: number): "up" | "down" | "same" =>
  by > 0 ? "up" : by < 0 ? "down" : "same";

/** The share of openings that were people's, 0 to 1; null with no openings. */
const peopleShare = (summary: StatsSummary): number | null => {
  const all = summary.openedPeople + summary.openedHouse;
  return all === 0 ? null : summary.openedPeople / all;
};

/** The five numbers over the table (BRIEF v2, section 4). */
function Summary({ stats }: { stats: ListStats }) {
  const now = stats.summary;
  const before = stats.previousSummary;
  const share = peopleShare(now);
  const shareBefore = before === null ? null : peopleShare(before);
  const points =
    share === null || shareBefore === null ? null : Math.round((share - shareBefore) * 100);
  const authors = before === null ? null : now.authors - before.authors;
  const featured = before === null ? null : now.openedFromFeatured - before.openedFromFeatured;
  return (
    <ul className="stats-tiles community-summary">
      <Tile
        label={words().publishedByPeople}
        value={formatCount(now.publishedByPeople)}
        under={fill(words().wentToNew, { n: now.passedIntoNew })}
      />
      <Tile
        label={words().authors}
        value={formatCount(now.authors)}
        under={authors === null ? null : String(Math.abs(authors))}
        direction={authors === null ? null : directionOf(authors)}
      />
      <Tile
        label={words().openedSplit}
        value={share === null ? "—" : splitText(share)}
        under={points === null ? null : fill(words().pointsForPeople, { n: Math.abs(points) })}
        direction={points === null ? null : directionOf(points)}
      />
      <Tile
        label={words().takenOnce}
        value={formatCount(now.listsTaken)}
        under={fill(words().ofLists, { n: formatCount(now.lists) })}
      />
      <Tile
        label={words().openedFrom}
        value={`${formatCount(now.openedFromNew)} · ${formatCount(now.openedFromFeatured)}`}
        under={featured === null ? null : fill(words().fromFeatured, { n: Math.abs(featured) })}
        direction={featured === null ? null : directionOf(featured)}
      />
    </ul>
  );
}

interface Column {
  sort: StatsSort;
  label: () => string;
}

const COLUMNS: readonly Column[] = [
  { sort: "opened", label: () => words().colOpened },
  { sort: "took", label: () => words().colTook },
  { sort: "rankings", label: () => words().colRankings },
  { sort: "share", label: () => words().colShare },
  { sort: "score", label: () => words().colScore },
  { sort: "change", label: () => words().colChange },
];

const MARK_LABEL: Record<StatsMark, () => string> = {
  staffPick: () => words().markStaffPick,
  offNew: () => words().markOffNew,
  offHome: () => words().markOffHome,
  shelf: () => words().markShelf,
  new: () => words().markNew,
  featured: () => words().markFeatured,
};

/** The period chips, with the two dates when Pick dates is on. */
export function PeriodPicker({
  choice,
  onChange,
  compact,
}: {
  choice: PeriodChoice;
  onChange: (next: PeriodChoice) => void;
  compact: boolean;
}) {
  const versus =
    choice.period === "all"
      ? null
      : choice.period === "custom"
        ? words().versusDates
        : fill(words().versus, { n: choice.period });
  return (
    <div className="community-period">
      <div className="admin-pane__chips" role="group" aria-label={words().period}>
        {(["7", "30", "90", "all", "custom"] as const).map((period) => (
          <Chip
            key={period}
            selected={choice.period === period}
            icon={period === "custom" ? "schedule" : choice.period === period ? "check" : undefined}
            onClick={() => onChange({ ...choice, period })}
          >
            {period === "custom" && compact ? (
              <>
                <span aria-hidden="true">{words().dates}</span>
                <span className="visually-hidden">{periodLabel(period)}</span>
              </>
            ) : (
              periodLabel(period)
            )}
          </Chip>
        ))}
      </div>
      {choice.period === "custom" && (
        <div className="stats-controls__dates">
          <label className="field">
            <span className="field__label">{words().from}</span>
            <input
              type="date"
              value={choice.from}
              onChange={(event) => onChange({ ...choice, from: event.target.value })}
            />
          </label>
          <label className="field">
            <span className="field__label">{words().to}</span>
            <input
              type="date"
              value={choice.to}
              onChange={(event) => onChange({ ...choice, to: event.target.value })}
            />
          </label>
        </div>
      )}
      {versus !== null && !compact && <span className="community-period__versus">{versus}</span>}
    </div>
  );
}

/** Sections by id, for the rows' second line and the filter. */
export function useSections(load: ListStatsDeps["sections"]): Section[] {
  const [sections, setSections] = useState<Section[]>([]);
  useEffect(() => {
    let current = true;
    load().then(
      (answer) => current && setSections(answer.sections.map((one) => sectionOf(one))),
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [load]);
  return sections;
}

/**
 * List stats (BRIEF v2, section 4; after-3, after-6): a period, five numbers
 * against the period before, filters and a table of every list, sorted by the
 * server on any column, Opened first. A row opens the list's own page. On a
 * phone the table is a list and its sort a chip.
 */
export function ListStatsTab({
  owner,
  actions,
  choice,
  onChoice,
  deps,
  onOpen,
}: {
  owner: boolean;
  actions: ListActions;
  choice: PeriodChoice;
  onChoice: (next: PeriodChoice) => void;
  deps: ListStatsDeps;
  onOpen: (id: string) => void;
}) {
  const compact = useWidthClass() === "compact";
  const [who, setWho] = useState<StatsWho>("all");
  const [section, setSection] = useState("");
  const [mark, setMark] = useState<StatsMark | "">("");
  const [sort, setSort] = useState<{ by: StatsSort; order: "desc" | "asc" }>({
    by: "opened",
    order: "desc",
  });
  const [round, setRound] = useState(0);
  const [state, setState] = useState<
    | { status: "loading" }
    | { status: "failed" }
    | { status: "ready"; stats: ListStats; more: boolean }
  >({ status: "loading" });
  const sections = useSections(deps.sections);
  const byId = new Map(sections.map((one) => [one.id, one]));
  const sectionId = useId();
  const markId = useId();
  const span = windowOf(choice);
  const key = span === null ? null : JSON.stringify({ span, who, section, mark, sort, round });

  const query = useCallback(
    (offset: number): ListStatsQuery | null =>
      span === null
        ? null
        : {
            window: span,
            who,
            section: section === "" ? null : section,
            mark: mark === "" ? null : mark,
            sort: sort.by,
            order: sort.order,
            offset,
          },
    // The key holds every part of it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key],
  );

  useEffect(() => {
    const asked = query(0);
    if (asked === null) return;
    let current = true;
    setState({ status: "loading" });
    deps.stats(asked).then(
      (stats) => current && setState({ status: "ready", stats, more: false }),
      () => current && setState({ status: "failed" }),
    );
    return () => {
      current = false;
    };
  }, [deps, query]);

  const showMore = () => {
    if (state.status !== "ready" || state.stats.nextOffset === null) return;
    const asked = query(state.stats.nextOffset);
    if (asked === null) return;
    const before = state.stats;
    setState({ status: "ready", stats: before, more: true });
    deps.stats(asked).then(
      (next) =>
        setState({
          status: "ready",
          stats: { ...next, lists: [...before.lists, ...next.lists] },
          more: false,
        }),
      () => setState({ status: "ready", stats: before, more: false }),
    );
  };

  const sortBy = (by: StatsSort) =>
    setSort((before) =>
      before.by === by
        ? { by, order: before.order === "desc" ? "asc" : "desc" }
        : { by, order: by === "title" ? "asc" : "desc" },
    );

  const sortLabel = (by: StatsSort) =>
    by === "title" ? words().colList : (COLUMNS.find((one) => one.sort === by)?.label() ?? by);

  const rowMenu = (row: StatsRow) =>
    row.list === null ? null : (
      <ListMenu
        list={{ id: row.id, title: row.title, house: row.house }}
        marks={actions.marksOf(row.id, row)}
        actions={actions}
        owner={owner}
      />
    );

  const whoLabel: Record<StatsWho, string> = {
    all: words().all,
    people: compact ? words().people : words().byPeople,
    house: words().house,
  };

  return (
    <div className="community-stats">
      <PeriodPicker choice={choice} onChange={onChoice} compact={compact} />
      {state.status === "ready" && <Summary stats={state.stats} />}
      <div className="community-filters">
        <div className="community-seg" role="group" aria-label={words().who}>
          {(["all", "people", "house"] as const).map((one) => (
            <button
              key={one}
              type="button"
              className="community-seg__option"
              aria-pressed={who === one}
              onClick={() => setWho(one)}
            >
              {who === one && <Icon name="check" />}
              {whoLabel[one]}
            </button>
          ))}
        </div>
        {compact ? (
          <Menu
            label={fill(words().sortChip, { column: sortLabel(sort.by) })}
            button={
              <span className="chip community-sort">
                {fill(words().sortChip, { column: sortLabel(sort.by) })}
                <Icon name="expand_more" />
              </span>
            }
            buttonClassName="community-sort__button"
          >
            {[...COLUMNS.map((one) => one.sort), "title" as const].map((by) => (
              <li key={by}>
                <button type="button" className="menu__action" onClick={() => sortBy(by)}>
                  {sortLabel(by)}
                  {sort.by === by && (sort.order === "desc" ? " ↓" : " ↑")}
                </button>
              </li>
            ))}
          </Menu>
        ) : (
          <>
            <label className="community-select" htmlFor={sectionId}>
              <span className="visually-hidden">{words().section}</span>
              <select
                id={sectionId}
                value={section}
                onChange={(event) => setSection(event.target.value)}
              >
                <option value="">{words().allSections}</option>
                {sections.map((one) => (
                  <option key={one.id} value={one.id}>
                    {one.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="community-select" htmlFor={markId}>
              <span className="visually-hidden">{words().mark}</span>
              <select
                id={markId}
                value={mark}
                onChange={(event) => setMark(event.target.value as StatsMark | "")}
              >
                <option value="">{words().anyMark}</option>
                {STATS_MARKS.map((one) => (
                  <option key={one} value={one}>
                    {MARK_LABEL[one]()}
                  </option>
                ))}
              </select>
            </label>
          </>
        )}
        {state.status === "ready" && !compact && (
          <span className="community-filters__total">
            {plural(words().listsCount, state.stats.total)}
          </span>
        )}
      </div>

      {span === null ? null : state.status === "loading" ? (
        <PaneLoading />
      ) : state.status === "failed" ? (
        <div className="admin__trouble" role="alert">
          <p>{words().statsFailed}</p>
          <Button variant="tonal" icon="refresh" onClick={() => setRound((n) => n + 1)}>
            {strings.feed.tryAgain}
          </Button>
        </div>
      ) : state.stats.lists.length === 0 ? (
        <p className="stats__none">{words().noLists}</p>
      ) : compact ? (
        <ul className="community-rows" aria-label={words().tabStats}>
          {state.stats.lists.map((row) => {
            const marks = actions.marksOf(row.id, row);
            const whose = row.house ? words().house : (row.list?.authorName ?? "");
            const placeNow = actions.placeOf(row.id, row.popularPlace);
            const place = placeNow === null ? words().notRanked : `#${placeNow}`;
            return (
              <li key={row.id} className="community-rows__row">
                <RowCover row={row} />
                <span className="community-row__text">
                  <span className="community-row__title">
                    <button
                      type="button"
                      className="community-row__open"
                      onClick={() => onOpen(row.id)}
                    >
                      <bdi>{row.title}</bdi>
                    </button>
                    <MarkChips inNew={row.inNew} featured={row.featured} marks={marks} />
                  </span>
                  <span className="community-row__line">
                    {[
                      whose,
                      fill(words().opened, { n: formatCount(row.opened) }),
                      fill(words().took, { n: formatCount(row.took) }),
                      place,
                    ]
                      .filter((part) => part !== "")
                      .join(" · ")}
                  </span>
                </span>
                <PlaceChange change={row.placeChange} />
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="stats-table community-table">
          <table aria-label={words().tabStats}>
            <thead>
              <tr>
                <th scope="col" aria-sort={sort.by === "title" ? ariaSort(sort.order) : undefined}>
                  <SortButton
                    label={words().colList}
                    on={sort.by === "title"}
                    order={sort.order}
                    onClick={() => sortBy("title")}
                  />
                </th>
                {COLUMNS.map((column) => (
                  <th
                    key={column.sort}
                    scope="col"
                    className="stats-table__num"
                    aria-sort={sort.by === column.sort ? ariaSort(sort.order) : undefined}
                  >
                    <SortButton
                      label={column.label()}
                      on={sort.by === column.sort}
                      order={sort.order}
                      onClick={() => sortBy(column.sort)}
                    />
                  </th>
                ))}
                <th scope="col">
                  <span className="visually-hidden">{words().actions}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {state.stats.lists.map((row) => {
                const marks = actions.marksOf(row.id, row);
                return (
                  <tr key={row.id}>
                    <td className="community-table__list">
                      <span className="community-row">
                        <RowCover row={row} />
                        <span className="community-row__text">
                          <span className="community-row__title">
                            <button
                              type="button"
                              className="community-row__open"
                              onClick={() => onOpen(row.id)}
                            >
                              <bdi>{row.title}</bdi>
                            </button>
                            <MarkChips inNew={row.inNew} featured={row.featured} marks={marks} />
                          </span>
                          <span className="community-row__line">{listLine(row, byId)}</span>
                        </span>
                      </span>
                    </td>
                    <td className="stats-table__num">
                      <Count value={row.opened} />
                    </td>
                    <td className="stats-table__num">
                      <Count value={row.took} />
                    </td>
                    <td className="stats-table__num">
                      <Count value={row.rankings} />
                    </td>
                    <td className="stats-table__num">
                      <span
                        className={
                          row.share === null ? "community-num community-num--none" : "community-num"
                        }
                      >
                        {shareText(row.share)}
                      </span>
                    </td>
                    <td className="stats-table__num">
                      {row.popularScore === null ? (
                        <span className="community-num community-num--none">—</span>
                      ) : (
                        <span className="community-num">
                          {formatCount(row.popularScore)}
                          {actions.placeOf(row.id, row.popularPlace) !== null && (
                            <span className="community-num__place">
                              {" "}
                              #{actions.placeOf(row.id, row.popularPlace)}
                            </span>
                          )}
                        </span>
                      )}
                    </td>
                    <td className="stats-table__num">
                      <PlaceChange change={row.placeChange} />
                    </td>
                    <td className="community-table__menu">{rowMenu(row)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {state.status === "ready" && state.stats.nextOffset !== null && (
        <Button onClick={showMore} disabled={state.more}>
          {words().showMore}
        </Button>
      )}
    </div>
  );
}

const ariaSort = (order: "desc" | "asc") => (order === "desc" ? "descending" : "ascending");

function SortButton({
  label,
  on,
  order,
  onClick,
}: {
  label: string;
  on: boolean;
  order: "desc" | "asc";
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={on ? "stats-table__sort community-sort--on" : "stats-table__sort"}
      aria-label={fill(words().sortBy, { column: label })}
      onClick={onClick}
    >
      {label}
      {on && <Icon name={order === "desc" ? "arrow_downward" : "arrow_upward"} />}
    </button>
  );
}

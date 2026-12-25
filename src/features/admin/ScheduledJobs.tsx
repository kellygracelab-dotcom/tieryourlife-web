import type { ScheduledJob, ScheduledJobs as Jobs } from "../../api/admin";
import { loadScheduledJobs } from "../../lib/api";
import { useResource } from "../../lib/useResource";
import { fill, formatLocale, strings } from "../../strings";
import { Button } from "../../ui/Button";
import { Icon } from "../../ui/Icon";

const words = () => strings.admin.statistics.jobs;

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** "5 minutes ago", by the backend's clock, which wrote the time too. */
export function whenText(atMs: number, nowMs: number): string {
  const past = Math.max(0, nowMs - atMs);
  const [size, unit] =
    past < HOUR
      ? ([MINUTE, "minute"] as const)
      : past < DAY
        ? ([HOUR, "hour"] as const)
        : ([DAY, "day"] as const);
  return new Intl.RelativeTimeFormat(formatLocale(), { numeric: "auto" }).format(
    -Math.floor(past / size),
    unit,
  );
}

export function tookText(ms: number): string {
  const long = ms >= 2 * MINUTE;
  return new Intl.NumberFormat(formatLocale(), {
    style: "unit",
    unit: long ? "minute" : "second",
    unitDisplay: "short",
    maximumFractionDigits: 1,
  }).format(ms / (long ? MINUTE : 1000));
}

/** The jobs the backend counts in `failing`. */
const needsAttention = (job: ScheduledJob): boolean =>
  job.failuresInRow > 0 || job.state === "late";

const stateText = (state: string): string =>
  new Map([
    ["ok", words().ok],
    ["running", words().running],
    ["partly", words().partly],
    ["failed", words().failedState],
    ["stopped", words().stopped],
    ["late", words().late],
    ["waiting", words().waiting],
  ]).get(state) ?? state;

const whatText = (id: string): string =>
  new Map<string, string>(Object.entries(words().what)).get(id) ?? id;

function State({ alarm, ok, children }: { alarm: boolean; ok: boolean; children: string }) {
  const look = alarm ? " stats-jobs__state--alarm" : ok ? " stats-jobs__state--ok" : "";
  return (
    <span className={`stats-jobs__state${look}`}>
      {(alarm || ok) && <Icon name={alarm ? "error" : "check_circle"} />}
      {children}
    </span>
  );
}

function Job({ job, now }: { job: ScheduledJob; now: number }) {
  const alarm = needsAttention(job);
  const failure = job.lastFailure;
  const runs = [
    job.everyMinutes === 1440 ? words().daily : fill(words().everyMinutes, { n: job.everyMinutes }),
    // While all is well the last success says it; else when it last began tells more.
    ...(alarm && job.lastStartedAtMs !== null
      ? [fill(words().lastStart, { when: whenText(job.lastStartedAtMs, now) })]
      : []),
    fill(words().lastSuccess, {
      when: job.lastOkAtMs === null ? words().never : whenText(job.lastOkAtMs, now),
    }),
    ...(job.lastTookMs === null ? [] : [fill(words().took, { time: tookText(job.lastTookMs) })]),
  ];
  return (
    <li className="stats-jobs__job">
      <div className="stats-jobs__text">
        <p className="stats-jobs__what">{whatText(job.id)}</p>
        <p>{runs.join(" · ")}</p>
        {failure !== null && (
          <p>
            {[
              fill(words().lastFailure, { when: whenText(failure.atMs, now) }),
              ...(job.failuresInRow > 1 ? [fill(words().inRow, { n: job.failuresInRow })] : []),
              ...(failure.parts.length > 0
                ? [fill(words().parts, { parts: failure.parts.join(", ") })]
                : []),
              ...(failure.code === null ? [] : [fill(words().code, { code: failure.code })]),
            ].join(" · ")}
          </p>
        )}
      </div>
      <State alarm={alarm} ok={job.state === "ok"}>
        {stateText(job.state)}
      </State>
    </li>
  );
}

/**
 * What the backend's scheduled jobs did last (CONTRACT.md, `GET
 * /lists/admin/jobs`), read only: one quiet line while all of them work, open
 * with a sign when one needs the owner.
 */
export function ScheduledJobs({ load = loadScheduledJobs }: { load?: () => Promise<Jobs> }) {
  const { state, retry } = useResource("scheduled-jobs", load);
  // Its line is kept, so what is under it does not move when the answer comes.
  if (state.status === "loading") {
    return <div className="stats-jobs stats-jobs--loading" aria-busy="true" />;
  }
  if (state.status === "error") {
    return (
      <div className="admin__trouble" role="alert">
        <p>{words().failed}</p>
        <Button variant="tonal" icon="refresh" onClick={retry}>
          {strings.feed.tryAgain}
        </Button>
      </div>
    );
  }
  const { atMs, failing, jobs } = state.value;
  return (
    <details className="stats-jobs" open={failing > 0}>
      <summary className="stats-jobs__summary">
        <h3 className="stats-jobs__title">{words().title}</h3>
        <State alarm={failing > 0} ok={failing === 0}>
          {failing > 0 ? fill(words().needAttention, { n: failing }) : words().allWell}
        </State>
        <Icon name="expand_more" className="stats-jobs__chevron" />
      </summary>
      <ul className="stats-jobs__list">
        {jobs.map((job) => (
          <Job key={job.id} job={job} now={atMs} />
        ))}
      </ul>
    </details>
  );
}

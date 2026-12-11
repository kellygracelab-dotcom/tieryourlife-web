import { useCallback, useState } from "react";
import type { SearchMiss } from "../../api/admin";
import { loadSearchMisses } from "../../lib/api";
import { useResource } from "../../lib/useResource";
import { fill, formatLocale, plural, strings } from "../../strings";
import { Button } from "../../ui/Button";
import { Snackbar, type SnackbarNotice } from "../../ui/Snackbar";
import { agoText } from "../moderation/queue";
import { PaneLoading } from "./PaneLoading";
import { SearchNoticeDialog, type SearchNoticeDeps } from "./SearchNoticeDialog";
import "./push.css";

const dayOf = (ms: number) =>
  new Intl.DateTimeFormat(formatLocale(), { day: "numeric", month: "short" }).format(ms);

/**
 * What people typed into search and found nothing for, in sections, topics or
 * lists: the most asked first, as the backend counts them. A topic or a house
 * list nobody has made yet is often one of these. A search people asked to be
 * told about says how many wait, and Notify them… sends them the list made
 * for it (Designer's brief of 11.12, П4); nobody waiting is ever named.
 */
export function SearchesPane({
  load = loadSearchMisses,
  now = Date.now,
  embedded = false,
  notice,
}: {
  load?: () => Promise<SearchMiss[]>;
  now?: () => number;
  /** A block of Statistics, under its Searches, rather than a pane of its own. */
  embedded?: boolean;
  notice?: SearchNoticeDeps;
}) {
  const [round, setRound] = useState(0);
  const loadAgain = useCallback(() => load(), [load]);
  const { state, retry } = useResource(`search-misses-${round}`, loadAgain);
  const [notifying, setNotifying] = useState<string | null>(null);
  const [told, setTold] = useState<SnackbarNotice | null>(null);
  const clearTold = useCallback(() => setTold(null), []);
  const waiting =
    state.status === "ready"
      ? state.value.filter((miss) => (miss.waiting ?? 0) > 0).map((miss) => miss.q)
      : [];
  const Heading = embedded ? "h4" : "h2";
  return (
    <section
      className={embedded ? "admin-pane stats-misses" : "admin-pane"}
      aria-labelledby="admin-searches"
    >
      <header className="admin-pane__head">
        <Heading
          id="admin-searches"
          className={embedded ? "stats-table__caption" : "admin-pane__title"}
        >
          {strings.admin.searches}
        </Heading>
        <p className="admin-pane__count">{strings.admin.searchesBody}</p>
      </header>
      {state.status === "loading" ? (
        <PaneLoading />
      ) : state.status === "error" ? (
        <div className="admin__trouble" role="alert">
          <p>{strings.admin.failed}</p>
          <Button variant="tonal" icon="refresh" onClick={retry}>
            {strings.feed.tryAgain}
          </Button>
        </div>
      ) : state.value.length === 0 ? (
        <p className="admin-pane__note">{strings.admin.searchesNone}</p>
      ) : (
        <ul className="admin-topics">
          {state.value.map((miss) => (
            <li key={miss.q} className="admin-topics__row">
              <span className="admin-topics__text">
                <span className="admin-topics__name">{miss.q}</span>
                <span className="admin-topics__meta">
                  {[
                    plural(strings.admin.searchedTimes, miss.count),
                    agoText(miss.lastAt, now()),
                    ...(miss.notifiedAtMs !== undefined
                      ? [
                          fill(strings.push.notified, {
                            date: dayOf(miss.notifiedAtMs),
                            name: miss.notifiedListTitle ?? "",
                          }),
                        ]
                      : []),
                  ].join(" · ")}
                </span>
              </span>
              {(miss.waiting ?? 0) > 0 && (
                <>
                  <span className="push-waiting">
                    {plural(strings.push.waiting, miss.waiting ?? 0)}
                  </span>
                  <Button variant="tonal" onClick={() => setNotifying(miss.q)}>
                    {strings.push.notifyThem}
                  </Button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      {notifying !== null && (
        <SearchNoticeDialog
          first={notifying}
          waiting={waiting}
          deps={notice}
          onCancel={() => setNotifying(null)}
          onSent={(sent) => {
            setNotifying(null);
            setTold({ text: plural(strings.push.sent, sent.sent) });
            // The searches told are marked notified, and nobody waits for them any more.
            setRound((n) => n + 1);
          }}
        />
      )}
      <Snackbar notice={told} onDone={clearTold} />
    </section>
  );
}

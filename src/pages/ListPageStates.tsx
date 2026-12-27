import type { ApiError } from "../api/errors";
import { reloadPage } from "../lib/linkLanguage";
import { strings } from "../strings";
import { Button } from "../ui/Button";
import { Skeleton } from "../ui/Skeleton";
import "./ListPage.css";
import { TroublePage } from "../ui/TroublePage";

/** A list's page, or a ranking of it, while it opens: a title, a byline, a few empty rows. */
export function ListPageLoading({ note, rows }: { note: string; rows: number }) {
  return (
    <div className="list-page" aria-busy="true">
      <Skeleton height="28px" width="60%" />
      <Skeleton height="18px" width="40%" />
      {Array.from({ length: rows }, (_, row) => (
        <Skeleton key={row} height="106px" className="list-page__row" />
      ))}
      <p className="list-page__status">{note}</p>
    </div>
  );
}

/** What a list's page or a ranking's says when it could not open; only the words for "gone" differ. */
export interface TroubleWords {
  unavailableTitle: string;
  unavailableBody: string;
  failedTitle: string;
}

/**
 * Gone, a browser the backend could not check, offline, or anything else.
 * Gone leads home; an unchecked browser opens the page afresh; the last two
 * offer Try again.
 */
export function ListPageTrouble({
  error,
  retry,
  words,
  reload = reloadPage,
}: {
  error: ApiError;
  retry: () => void;
  words: TroubleWords;
  /** Opens the page afresh, from the server: its HTML carries a public list. */
  reload?: () => void;
}) {
  if (error.kind === "notFound") {
    return (
      <TroublePage
        icon="search_off"
        title={words.unavailableTitle}
        ways={
          <>
            <Button variant="filled" href="/">
              {strings.list.home}
            </Button>
            <Button variant="outlined" href="/search">
              {strings.nav.search}
            </Button>
          </>
        }
      >
        <p>{words.unavailableBody}</p>
      </TroublePage>
    );
  }
  // The browser's check failed before the list was read: nothing is said of
  // the list, and the page opened afresh brings a public one from its own HTML,
  // which needs no check (audit WB13: WU01, BU04, 03.12).
  if (error.kind === "appUnverified") {
    return (
      <TroublePage
        icon="shield"
        title={strings.list.unverifiedTitle}
        ways={
          <>
            <Button variant="filled" icon="refresh" onClick={reload}>
              {strings.list.reload}
            </Button>
            <Button variant="outlined" href="/">
              {strings.list.home}
            </Button>
          </>
        }
      >
        <p>{strings.list.unverifiedBody}</p>
      </TroublePage>
    );
  }
  const offline = error.kind === "offline";
  return (
    <TroublePage
      icon={offline ? "cloud_off" : "error"}
      title={offline ? strings.list.offlineTitle : words.failedTitle}
      ways={
        <Button variant="filled" icon="refresh" onClick={retry}>
          {strings.list.tryAgain}
        </Button>
      }
    >
      <p>{offline ? strings.list.offlineBody : strings.list.failedBody}</p>
    </TroublePage>
  );
}

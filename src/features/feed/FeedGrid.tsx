import { useCallback, useEffect, useRef } from "react";
import type { ListSummary } from "../../api/types";
import { titleIn } from "../../lib/translated";
import { currentLocale, fill, plural, strings } from "../../strings";
import { Button } from "../../ui/Button";
import { Icon } from "../../ui/Icon";
import { ListCard } from "../../ui/ListCard";
import { Menu } from "../../ui/Menu";
import { Skeleton } from "../../ui/Skeleton";
import { isOutOfSight } from "../community/hidden";
import { FeedTroubleText } from "./FeedTrouble";
import { useHidden } from "../community/useHidden";
import { fullRows, useGridColumns } from "./fullRows";
import type { FeedState } from "./useFeed";
import { useYours } from "./yours";
import "../community/report.css";
import "./feed.css";

/**
 * The cards a page opens on, about a row on a wide screen and the screenful
 * on a phone: their pictures are asked for first (Danylo, 23.11: covers came
 * slower). The rest wait until they are near.
 */
const FIRST_CARDS = 4;

interface FeedGridProps {
  state: FeedState;
  label: string;
  retry: () => void;
  more: () => void;
  /** Say how many hidden lists were left out, as search results do. */
  hiddenNote?: boolean;
  /** Why a list is there, for a Following feed. */
  reasonOf?: (list: ListSummary) => string | null;
  /** The lists that stand first as people's newest, each card marked "New". */
  freshIds?: ReadonlySet<string>;
  /** Whether each card names its author; not on the author's own page. */
  showAuthor?: boolean;
  /**
   * Given, each card offers Hide and Report, as the app's long press on an
   * author's page does; this reports the list. Never on one's own.
   */
  onReport?: (list: ListSummary) => void;
  /**
   * Given, each card offers "Not this topic", as the app's topic page does:
   * a word to the moderators that the list belongs elsewhere, which hides nothing.
   */
  onWrongTopic?: (list: ListSummary) => void;
}

type Slot = { kind: "card"; list: ListSummary } | { kind: "hidden"; list: ListSummary };

/** A card still on its way: the same boxes, flat, breathing with the rest. */
function CardPlaceholder() {
  return (
    <div className="list-card list-card--placeholder">
      <Skeleton height="var(--card-cover)" className="list-card__cover-placeholder" />
      <span className="list-card__text list-card__text--placeholder">
        <Skeleton width="85%" height="13px" />
        <Skeleton width="55%" height="13px" />
      </span>
      <span className="list-card__body">
        <span className="list-card__author">
          <Skeleton width="20px" height="20px" className="list-card__face" />
          <Skeleton width="56px" height="10px" />
        </span>
        <Skeleton width="44px" height="10px" className="list-card__count" />
      </span>
    </div>
  );
}

/**
 * The grid while its first page is on its way: grey cards in the feed's own
 * columns, so the lists take their places without a jump.
 */
export function FeedPlaceholder({ label, count = 6 }: { label: string; count?: number }) {
  return (
    <div className="feed feed--loading" aria-busy="true" aria-label={label}>
      {Array.from({ length: count }, (_, n) => (
        <CardPlaceholder key={n} />
      ))}
    </div>
  );
}

/** What a reader can do about a list from its card: nothing at all unless the place offers it. */
function CardMenu({
  list,
  own,
  onWrongTopic,
  onHide,
  onReport,
}: {
  list: ListSummary;
  own: boolean;
  onWrongTopic: ((list: ListSummary) => void) | undefined;
  onHide: () => void;
  onReport: ((list: ListSummary) => void) | undefined;
}) {
  // One's own list is neither hidden nor reported, as on the phone.
  const report = own ? undefined : onReport;
  if (onWrongTopic === undefined && report === undefined) return null;
  return (
    <Menu
      label={fill(strings.feed.cardMore, { title: titleIn(list, currentLocale()) })}
      button={<Icon name="more_vert" />}
      buttonClassName="menu__button list-card__menu"
    >
      {onWrongTopic !== undefined && (
        <li>
          <button type="button" className="menu__action" onClick={() => onWrongTopic(list)}>
            {strings.sections.notThisTopic}
          </button>
        </li>
      )}
      {report !== undefined && (
        <>
          <li>
            <button type="button" className="menu__action" onClick={onHide}>
              {strings.list.hide}
            </button>
          </li>
          <li>
            <button
              type="button"
              className="menu__action menu__action--danger"
              aria-haspopup="dialog"
              onClick={() => report(list)}
            >
              {strings.list.report}
            </button>
          </li>
        </>
      )}
    </Menu>
  );
}

export function FeedGrid({
  state,
  label,
  retry,
  more,
  hiddenNote = false,
  reasonOf,
  freshIds,
  showAuthor = true,
  onReport,
  onWrongTopic,
}: FeedGridProps) {
  const { hidden, hiddenThisVisit, hideList, showList } = useHidden();
  const yours = useYours();
  // A card hidden from its own menu becomes the tile with Undo, which takes
  // the focus the menu's button had: the button is gone with the card.
  const grid = useRef<HTMLUListElement | null>(null);
  const [measure, columns] = useGridColumns();
  const keepGrid = useCallback(
    (element: HTMLUListElement | null) => {
      grid.current = element;
      measure(element);
    },
    [measure],
  );
  const justHid = useRef<string | null>(null);
  useEffect(() => {
    const id = justHid.current;
    if (id === null || !hiddenThisVisit.includes(id)) return;
    justHid.current = null;
    grid.current
      ?.querySelector<HTMLElement>(`[data-list="${CSS.escape(id)}"] .feed__hidden button`)
      ?.focus();
  }, [hiddenThisVisit]);
  if (state.status === "loading") return <FeedPlaceholder label={label} />;

  if (state.status === "error") {
    return (
      <div className="feed__trouble" role="alert">
        <FeedTroubleText kind={state.error.kind} />
        <Button variant="filled" icon="refresh" onClick={retry}>
          {strings.feed.tryAgain}
        </Button>
      </div>
    );
  }

  if (state.lists.length === 0) {
    return (
      <div className="feed__empty">
        <p className="feed__empty-title">{strings.feed.empty}</p>
        <p className="feed__empty-body">{strings.feed.emptyBody}</p>
      </div>
    );
  }

  // A card hidden during this visit keeps its place with a way back, so the
  // grid does not jump and the undo stays reachable; one hidden earlier is
  // simply not here.
  const slots: Slot[] = [];
  for (const list of state.lists) {
    if (hiddenThisVisit.includes(list.id)) slots.push({ kind: "hidden", list });
    else if (!isOutOfSight(hidden, list)) slots.push({ kind: "card", list });
  }
  const omitted = state.lists.length - slots.length;
  // While more are to come, only whole rows: the rest wait for Show more.
  const shown = slots.slice(0, fullRows(slots.length, columns, state.next !== null));

  return (
    <>
      {state.stale === true && (
        <div className="feed__stale" role="status">
          <Icon name="cloud_off" />
          <p>{strings.feed.stale}</p>
          <Button variant="text" onClick={retry}>
            {strings.feed.tryAgain}
          </Button>
        </div>
      )}
      {/* Everything on this page is hidden; the pages after it may not be. */}
      {slots.length === 0 && <p className="feed__empty">{strings.feed.allHidden}</p>}
      {hiddenNote && omitted > 0 && slots.length > 0 && (
        <p className="feed__omitted">{plural(strings.feed.omitted, omitted)}</p>
      )}
      {slots.length > 0 && (
        <ul className="feed" aria-label={label} ref={keepGrid}>
          {shown.map(({ kind, list }, at) => (
            <li key={list.id} data-list={list.id}>
              {kind === "card" ? (
                <ListCard
                  list={list}
                  first={at < FIRST_CARDS}
                  lead={at === 0}
                  reason={reasonOf?.(list) ?? null}
                  fresh={freshIds?.has(list.id) === true}
                  yours={yours(list)}
                  showAuthor={showAuthor}
                  menu={
                    <CardMenu
                      list={list}
                      own={yours(list) !== null}
                      onWrongTopic={onWrongTopic}
                      onHide={() => {
                        justHid.current = list.id;
                        hideList({ id: list.id, title: list.title });
                      }}
                      onReport={onReport}
                    />
                  }
                />
              ) : (
                <div className="feed__hidden" role="status">
                  <Icon name="visibility_off" />
                  <span>{strings.feed.hiddenTile}</span>
                  <button type="button" className="btn btn--text" onClick={() => showList(list.id)}>
                    <span>{strings.feed.undo}</span>
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {state.next !== null && (
        <div className="feed__more">
          {state.more === "failed" && <p role="alert">{strings.feed.moreFailed}</p>}
          <Button variant="tonal" onClick={more} disabled={state.more === "loading"}>
            {state.more === "loading" ? strings.feed.loadingMore : strings.feed.more}
          </Button>
        </div>
      )}
    </>
  );
}
